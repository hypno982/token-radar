// Pre-token Radar — the entrypoint (Node 22, standard library only, erasable TypeScript).
//
// It reads the sealed snapshot, fits the two models in lib/stats.ts on the snapshot's own rows, ranks
// every protocol whose record carries no token in lib/board.ts, writes /output/board.json and the
// dashboard's data beside the page, copies this repository's dashboard/ and screenshots/ into /output,
// and writes /output/dossier.json with the vendored make.fun library last. Two runs write the same
// bytes: no clock, no randomness, no network.
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildRadar } from './lib/board.ts';
import { asOfMs, type Snapshot } from './lib/stats.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const TEXT_MAX_BYTES = 65_536;
const SCREENSHOTS = { max: 4, max_bytes: 524_288 };
const DASHBOARD = { max_files: 400, max_bytes: 4_194_304 };
const PLAIN = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

const root = fileURLToPath(new URL('.', import.meta.url));

/** The value of `--name value` or `--name=value`, else the fallback. */
function flag(name: string, fallback: string): string {
  const argv = process.argv;
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]!;
    if (a === `--${name}` && i + 1 < argv.length) return argv[i + 1]!;
    if (a.startsWith(`--${name}=`)) return a.slice(name.length + 3);
  }
  return fallback;
}

const input = flag('input', '/input');
const snapshotPath = input.endsWith('.json') ? input : join(input, 'snapshot.json');
if (!existsSync(snapshotPath)) {
  process.stderr.write(`radar: no snapshot at ${snapshotPath} — pass --input <snapshot.json|dir> or mount the sealed /input\n`);
  process.exit(2);
}
const output = flag('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = JSON.parse(readFileSync(snapshotPath, 'utf8')) as Snapshot;
if (!Array.isArray(snapshot.protocols) || !Array.isArray(snapshot.watchlist)) {
  process.stderr.write('radar: the snapshot is not the shape this entry scores\n');
  process.exit(2);
}
const { board, radar } = buildRadar(snapshot);
if (board.length < 100) {
  process.stderr.write(`radar: the board holds ${board.length} rows and the gate asks for at least 100\n`);
  process.exit(1);
}
const onList = new Set(snapshot.watchlist);
const missing = [...onList].filter((slug) => !board.some((r) => r.slug === slug));

mkdirSync(output, { recursive: true });
writeFileSync(join(output, 'board.json'), `${JSON.stringify({ as_of: snapshot.as_of, rows: board })}\n`);
writeFileSync(join(output, 'data.js'), dataScript(radar));

/** Copy the plain files of one directory into `to`, skipping dot-names and subdirectories. */
function copyAll(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const names: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.') || name.startsWith('-')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    names.push(name);
  }
  return names;
}

copyAll(join(root, 'dashboard'), join(output, 'dashboard'));
const shots = copyAll(join(root, 'screenshots'), join(output, 'screenshots'));
for (const name of shots) {
  if (!PLAIN.test(name)) {
    process.stderr.write(`radar: screenshots/${name} is not a plain name\n`);
    process.exit(1);
  }
}
if (shots.length < 3) {
  process.stderr.write(`radar: ${shots.length} screenshot(s) — hand in three: the board, a detail view and a filtered view\n`);
  process.exit(1);
}

// The dossier is written after everything it reads, so its bytes and the scorer's rebuild agree.
writeFileSync(
  join(output, 'dossier.json'),
  buildDossier(output, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOTS, dashboard: DASHBOARD }),
);

const pct = (x: number): string => `${(x * 100).toFixed(1)}%`;
// The warning goes to stderr, never into the run's own output bytes: Node names a package.json the
// repository does not carry, and two runs must write the same bytes whatever the harness prints.
void 0;
process.stdout.write(
  `radar: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ` +
    `${board.length} ranked (${missing.length} watchlist slug(s) missing)\n` +
    `radar: multiple at $100M x${Math.pow(10, radar.multiple.atReference).toFixed(3)}, slope ${radar.multiple.slope.toFixed(3)}, ` +
    `miss x${radar.multiple.typicalRatio.toFixed(2)}; odds Brier ${radar.odds.brier.toFixed(3)} vs base ${radar.odds.brierBase.toFixed(3)} ` +
    `(${pct(radar.odds.accuracy)} right vs ${pct(radar.odds.accuracyBase)})\n` +
    `radar: checksum ${radar.checks.checksum} over $${radar.checks.total_implied_usd.toLocaleString('en-US')} implied; ` +
    `as of ${new Date(asOfMs(snapshot)).toISOString().slice(0, 10)}\n` +
    `radar: lanes: ${radar.ledger.watchlist} watchlist, ${radar.ledger.early} early, ${radar.ledger.off_list} off-list, ` +
    `${radar.ledger.traded} token no cap, ${Object.values(radar.ledger.out).reduce((s, n) => s + n, 0)} out by the house rule; ` +
    `${radar.live.length} traded protocols kept apart\n` +
    `radar: wrote board.json, data.js, dashboard (${readdirSync(join(root, 'dashboard')).length} files), ` +
    `screenshots (${shots.length}) and dossier.json to ${output}\n`,
);

/** The dashboard's one data file: window.RADAR, so the page needs no fetch and no network. */
function dataScript(doc: unknown): string {
  return `// Written by main.ts. Every byte the page shows is here; the page fetches nothing.\nwindow.RADAR = ${JSON.stringify(doc)};\n`;
}

void basename;
