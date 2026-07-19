/**
 * Trace recording over the Chrome DevTools Protocol.
 *
 * The categories below are the minimum needed to reconstruct frame timing,
 * long tasks, layout/style cost and layerisation. `disabled-by-default-*`
 * categories are off unless explicitly requested, which is why they are listed.
 */

/** Trace categories required by the analysers in `src/analyze/`. */
export const TRACE_CATEGORIES = [
  'devtools.timeline',
  'disabled-by-default-devtools.timeline',
  'disabled-by-default-devtools.timeline.frame',
  'disabled-by-default-devtools.timeline.stack',
  'blink.user_timing',
  'latencyInfo',
  'rail',
  'v8.execute',
];

/**
 * @typedef {object} TraceRecording
 * @property {object[]} events   Raw trace events, in emission order.
 * @property {number}   startedAt `performance.now()`-style timestamp when recording began.
 */

/**
 * Record a CDP trace around an async operation.
 *
 * Tracing is started, `run()` is awaited, tracing is stopped, and all buffered
 * `Tracing.dataCollected` events are returned. The recorder always stops
 * tracing, even when `run()` throws, so the browser is never left recording.
 *
 * @param {import('puppeteer-core').CDPSession} client Session attached to the page.
 * @param {() => Promise<unknown>} run Work to trace (typically the scripted scroll).
 * @returns {Promise<TraceRecording>} Collected trace events.
 */
export async function recordTrace(client, run) {
  const events = [];
  const onData = (payload) => {
    if (Array.isArray(payload?.value)) events.push(...payload.value);
  };
  client.on('Tracing.dataCollected', onData);

  const complete = new Promise((resolve) => client.once('Tracing.tracingComplete', resolve));

  await client.send('Tracing.start', {
    traceConfig: {
      recordMode: 'recordAsMuchAsPossible',
      includedCategories: TRACE_CATEGORIES,
    },
    transferMode: 'ReportEvents',
  });

  const startedAt = Date.now();
  try {
    await run();
  } finally {
    await client.send('Tracing.end').catch(() => {});
    await complete;
    client.off('Tracing.dataCollected', onData);
  }

  return { events, startedAt };
}

/**
 * Enable the CDP domains whose events the analysers consume.
 *
 * @param {import('puppeteer-core').CDPSession} client
 * @returns {Promise<void>}
 */
export async function enableDomains(client) {
  await Promise.all([
    client.send('Page.enable'),
    client.send('DOM.enable'),
    client.send('CSS.enable').catch(() => {}),
    client.send('Animation.enable').catch(() => {}),
    client.send('Performance.enable').catch(() => {}),
  ]);
}

/**
 * Collect `Animation.animationStarted` events for the duration of an operation.
 *
 * @param {import('puppeteer-core').CDPSession} client
 * @returns {{ animations: object[], stop: () => void }} Live array plus a detach hook.
 */
export function collectAnimations(client) {
  const animations = [];
  const onStarted = (payload) => {
    if (payload?.animation) animations.push(payload.animation);
  };
  client.on('Animation.animationStarted', onStarted);
  return {
    animations,
    stop: () => client.off('Animation.animationStarted', onStarted),
  };
}

/**
 * Read coarse runtime metrics (heap size, layer/document counts).
 *
 * @param {import('puppeteer-core').CDPSession} client
 * @returns {Promise<Record<string, number>>} Metric name to value.
 */
export async function readMetrics(client) {
  try {
    const { metrics } = await client.send('Performance.getMetrics');
    return Object.fromEntries(metrics.map((m) => [m.name, m.value]));
  } catch {
    return {};
  }
}
