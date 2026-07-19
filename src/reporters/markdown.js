import { LINKS } from '../links.js';

/**
 * Render a Markdown report suitable for pasting into a pull request.
 *
 * @param {import('../analyze/index.js').Analysis} analysis
 * @param {import('../budget.js').BudgetReport} budget
 * @returns {string} Markdown document.
 */
export function markdown(analysis, budget) {
  const { frames, longTasks, threads, forcedReflows, styleRecalcs, animations, layers, meta } =
    analysis;
  const out = [];

  out.push('## Scroll performance report');
  out.push('');
  out.push(
    budget.passed
      ? '**Budget met.** No scroll-performance regression detected.'
      : `**Budget exceeded** — ${budget.failures} check${budget.failures === 1 ? '' : 's'} failed.`
  );
  out.push('');
  out.push(`- **URL:** \`${meta.url ?? 'unknown'}\``);
  out.push(`- **Recorded:** ${meta.recordedAt ?? 'unknown'}`);
  out.push(
    `- **Conditions:** ${meta.viewport ?? '?'} viewport, ${meta.cpuThrottle ?? 1}x CPU, ` +
      `network \`${meta.network ?? 'none'}\`, ${meta.headless === false ? 'headful' : 'headless'}` +
      (meta.runs ? `, median of ${meta.runs} runs` : '')
  );
  out.push('');

  out.push('### Budget');
  out.push('');
  out.push('| | Check | Measured | Budget |');
  out.push('| --- | --- | ---: | ---: |');
  for (const r of budget.results) {
    out.push(
      `| ${r.passed ? 'pass' : 'FAIL'} | [${r.label}](${r.learnMore}) | ${r.actual}${r.unit} | ${r.budget}${r.unit} |`
    );
  }
  out.push('');

  out.push('### Frames');
  out.push('');
  out.push('| Metric | Value |');
  out.push('| --- | ---: |');
  out.push(`| Total frames | ${frames.totalFrames} |`);
  out.push(`| Dropped frames | ${frames.droppedFrames} |`);
  out.push(`| Partially presented | ${frames.partialFrames} |`);
  out.push(`| Dropped frame % | ${frames.droppedFramePercent}% |`);
  out.push(`| p50 / p95 / p99 | ${frames.p50Ms} / ${frames.p95Ms} / ${frames.p99Ms} ms |`);
  out.push(`| Worst frame | ${frames.worstFrameMs} ms |`);
  out.push(`| Longest stall | ${frames.longestStallMs} ms |`);
  out.push('');

  out.push('### Main thread vs compositor');
  out.push('');
  out.push('| Metric | Value |');
  out.push('| --- | ---: |');
  out.push(`| Main-thread busy | ${threads.mainThreadMs} ms |`);
  out.push(`| Compositor busy | ${threads.compositorMs} ms |`);
  for (const [stage, ms] of Object.entries(threads.byStage)) {
    out.push(`| ${stage} | ${ms} ms |`);
  }
  out.push(`| Style recalcs | ${styleRecalcs.count} (${styleRecalcs.totalMs} ms) |`);
  out.push(`| Forced synchronous layouts | ${forcedReflows.count} (${forcedReflows.totalMs} ms) |`);
  out.push('');

  if (longTasks.tasks.length > 0) {
    out.push('### Long tasks');
    out.push('');
    out.push('| Duration | Blocking | Attribution |');
    out.push('| ---: | ---: | --- |');
    for (const task of longTasks.tasks.slice(0, 10)) {
      const where = [task.url && `\`${task.url}\``, task.functionName && `\`${task.functionName}()\``]
        .filter(Boolean)
        .join(' ');
      out.push(`| ${task.durationMs} ms | ${task.blockingMs} ms | ${where || task.attributedTo || '—'} |`);
    }
    out.push('');
    out.push(
      `See [diagnosing main-thread jank in the Performance panel](${LINKS.mainThreadJank}) for how to read these.`
    );
    out.push('');
  }

  out.push('### Animations');
  out.push('');
  out.push(
    `${animations.total} animation(s), ${animations.scrollDriven} scroll-driven, ` +
      `${animations.compositorAccelerated} compositor-safe. ` +
      `${layers.layersAfter} composited layer(s), ${layers.willChangeCount} \`will-change\` promotion(s).`
  );
  out.push('');

  if (animations.findings.length > 0) {
    out.push('| Property | Impact | Animation | Element | Fix |');
    out.push('| --- | --- | --- | --- | --- |');
    for (const f of animations.findings) {
      out.push(
        `| \`${f.property}\` | ${f.impact} | \`${f.name}\` | \`${f.selector}\` | ${f.fix ?? f.note} |`
      );
    }
    out.push('');
    out.push(
      `Background: [compositor-safe properties and \`will-change\`](${LINKS.compositorSafe}) and ` +
        `[\`transform\` vs \`top\`/\`left\` in scroll animations](${LINKS.transformVsTopLeft}).`
    );
    out.push('');
  }

  const failed = budget.results.filter((r) => !r.passed);
  if (failed.length > 0) {
    out.push('### What to fix');
    out.push('');
    for (const r of failed) {
      out.push(`- **${r.label}** (${r.actual}${r.unit} vs ${r.budget}${r.unit}) — ${r.why} [Learn more](${r.learnMore})`);
    }
    out.push('');
  }

  out.push('---');
  out.push('');
  out.push(
    `Measured with scroll-jank-profiler. Background reading: ` +
      `[animation performance, profiling and optimization](${LINKS.performance}).`
  );

  return out.join('\n');
}
