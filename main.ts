// Token Radar, radar-5 entry for make.fun's token-radar-01 (Node 22, standard library only).
//
// The program reads the sealed snapshot from /input/snapshot.json (or --input <file|dir>), scores
// every pre-token protocol with the calibrated model in lib/model.ts, writes the ranked board to
// /output/board.json, and copies this repository's dashboard/ and screenshots/ to /output. Last, it
// writes /output/dossier.json, the summary the judge reads, with the vendored make.fun library.
//
// The dashboard is a static page, no framework and no network: dashboard/index.html, dashboard/app.css
// and dashboard/app.js read /output/data.js, which this program writes from the same board. The board
// covers the whole watchlist plus every other rankable pre-token protocol, states the model and its
// calibration — trimmed per-category comps curves with a category-total correction, a 5-fold blind
// test and a walk-forward test — and gives every protocol a farm plan with costs and times, netted
// to the dollar after unwind.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input ../input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { boardIssue, buildRadar, dataScript, parseSnapshot } from './lib/model.ts';
import { buildDossier } from './vendor/makefun-board.ts';

const here = fileURLToPath(new URL('.', import.meta.url));

/** The scorer's own caps (reference/gate.json): the text cap shapes the bytes, the rest refuse. */
const TEXT_MAX_BYTES = 65_536;
const SCREENSHOT_CAPS = { max: 4, max_bytes: 524_288 };
const IMAGE_NAME = /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}$/;

/** --name <value> out of the arguments, or the fallback. */
function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  const withEquals = process.argv.find((a) => a.startsWith(`--${name}=`));
  return withEquals === undefined ? fallback : withEquals.slice(name.length + 3);
}

const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}: pass --input <snapshot.json|directory> or mount the sealed /input\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = parseSnapshot(readFileSync(inputFile, 'utf8'));
const { board, radar, calibration, validation, walk_forward } = buildRadar(snapshot);
const issue = boardIssue(board, snapshot);
if (issue !== null) {
  process.stderr.write(`token radar: the model wrote a board the gate refuses: ${issue}\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows: board })}\n`);
writeFileSync(join(out, 'data.js'), dataScript(radar));

/** Copy one directory's regular files into `to`, skipping names that start with a dot. */
function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

const dashFiles = copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));
if (shots.length < 3) {
  process.stderr.write(`token radar: screenshots/ holds ${shots.length} image${shots.length === 1 ? '' : 's'}: hand in 3, the board, a detail view and a filtered view\n`);
  process.exit(1);
}
for (const name of shots) {
  if (!IMAGE_NAME.test(name)) {
    process.stderr.write(`token radar: screenshots/${name}: a name is letters, digits and . _ -, 1 to 128 characters\n`);
    process.exit(1);
  }
}

// The dossier is written last: the scorer rebuilds it from this /output and compares bytes.
writeFileSync(join(out, 'dossier.json'), buildDossier(out, { text_max_bytes: TEXT_MAX_BYTES, screenshots: SCREENSHOT_CAPS, dashboard: { max_files: 400, max_bytes: 4_194_304 } }));

process.stdout.write(
  `token radar radar-5: ${snapshot.protocols.length} protocols, ${snapshot.watchlist.length} on the watchlist, ${board.length} rows scored (${radar.early_size} early, ${radar.live_size} live set aside)\n` +
    `token radar: calibration from ${calibration.global_samples} traded protocols, global median FDV/TVL ${calibration.global_median}, comps curve ln(FDV/TVL) = ${calibration.curve.intercept.toFixed(4)} ${calibration.curve.slope >= 0 ? '+' : '-'} ${Math.abs(calibration.curve.slope).toFixed(4)} ln(TVL), correlation ${calibration.curve.correlation.toFixed(3)}, trimmed (global kept ${calibration.curve.kept}/${calibration.curve.samples}), ${calibration.entries.length} categories, ${calibration.category_curves.length} per-category curves (min ${radar.model.category_curve_min_n} traded each), category-total correction gamma ${calibration.gamma.toFixed(4)}${calibration.gamma_applies ? '' : ' (not fitted)'}\n` +
    `token radar: blind test on ${validation.holdout_size} held-out traded protocols (5-fold, trained on ${validation.train_size} each fold): median abs log error ${validation.median_abs_log_error} (baseline ${validation.baseline_median_abs_log_error}), median abs pct error ${validation.median_abs_pct_error}, within 2x ${validation.within_2x} (baseline ${validation.baseline_within_2x}), within 3x ${validation.within_3x}, median log ratio ${validation.median_log_ratio}\n` +
    `token radar: walk-forward on ${walk_forward.dated_protocols} dated traded protocols, ${walk_forward.windows.length} windows, ${walk_forward.test_rows} test rows: radar-5 model pooled median abs log error ${walk_forward.pooled_model_median_abs_log_error} (per-category curve ${walk_forward.pooled_per_category_median_abs_log_error}, global curve ${walk_forward.pooled_global_median_abs_log_error}), within 2x ${walk_forward.pooled_model_within_2x} (per-category ${walk_forward.pooled_per_category_within_2x}, global ${walk_forward.pooled_global_within_2x})\n` +
    `token radar: rank ranges over ${radar.refits} bootstrap refits, median band width ${medianBandWidth(board)} ranks\n` +
    `token radar: wrote ${join(out, 'board.json')}, ${join(out, 'data.js')}, ${join(out, 'dashboard')} (${dashFiles.length} files), ${join(out, 'screenshots')} (${shots.length} images) and ${join(out, 'dossier.json')}\n`,
);

/** The median width of the rows' rank bands, for the run's own summary line. */
function medianBandWidth(board: { rank_lo: number; rank_hi: number }[]): number {
  const widths = board.map((r) => r.rank_hi - r.rank_lo).sort((a, b) => a - b);
  return widths[Math.floor(widths.length / 2)] ?? 0;
}
