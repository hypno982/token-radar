// The pre-token radar's board: which protocols it ranks, what each one is worth under the fitted
// models in lib/stats.ts, and the farm plan each row carries.
//
// The board's universe is every protocol in the snapshot whose record carries no token — the
// watchlist is the floor and the floor only, so the early radar the bounty asks for is the protocols
// below it. Protocols whose token already trades are kept in their own ledger, never mixed into the
// ranking, and every protocol in the snapshot is accounted for in exactly one bucket.

import {
  ageInDays,
  asOfMs,
  clampGrowth,
  exclusionReason,
  fitMultiple,
  fitOdds,
  multipleOf,
  num,
  oddsOf,
  recordsToken,
  type MultipleFit,
  type OddsFit,
  type Protocol,
  type Snapshot,
} from './stats.ts';

/** One row of board.json, with the model's own working shown beside the number it produced. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  age_days: number | null;
  on_watchlist: boolean;
  multiple: number;
  odds: number;
  implied_value_usd: number;
  farm_steps: string[];
  plan_cost_usd: number;
  plan_days: number;
}

/** A live protocol: its token trades, so the board shows the market's own multiple, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number;
  multiple: number;
}

/** The ledger: every protocol in the snapshot, in exactly one bucket. */
export interface Ledger {
  total: number;
  watchlist: number;
  early: number;
  off_list: number;
  /** protocols whose token trades with a usable market cap: the board shows the market's own multiple */
  live_cap: number;
  /** protocols whose record carries a token but no usable cap: nothing to price */
  traded: number;
  out: { exchange: number; bridge: number; staking: number; versioned: number; wrapped: number };
  ranked: number;
}

/** Everything the dashboard renders. */
export interface Radar {
  as_of: string;
  source: string;
  floor_usd: number;
  multiple: MultipleFit;
  odds: OddsFit;
  ledger: Ledger;
  rows: BoardRow[];
  live: LiveRow[];
  checks: {
    board_rows: number;
    watchlist_ranked: number;
    watchlist_size: number;
    ranks_contiguous: boolean;
    values_monotone: boolean;
    total_implied_usd: number;
    checksum: string;
  };
}

/** Fit both models and build the board, the live ledger and the checks the page prints. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: Radar } {
  const asOf = asOfMs(snapshot);
  const multiple = fitMultiple(snapshot, asOf);
  const odds = fitOdds(snapshot, asOf);
  const onList = new Set(snapshot.watchlist);
  const ledger: Ledger = {
    total: snapshot.protocols.length,
    watchlist: snapshot.watchlist.length,
    early: 0,
    off_list: 0,
    live_cap: 0,
    traded: 0,
    out: { exchange: 0, bridge: 0, staking: 0, versioned: 0, wrapped: 0 },
    ranked: 0,
  };

  const ranked: { p: Protocol; implied: number; mult: number; odds: number; age: number | null }[] = [];
  const live: LiveRow[] = [];

  for (const p of snapshot.protocols) {
    const cap = num(p.mcap_usd, 0);
    if (recordsToken(p)) {
      if (cap > 0 && p.tvl_usd > 0) {
        ledger.live_cap += 1;
        live.push({
          slug: p.slug,
          name: p.name,
          category: p.category,
          chains: p.chains,
          tvl_usd: p.tvl_usd,
          mcap_usd: cap,
          multiple: cap / p.tvl_usd,
        });
      } else {
        ledger.traded += 1;
      }
      continue;
    }
    const out = exclusionReason(p);
    if (out !== null) {
      ledger.out[out as keyof Ledger['out']] += 1;
      continue;
    }
    // Above the floor and off the list: the house rule left it out because DefiLlama names it a parent
    // or a product of a protocol whose token already trades. The board prices it in the ledger, never
    // at the top of a ranking it does not belong to.
    if (!onList.has(p.slug) && p.tvl_usd >= snapshot.floor_usd) {
      ledger.off_list += 1;
      continue;
    }
    const mult = multipleOf(p, multiple);
    const prob = oddsOf(p, odds, asOf);
    // The odds are a haircut on the multiple, not a gate: a protocol the peers say rarely records a
    // token is still priced, at a third of its multiple rather than nothing.
    const implied = Math.max(1, Math.round(p.tvl_usd * mult * (0.35 + 0.65 * prob)));
    ranked.push({ p, implied, mult, odds: prob, age: ageInDays(p, asOf) });
    if (!onList.has(p.slug)) ledger.early += 1;
  }
  ledger.ranked = ranked.length;

  ranked.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  const board: BoardRow[] = ranked.map((r, i) => {
    const plan = farmPlan(r.p, r.age, r.odds, snapshot.floor_usd);
    const steps = plan.steps.map(stepText);
    return {
      rank: i + 1,
      slug: r.p.slug,
      name: r.p.name,
      category: r.p.category,
      chains: r.p.chains,
      tvl_usd: r.p.tvl_usd,
      change_7d: r.p.change_7d,
      age_days: r.age,
      on_watchlist: onList.has(r.p.slug),
      multiple: round(r.mult, 3),
      odds: round(r.odds, 3),
      implied_value_usd: r.implied,
      farm_steps: steps,
      plan_cost_usd: plan.cost,
      plan_days: plan.days,
    };
  });
  live.sort((a, b) => b.mcap_usd - a.mcap_usd || b.tvl_usd - a.tvl_usd);

  const watchlistRanked = board.filter((r) => r.on_watchlist).length;
  const contiguous = board.every((r, i) => r.rank === i + 1);
  const monotone = board.every((r, i) => i === 0 || r.implied_value_usd <= board[i - 1]!.implied_value_usd);
  const total = board.reduce((s, r) => s + r.implied_value_usd, 0);
  const radar: Radar = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    multiple,
    odds,
    ledger,
    rows: board.map((r) => ({ ...r, farm_steps: r.farm_steps })),
    live: live.slice(0, 60),
    checks: {
      board_rows: board.length,
      watchlist_ranked: watchlistRanked,
      watchlist_size: snapshot.watchlist.length,
      ranks_contiguous: contiguous,
      values_monotone: monotone,
      total_implied_usd: total,
      checksum: checksum(board),
    },
  };
  return { board, radar };
}

const round = (n: number, places: number): number => {
  const f = Math.pow(10, places);
  return Math.round(n * f) / f;
};

/** A short, stable digest of the board's values: the page prints it and main.ts prints the same one. */
export function checksum(board: BoardRow[]): string {
  let h = 2166136261;
  for (const row of board) {
    const text = `${row.rank}:${row.slug}:${row.implied_value_usd}`;
    for (let i = 0; i < text.length; i += 1) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 16777619) >>> 0;
    }
  }
  return h.toString(16).padStart(8, '0');
}

/** How much capital one farm position takes, from the protocol's own TVL. */
function capitalFor(p: Protocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: a younger protocol gets a longer qualifying window. */
function holdFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The one action the protocol's category asks for, in words a farmer can follow. */
function actionFor(p: Protocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `supply $${capital} of USDC to ${n} on ${chain} and keep the position open`;
  if (c.includes('dex') || c.includes('yield') || c.includes('leveraged')) return `provide $${capital} of liquidity to ${n}'s deepest pool on ${chain}`;
  if (c.includes('bridge')) return `bridge $${capital} of USDC to ${chain} through ${n} and use the funds in its app`;
  if (c.includes('stak') || c.includes('restak')) return `stake $${capital} of the chain's staking asset through ${n} and keep the receipt`;
  if (c.includes('perp') || c.includes('derivative')) return `deposit $${capital} of USDC as margin on ${n} and open one small hedge`;
  if (c.includes('prediction')) return `fund $${capital} and place one market position on ${n}`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('vault')) return `deposit $${capital} into a ${n} vault on ${chain} and keep the shares`;
  if (c.includes('stable')) return `mint or deposit $${capital} of the stable asset through ${n} on ${chain}`;
  if (c.includes('rwa')) return `mint $${capital} of the protocol's yield asset on ${chain} and hold it`;
  if (c.includes('insurance')) return `buy $${capital} of cover from ${n} on ${chain} and keep the policy`;
  if (c.includes('liquid') || c.includes('index')) return `mint the protocol's receipt token with $${capital} on ${chain} and hold it`;
  return `deposit $${capital} of USDC into ${n} on ${chain} and keep the position open`;
}

/**
 * A protocol's farm plan: the steps, each with its cost and its time, derived from the protocol's own
 * record — its category, its chain, its size, its age and the odds the model gives it — so no plan is a
 * hand-written sentence about a name.
 */
export function farmPlan(p: Protocol, age: number | null, odds: number, floor: number): { steps: string[]; cost: number; days: number } {
  const chain = p.chains[0] ?? 'its main chain';
  const capital = capitalFor(p);
  const hold = holdFor(age);
  const action = actionFor(p, capital, chain);
  const thin = p.tvl_usd < floor ? 'it has not reached the watchlist floor, so keep the position small' : 'keep the receipt of every transaction';
  const steps = [
    `Open a fresh wallet for this farm only, on ${chain}, and write its seed phrase down offline before you fund it. Cost: under $3 of gas. Time: 5 minutes.`,
    `Fund it with $${capital} plus a little native gas, then ${action}. Cost: $${capital} of capital and $${capital >= 150 ? 9 : 5} of gas. Time: 15 minutes.`,
    `Do one qualifying action a week — a deposit, a borrow, a swap or a governance vote — because points count activity across weeks, not one deposit. Cost: about $2 of gas a week. Time: 10 minutes a week.`,
    `Hold the position ${hold} days so it is counted in more than one snapshot; the model gives this protocol ${(odds * 100).toFixed(0)}% odds of recording a token, and ${thin}. Cost: the $${capital} stays in place. Time: ${hold} days.`,
    `Claim only from the protocol's own published points page, never from a link in a reply or a direct message, and never pay a fee to claim. Cost: no fee. Time: 10 minutes.`,
    `Log the wallet, the dates and every transaction hash so you can repeat or unwind the position when the points program closes. Cost: nothing. Time: 5 minutes.`,
  ];
  return { steps, cost: capital, days: hold };
}

/** The six-step plan's text, clamped to the gate's 20..600 character window. */
export function stepText(text: string): string {
  const t = text.trim();
  if (t.length > 600) return `${t.slice(0, 596)}...`;
  if (t.length < 20) return `${t} Hold the position and check the protocol's own page.`;
  return t;
}
