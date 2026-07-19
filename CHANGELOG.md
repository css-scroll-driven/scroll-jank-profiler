# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.1.0 — Initial release

### Added

- **Scripted scrolling with real compositor input.** Wheel events are dispatched through CDP
  `Input.dispatchMouseEvent` rather than `window.scrollTo`, with configurable distance, duration,
  easing (`linear`, `easeIn`, `easeOut`, `easeInOut`), direction (`down`, `down-up`) and step size.
- **CDP trace recording** across the categories needed for frame timing, long tasks, layout, style
  and script attribution, plus the `Animation`, `LayerTree` and `Performance` domains.
- **Frame analysis** from `PipelineReporter` events: total, dropped and partially presented frames,
  dropped-frame percentage, p50/p95/p99 durations, worst frame and longest stall. Frames the page
  never asked for (`STATE_NO_UPDATE_DESIRED`) are excluded from every statistic.
- **Long-task detection** above 50ms, attributed to the dominant script URL and function inside
  each task.
- **Main-thread versus compositor breakdown**, split by rendering stage, with nested events
  de-duplicated so stage totals never exceed thread totals.
- **Forced synchronous layout detection** — layout events nested inside script events, with the
  triggering script named.
- **Style recalculation** count, cost and affected element count.
- **Non-compositor animation detection.** Page stylesheets and `document.getAnimations()` are read
  to extract each animation's property list; layout-, paint- and caveat-class properties are
  flagged with the offending property, the keyframes name, the element and a suggested
  compositor-safe rewrite.
- **Scroll-driven animation reporting** — which animations run on a `scroll()` or `view()`
  timeline, and whether their properties allow compositor acceleration.
- **Layer and memory deltas** across the scroll, with a layer-explosion warning.
- **Budget files** (`scroll-budget.json`) with twelve documented thresholds, validation of unknown
  keys and value types, and `null` to disable individual checks. The CLI exits `1` on violation and
  `2` when it could not measure at all.
- **Four reporters:** `pretty` (hand-rolled ANSI, `NO_COLOR` aware), `json`, `markdown` (PR-ready)
  and `html` (single self-contained file with a `div`-based frame-duration chart, light and dark
  themes, and no external requests).
- **CLI** built on `node:util` `parseArgs`, with repeatable `--url`, CPU and network emulation,
  `--runs` for median-of-N, and formatted `--help`.
- **Library API** exposing `profile`, `analyze`, `medianRun`, `loadBudget`, `evaluateBudget`,
  `describeChecks`, `reporters` and each individual analyser.
- **Demo pages** (`demo/janky.html` and `demo/optimised.html`) implementing the same four effects
  the wrong way and the right way.
- **Test suite** covering frame stats, long-task detection and attribution, forced reflows, thread
  breakdown, property classification, animation findings, budget loading and evaluation, and every
  reporter — running without a browser against committed trace fixtures.
