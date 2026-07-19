/**
 * Minimal hand-rolled ANSI styling.
 *
 * The project has exactly one dependency (`puppeteer-core`), so colour support
 * is implemented here rather than pulled from a package. Colour is disabled
 * automatically when the output is not a TTY, when `NO_COLOR` is set, or when
 * `FORCE_COLOR=0`.
 */

const CODES = {
  reset: 0,
  bold: 1,
  dim: 2,
  red: 31,
  green: 32,
  yellow: 33,
  blue: 34,
  magenta: 35,
  cyan: 36,
  grey: 90,
};

/**
 * Decide whether ANSI escapes should be emitted.
 *
 * @param {{isTTY?: boolean}} [stream=process.stdout]
 * @returns {boolean}
 */
export function colorEnabled(stream = process.stdout) {
  if (process.env.NO_COLOR !== undefined) return false;
  if (process.env.FORCE_COLOR === '0') return false;
  if (process.env.FORCE_COLOR !== undefined) return true;
  return Boolean(stream?.isTTY);
}

/**
 * Build a styling helper.
 *
 * @param {boolean} [enabled] Force colour on or off; defaults to auto-detection.
 * @returns {Record<keyof typeof CODES, (text: string) => string>} Style functions.
 */
export function createStyles(enabled = colorEnabled()) {
  const styles = {};
  for (const [name, code] of Object.entries(CODES)) {
    styles[name] = enabled ? (text) => `\u001B[${code}m${text}\u001B[0m` : (text) => String(text);
  }
  return styles;
}

/**
 * Pad a string to a display width, ignoring ANSI escapes already present.
 *
 * @param {string} text
 * @param {number} width
 * @param {'left'|'right'} [align='left']
 * @returns {string}
 */
export function pad(text, width, align = 'left') {
  const visible = String(text).replace(/\u001B\[\d+m/g, '');
  const fill = ' '.repeat(Math.max(0, width - visible.length));
  return align === 'right' ? fill + text : text + fill;
}
