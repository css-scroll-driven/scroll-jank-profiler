import { analyzeAnimations } from './animations.js';
import { analyzeFrames, DEFAULT_FRAME_BUDGET_MS } from './frames.js';
import { analyzeLayers } from './layers.js';
import { analyzeLongTasks, LONG_TASK_MS } from './longTasks.js';
import { analyzeForcedReflows, analyzeStyleRecalcs, analyzeThreads } from './mainThread.js';

export { analyzeAnimations } from './animations.js';
export { analyzeFrames, extractFrames, longestStall } from './frames.js';
export { analyzeLayers, LAYER_EXPLOSION_THRESHOLD } from './layers.js';
export { analyzeLongTasks, LONG_TASK_MS } from './longTasks.js';
export { analyzeForcedReflows, analyzeStyleRecalcs, analyzeThreads } from './mainThread.js';
export { classifyProperty, suggestAlternative } from './properties.js';

/**
 * @typedef {object} AnalysisInput
 * @property {object[]} events Raw trace events recorded during the scroll.
 * @property {import('./animations.js').AnimationRecord[]} [animations] Page-collected animations.
 * @property {import('./layers.js').MetricSnapshot} [metricsBefore] Metrics before the scroll.
 * @property {import('./layers.js').MetricSnapshot} [metricsAfter]  Metrics after the scroll.
 * @property {object} [meta] Arbitrary run metadata carried through to reporters.
 */

/**
 * @typedef {object} Analysis
 * @property {import('./frames.js').FrameStats} frames
 * @property {import('./longTasks.js').LongTaskStats} longTasks
 * @property {import('./mainThread.js').ThreadBreakdown} threads
 * @property {ReturnType<typeof analyzeForcedReflows>} forcedReflows
 * @property {ReturnType<typeof analyzeStyleRecalcs>} styleRecalcs
 * @property {import('./animations.js').AnimationStats} animations
 * @property {import('./layers.js').LayerStats} layers
 * @property {object} meta
 */

/**
 * Run every analyser over one recorded scroll.
 *
 * This is a pure function: it takes trace events and page-collected data and
 * returns a plain object. No browser is involved, which is what makes the whole
 * analysis layer unit-testable.
 *
 * @param {AnalysisInput} input Recorded data for a single run.
 * @param {{frameBudgetMs?: number, longTaskMs?: number}} [options]
 * @returns {Analysis} The full analysis for one run.
 */
export function analyze(input, options = {}) {
  const events = input.events ?? [];
  const frameBudgetMs = options.frameBudgetMs ?? DEFAULT_FRAME_BUDGET_MS;
  const thresholdMs = options.longTaskMs ?? LONG_TASK_MS;

  return {
    frames: analyzeFrames(events, { frameBudgetMs }),
    longTasks: analyzeLongTasks(events, { thresholdMs }),
    threads: analyzeThreads(events),
    forcedReflows: analyzeForcedReflows(events),
    styleRecalcs: analyzeStyleRecalcs(events),
    animations: analyzeAnimations(input.animations ?? []),
    layers: analyzeLayers(input.metricsBefore, input.metricsAfter),
    meta: input.meta ?? {},
  };
}

/**
 * Reduce several runs of the same URL to the median run.
 *
 * The run whose dropped-frame percentage is the median is returned whole, so
 * every reported number belongs to one real, self-consistent run rather than
 * being an average of unrelated measurements.
 *
 * @param {Analysis[]} runs Analyses of repeated runs against the same URL.
 * @returns {Analysis} The median run, annotated with `meta.runs` and `meta.spread`.
 */
export function medianRun(runs) {
  if (runs.length === 0) throw new Error('medianRun requires at least one run');
  const sorted = [...runs].sort(
    (a, b) => a.frames.droppedFramePercent - b.frames.droppedFramePercent
  );
  const median = sorted[Math.floor(sorted.length / 2)];
  const percents = sorted.map((r) => r.frames.droppedFramePercent);

  return {
    ...median,
    meta: {
      ...median.meta,
      runs: runs.length,
      spread: { min: percents[0], max: percents.at(-1) },
    },
  };
}
