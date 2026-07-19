import { accessSync, constants } from 'node:fs';
import { platform } from 'node:process';
import puppeteer from 'puppeteer-core';

/**
 * Well-known Chrome / Chromium executable locations, per platform.
 * Checked in order; the first readable+executable entry wins.
 */
const CANDIDATES = {
  linux: [
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/opt/google/chrome/chrome',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/snap/bin/chromium',
    '/snap/bin/google-chrome',
    '/usr/bin/microsoft-edge',
  ],
  darwin: [
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  ],
  win32: [
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Google\\Chrome SxS\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ],
};

/**
 * Chrome flags that make traces comparable between runs by removing
 * background work, first-run UI and throttling heuristics.
 */
const BASE_ARGS = [
  '--no-first-run',
  '--no-default-browser-check',
  '--disable-background-networking',
  '--disable-background-timer-throttling',
  '--disable-backgrounding-occluded-windows',
  '--disable-renderer-backgrounding',
  '--disable-extensions',
  '--disable-component-update',
  '--disable-sync',
  '--metrics-recording-only',
  '--mute-audio',
  '--hide-scrollbars=false',
  '--enable-gpu-rasterization',
];

/**
 * Locate a Chrome/Chromium binary to drive.
 *
 * Resolution order: explicit argument, then `CHROME_PATH`, then the platform's
 * well-known install locations.
 *
 * @param {string} [explicitPath] Path supplied via `--chrome-path`.
 * @returns {string} Absolute path to a Chrome-family executable.
 * @throws {Error} When no usable browser can be found.
 */
export function findChrome(explicitPath) {
  const preferred = explicitPath || process.env.CHROME_PATH;
  if (preferred) {
    if (isExecutable(preferred)) return preferred;
    throw new Error(`Chrome path is not an executable file: ${preferred}`);
  }

  for (const candidate of CANDIDATES[platform] ?? CANDIDATES.linux) {
    if (isExecutable(candidate)) return candidate;
  }

  throw new Error(
    'Could not find Chrome or Chromium.\n' +
      'scroll-jank-profiler uses puppeteer-core and does not download a browser.\n' +
      'Install Google Chrome, or point at an existing binary:\n' +
      '  --chrome-path /path/to/chrome      (or)      CHROME_PATH=/path/to/chrome'
  );
}

/**
 * @param {string} p
 * @returns {boolean} True when `p` exists and is executable by this process.
 */
function isExecutable(p) {
  try {
    accessSync(p, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

/**
 * @typedef {object} LaunchOptions
 * @property {string}  [chromePath]  Explicit Chrome binary path.
 * @property {boolean} [headful]     Show a real window instead of running headless.
 * @property {number}  [timeout]     Launch timeout in milliseconds.
 * @property {string[]} [args]       Extra Chrome flags.
 */

/**
 * Launch a Chrome instance suitable for tracing.
 *
 * @param {LaunchOptions} [options]
 * @returns {Promise<import('puppeteer-core').Browser>} A connected browser.
 */
export async function launchBrowser(options = {}) {
  const executablePath = findChrome(options.chromePath);
  return puppeteer.launch({
    executablePath,
    headless: !options.headful,
    timeout: options.timeout ?? 30_000,
    args: [...BASE_ARGS, ...(options.args ?? [])],
    defaultViewport: null,
  });
}
