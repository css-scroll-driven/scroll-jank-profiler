import { completeEvents, contains, mainThreadTid, round, threadNames, usToMs } from './util.js';

/** Renderer thread names we report separately. */
const COMPOSITOR_THREADS = new Set(['Compositor', 'CompositorTileWorker', 'VizCompositorThread']);

/** Rendering-pipeline event names grouped by pipeline stage. */
const STAGE_EVENTS = {
  script: ['FunctionCall', 'EvaluateScript', 'v8.run', 'v8.callFunction', 'TimerFire'],
  style: ['UpdateLayoutTree', 'RecalculateStyles', 'ParseAuthorStyleSheet'],
  layout: ['Layout', 'UpdateLayerTree'],
  paint: ['Paint', 'PaintImage', 'UpdateLayer'],
  composite: ['CompositeLayers', 'Commit', 'RasterTask'],
};

/** JS-entry events; layout inside one of these is a forced synchronous layout. */
const SCRIPT_ENTRY = new Set([
  'FunctionCall',
  'EvaluateScript',
  'v8.callFunction',
  'v8.run',
  'TimerFire',
  'EventDispatch',
  'FireAnimationFrame',
  'RequestAnimationFrame',
]);

/**
 * @typedef {object} ThreadBreakdown
 * @property {number} mainThreadMs   Busy time on `CrRendererMain`.
 * @property {number} compositorMs   Busy time on compositor threads.
 * @property {Record<string, number>} byStage Main-thread ms per pipeline stage.
 */

/**
 * Split observed work between the main thread and the compositor.
 *
 * Only top-level (non-nested) events are summed per thread so that nested
 * children are not double-counted.
 *
 * @param {object[]} events Raw trace events.
 * @returns {ThreadBreakdown} Where the time went.
 */
export function analyzeThreads(events) {
  const names = threadNames(events);
  const mainTid = mainThreadTid(events);

  let mainThreadUs = 0;
  let compositorUs = 0;

  for (const [tid, name] of names) {
    const top = topLevelDuration(completeEvents(events, { tid }));
    if (tid === mainTid) mainThreadUs += top;
    else if (COMPOSITOR_THREADS.has(name)) compositorUs += top;
  }

  // Stage totals are de-duplicated the same way, so a nested `FunctionCall`
  // inside another one is not counted twice and stages never exceed the thread.
  /** @type {Record<string, number>} */
  const byStage = {};
  for (const [stage, stageNames] of Object.entries(STAGE_EVENTS)) {
    const stageEvents = completeEvents(events, { names: stageNames, tid: mainTid });
    byStage[stage] = round(usToMs(topLevelDuration(stageEvents)));
  }

  return {
    mainThreadMs: round(usToMs(mainThreadUs)),
    compositorMs: round(usToMs(compositorUs)),
    byStage,
  };
}

/**
 * Sum the duration of events that are not contained in another event.
 *
 * @param {object[]} events Complete events from a single thread.
 * @returns {number} Total microseconds of top-level work.
 */
function topLevelDuration(events) {
  const sorted = [...events].sort((a, b) => a.ts - b.ts || b.dur - a.dur);
  let total = 0;
  let coveredUntil = -Infinity;
  for (const e of sorted) {
    if (e.ts >= coveredUntil) {
      total += e.dur;
      coveredUntil = e.ts + e.dur;
    }
  }
  return total;
}

/**
 * @typedef {object} ForcedReflow
 * @property {number} ts         Layout start in microseconds.
 * @property {number} durationMs Cost of the forced layout.
 * @property {string} trigger    Trace event name that forced it.
 * @property {string} [url]      Script URL that triggered it, if known.
 */

/**
 * Detect forced synchronous layouts ("layout thrashing").
 *
 * A layout nested inside a script event means JS read a geometry property after
 * mutating the DOM, forcing the browser to lay out mid-task instead of at the
 * normal point in the frame.
 *
 * @param {object[]} events Raw trace events.
 * @returns {{count:number, totalMs:number, reflows:ForcedReflow[]}} Forced-layout summary.
 */
export function analyzeForcedReflows(events) {
  const mainTid = mainThreadTid(events);
  const layouts = completeEvents(events, { names: ['Layout'], tid: mainTid });
  const scripts = completeEvents(events, { tid: mainTid }).filter((e) => SCRIPT_ENTRY.has(e.name));

  const reflows = [];
  for (const layout of layouts) {
    const parent = scripts.find((s) => contains(s, layout));
    if (!parent) continue;
    const url = parent.args?.data?.url || parent.args?.data?.scriptName;
    reflows.push({
      ts: layout.ts,
      durationMs: round(usToMs(layout.dur)),
      trigger: parent.name,
      ...(url ? { url } : {}),
    });
  }

  return {
    count: reflows.length,
    totalMs: round(reflows.reduce((sum, r) => sum + r.durationMs, 0)),
    reflows: reflows.sort((a, b) => b.durationMs - a.durationMs),
  };
}

/**
 * Summarise style recalculation cost during the scroll.
 *
 * @param {object[]} events Raw trace events.
 * @returns {{count:number, totalMs:number, elementsAffected:number, longestMs:number}} Style-recalc summary.
 */
export function analyzeStyleRecalcs(events) {
  const mainTid = mainThreadTid(events);
  const recalcs = completeEvents(events, {
    names: STAGE_EVENTS.style,
    tid: mainTid,
  });

  let elements = 0;
  let longest = 0;
  let total = 0;
  for (const e of recalcs) {
    total += e.dur;
    longest = Math.max(longest, e.dur);
    elements += e.args?.elementCount ?? e.args?.beginData?.elementCount ?? 0;
  }

  return {
    count: recalcs.length,
    totalMs: round(usToMs(total)),
    elementsAffected: elements,
    longestMs: round(usToMs(longest)),
  };
}
