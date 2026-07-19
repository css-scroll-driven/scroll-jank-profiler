import { classifyProperty, suggestAlternative } from './properties.js';

/**
 * @typedef {object} AnimationRecord
 * @description Raw description of one animation, gathered in the page by
 * `src/collect.js` from stylesheets plus `document.getAnimations()`.
 * @property {string}   name        Keyframes name or animation id.
 * @property {string}   [selector]  Best-effort selector for the animated element.
 * @property {string[]} properties  CSS properties the animation touches.
 * @property {string}   [timeline]  `scroll()`, `view()`, `document` or a named timeline.
 * @property {boolean}  [scrollDriven] True when driven by a scroll/view timeline.
 * @property {boolean}  [compositorAccelerated] Whether Chrome runs it off the main thread.
 * @property {string}   [source]    `css` or `web-animations`.
 */

/**
 * @typedef {object} AnimationFinding
 * @property {string} name      Animation name.
 * @property {string} selector  Element the animation applies to.
 * @property {string} property  The offending property.
 * @property {'layout'|'paint'|'caveat'} impact Cost class.
 * @property {string} note      Why it is a problem.
 * @property {string} [fix]     Suggested compositor-safe rewrite.
 * @property {boolean} scrollDriven Whether this runs on a scroll/view timeline.
 */

/**
 * @typedef {object} AnimationStats
 * @property {number} total                Animations inspected.
 * @property {number} scrollDriven         Animations on a scroll or view timeline.
 * @property {number} compositorAccelerated Animations Chrome reported as accelerated.
 * @property {number} nonCompositorCount   Animations with at least one hazardous property.
 * @property {AnimationFinding[]} findings One entry per hazardous property.
 * @property {AnimationRecord[]} scrollDrivenAnimations Detail for scroll-driven animations.
 */

/**
 * Flag animations that cannot run on the compositor.
 *
 * Each hazardous property produces its own finding so a single animation that
 * touches both `width` and `box-shadow` reports both, but it is only counted
 * once in `nonCompositorCount`.
 *
 * @param {AnimationRecord[]} records Animations collected from the page.
 * @returns {AnimationStats} Per-property findings plus counts.
 */
export function analyzeAnimations(records) {
  const list = Array.isArray(records) ? records : [];
  /** @type {AnimationFinding[]} */
  const findings = [];
  const offenders = new Set();

  for (const record of list) {
    const selector = record.selector || record.name || '(unknown element)';
    for (const property of record.properties ?? []) {
      const verdict = classifyProperty(property);
      if (verdict.impact === 'safe' || verdict.impact === 'unknown') continue;

      offenders.add(record);
      const fix = suggestAlternative(verdict.property);
      findings.push({
        name: record.name ?? '(anonymous)',
        selector,
        property: verdict.property,
        impact: verdict.impact,
        note: verdict.note,
        scrollDriven: Boolean(record.scrollDriven),
        ...(fix ? { fix } : {}),
      });
    }
  }

  const scrollDrivenAnimations = list.filter((r) => r.scrollDriven);

  return {
    total: list.length,
    scrollDriven: scrollDrivenAnimations.length,
    compositorAccelerated: list.filter((r) => r.compositorAccelerated).length,
    nonCompositorCount: offenders.size,
    findings: findings.sort((a, b) => rank(a.impact) - rank(b.impact)),
    scrollDrivenAnimations,
  };
}

/**
 * Sort order for findings — layout hazards first, caveats last.
 *
 * @param {string} impact
 * @returns {number}
 */
function rank(impact) {
  return { layout: 0, paint: 1, caveat: 2 }[impact] ?? 3;
}
