import { analyze, medianRun } from './analyze/index.js';
import { collectPageData } from './collect.js';
import { launchBrowser } from './launch.js';
import { performScroll } from './scroll.js';
import { collectAnimations, enableDomains, readMetrics, recordTrace } from './trace.js';

/** Named `--network` presets, in CDP `Network.emulateNetworkConditions` units. */
export const NETWORK_PRESETS = {
  none: null,
  'fast-3g': { downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8, latency: 150 },
  'slow-3g': { downloadThroughput: (400 * 1024) / 8, uploadThroughput: (400 * 1024) / 8, latency: 400 },
  '4g': { downloadThroughput: (9 * 1024 * 1024) / 8, uploadThroughput: (1.5 * 1024 * 1024) / 8, latency: 60 },
  offline: { offline: true, downloadThroughput: 0, uploadThroughput: 0, latency: 0 },
};

/**
 * @typedef {object} ProfileOptions
 * @property {string}  url             Page to profile.
 * @property {string}  [chromePath]    Chrome binary to drive.
 * @property {boolean} [headful]       Run with a visible window.
 * @property {{width:number,height:number}} [viewport] Viewport size (default 1280x800).
 * @property {number}  [deviceScaleFactor] Device pixel ratio (default 1).
 * @property {number}  [cpuThrottle]   CPU slowdown multiplier, `1` = no throttling.
 * @property {keyof typeof NETWORK_PRESETS} [network] Network preset name.
 * @property {number}  [runs]          Repeat count; the median run is reported.
 * @property {number}  [scrollDistance] Pixels to scroll; `0` means the full page.
 * @property {number}  [scrollDuration] Scroll duration in ms.
 * @property {string}  [scrollEasing]  Easing curve name.
 * @property {'down'|'down-up'} [scrollDirection] Scroll direction.
 * @property {number}  [scrollStep]    Max pixels per wheel event.
 * @property {string}  [waitFor]       CSS selector to await before scrolling.
 * @property {number}  [timeout]       Navigation timeout in ms.
 * @property {(msg: string) => void} [log] Verbose logger.
 */

/**
 * Profile one URL end to end: launch, navigate, scroll, trace, analyse.
 *
 * When `runs > 1` the page is profiled repeatedly in the same browser and the
 * median run (by dropped-frame percentage) is returned — scroll performance is
 * noisy, and a single run routinely swings by several percent.
 *
 * @param {ProfileOptions} options
 * @returns {Promise<import('./analyze/index.js').Analysis>} Analysis of the median run.
 */
export async function profile(options) {
  if (!options?.url) throw new Error('profile() requires a `url`');
  const log = options.log ?? (() => {});
  const runs = Math.max(1, options.runs ?? 1);

  const browser = await launchBrowser({
    chromePath: options.chromePath,
    headful: options.headful,
    timeout: options.timeout,
  });

  try {
    const results = [];
    for (let i = 0; i < runs; i += 1) {
      log(`run ${i + 1}/${runs}: ${options.url}`);
      results.push(await profileOnce(browser, options, log));
    }
    return runs === 1 ? results[0] : medianRun(results);
  } finally {
    await browser.close().catch(() => {});
  }
}

/**
 * Perform a single profiling run in an already-launched browser.
 *
 * @param {import('puppeteer-core').Browser} browser
 * @param {ProfileOptions} options
 * @param {(msg: string) => void} log
 * @returns {Promise<import('./analyze/index.js').Analysis>}
 */
async function profileOnce(browser, options, log) {
  const page = await browser.newPage();
  const timeout = options.timeout ?? 30_000;

  try {
    await page.setViewport({
      width: options.viewport?.width ?? 1280,
      height: options.viewport?.height ?? 800,
      deviceScaleFactor: options.deviceScaleFactor ?? 1,
    });

    const client = await page.createCDPSession();
    await enableDomains(client);

    let layerCount = 0;
    client.on('LayerTree.layerTreeDidChange', (payload) => {
      if (Array.isArray(payload?.layers)) layerCount = payload.layers.length;
    });
    await client.send('LayerTree.enable').catch(() => {});

    if (options.cpuThrottle && options.cpuThrottle > 1) {
      await client.send('Emulation.setCPUThrottlingRate', { rate: options.cpuThrottle });
      log(`cpu throttling: ${options.cpuThrottle}x`);
    }

    const preset = NETWORK_PRESETS[options.network ?? 'none'];
    if (preset) {
      await client.send('Network.enable');
      await client.send('Network.emulateNetworkConditions', { offline: false, ...preset });
      log(`network: ${options.network}`);
    }

    log(`navigating to ${options.url}`);
    await page.goto(options.url, { waitUntil: 'networkidle2', timeout });
    if (options.waitFor) {
      log(`waiting for selector ${options.waitFor}`);
      await page.waitForSelector(options.waitFor, { timeout });
    }
    // Let first-paint work and lazy content settle before we start measuring.
    await new Promise((resolve) => setTimeout(resolve, 500));

    const metricsBefore = { ...(await readMetrics(client)), layers: layerCount };
    const animationEvents = collectAnimations(client);

    log('recording trace');
    const { events } = await recordTrace(client, () =>
      performScroll(page, {
        distance: options.scrollDistance,
        duration: options.scrollDuration,
        easing: options.scrollEasing,
        direction: options.scrollDirection,
        step: options.scrollStep,
      })
    );
    animationEvents.stop();

    const pageData = await page.evaluate(collectPageData);
    const metricsAfter = {
      ...(await readMetrics(client)),
      layers: layerCount,
      willChange: pageData.willChange,
    };

    log(`collected ${events.length} trace events, ${pageData.animations.length} animations`);

    return analyze({
      events,
      animations: pageData.animations,
      metricsBefore,
      metricsAfter: { ...metricsAfter },
      meta: {
        url: options.url,
        recordedAt: new Date().toISOString(),
        viewport: `${options.viewport?.width ?? 1280}x${options.viewport?.height ?? 800}`,
        cpuThrottle: options.cpuThrottle ?? 1,
        network: options.network ?? 'none',
        headless: !options.headful,
        cdpAnimations: animationEvents.animations.length,
        traceEvents: events.length,
        pageNodes: pageData.nodes,
        scrollHeight: pageData.scrollHeight,
      },
    });
  } finally {
    await page.close().catch(() => {});
  }
}
