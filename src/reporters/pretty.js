import { createStyles, pad } from './ansi.js';

/**
 * Render a colourised terminal report.
 *
 * @param {import('../analyze/index.js').Analysis} analysis
 * @param {import('../budget.js').BudgetReport} budget
 * @param {{color?: boolean}} [options]
 * @returns {string} Text ready to print to a terminal.
 */
export function pretty(analysis, budget, options = {}) {
  const s = createStyles(options.color);
  const out = [];
  const { frames, longTasks, threads, forcedReflows, styleRecalcs, animations, layers, meta } =
    analysis;

  out.push('');
  out.push(s.bold(s.cyan('  scroll-jank-profiler')));
  out.push(s.grey(`  ${meta.url ?? '(unknown url)'}`));
  const context = [
    meta.viewport && `viewport ${meta.viewport}`,
    meta.cpuThrottle > 1 && `cpu ${meta.cpuThrottle}x`,
    meta.network && meta.network !== 'none' && `network ${meta.network}`,
    meta.runs && `median of ${meta.runs} runs`,
    meta.headless === false && 'headful',
  ].filter(Boolean);
  if (context.length > 0) out.push(s.grey(`  ${context.join('  ·  ')}`));
  out.push('');

  out.push(section(s, 'Frames'));
  out.push(
    metric(s, 'Total frames', frames.totalFrames),
    metric(s, 'Dropped / partial', `${frames.droppedFrames} / ${frames.partialFrames}`),
    metric(s, 'Dropped frame %', `${frames.droppedFramePercent}%`),
    metric(s, 'p50 / p95 / p99', `${frames.p50Ms} / ${frames.p95Ms} / ${frames.p99Ms} ms`),
    metric(s, 'Worst frame', `${frames.worstFrameMs} ms`),
    metric(s, 'Longest stall', `${frames.longestStallMs} ms`),
    metric(s, 'Over budget', `${frames.overBudgetFrames} frames > ${frames.frameBudgetMs} ms`)
  );
  out.push('');

  out.push(section(s, 'Main thread'));
  out.push(
    metric(s, 'Main-thread busy', `${threads.mainThreadMs} ms`),
    metric(s, 'Compositor busy', `${threads.compositorMs} ms`),
    metric(
      s,
      'By stage',
      Object.entries(threads.byStage)
        .map(([k, v]) => `${k} ${v}ms`)
        .join('  ')
    ),
    metric(s, 'Style recalcs', `${styleRecalcs.count} (${styleRecalcs.totalMs} ms)`),
    metric(s, 'Forced reflows', `${forcedReflows.count} (${forcedReflows.totalMs} ms)`),
    metric(s, 'Long tasks', `${longTasks.count} (${longTasks.totalBlockingMs} ms blocking)`)
  );
  out.push('');

  if (longTasks.tasks.length > 0) {
    out.push(section(s, 'Longest tasks'));
    for (const task of longTasks.tasks.slice(0, 5)) {
      const where = task.url ? shorten(task.url) : (task.attributedTo ?? 'unattributed');
      const fn = task.functionName ? ` ${s.grey(`(${task.functionName})`)}` : '';
      out.push(`    ${s.red(pad(`${task.durationMs} ms`, 10, 'right'))}  ${where}${fn}`);
    }
    out.push('');
  }

  out.push(section(s, 'Animations'));
  out.push(
    metric(s, 'Total', animations.total),
    metric(s, 'Scroll-driven', animations.scrollDriven),
    metric(s, 'Compositor-safe', animations.compositorAccelerated),
    metric(s, 'Layers', `${layers.layersAfter} (${signed(layers.layerDelta)} during scroll)`),
    metric(s, 'will-change', layers.willChangeCount),
    metric(s, 'JS heap', `${layers.heapAfterMb} MB (${signed(layers.heapDeltaMb)} MB)`)
  );
  out.push('');

  if (animations.findings.length > 0) {
    out.push(section(s, 'Non-compositor animations'));
    for (const f of animations.findings.slice(0, 10)) {
      const tag = f.impact === 'layout' ? s.red('layout') : f.impact === 'paint' ? s.yellow('paint') : s.blue('caveat');
      out.push(`    ${tag}  ${s.bold(f.property)} in ${s.cyan(f.name)} → ${f.selector}`);
      out.push(`           ${s.grey(f.note)}`);
      if (f.fix) out.push(`           ${s.grey(`Fix: ${f.fix}`)}`);
    }
    if (animations.findings.length > 10) {
      out.push(s.grey(`    … ${animations.findings.length - 10} more`));
    }
    out.push('');
  }

  if (layers.layerExplosion) {
    out.push(
      `  ${s.yellow('!')} ${layers.layersAfter} composited layers — layer explosion costs memory and compositing time.`
    );
    out.push('');
  }

  out.push(section(s, 'Budget'));
  const width = Math.max(...budget.results.map((r) => r.label.length), 10);
  for (const r of budget.results) {
    const mark = r.passed ? s.green('PASS') : s.red('FAIL');
    const value = `${r.actual}${r.unit}`;
    const limit = s.grey(`budget ${r.budget}${r.unit}`);
    out.push(`    ${mark}  ${pad(r.label, width)}  ${pad(value, 10, 'right')}  ${limit}`);
  }
  out.push('');

  const failed = budget.results.filter((r) => !r.passed);
  if (failed.length > 0) {
    out.push(section(s, 'What to fix'));
    for (const r of failed) {
      out.push(`    ${s.red('•')} ${s.bold(r.label)}: ${r.why}`);
      out.push(`      ${s.grey(`Learn more: ${r.learnMore}`)}`);
    }
    out.push('');
  }

  out.push(
    budget.passed
      ? `  ${s.green(s.bold('✔ Budget met.'))}`
      : `  ${s.red(s.bold(`✖ ${budget.failures} budget check${budget.failures === 1 ? '' : 's'} failed.`))}`
  );
  out.push('');

  return out.join('\n');
}

/**
 * @param {Record<string, (t:string)=>string>} s
 * @param {string} title
 * @returns {string}
 */
function section(s, title) {
  return `  ${s.bold(title)}\n  ${s.grey('─'.repeat(Math.max(20, title.length + 4)))}`;
}

/**
 * @param {Record<string, (t:string)=>string>} s
 * @param {string} label
 * @param {string|number} value
 * @returns {string}
 */
function metric(s, label, value) {
  return `    ${pad(s.grey(label), 30)}${value}`;
}

/**
 * @param {number} n
 * @returns {string} Value with an explicit sign.
 */
function signed(n) {
  return n > 0 ? `+${n}` : String(n);
}

/**
 * Trim a URL down to its last two path segments for terminal display.
 *
 * @param {string} url
 * @returns {string}
 */
function shorten(url) {
  try {
    const parsed = new URL(url);
    const parts = parsed.pathname.split('/').filter(Boolean);
    return `${parsed.host}/${parts.slice(-2).join('/')}`;
  } catch {
    return url.length > 60 ? `…${url.slice(-59)}` : url;
  }
}
