/**
 * Page-side data collection.
 *
 * `collectPageData` is serialised and executed inside the page by
 * `page.evaluate`, so it must be entirely self-contained: no imports, no
 * references to module scope. Its output feeds the pure analysers.
 */

/**
 * Gather every animation on the page plus layer-promotion hints.
 *
 * Animations are read from two sources and merged:
 *   - `document.getAnimations()` — authoritative for what is actually running,
 *     including Web Animations API animations with no CSS counterpart.
 *   - The stylesheets — gives the `@keyframes` property list and the selector
 *     text, which the running animation object does not expose directly.
 *
 * `compositorAccelerated` is inferred from the property list (only `transform`
 * and `opacity` family properties can be composited); Chrome does not expose a
 * per-animation compositor flag over CDP.
 *
 * @returns {{animations: object[], willChange: number, nodes: number, scrollHeight: number}}
 */
export function collectPageData() {
  const SAFE = new Set([
    'transform',
    'translate',
    'rotate',
    'scale',
    'opacity',
    'offsetDistance',
    'offset-distance',
  ]);

  /**
   * @param {string} s camelCase or kebab-case property name
   * @returns {string} kebab-case
   */
  const kebab = (s) => s.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

  /** @type {Map<string, Set<string>>} keyframes name -> properties */
  const keyframeProps = new Map();
  /** @type {Map<string, string>} keyframes name -> selector text */
  const keyframeSelectors = new Map();
  /** @type {Map<string, string>} keyframes name -> animation-timeline value */
  const keyframeTimelines = new Map();

  const visitRules = (rules) => {
    for (const rule of rules) {
      if (rule.cssRules && rule.type !== 7) visitRules(rule.cssRules);

      if (rule.type === 7 || rule.constructor.name === 'CSSKeyframesRule') {
        const props = new Set();
        for (const frame of rule.cssRules ?? []) {
          for (const prop of frame.style ?? []) props.add(prop);
        }
        keyframeProps.set(rule.name, props);
        continue;
      }

      if (rule.selectorText && rule.style) {
        const name = rule.style.animationName || rule.style.getPropertyValue('animation-name');
        if (name && name !== 'none') {
          for (const single of name.split(',').map((n) => n.trim())) {
            if (!keyframeSelectors.has(single)) keyframeSelectors.set(single, rule.selectorText);
            const timeline = rule.style.getPropertyValue('animation-timeline');
            if (timeline) keyframeTimelines.set(single, timeline.trim());
          }
        }
      }
    }
  };

  for (const sheet of document.styleSheets) {
    try {
      visitRules(sheet.cssRules ?? []);
    } catch {
      // Cross-origin stylesheet: rules are not readable. Skip it.
    }
  }

  /**
   * @param {Element|null} el
   * @returns {string}
   */
  const describe = (el) => {
    if (!el || !el.tagName) return '(unknown element)';
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim()
      ? `.${el.className.trim().split(/\s+/).join('.')}`
      : '';
    return `${el.tagName.toLowerCase()}${id}${cls}`;
  };

  const animations = [];
  const running = typeof document.getAnimations === 'function' ? document.getAnimations() : [];

  for (const anim of running) {
    const name = anim.animationName || anim.id || '(anonymous)';
    const target = anim.effect && anim.effect.target ? anim.effect.target : null;

    const props = new Set(keyframeProps.get(name) ?? []);
    if (anim.effect && typeof anim.effect.getKeyframes === 'function') {
      try {
        for (const frame of anim.effect.getKeyframes()) {
          for (const key of Object.keys(frame)) {
            if (['offset', 'easing', 'composite', 'computedOffset'].includes(key)) continue;
            props.add(kebab(key));
          }
        }
      } catch {
        // Some effects refuse to enumerate keyframes; the CSS side still applies.
      }
    }

    const timelineName = anim.timeline ? anim.timeline.constructor.name : 'DocumentTimeline';
    const scrollDriven = timelineName === 'ScrollTimeline' || timelineName === 'ViewTimeline';
    const properties = [...props];

    animations.push({
      name,
      selector: target ? describe(target) : keyframeSelectors.get(name) ?? '(unknown element)',
      properties,
      timeline: keyframeTimelines.get(name) ?? timelineName,
      scrollDriven,
      compositorAccelerated: properties.length > 0 && properties.every((p) => SAFE.has(p)),
      source: anim.animationName ? 'css' : 'web-animations',
    });
  }

  // Declared-but-idle CSS animations still cost work once they start.
  for (const [name, props] of keyframeProps) {
    if (animations.some((a) => a.name === name)) continue;
    const properties = [...props];
    animations.push({
      name,
      selector: keyframeSelectors.get(name) ?? '(unmatched @keyframes)',
      properties,
      timeline: keyframeTimelines.get(name) ?? 'idle',
      scrollDriven: /scroll\(|view\(/.test(keyframeTimelines.get(name) ?? ''),
      compositorAccelerated: properties.length > 0 && properties.every((p) => SAFE.has(p)),
      source: 'css',
    });
  }

  let willChange = 0;
  for (const el of document.querySelectorAll('*')) {
    const value = getComputedStyle(el).willChange;
    if (value && value !== 'auto') willChange += 1;
  }

  return {
    animations,
    willChange,
    nodes: document.querySelectorAll('*').length,
    scrollHeight: document.documentElement.scrollHeight,
  };
}
