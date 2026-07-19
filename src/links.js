/**
 * Canonical "Learn more" targets used by every reporter.
 *
 * Findings reference these by key so that the terminal, JSON, Markdown and HTML
 * reporters all point at the same explanation.
 */
export const LINKS = Object.freeze({
  performance: 'https://www.css-scroll-driven.com/animation-performance-profiling-optimization/',
  devtools:
    'https://www.css-scroll-driven.com/animation-performance-profiling-optimization/profiling-scroll-animations-devtools/',
  mainThreadJank:
    'https://www.css-scroll-driven.com/animation-performance-profiling-optimization/profiling-scroll-animations-devtools/diagnosing-main-thread-jank-performance-panel/',
  compositorSafe:
    'https://www.css-scroll-driven.com/animation-performance-profiling-optimization/compositor-safe-properties-will-change/',
  transformVsTopLeft:
    'https://www.css-scroll-driven.com/animation-performance-profiling-optimization/compositor-safe-properties-will-change/transform-vs-top-left-scroll-animations/',
  coreWebVitals:
    'https://www.css-scroll-driven.com/animation-performance-profiling-optimization/core-web-vitals-scroll-view-transitions/',
  renderingPipeline:
    'https://www.css-scroll-driven.com/core-animation-fundamentals-browser-mechanics/the-rendering-pipeline-for-scroll-animations/',
  vsGsap:
    'https://www.css-scroll-driven.com/core-animation-fundamentals-browser-mechanics/the-rendering-pipeline-for-scroll-animations/css-scroll-driven-animations-vs-gsap-scrolltrigger/',
  home: 'https://www.css-scroll-driven.com/',
});

/**
 * Resolve a link key to its URL.
 *
 * @param {keyof typeof LINKS} key
 * @returns {string} Absolute URL, falling back to the site home page.
 */
export function linkFor(key) {
  return LINKS[key] ?? LINKS.home;
}
