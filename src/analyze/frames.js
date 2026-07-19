import { asyncSpans, completeEvents, percentile, round, usToMs } from './util.js';

/** Default frame budget: one frame at 60Hz. */
export const DEFAULT_FRAME_BUDGET_MS = 1000 / 60;

/**
 * `STATE_NO_UPDATE_DESIRED` means the compositor had nothing new to draw, so no
 * frame was *wanted*. Those are not dropped frames and are excluded from the
 * statistics entirely — counting them would make an idle page look terrible.
 */
const NO_UPDATE_STATE = 'STATE_NO_UPDATE_DESIRED';

/**
 * @typedef {object} Frame
 * @property {number} ts        Start timestamp in microseconds.
 * @property {number} durationMs Frame duration in milliseconds.
 * @property {'presented'|'partial'|'dropped'|'no-update'} state How the frame ended up.
 */

/**
 * @typedef {object} FrameStats
 * @property {number} totalFrames        Frames observed during the trace.
 * @property {number} droppedFrames      Frames that never reached the screen.
 * @property {number} partialFrames      Frames presented with only part of their update.
 * @property {number} droppedFramePercent Dropped + partial as a percentage of total.
 * @property {number} worstFrameMs       Longest single frame.
 * @property {number} p50Ms              Median frame duration.
 * @property {number} p95Ms              95th-percentile frame duration.
 * @property {number} p99Ms              99th-percentile frame duration.
 * @property {number} longestStallMs     Largest gap between consecutive presented frames.
 * @property {number} frameBudgetMs      Budget used to classify slow frames.
 * @property {number} overBudgetFrames   Frames longer than the budget.
 * @property {string} source             Which trace signal the frames came from.
 * @property {Frame[]} frames            Per-frame detail, in time order.
 */

/**
 * Extract per-frame records from a trace.
 *
 * Three signals are tried in order of fidelity:
 *   1. `PipelineReporter` async spans — carry an explicit presentation state.
 *   2. `DrawFrame` complete events — presence implies the frame was drawn.
 *   3. `Frame` events from `disabled-by-default-devtools.timeline.frame`.
 *
 * @param {object[]} events Raw trace events.
 * @param {{frameBudgetMs?: number}} [options]
 * @returns {{frames: Frame[], source: string}} Frames plus the signal used.
 */
export function extractFrames(events, options = {}) {
  const budget = options.frameBudgetMs ?? DEFAULT_FRAME_BUDGET_MS;

  const pipeline = asyncSpans(events, 'PipelineReporter');
  if (pipeline.length > 0) {
    const frames = pipeline
      .map((span) => ({
        ts: span.ts,
        durationMs: usToMs(span.dur),
        state: classifyState(pipelineState(span.args)),
      }));
    if (frames.some((frame) => frame.state !== 'no-update')) {
      return { source: 'PipelineReporter', frames };
    }
  }

  const drawn = completeEvents(events, { names: ['DrawFrame'] });
  if (drawn.length > 0) {
    return {
      source: 'DrawFrame',
      frames: drawn.map((e) => ({
        ts: e.ts,
        durationMs: usToMs(e.dur),
        state: usToMs(e.dur) > budget ? 'partial' : 'presented',
      })),
    };
  }

  const legacy = completeEvents(events, { names: ['Frame'] });
  return {
    source: legacy.length > 0 ? 'Frame' : 'none',
    frames: legacy.map((e) => ({
      ts: e.ts,
      durationMs: usToMs(e.dur),
      state: e.args?.data?.dropped === true ? 'dropped' : 'presented',
    })),
  };
}

/**
 * Read the presentation state out of a `PipelineReporter`'s args.
 *
 * Chrome has moved this payload around between versions: current builds emit
 * `args.frame_reporter`, older ones `args.chrome_frame_reporter`, and some
 * synthetic/simplified traces put it directly under `args.data`.
 *
 * @param {object|undefined} args Merged args from the begin and end events.
 * @returns {string|undefined} The raw `STATE_*` string, if present.
 */
function pipelineState(args) {
  return (
    args?.frame_reporter?.state ??
    args?.chrome_frame_reporter?.state ??
    args?.data?.state ??
    args?.state
  );
}

/**
 * Map a raw pipeline state string onto our three-way classification.
 *
 * @param {string|undefined} state
 * @returns {'presented'|'partial'|'dropped'}
 */
function classifyState(state) {
  if (typeof state !== 'string') return 'presented';
  if (state === NO_UPDATE_STATE) return 'no-update';
  if (state.startsWith('STATE_DROPPED')) return 'dropped';
  if (state.includes('PARTIAL')) return 'partial';
  return 'presented';
}

/**
 * Compute frame statistics for a scroll trace.
 *
 * "Dropped" in the headline percentage means *not fully presented* — both fully
 * dropped frames and partially presented ones count, because the user perceives
 * either as a stutter.
 *
 * @param {object[]} events Raw trace events.
 * @param {{frameBudgetMs?: number}} [options]
 * @returns {FrameStats} Aggregate frame health.
 */
export function analyzeFrames(events, options = {}) {
  const frameBudgetMs = options.frameBudgetMs ?? DEFAULT_FRAME_BUDGET_MS;
  const { frames: allFrames, source } = extractFrames(events, { frameBudgetMs });

  // Frames the page never asked for are excluded from every statistic, but are
  // kept in `allFrames` so the stall calculation knows the gap was intentional.
  const frames = allFrames.filter((f) => f.state !== 'no-update');
  const durations = frames.map((f) => f.durationMs).sort((a, b) => a - b);
  const dropped = frames.filter((f) => f.state === 'dropped').length;
  const partial = frames.filter((f) => f.state === 'partial').length;
  const total = frames.length;

  return {
    totalFrames: total,
    droppedFrames: dropped,
    partialFrames: partial,
    droppedFramePercent: total === 0 ? 0 : round(((dropped + partial) / total) * 100),
    worstFrameMs: round(durations.at(-1) ?? 0),
    p50Ms: round(percentile(durations, 50)),
    p95Ms: round(percentile(durations, 95)),
    p99Ms: round(percentile(durations, 99)),
    longestStallMs: longestStall(allFrames),
    frameBudgetMs: round(frameBudgetMs),
    overBudgetFrames: durations.filter((d) => d > frameBudgetMs).length,
    source,
    frames,
  };
}

/**
 * Longest run of time during which the page wanted to draw but nothing appeared.
 *
 * A stall is what the user actually sees: the screen holding still while the
 * page keeps scrolling. Dropped frames are skipped so a gap spans them, while a
 * `no-update` frame *resets* the measurement — the screen held still because
 * there was nothing new to show, which is not jank.
 *
 * @param {Frame[]} frames Frames in time order, including `no-update` entries.
 * @returns {number} Longest stall in milliseconds.
 */
export function longestStall(frames) {
  const ordered = [...frames].sort((a, b) => a.ts - b.ts);
  let longest = 0;
  let lastPresented = null;

  for (const frame of ordered) {
    if (frame.state === 'no-update') {
      lastPresented = null;
      continue;
    }
    if (frame.state === 'dropped') continue;
    if (lastPresented !== null) {
      longest = Math.max(longest, usToMs(frame.ts - lastPresented));
    }
    lastPresented = frame.ts;
  }

  return round(longest);
}
