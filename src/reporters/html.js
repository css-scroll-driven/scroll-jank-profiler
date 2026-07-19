import { LINKS } from '../links.js';

/**
 * Render a self-contained HTML report.
 *
 * The output has no external requests: CSS is inline and the frame-duration
 * chart is drawn with plain `div` bars, so the file can be attached to a CI
 * artifact or emailed and still render identically.
 *
 * @param {import('../analyze/index.js').Analysis} analysis
 * @param {import('../budget.js').BudgetReport} budget
 * @returns {string} A complete HTML document.
 */
export function html(analysis, budget) {
  const { frames, longTasks, threads, forcedReflows, styleRecalcs, animations, layers, meta } =
    analysis;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Scroll performance report — ${esc(meta.url ?? 'report')}</title>
<style>${CSS}</style>
</head>
<body>
<main>
  <header class="head">
    <h1>Scroll performance report</h1>
    <p class="url">${esc(meta.url ?? 'unknown URL')}</p>
    <p class="ctx">${esc(
      [
        meta.viewport && `${meta.viewport} viewport`,
        `${meta.cpuThrottle ?? 1}× CPU`,
        `network ${meta.network ?? 'none'}`,
        meta.headless === false ? 'headful' : 'headless',
        meta.runs ? `median of ${meta.runs} runs` : null,
        meta.recordedAt,
      ]
        .filter(Boolean)
        .join(' · ')
    )}</p>
    <p class="verdict ${budget.passed ? 'ok' : 'bad'}">${
      budget.passed
        ? 'Budget met'
        : `${budget.failures} budget check${budget.failures === 1 ? '' : 's'} failed`
    }</p>
  </header>

  <section>
    <h2>Headline metrics</h2>
    <div class="cards">
      ${card('Dropped frames', `${frames.droppedFramePercent}%`, `${frames.droppedFrames} dropped, ${frames.partialFrames} partial`)}
      ${card('p95 frame', `${frames.p95Ms} ms`, `p50 ${frames.p50Ms} ms · p99 ${frames.p99Ms} ms`)}
      ${card('Worst frame', `${frames.worstFrameMs} ms`, `longest stall ${frames.longestStallMs} ms`)}
      ${card('Long tasks', String(longTasks.count), `${longTasks.totalBlockingMs} ms blocking`)}
      ${card('Main thread', `${threads.mainThreadMs} ms`, `compositor ${threads.compositorMs} ms`)}
      ${card('Layers', String(layers.layersAfter), `${layers.willChangeCount} will-change`)}
    </div>
  </section>

  <section>
    <h2>Frame durations</h2>
    <p class="note">Each bar is one frame, in scroll order. The dashed line is the ${frames.frameBudgetMs} ms budget; red bars were dropped or only partially presented.</p>
    ${chart(frames)}
  </section>

  <section>
    <h2>Budget</h2>
    <table>
      <thead><tr><th>Check</th><th class="n">Measured</th><th class="n">Budget</th><th>Status</th></tr></thead>
      <tbody>
      ${budget.results
        .map(
          (r) => `<tr class="${r.passed ? '' : 'fail'}">
        <td><a href="${r.learnMore}">${esc(r.label)}</a><span class="why">${esc(r.why)}</span></td>
        <td class="n">${r.actual}${esc(r.unit)}</td>
        <td class="n">${r.budget}${esc(r.unit)}</td>
        <td><span class="pill ${r.passed ? 'ok' : 'bad'}">${r.passed ? 'pass' : 'fail'}</span></td>
      </tr>`
        )
        .join('\n      ')}
      </tbody>
    </table>
  </section>

  <section>
    <h2>Rendering work</h2>
    <table>
      <tbody>
        ${row('Style recalculations', `${styleRecalcs.count} (${styleRecalcs.totalMs} ms, ${styleRecalcs.elementsAffected} elements)`)}
        ${row('Forced synchronous layouts', `${forcedReflows.count} (${forcedReflows.totalMs} ms)`)}
        ${Object.entries(threads.byStage)
          .map(([stage, ms]) => row(`Main thread — ${stage}`, `${ms} ms`))
          .join('\n        ')}
        ${row('JS heap', `${layers.heapAfterMb} MB (${layers.heapDeltaMb >= 0 ? '+' : ''}${layers.heapDeltaMb} MB during scroll)`)}
        ${row('DOM nodes added', String(layers.nodeDelta))}
      </tbody>
    </table>
  </section>

  ${
    longTasks.tasks.length > 0
      ? `<section>
    <h2>Long tasks</h2>
    <table>
      <thead><tr><th class="n">Duration</th><th class="n">Blocking</th><th>Attribution</th></tr></thead>
      <tbody>
      ${longTasks.tasks
        .slice(0, 15)
        .map(
          (t) =>
            `<tr><td class="n">${t.durationMs} ms</td><td class="n">${t.blockingMs} ms</td><td><code>${esc(
              t.url ?? t.attributedTo ?? '—'
            )}</code>${t.functionName ? ` <code>${esc(t.functionName)}()</code>` : ''}</td></tr>`
        )
        .join('\n      ')}
      </tbody>
    </table>
    <p class="note">How to read these: <a href="${LINKS.mainThreadJank}">diagnosing main-thread jank in the Performance panel</a>.</p>
  </section>`
      : ''
  }

  ${
    animations.findings.length > 0
      ? `<section>
    <h2>Non-compositor animations</h2>
    <p class="note">These animations touch properties the compositor cannot handle, so every frame goes back through the main thread. See <a href="${LINKS.compositorSafe}">compositor-safe properties and will-change</a>.</p>
    <table>
      <thead><tr><th>Property</th><th>Impact</th><th>Animation</th><th>Element</th><th>Fix</th></tr></thead>
      <tbody>
      ${animations.findings
        .map(
          (f) =>
            `<tr><td><code>${esc(f.property)}</code></td><td><span class="pill ${
              f.impact === 'layout' ? 'bad' : 'warn'
            }">${esc(f.impact)}</span></td><td><code>${esc(f.name)}</code></td><td><code>${esc(
              f.selector
            )}</code></td><td>${esc(f.fix ?? f.note)}</td></tr>`
        )
        .join('\n      ')}
      </tbody>
    </table>
  </section>`
      : ''
  }

  <section>
    <h2>Animations detected</h2>
    <p class="note">${animations.total} animation(s); ${animations.scrollDriven} on a scroll or view timeline; ${animations.compositorAccelerated} compositor-safe.</p>
    ${
      animations.scrollDrivenAnimations.length > 0
        ? `<table>
      <thead><tr><th>Name</th><th>Element</th><th>Timeline</th><th>Properties</th></tr></thead>
      <tbody>
      ${animations.scrollDrivenAnimations
        .map(
          (a) =>
            `<tr><td><code>${esc(a.name)}</code></td><td><code>${esc(
              a.selector ?? ''
            )}</code></td><td><code>${esc(a.timeline ?? '')}</code></td><td><code>${esc(
              (a.properties ?? []).join(', ')
            )}</code></td></tr>`
        )
        .join('\n      ')}
      </tbody>
    </table>`
        : '<p class="note">No scroll-driven animations were running during the scroll.</p>'
    }
  </section>

  <footer>
    <p>Generated by scroll-jank-profiler. Further reading:
      <a href="${LINKS.performance}">animation performance, profiling and optimization</a>,
      <a href="${LINKS.devtools}">profiling scroll animations in DevTools</a>,
      <a href="${LINKS.renderingPipeline}">the rendering pipeline for scroll animations</a>.
    </p>
  </footer>
</main>
</body>
</html>`;
}

/** Inline stylesheet; kept in one place so the document stays self-contained. */
const CSS = `
:root { color-scheme: light dark; --bg:#fff; --fg:#16181d; --muted:#5c6370; --line:#e3e6ea;
  --ok:#137a4b; --bad:#c0392b; --warn:#8a6100; --accent:#2f6fed; --card:#f7f8fa; }
@media (prefers-color-scheme: dark) { :root { --bg:#14161a; --fg:#e8eaed; --muted:#9aa2ad;
  --line:#2a2e35; --ok:#4cc38a; --bad:#f2707f; --warn:#e0b341; --accent:#7aa2f7; --card:#1c1f25; } }
* { box-sizing: border-box; }
body { margin:0; background:var(--bg); color:var(--fg); font:15px/1.55 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif; }
main { max-width: 62rem; margin: 0 auto; padding: 2rem 1.25rem 4rem; }
h1 { font-size:1.6rem; margin:0 0 .25rem; }
h2 { font-size:1.05rem; margin:2.2rem 0 .75rem; letter-spacing:.02em; text-transform:uppercase; color:var(--muted); }
.head .url { margin:0; font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:.9rem; word-break:break-all; }
.head .ctx { margin:.35rem 0 0; color:var(--muted); font-size:.85rem; }
.verdict { display:inline-block; margin:.9rem 0 0; padding:.4rem .8rem; border-radius:999px; font-weight:600; font-size:.9rem; }
.verdict.ok { background:color-mix(in srgb, var(--ok) 15%, transparent); color:var(--ok); }
.verdict.bad { background:color-mix(in srgb, var(--bad) 15%, transparent); color:var(--bad); }
.cards { display:grid; grid-template-columns:repeat(auto-fit,minmax(11rem,1fr)); gap:.75rem; }
.card { background:var(--card); border:1px solid var(--line); border-radius:.6rem; padding:.85rem .95rem; }
.card .label { color:var(--muted); font-size:.75rem; text-transform:uppercase; letter-spacing:.05em; }
.card .value { font-size:1.5rem; font-weight:650; margin:.2rem 0 .1rem; }
.card .sub { color:var(--muted); font-size:.78rem; }
.chart { display:flex; align-items:flex-end; gap:1px; height:170px; padding:.5rem; background:var(--card);
  border:1px solid var(--line); border-radius:.6rem; overflow-x:auto; position:relative; }
.chart .bar { flex:1 0 2px; min-width:2px; background:var(--accent); border-radius:1px 1px 0 0; }
.chart .bar.over { background:var(--warn); }
.chart .bar.drop { background:var(--bad); }
.budgetline { position:absolute; left:.5rem; right:.5rem; border-top:1px dashed var(--muted); opacity:.7; }
table { width:100%; border-collapse:collapse; font-size:.9rem; display:block; overflow-x:auto; }
th,td { text-align:left; padding:.5rem .6rem; border-bottom:1px solid var(--line); vertical-align:top; }
th { color:var(--muted); font-weight:600; font-size:.78rem; text-transform:uppercase; letter-spacing:.04em; }
td.n, th.n { text-align:right; font-variant-numeric:tabular-nums; white-space:nowrap; }
tr.fail td { background:color-mix(in srgb, var(--bad) 7%, transparent); }
.why { display:block; color:var(--muted); font-size:.78rem; margin-top:.15rem; }
.pill { display:inline-block; padding:.1rem .5rem; border-radius:999px; font-size:.75rem; font-weight:600; }
.pill.ok { background:color-mix(in srgb, var(--ok) 18%, transparent); color:var(--ok); }
.pill.bad { background:color-mix(in srgb, var(--bad) 18%, transparent); color:var(--bad); }
.pill.warn { background:color-mix(in srgb, var(--warn) 20%, transparent); color:var(--warn); }
code { font-family:ui-monospace,SFMono-Regular,Menlo,monospace; font-size:.85em; word-break:break-all; }
a { color:var(--accent); }
.note { color:var(--muted); font-size:.85rem; }
footer { margin-top:3rem; padding-top:1rem; border-top:1px solid var(--line); color:var(--muted); font-size:.85rem; }
`;

/**
 * @param {string} label
 * @param {string} value
 * @param {string} sub
 * @returns {string}
 */
function card(label, value, sub) {
  return `<div class="card"><div class="label">${esc(label)}</div><div class="value">${esc(
    value
  )}</div><div class="sub">${esc(sub)}</div></div>`;
}

/**
 * @param {string} label
 * @param {string} value
 * @returns {string}
 */
function row(label, value) {
  return `<tr><td>${esc(label)}</td><td class="n">${esc(value)}</td></tr>`;
}

/**
 * Draw the frame-duration bar chart as plain divs.
 *
 * @param {import('../analyze/frames.js').FrameStats} frames
 * @returns {string} Chart markup.
 */
function chart(frames) {
  const list = frames.frames ?? [];
  if (list.length === 0) return '<p class="note">No per-frame data was captured.</p>';

  const max = Math.max(frames.worstFrameMs, frames.frameBudgetMs * 2);
  const budgetTop = 100 - (frames.frameBudgetMs / max) * 100;
  const bars = list
    .map((f) => {
      const height = Math.max(1, (f.durationMs / max) * 100);
      const cls = f.state === 'dropped' || f.state === 'partial' ? 'drop' : f.durationMs > frames.frameBudgetMs ? 'over' : '';
      return `<div class="bar ${cls}" style="height:${height.toFixed(1)}%" title="${f.durationMs} ms (${f.state})"></div>`;
    })
    .join('');

  return `<div class="chart"><div class="budgetline" style="top:${budgetTop.toFixed(1)}%"></div>${bars}</div>`;
}

/**
 * Escape text for safe interpolation into HTML.
 *
 * @param {unknown} value
 * @returns {string}
 */
function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}
