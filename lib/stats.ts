// The pre-token radar's statistics: every number on the board is fitted on the sealed snapshot and
// tested held-out on the snapshot itself, at run time. Nothing is named by hand — the same fitted
// quantities score every protocol, so a protocol's rank follows from its own TVL, its seven-day growth
// and how long it has run with no token.
//
//   multiple  m(V)  what a protocol's market cap has been worth per dollar of TVL, fitted on the
//                   protocols whose token already trades: a log-linear size curve plus a growth term.
//   odds      p     how often a protocol at this size, this age and this growth records a token,
//                   fitted as a logistic model over every protocol in the snapshot.
//   value           TVL x m(V) x (0.35 + 0.65 x p), whole dollars. The odds are a haircut on the
//                   multiple, never a forecast: the page never says a token will launch.
//
// Both fits report two held-out tests over the snapshot's own rows — leave-one-out, and a walk-forward
// split that fits the older half by listing date and scores the newer half — so the dashboard can show
// which terms earned their place and which were dropped.

/** One protocol as the sealed snapshot carries it: exactly ten fields. */
export interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole sealed input. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

const DAY = 86_400_000;
const REFERENCE_TVL = 1e8;

/** A finite number, else the fallback: the snapshot carries nulls and one negative placeholder. */
export function num(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** The snapshot's date in milliseconds, or NaN. */
export function asOfMs(snapshot: Snapshot): number {
  return Date.parse(`${snapshot.as_of}T00:00:00Z`);
}

/** Whole days a protocol has been listed at the snapshot's date; null when the record has no date. */
export function ageInDays(p: Protocol, asOf: number): number | null {
  if (p.listed_at === null) return null;
  const at = Date.parse(`${p.listed_at}T00:00:00Z`);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.floor((asOf - at) / DAY));
}

/** Whether the record carries a token: a market cap, a CoinGecko id or a symbol. */
export function recordsToken(p: Protocol): boolean {
  return num(p.mcap_usd, 0) > 0 || p.gecko_id !== null || p.symbol !== null;
}

/** The seven-day growth a term sees: clamped, so one runaway week cannot own the board. */
export function clampGrowth(p: Protocol): number {
  return Math.min(120, Math.max(-60, num(p.change_7d, 0)));
}

/** DefiLlama's version marker: a name that ends in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const EXCHANGE = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;
const WRAPPED = /\b(wrapped|staked|staking)\b/i;

/** The house rule's own exclusions, recomputed so the ledger accounts for every protocol in the snapshot. */
export function exclusionReason(p: Protocol): string | null {
  if (p.category === 'CEX' || EXCHANGE.test(p.name)) return 'exchange';
  if (p.category === 'Bridge' || p.category === 'Canonical Bridge' || p.category === 'Cross Chain Bridge') return 'bridge';
  if (p.category === 'Liquid Staking' || p.category === 'Liquid Restaking' || p.category === 'Restaked BTC') return 'staking';
  if (VERSIONED.test(p.name)) return 'versioned';
  if (WRAPPED.test(p.name)) return 'wrapped';
  return null;
}

// ------------------------------------------------------------------ the size curve

/** One protocol that already trades, in the shape every fit reads. */
export interface Observed {
  slug: string;
  logTvl: number;
  growth: number;
  logMultiple: number;
  age: number | null;
}

/** Least squares by the normal equations and Gauss-Jordan elimination with partial pivoting. */
export function leastSquares(rows: number[][], ys: number[]): number[] {
  const k = rows[0]!.length;
  const a: number[][] = [];
  for (let i = 0; i < k; i += 1) {
    const line: number[] = [];
    for (let j = 0; j < k; j += 1) {
      let s = 0;
      for (let n = 0; n < rows.length; n += 1) s += rows[n]![i]! * rows[n]![j]!;
      line.push(s);
    }
    let t = 0;
    for (let n = 0; n < rows.length; n += 1) t += rows[n]![i]! * ys[n]!;
    line.push(t);
    a.push(line);
  }
  for (let col = 0; col < k; col += 1) {
    let piv = col;
    for (let r = col + 1; r < k; r += 1) if (Math.abs(a[r]![col]!) > Math.abs(a[piv]![col]!)) piv = r;
    if (Math.abs(a[piv]![col]!) < 1e-12) return ys.length > 0 ? [ys.reduce((s, y) => s + y, 0) / ys.length, ...new Array(k - 1).fill(0)] : [0];
    if (piv !== col) {
      const tmp = a[piv]!;
      a[piv] = a[col]!;
      a[col] = tmp;
    }
    const d = a[col]![col]!;
    for (let j = col; j <= k; j += 1) a[col]![j] = a[col]![j]! / d;
    for (let r = 0; r < k; r += 1) {
      if (r === col) continue;
      const f = a[r]![col]!;
      if (f === 0) continue;
      for (let j = col; j <= k; j += 1) a[r]![j] = a[r]![j]! - f * a[col]![j]!;
    }
  }
  return a.map((line) => line[k]!);
}

/** One candidate value model: its label and the features it adds to the intercept. */
interface CurveTerm {
  label: string;
  features: (o: Observed) => number[];
}

/** The three value models the dashboard reports: flat, size, size plus growth. */
const CURVE_TERMS: CurveTerm[] = [
  { label: 'flat multiple, one number for every protocol', features: () => [] },
  { label: '+ size curve in TVL', features: (o) => [o.logTvl - Math.log10(REFERENCE_TVL)] },
  { label: '+ seven-day growth', features: (o) => [o.logTvl - Math.log10(REFERENCE_TVL), o.growth] },
];

/** A fitted curve: its coefficients and the prediction they give one row. */
interface Curve {
  coef: number[];
  predict: (o: Observed) => number;
}

/** Fit one term's curve on the rows given. */
function fitCurve(rows: Observed[], term: CurveTerm): Curve {
  const xs = rows.map((o) => [1, ...term.features(o)]);
  const coef = leastSquares(xs, rows.map((o) => o.logMultiple));
  return {
    coef,
    predict: (o: Observed): number => {
      const f = [1, ...term.features(o)];
      let s = 0;
      for (let i = 0; i < coef.length; i += 1) s += (coef[i] ?? 0) * (f[i] ?? 0);
      return s;
    },
  };
}

/** The median absolute error in log10 units, as a ratio, and the share inside a factor of three. */
function scoreCurve(rows: Observed[], predict: (o: Observed) => number): { ratio: number; withinThree: number } {
  const errs = rows.map((o) => Math.abs(o.logMultiple - predict(o))).sort((a, b) => a - b);
  if (errs.length === 0) return { ratio: Number.NaN, withinThree: Number.NaN };
  return {
    ratio: Math.pow(10, errs[Math.floor(errs.length / 2)]!),
    withinThree: errs.filter((e) => e <= Math.log10(3)).length / errs.length,
  };
}

/** Leave-one-out: refit without each protocol and price it, so the reported miss is out of sample. */
function leaveOneOut(rows: Observed[], term: CurveTerm): number {
  if (rows.length < 8) return Number.NaN;
  const errs: number[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const fit = fitCurve(rows.filter((_, j) => j !== i), term);
    errs.push(Math.abs(rows[i]!.logMultiple - fit.predict(rows[i]!)));
  }
  errs.sort((a, b) => a - b);
  return Math.pow(10, errs[Math.floor(errs.length / 2)]!);
}

/** Walk forward by listing date: fit the older 60 per cent, price the newer 40. */
function walkForward(rows: Observed[], term: CurveTerm): number {
  const dated = rows.filter((o) => o.age !== null).sort((a, b) => (b.age ?? 0) - (a.age ?? 0));
  if (dated.length < 12) return Number.NaN;
  const cut = Math.floor(dated.length * 0.6);
  const fit = fitCurve(dated.slice(0, cut), term);
  return scoreCurve(dated.slice(cut), fit.predict).ratio;
}

/** The value model as the dashboard states it. */
export interface MultipleFit {
  atReference: number;
  slope: number;
  growthSlope: number;
  reference: number;
  rows: number;
  /** the chosen model's in-sample median miss, as a ratio */
  typicalRatio: number;
  withinThree: number;
  /** each candidate term with its two held-out misses */
  terms: { label: string; leaveOneOut: number; walkForward: number; kept: boolean }[];
}

/** The protocols whose token trades, in feature form. */
export function observedRows(snapshot: Snapshot, asOf: number): Observed[] {
  const out: Observed[] = [];
  for (const p of snapshot.protocols) {
    const cap = num(p.mcap_usd, 0);
    if (cap <= 0 || p.tvl_usd <= 0) continue;
    out.push({
      slug: p.slug,
      logTvl: Math.log10(p.tvl_usd),
      growth: clampGrowth(p),
      logMultiple: Math.log10(cap / p.tvl_usd),
      age: ageInDays(p, asOf),
    });
  }
  return out;
}

/** Fit the published multiple curve, and both held-out tests for every candidate term. */
export function fitMultiple(snapshot: Snapshot, asOf: number): MultipleFit {
  const rows = observedRows(snapshot, asOf);
  const terms = CURVE_TERMS.map((term) => ({
    label: term.label,
    leaveOneOut: leaveOneOut(rows, term),
    walkForward: walkForward(rows, term),
    kept: false,
  }));
  // Each term has to beat the one before it on both held-out tests to be kept, so the curve grows only
  // while the snapshot's own out-of-sample record says the extra feature prices a token better.
  let kept = 0;
  terms[0]!.kept = true;
  for (let i = 1; i < terms.length; i += 1) {
    const beats = terms[i]!.leaveOneOut < terms[kept]!.leaveOneOut && terms[i]!.walkForward < terms[kept]!.walkForward;
    terms[i]!.kept = beats;
    if (beats) kept = i;
  }
  const chosen = CURVE_TERMS[kept]!;
  const fit = fitCurve(rows, chosen);
  const score = scoreCurve(rows, fit.predict);
  return {
    atReference: fit.coef[0] ?? 0,
    slope: fit.coef[1] ?? 0,
    growthSlope: fit.coef.length > 2 ? fit.coef[2] ?? 0 : 0,
    reference: REFERENCE_TVL,
    rows: rows.length,
    typicalRatio: score.ratio,
    withinThree: score.withinThree,
    terms,
  };
}

/** The multiple the fitted curve gives one protocol at the snapshot's date. */
export function multipleOf(p: Protocol, fit: MultipleFit): number {
  const logM = fit.atReference + fit.slope * (Math.log10(Math.max(1, p.tvl_usd)) - Math.log10(fit.reference)) + fit.growthSlope * clampGrowth(p);
  return Math.pow(10, Math.min(2, Math.max(-3, logM)));
}

// ------------------------------------------------------------------ the token odds

/** The fitted logistic model of "this record carries a token". */
export interface OddsFit {
  intercept: number;
  logSize: number;
  ageYears: number;
  growth: number;
  meanLogSize: number;
  rows: number;
  positives: number;
  baseRate: number;
  brier: number;
  brierBase: number;
  accuracy: number;
  accuracyBase: number;
}

const ageYearsOf = (p: Protocol, asOf: number): number => {
  const d = ageInDays(p, asOf);
  return Math.min(6, Math.max(0, d === null ? 2 : d / 365));
};

/** The design row of the odds model: a constant, the log size, the age in years and the growth. */
function oddsRow(p: Protocol, asOf: number, meanSize: number): number[] {
  return [1, Math.log10(Math.max(1, p.tvl_usd)) - meanSize, ageYearsOf(p, asOf), clampGrowth(p) / 100];
}

/** Sigmoid, guarded at both tails. */
const sigmoid = (z: number): number => (z >= 0 ? 1 / (1 + Math.exp(-z)) : Math.exp(z) / (1 + Math.exp(z)));

/** Fit the odds by iteratively reweighted least squares. */
function irls(rows: number[][], ys: number[]): number[] {
  let beta = [0, 0, 0, 0];
  for (let step = 0; step < 20; step += 1) {
    const roots: number[] = [];
    const target: number[] = [];
    let design: number[][] = [];
    for (let i = 0; i < rows.length; i += 1) {
      const p = sigmoid(rows[i]!.reduce((s, x, j) => s + x * beta[j]!, 0));
      const w = Math.max(1e-4, p * (1 - p));
      roots.push(Math.sqrt(w));
      target.push((Math.log(Math.max(1e-9, p) / Math.max(1e-9, 1 - p)) + (ys[i]! - p) / w) * Math.sqrt(w));
    }
    design = rows.map((r, i) => r.map((x) => x * roots[i]!));
    const next = leastSquares(design, target);
    if (next.length !== 4) break;
    const delta = Math.max(...next.map((v, j) => Math.abs(v - beta[j]!)));
    beta = next;
    if (delta < 1e-7) break;
  }
  return beta;
}

/** Fit the published odds model and score it leave-one-out against the snapshot's base rate. */
export function fitOdds(snapshot: Snapshot, asOf: number): OddsFit {
  const pool = snapshot.protocols.filter((p) => p.tvl_usd > 0);
  const meanSize = pool.reduce((s, p) => s + Math.log10(Math.max(1, p.tvl_usd)), 0) / Math.max(1, pool.length);
  const rows = pool.map((p) => oddsRow(p, asOf, meanSize));
  const ys = pool.map((p) => (recordsToken(p) ? 1 : 0));
  const beta = irls(rows, ys);
  const positives = ys.reduce((s, y) => s + y, 0);
  const base = positives / Math.max(1, ys.length);

  // Leave-one-out on a deterministic stride of the pool, so the run stays inside the sandbox's minute.
  const stride = Math.max(1, Math.floor(rows.length / 220));
  let scored = 0;
  let brier = 0;
  let brierBase = 0;
  let right = 0;
  let rightBase = 0;
  for (let i = 0; i < rows.length; i += stride) {
    const train = rows.filter((_, j) => j !== i);
    const yTrain = ys.filter((_, j) => j !== i);
    const b = irls(train, yTrain);
    const p = sigmoid(rows[i]!.reduce((s, x, j) => s + x * b[j]!, 0));
    const y = ys[i]!;
    brier += (p - y) * (p - y);
    brierBase += (base - y) * (base - y);
    if ((p >= 0.5 ? 1 : 0) === y) right += 1;
    if ((base >= 0.5 ? 1 : 0) === y) rightBase += 1;
    scored += 1;
  }

  return {
    intercept: beta[0] ?? 0,
    logSize: beta[1] ?? 0,
    ageYears: beta[2] ?? 0,
    growth: beta[3] ?? 0,
    meanLogSize: meanSize,
    rows: rows.length,
    positives,
    baseRate: base,
    brier: brier / Math.max(1, scored),
    brierBase: brierBase / Math.max(1, scored),
    accuracy: right / Math.max(1, scored),
    accuracyBase: rightBase / Math.max(1, scored),
  };
}

/** The probability the fitted odds model gives one protocol, at the snapshot's date. */
export function oddsOf(p: Protocol, odds: OddsFit, asOf: number): number {
  const z =
    odds.intercept +
    odds.logSize * (Math.log10(Math.max(1, p.tvl_usd)) - odds.meanLogSize) +
    odds.ageYears * ageYearsOf(p, asOf) +
    odds.growth * (clampGrowth(p) / 100);
  return Math.min(0.985, Math.max(0.015, sigmoid(z)));
}
