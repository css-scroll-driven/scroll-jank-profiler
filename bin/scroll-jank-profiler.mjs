#!/usr/bin/env node
/**
 * scroll-jank-profiler CLI.
 *
 * Profiles one or more URLs and exits non-zero when any of them violates the
 * scroll budget, which is what makes it usable as a CI gate.
 */
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, extname, join } from 'node:path';
import { parseArgs } from 'node:util';
import { evaluateBudget, loadBudget } from '../src/budget.js';
import { profile } from '../src/profile.js';
import { REPORTER_EXTENSIONS, reporters } from '../src/reporters/index.js';

const VERSION = '0.1.0';

const OPTIONS = {
  url: { type: 'string', multiple: true, short: 'u' },
  budget: { type: 'string', short: 'b' },
  reporter: { type: 'string', short: 'r', default: 'pretty' },
  out: { type: 'string', short: 'o' },
  viewport: { type: 'string', default: '1280x800' },
  'device-scale': { type: 'string', default: '1' },
  'cpu-throttle': { type: 'string', default: '1' },
  network: { type: 'string', default: 'none' },
  runs: { type: 'string', default: '1' },
  'scroll-distance': { type: 'string', default: '0' },
  'scroll-duration': { type: 'string', default: '4000' },
  'scroll-easing': { type: 'string', default: 'easeInOut' },
  'scroll-direction': { type: 'string', default: 'down' },
  'scroll-step': { type: 'string', default: '100' },
  headful: { type: 'boolean', default: false },
  'chrome-path': { type: 'string' },
  'wait-for': { type: 'string' },
  timeout: { type: 'string', default: '30000' },
  verbose: { type: 'boolean', short: 'v', default: false },
  version: { type: 'boolean', default: false },
  help: { type: 'boolean', short: 'h', default: false },
};

const HELP = `
  scroll-jank-profiler ${VERSION}
  Profile scroll-animation performance in headless Chrome and fail CI on regressions.

  USAGE
    node bin/scroll-jank-profiler.mjs --url <url> [options]

  REQUIRED
    -u, --url <url>              Page to profile. Repeat the flag to profile several pages.

  BUDGET & OUTPUT
    -b, --budget <file>          Budget JSON file. Omit to use built-in defaults.
    -r, --reporter <name>        pretty | json | markdown | html          (default: pretty)
    -o, --out <path>             Write the report to a file instead of stdout.
                                 With several URLs, treat <path> as a directory.

  BROWSER & ENVIRONMENT
        --chrome-path <path>     Chrome/Chromium binary. Falls back to $CHROME_PATH,
                                 then to the usual install locations.
        --headful                Run with a visible window instead of headless.
        --viewport <WxH>         Viewport size.                          (default: 1280x800)
        --device-scale <n>       Device pixel ratio.                     (default: 1)
        --cpu-throttle <n>       CPU slowdown multiplier, e.g. 4.        (default: 1)
        --network <preset>       none | 4g | fast-3g | slow-3g.          (default: none)

  SCROLL
        --scroll-distance <px>   Pixels to scroll. 0 means the whole page. (default: 0)
        --scroll-duration <ms>   How long the scroll should take.        (default: 4000)
        --scroll-easing <name>   linear | easeIn | easeOut | easeInOut   (default: easeInOut)
        --scroll-direction <d>   down | down-up                          (default: down)
        --scroll-step <px>       Max pixels per wheel event.             (default: 100)

  RUN CONTROL
        --runs <n>               Profile n times and report the median.  (default: 1)
        --wait-for <selector>    Wait for this selector before scrolling.
        --timeout <ms>           Navigation and selector timeout.        (default: 30000)
    -v, --verbose                Log progress to stderr.
        --version                Print the version and exit.
    -h, --help                   Show this help.

  EXIT CODES
    0  every URL met its budget
    1  at least one budget check was exceeded
    2  the profiler could not run (bad flags, no Chrome, navigation failure)

  EXAMPLES
    node bin/scroll-jank-profiler.mjs --url http://localhost:8000/janky.html
    node bin/scroll-jank-profiler.mjs --url https://example.com --runs 3 --cpu-throttle 4
    node bin/scroll-jank-profiler.mjs --url https://example.com \\
      --budget scroll-budget.json --reporter markdown --out report.md
`;

main().catch((error) => {
  process.stderr.write(`\nscroll-jank-profiler: ${error.message}\n`);
  if (process.env.DEBUG) process.stderr.write(`${error.stack}\n`);
  process.exit(2);
});

/** Parse flags, run every URL, write reports and set the exit code. */
async function main() {
  let parsed;
  try {
    parsed = parseArgs({ options: OPTIONS, allowPositionals: false });
  } catch (error) {
    process.stderr.write(`${error.message}\n\nRun with --help for usage.\n`);
    process.exit(2);
  }
  const flags = parsed.values;

  if (flags.help) return void process.stdout.write(`${HELP}\n`);
  if (flags.version) return void process.stdout.write(`${VERSION}\n`);

  const urls = flags.url ?? [];
  if (urls.length === 0) {
    process.stderr.write('Missing --url. Run with --help for usage.\n');
    process.exit(2);
  }

  const reporter = reporters[flags.reporter];
  if (!reporter) {
    process.stderr.write(
      `Unknown reporter "${flags.reporter}". Choose one of: ${Object.keys(reporters).join(', ')}\n`
    );
    process.exit(2);
  }

  const log = flags.verbose ? (msg) => process.stderr.write(`  · ${msg}\n`) : () => {};
  const budgetThresholds = await loadBudget(flags.budget);
  const [width, height] = parseViewport(flags.viewport);

  let anyFailed = false;

  for (const url of urls) {
    const analysis = await profile({
      url,
      chromePath: flags['chrome-path'],
      headful: flags.headful,
      viewport: { width, height },
      deviceScaleFactor: num(flags['device-scale'], 'device-scale'),
      cpuThrottle: num(flags['cpu-throttle'], 'cpu-throttle'),
      network: flags.network,
      runs: num(flags.runs, 'runs'),
      scrollDistance: num(flags['scroll-distance'], 'scroll-distance'),
      scrollDuration: num(flags['scroll-duration'], 'scroll-duration'),
      scrollEasing: flags['scroll-easing'],
      scrollDirection: flags['scroll-direction'],
      scrollStep: num(flags['scroll-step'], 'scroll-step'),
      waitFor: flags['wait-for'],
      timeout: num(flags.timeout, 'timeout'),
      log,
    });

    const budget = evaluateBudget(analysis, budgetThresholds);
    if (!budget.passed) anyFailed = true;

    const output = reporter(analysis, budget);
    if (flags.out) await writeReport(output, flags.out, flags.reporter, url, urls.length > 1);
    else process.stdout.write(`${output}\n`);
  }

  process.exit(anyFailed ? 1 : 0);
}

/**
 * Write a report to disk, creating parent directories as needed.
 *
 * @param {string} output   Rendered report.
 * @param {string} out      `--out` value.
 * @param {string} reporter Reporter name, used to pick an extension.
 * @param {string} url      URL the report is for; used to name per-URL files.
 * @param {boolean} multi   Whether several URLs are being profiled.
 * @returns {Promise<void>}
 */
async function writeReport(output, out, reporter, url, multi) {
  const path = multi || extname(out) === '' ? join(out, `${slug(url)}${REPORTER_EXTENSIONS[reporter]}`) : out;
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, output, 'utf8');
  process.stderr.write(`  wrote ${path}\n`);
}

/**
 * Turn a URL into a filesystem-safe file name stem.
 *
 * @param {string} url
 * @returns {string}
 */
function slug(url) {
  return url.replace(/^https?:\/\//, '').replace(/[^a-z0-9._-]+/gi, '-').replace(/^-|-$/g, '') || 'report';
}

/**
 * Parse a `WIDTHxHEIGHT` viewport string.
 *
 * @param {string} value
 * @returns {[number, number]}
 * @throws {Error} When the value is not in `WxH` form.
 */
function parseViewport(value) {
  const match = /^(\d+)x(\d+)$/.exec(String(value).trim());
  if (!match) throw new Error(`--viewport must look like 1280x800, got: ${value}`);
  return [Number(match[1]), Number(match[2])];
}

/**
 * Parse a numeric flag with a helpful error message.
 *
 * @param {string} value
 * @param {string} flag Flag name, for the error message.
 * @returns {number}
 * @throws {Error} When the value is not a finite number.
 */
function num(value, flag) {
  const parsedValue = Number(value);
  if (!Number.isFinite(parsedValue)) throw new Error(`--${flag} must be a number, got: ${value}`);
  return parsedValue;
}
