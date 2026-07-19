/**
 * scroll-jank-profiler — public library API.
 *
 * ```js
 * import { profile, loadBudget, evaluateBudget, reporters } from './src/index.js';
 *
 * const analysis = await profile({ url: 'https://example.com', runs: 3 });
 * const budget = evaluateBudget(analysis, await loadBudget('./scroll-budget.json'));
 * console.log(reporters.pretty(analysis, budget));
 * process.exitCode = budget.passed ? 0 : 1;
 * ```
 *
 * `profile` needs a browser; `analyze`, `evaluateBudget` and the reporters are
 * pure and can be used on previously recorded traces without one.
 */

export { profile, NETWORK_PRESETS } from './profile.js';
export { analyze, medianRun } from './analyze/index.js';
export {
  analyzeAnimations,
  analyzeFrames,
  analyzeForcedReflows,
  analyzeLayers,
  analyzeLongTasks,
  analyzeStyleRecalcs,
  analyzeThreads,
  classifyProperty,
  extractFrames,
  suggestAlternative,
} from './analyze/index.js';
export { DEFAULT_BUDGET, describeChecks, evaluateBudget, loadBudget } from './budget.js';
export { reporters, REPORTER_EXTENSIONS } from './reporters/index.js';
export { findChrome, launchBrowser } from './launch.js';
export { EASINGS, maxScrollDistance, performScroll } from './scroll.js';
export { recordTrace, TRACE_CATEGORIES } from './trace.js';
export { collectPageData } from './collect.js';
export { LINKS } from './links.js';
