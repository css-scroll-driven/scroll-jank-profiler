/**
 * Classification of CSS properties by the rendering work animating them costs.
 *
 * Only `transform`, `opacity` and their individual-property forms can be
 * handled entirely by the compositor. Everything else drags the main thread
 * into every frame — layout properties worst of all, because they invalidate
 * geometry for their whole containing block.
 */

/** Properties the compositor can animate without touching the main thread. */
export const COMPOSITOR_SAFE = new Set([
  'transform',
  'translate',
  'rotate',
  'scale',
  'opacity',
  'offset-distance',
  'offset-path',
]);

/** Properties whose animation forces layout (reflow) every frame. */
export const LAYOUT_PROPERTIES = new Set([
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'max-height',
  'top',
  'left',
  'right',
  'bottom',
  'inset',
  'inset-block',
  'inset-inline',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'border-width',
  'border-top-width',
  'border-right-width',
  'border-bottom-width',
  'border-left-width',
  'font-size',
  'font-weight',
  'line-height',
  'letter-spacing',
  'word-spacing',
  'flex',
  'flex-basis',
  'flex-grow',
  'flex-shrink',
  'gap',
  'row-gap',
  'column-gap',
  'grid-template-columns',
  'grid-template-rows',
  'vertical-align',
]);

/** Properties whose animation forces repaint every frame. */
export const PAINT_PROPERTIES = new Set([
  'box-shadow',
  'text-shadow',
  'background-position',
  'background-size',
  'background-image',
  'background-color',
  'border-radius',
  'border-color',
  'color',
  'outline',
  'outline-width',
  'outline-color',
  'clip-path',
  'mask',
  'mask-image',
  'text-decoration-color',
]);

/**
 * Properties that *can* be compositor-accelerated but frequently are not:
 * they force a new layer, are expensive to rasterise, or fall back to the main
 * thread depending on the element and the surrounding stacking context.
 */
export const CAVEAT_PROPERTIES = new Map([
  ['filter', 'Composited only when the element already has its own layer; blur is costly to raster.'],
  ['backdrop-filter', 'Reads back the composited backdrop each frame — expensive on large areas.'],
  ['will-change', 'Not animatable; animating it defeats the optimisation it exists to enable.'],
]);

/**
 * @typedef {object} PropertyVerdict
 * @property {string} property Normalised property name.
 * @property {'safe'|'layout'|'paint'|'caveat'|'unknown'} impact What animating it costs.
 * @property {string} note Human-readable explanation.
 */

/**
 * Classify a single CSS property for animation cost.
 *
 * @param {string} property CSS property name in any case, optionally with whitespace.
 * @returns {PropertyVerdict} Impact classification with an explanation.
 */
export function classifyProperty(property) {
  const name = String(property).trim().toLowerCase();

  if (COMPOSITOR_SAFE.has(name)) {
    return { property: name, impact: 'safe', note: 'Runs on the compositor thread.' };
  }
  if (LAYOUT_PROPERTIES.has(name)) {
    return {
      property: name,
      impact: 'layout',
      note: 'Triggers layout, paint and composite on every frame.',
    };
  }
  if (PAINT_PROPERTIES.has(name)) {
    return { property: name, impact: 'paint', note: 'Triggers paint on every frame.' };
  }
  if (CAVEAT_PROPERTIES.has(name)) {
    return { property: name, impact: 'caveat', note: CAVEAT_PROPERTIES.get(name) };
  }
  return { property: name, impact: 'unknown', note: 'Not a known animation-cost hazard.' };
}

/**
 * Suggest a compositor-safe replacement for a hazardous property.
 *
 * @param {string} property CSS property name.
 * @returns {string|undefined} Suggested rewrite, when an obvious one exists.
 */
export function suggestAlternative(property) {
  const name = String(property).trim().toLowerCase();
  if (['top', 'left', 'right', 'bottom', 'margin-top', 'margin-left', 'inset'].includes(name)) {
    return 'Animate `transform: translate()` instead.';
  }
  if (['width', 'height', 'font-size'].includes(name)) {
    return 'Animate `transform: scale()` instead, and correct child scaling if needed.';
  }
  if (name === 'box-shadow') {
    return 'Cross-fade the `opacity` of a pseudo-element that carries the shadow.';
  }
  if (name === 'background-position') {
    return 'Translate an oversized child element with `transform` instead.';
  }
  if (name === 'background-color' || name === 'color') {
    return 'Cross-fade two stacked layers with `opacity`.';
  }
  return undefined;
}
