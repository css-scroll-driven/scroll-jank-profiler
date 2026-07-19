import { round } from './util.js';

/** Above this many composited layers, layer management costs more than it saves. */
export const LAYER_EXPLOSION_THRESHOLD = 60;

/**
 * @typedef {object} MetricSnapshot
 * @property {number} [JSHeapUsedSize] Bytes of live JS heap.
 * @property {number} [LayoutObjects]  Layout objects in the render tree.
 * @property {number} [Nodes]          DOM nodes.
 * @property {number} [layers]         Composited layer count.
 * @property {number} [willChange]     Elements carrying a non-`auto` `will-change`.
 */

/**
 * @typedef {object} LayerStats
 * @property {number} layersBefore    Composited layers before the scroll.
 * @property {number} layersAfter     Composited layers after the scroll.
 * @property {number} layerDelta      Layers created during the scroll.
 * @property {number} willChangeCount Elements promoted via `will-change`.
 * @property {boolean} layerExplosion Whether the layer count crossed the threshold.
 * @property {number} heapBeforeMb    JS heap before, in MB.
 * @property {number} heapAfterMb     JS heap after, in MB.
 * @property {number} heapDeltaMb     Heap growth across the scroll, in MB.
 * @property {number} nodeDelta       DOM nodes added during the scroll.
 */

/**
 * Compare runtime metrics captured before and after the scroll.
 *
 * @param {MetricSnapshot} before Metrics read before scrolling.
 * @param {MetricSnapshot} after  Metrics read after scrolling.
 * @param {{threshold?: number}} [options]
 * @returns {LayerStats} Layer and memory deltas.
 */
export function analyzeLayers(before = {}, after = {}, options = {}) {
  const threshold = options.threshold ?? LAYER_EXPLOSION_THRESHOLD;
  const layersBefore = before.layers ?? 0;
  const layersAfter = after.layers ?? layersBefore;
  const heapBefore = toMb(before.JSHeapUsedSize);
  const heapAfter = toMb(after.JSHeapUsedSize);

  return {
    layersBefore,
    layersAfter,
    layerDelta: layersAfter - layersBefore,
    willChangeCount: after.willChange ?? before.willChange ?? 0,
    layerExplosion: layersAfter > threshold,
    heapBeforeMb: heapBefore,
    heapAfterMb: heapAfter,
    heapDeltaMb: round(heapAfter - heapBefore),
    nodeDelta: (after.Nodes ?? 0) - (before.Nodes ?? 0),
  };
}

/**
 * @param {number|undefined} bytes
 * @returns {number} Megabytes, rounded to two decimals.
 */
function toMb(bytes) {
  return round((bytes ?? 0) / (1024 * 1024));
}
