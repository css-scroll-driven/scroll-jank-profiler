/**
 * Scripted scrolling built on real compositor input.
 *
 * We deliberately avoid `window.scrollTo` / `scrollBy`: those run on the main
 * thread and bypass the compositor's scroll handling, so they hide exactly the
 * jank we are trying to measure. Instead we dispatch synthetic wheel events
 * through CDP `Input.dispatchMouseEvent`, which enter Chrome at the same point
 * as a physical mouse wheel.
 */

/** Easing functions available via `--scroll-easing`. */
export const EASINGS = {
  /** Constant velocity. */
  linear: (t) => t,
  /** Gentle acceleration then deceleration — closest to a human flick. */
  easeInOut: (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2),
  /** Fast start, long tail — stresses the first frames of an animation. */
  easeOut: (t) => 1 - (1 - t) ** 3,
  /** Slow start, abrupt end — stresses late-arriving work. */
  easeIn: (t) => t * t * t,
};

/**
 * @typedef {object} ScrollOptions
 * @property {number}  [distance]   Pixels to travel; `0`/omitted means the full page.
 * @property {number}  [duration]   Total scroll duration in ms (default 4000).
 * @property {keyof typeof EASINGS} [easing] Easing curve (default `easeInOut`).
 * @property {'down'|'down-up'} [direction] Down only, or down then back up.
 * @property {number}  [step]       Max pixels per wheel event (default 100).
 * @property {number}  [x]          Viewport x for the synthetic cursor.
 * @property {number}  [y]          Viewport y for the synthetic cursor.
 */

/**
 * @typedef {object} ScrollResult
 * @property {number} distance   Pixels requested per leg.
 * @property {number} events     Number of wheel events dispatched.
 * @property {number} durationMs Wall-clock duration of the scroll.
 * @property {number} finalY     `window.scrollY` after the scroll settled.
 */

/**
 * Measure how far the page can actually scroll.
 *
 * @param {import('puppeteer-core').Page} page
 * @returns {Promise<number>} Maximum scrollable distance in CSS pixels.
 */
export async function maxScrollDistance(page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    return Math.max(0, doc.scrollHeight - window.innerHeight);
  });
}

/**
 * Drive a realistic, timed scroll using compositor-level wheel input.
 *
 * @param {import('puppeteer-core').Page} page  Page to scroll.
 * @param {ScrollOptions} [options]
 * @returns {Promise<ScrollResult>} Summary of what was dispatched.
 */
export async function performScroll(page, options = {}) {
  const duration = Math.max(200, options.duration ?? 4000);
  const step = Math.max(10, options.step ?? 100);
  const ease = EASINGS[options.easing ?? 'easeInOut'] ?? EASINGS.easeInOut;
  const direction = options.direction === 'down-up' ? 'down-up' : 'down';

  const available = await maxScrollDistance(page);
  const distance = Math.max(0, Math.min(options.distance || available, available));
  if (distance === 0) {
    return { distance: 0, events: 0, durationMs: 0, finalY: 0 };
  }

  const viewport = page.viewport() ?? { width: 1280, height: 800 };
  const x = options.x ?? Math.round(viewport.width / 2);
  const y = options.y ?? Math.round(viewport.height / 2);

  const client = await page.createCDPSession();
  const legs = direction === 'down-up' ? [1, -1] : [1];
  const legDuration = duration / legs.length;
  const started = Date.now();
  let events = 0;

  try {
    // Park the cursor over the document so wheel events target the right node.
    await client.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });

    for (const sign of legs) {
      events += await runLeg(client, { x, y, sign, distance, legDuration, step, ease });
    }
  } finally {
    await client.detach().catch(() => {});
  }

  // Let the last wheel event's fling/settle frames land in the trace.
  await sleep(250);
  const finalY = await page.evaluate(() => window.scrollY);

  return { distance, events, durationMs: Date.now() - started, finalY };
}

/**
 * Dispatch one leg (a single direction) of the scroll.
 *
 * @param {import('puppeteer-core').CDPSession} client
 * @param {{x:number,y:number,sign:number,distance:number,legDuration:number,step:number,ease:(t:number)=>number}} leg
 * @returns {Promise<number>} Number of wheel events dispatched.
 */
async function runLeg(client, { x, y, sign, distance, legDuration, step, ease }) {
  const events = Math.max(1, Math.ceil(distance / step));
  const interval = legDuration / events;
  const legStart = Date.now();
  let delivered = 0;
  let count = 0;

  for (let i = 1; i <= events; i += 1) {
    const target = ease(i / events) * distance;
    const delta = target - delivered;
    delivered = target;
    if (Math.abs(delta) < 0.5) continue;

    await client.send('Input.dispatchMouseEvent', {
      type: 'mouseWheel',
      x,
      y,
      deltaX: 0,
      deltaY: sign * delta,
      pointerType: 'mouse',
    });
    count += 1;

    // Pace against the leg's own clock so slow dispatches don't stretch the run.
    const drift = legStart + i * interval - Date.now();
    if (drift > 0) await sleep(drift);
  }

  return count;
}

/**
 * @param {number} ms
 * @returns {Promise<void>}
 */
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
