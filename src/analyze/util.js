/**
 * Shared helpers for the trace analysers.
 *
 * Every function here is pure: given the same trace-event array it returns the
 * same result, with no browser or I/O involvement. That is what makes the
 * analysers testable against the small fixtures in `tests/fixtures/`.
 */

/** Trace timestamps are microseconds; frame budgets are milliseconds. */
export const US_PER_MS = 1000;

/**
 * Convert microseconds to milliseconds, rounded to 3 decimals.
 *
 * @param {number} us
 * @returns {number}
 */
export function usToMs(us) {
  return Math.round((us / US_PER_MS) * 1000) / 1000;
}

/**
 * Round to a fixed number of decimal places without string round-tripping.
 *
 * @param {number} value
 * @param {number} [places=2]
 * @returns {number}
 */
export function round(value, places = 2) {
  const factor = 10 ** places;
  return Math.round(value * factor) / factor;
}

/**
 * Nearest-rank percentile of a numeric sample.
 *
 * @param {number[]} sorted Ascending-sorted values.
 * @param {number} p Percentile in `[0, 100]`.
 * @returns {number} The percentile value, or `0` for an empty sample.
 */
export function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length - 1, Math.max(0, rank - 1))];
}

/**
 * Build a `tid -> thread name` map from a trace's metadata events.
 *
 * @param {object[]} events Raw trace events.
 * @returns {Map<number, string>} Thread id to human-readable thread name.
 */
export function threadNames(events) {
  const names = new Map();
  for (const e of events) {
    if (e.ph === 'M' && e.name === 'thread_name' && e.args?.name != null) {
      names.set(e.tid, e.args.name);
    }
  }
  return names;
}

/**
 * Find the renderer main thread's tid.
 *
 * @param {object[]} events Raw trace events.
 * @returns {number|undefined} The tid of `CrRendererMain`, if present.
 */
export function mainThreadTid(events) {
  for (const [tid, name] of threadNames(events)) {
    if (name === 'CrRendererMain') return tid;
  }
  return undefined;
}

/**
 * Select complete (`ph: 'X'`) events, optionally filtered by name and thread.
 *
 * @param {object[]} events Raw trace events.
 * @param {{names?: string[]|Set<string>, tid?: number}} [filter]
 * @returns {object[]} Matching events with a numeric `dur`.
 */
export function completeEvents(events, filter = {}) {
  const names = filter.names ? new Set(filter.names) : null;
  return events.filter(
    (e) =>
      e.ph === 'X' &&
      typeof e.dur === 'number' &&
      (names === null || names.has(e.name)) &&
      (filter.tid === undefined || e.tid === filter.tid)
  );
}

/**
 * Test whether `inner` is fully contained in `outer`'s time range.
 *
 * @param {{ts:number, dur?:number}} outer
 * @param {{ts:number, dur?:number}} inner
 * @returns {boolean}
 */
export function contains(outer, inner) {
  const outerEnd = outer.ts + (outer.dur ?? 0);
  const innerEnd = inner.ts + (inner.dur ?? 0);
  return inner.ts >= outer.ts && innerEnd <= outerEnd;
}

/**
 * Merge paired async begin/end events (`ph: 'b'` / `ph: 'e'`) into spans.
 *
 * Chrome emits frame-pipeline data this way; args from both ends are merged so
 * callers do not need to know which side carried the payload.
 *
 * @param {object[]} events Raw trace events.
 * @param {string} name Async event name, e.g. `PipelineReporter`.
 * @returns {{id:string, ts:number, dur:number, args:object}[]} Completed spans, in start order.
 */
export function asyncSpans(events, name) {
  /** @type {Map<string, {id:string, ts:number, args:object}>} */
  const open = new Map();
  const spans = [];

  for (const e of events) {
    if (e.name !== name) continue;
    const id = String(e.id2?.local ?? e.id2?.global ?? e.id ?? '');
    if (e.ph === 'b') {
      open.set(id, { id, ts: e.ts, args: { ...(e.args ?? {}) } });
    } else if (e.ph === 'e') {
      const start = open.get(id);
      if (!start) continue;
      open.delete(id);
      spans.push({
        id,
        ts: start.ts,
        dur: Math.max(0, e.ts - start.ts),
        args: mergeArgs(start.args, e.args ?? {}),
      });
    }
  }

  return spans.sort((a, b) => a.ts - b.ts);
}

/**
 * Shallow-merge two trace `args` objects, merging their `data` sub-objects too.
 *
 * @param {object} a
 * @param {object} b
 * @returns {object}
 */
function mergeArgs(a, b) {
  return { ...a, ...b, data: { ...(a.data ?? {}), ...(b.data ?? {}) } };
}
