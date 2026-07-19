import { html } from './html.js';
import { json } from './json.js';
import { markdown } from './markdown.js';
import { pretty } from './pretty.js';

/**
 * All available reporters, keyed by their `--reporter` name.
 *
 * Every reporter has the same signature:
 * `(analysis, budgetReport, options?) => string`.
 *
 * @type {Readonly<Record<'pretty'|'json'|'markdown'|'html', (analysis: object, budget: object, options?: object) => string>>}
 */
export const reporters = Object.freeze({ pretty, json, markdown, html });

/** File extension each reporter's output should be written with. */
export const REPORTER_EXTENSIONS = Object.freeze({
  pretty: '.txt',
  json: '.json',
  markdown: '.md',
  html: '.html',
});

export { html, json, markdown, pretty };
