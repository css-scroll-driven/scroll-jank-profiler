/**
 * Render the machine-readable report.
 *
 * Per-frame detail is dropped by default because a 4-second scroll produces
 * hundreds of entries; pass `{ frames: true }` to keep them.
 *
 * @param {import('../analyze/index.js').Analysis} analysis
 * @param {import('../budget.js').BudgetReport} budget
 * @param {{frames?: boolean, indent?: number}} [options]
 * @returns {string} Pretty-printed JSON.
 */
export function json(analysis, budget, options = {}) {
  const { frames, ...rest } = analysis;
  const payload = {
    tool: 'scroll-jank-profiler',
    version: '0.1.0',
    passed: budget.passed,
    meta: analysis.meta,
    frames: options.frames ? frames : { ...frames, frames: undefined },
    ...rest,
    budget,
  };
  return JSON.stringify(payload, replacer, options.indent ?? 2);
}

/**
 * Drop `undefined` values so the output has no dangling keys.
 *
 * @param {string} _key
 * @param {unknown} value
 * @returns {unknown}
 */
function replacer(_key, value) {
  return value === undefined ? undefined : value;
}
