import { completeEvents, contains, mainThreadTid, round, usToMs } from './util.js';

/** A task blocks input for this long before it counts as a "long task". */
export const LONG_TASK_MS = 50;

/** Trace event names that represent a top-level main-thread task. */
const TASK_NAMES = ['RunTask', 'ThreadControllerImpl::RunTask', 'MessageLoop::RunTask'];

/** Events that can be attributed back to a script URL / function. */
const ATTRIBUTION_NAMES = [
  'FunctionCall',
  'EvaluateScript',
  'v8.callFunction',
  'v8.run',
  'v8.compile',
  'TimerFire',
  'EventDispatch',
  'RequestAnimationFrame',
  'FireAnimationFrame',
];

/**
 * @typedef {object} LongTask
 * @property {number} ts         Task start in microseconds.
 * @property {number} durationMs Task duration in milliseconds.
 * @property {number} blockingMs Time beyond the 50ms threshold.
 * @property {string} [url]      Best-guess script URL responsible.
 * @property {string} [functionName] Best-guess function responsible.
 * @property {string} [attributedTo] Trace event name the attribution came from.
 */

/**
 * @typedef {object} LongTaskStats
 * @property {number} count             Number of long tasks.
 * @property {number} totalBlockingMs   Sum of time beyond 50ms across tasks.
 * @property {number} longestMs         Longest single task.
 * @property {LongTask[]} tasks         Tasks in descending duration order.
 */

/**
 * Find main-thread long tasks and attribute them to script where possible.
 *
 * Attribution picks the longest script-ish child of the task, which is the same
 * heuristic the DevTools Performance panel's summary uses.
 *
 * @param {object[]} events Raw trace events.
 * @param {{thresholdMs?: number, tid?: number}} [options]
 * @returns {LongTaskStats} Long-task summary.
 */
export function analyzeLongTasks(events, options = {}) {
  const thresholdMs = options.thresholdMs ?? LONG_TASK_MS;
  const tid = options.tid ?? mainThreadTid(events);

  const tasks = completeEvents(events, { names: TASK_NAMES, tid })
    .filter((e) => usToMs(e.dur) > thresholdMs)
    .map((task) => {
      const durationMs = usToMs(task.dur);
      return {
        ts: task.ts,
        durationMs: round(durationMs),
        blockingMs: round(durationMs - thresholdMs),
        ...attribute(events, task),
      };
    })
    .sort((a, b) => b.durationMs - a.durationMs);

  return {
    count: tasks.length,
    totalBlockingMs: round(tasks.reduce((sum, t) => sum + t.blockingMs, 0)),
    longestMs: tasks.length > 0 ? tasks[0].durationMs : 0,
    tasks,
  };
}

/**
 * Attribute a task to the script that dominated it.
 *
 * @param {object[]} events Raw trace events.
 * @param {{ts:number, dur:number, tid:number}} task Enclosing task event.
 * @returns {{url?:string, functionName?:string, attributedTo?:string}} Attribution, if any.
 */
function attribute(events, task) {
  const names = new Set(ATTRIBUTION_NAMES);
  let best = null;

  for (const e of events) {
    if (e.ph !== 'X' || e.tid !== task.tid || !names.has(e.name)) continue;
    if (!contains(task, e)) continue;
    if (best === null || (e.dur ?? 0) > (best.dur ?? 0)) best = e;
  }

  if (best === null) return {};
  const data = best.args?.data ?? {};
  const url = data.url || data.scriptName || data.fileName;
  const { functionName } = data;

  const result = { attributedTo: best.name };
  if (url) result.url = url;
  if (functionName) result.functionName = functionName;
  return result;
}
