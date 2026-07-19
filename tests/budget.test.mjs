import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { analyze, medianRun } from '../src/analyze/index.js';
import { DEFAULT_BUDGET, describeChecks, evaluateBudget, loadBudget } from '../src/budget.js';
import { reporters } from '../src/reporters/index.js';
import { fixture } from './helpers.mjs';

const jankyAnalysis = analyze({
  events: fixture('janky-trace.json'),
  animations: fixture('animations.json'),
  metricsBefore: { JSHeapUsedSize: 10 * 1024 * 1024, layers: 12, Nodes: 400 },
  metricsAfter: { JSHeapUsedSize: 14 * 1024 * 1024, layers: 140, Nodes: 520, willChange: 120 },
  meta: { url: 'http://localhost:8000/janky.html' },
});

const smoothAnalysis = analyze({
  events: fixture('smooth-trace.json'),
  animations: [{ name: 'slide', selector: '.a', properties: ['transform'], scrollDriven: true }],
  metricsBefore: { JSHeapUsedSize: 8 * 1024 * 1024, layers: 4, Nodes: 300 },
  metricsAfter: { JSHeapUsedSize: 8 * 1024 * 1024, layers: 5, Nodes: 300, willChange: 1 },
  meta: { url: 'http://localhost:8000/optimised.html' },
});

test('a clean run passes the default budget', () => {
  const report = evaluateBudget(smoothAnalysis, DEFAULT_BUDGET);
  assert.equal(report.passed, true);
  assert.equal(report.failures, 0);
});

test('a janky run fails the checks it should', () => {
  const report = evaluateBudget(jankyAnalysis, DEFAULT_BUDGET);
  assert.equal(report.passed, false);
  const failed = report.results.filter((r) => !r.passed).map((r) => r.key);
  for (const key of [
    'droppedFramePercent',
    'p95FrameMs',
    'longTasks',
    'maxLayers',
    'forcedReflows',
    'nonCompositorAnimations',
  ]) {
    assert.ok(failed.includes(key), `expected ${key} to fail`);
  }
});

test('a measurement exactly at the threshold passes', () => {
  const report = evaluateBudget(jankyAnalysis, { droppedFramePercent: 20 });
  const dropped = report.results.find((r) => r.key === 'droppedFramePercent');
  assert.equal(dropped.actual, 20);
  assert.equal(dropped.passed, true);
});

test('a null threshold disables that check', () => {
  const report = evaluateBudget(jankyAnalysis, { ...DEFAULT_BUDGET, longTasks: null });
  assert.equal(
    report.results.some((r) => r.key === 'longTasks'),
    false
  );
});

test('every budget result carries an explanation and a learn-more link', () => {
  for (const result of evaluateBudget(jankyAnalysis, DEFAULT_BUDGET).results) {
    assert.ok(result.why.length > 10, result.key);
    assert.match(result.learnMore, /^https:\/\/www\.css-scroll-driven\.com\//);
  }
});

test('loadBudget returns defaults when no path is given', async () => {
  assert.deepEqual(await loadBudget(), { ...DEFAULT_BUDGET });
});

test('loadBudget merges a partial budget file over the defaults', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sjp-'));
  const path = join(dir, 'budget.json');
  await writeFile(path, JSON.stringify({ droppedFramePercent: 1, longTasks: null }));

  const budget = await loadBudget(path);
  assert.equal(budget.droppedFramePercent, 1);
  assert.equal(budget.longTasks, null);
  assert.equal(budget.p95FrameMs, DEFAULT_BUDGET.p95FrameMs);
});

test('loadBudget rejects unknown keys and bad values', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'sjp-'));
  const bad = join(dir, 'unknown.json');
  await writeFile(bad, JSON.stringify({ nope: 1 }));
  await assert.rejects(() => loadBudget(bad), /Unknown budget key "nope"/);

  const wrongType = join(dir, 'type.json');
  await writeFile(wrongType, JSON.stringify({ longTasks: 'zero' }));
  await assert.rejects(() => loadBudget(wrongType), /must be a number or null/);

  const notJson = join(dir, 'broken.json');
  await writeFile(notJson, '{ oops');
  await assert.rejects(() => loadBudget(notJson), /not valid JSON/);

  await assert.rejects(() => loadBudget(join(dir, 'missing.json')), /Cannot read budget file/);
});

test('describeChecks documents every default budget key', () => {
  const documented = describeChecks().map((c) => c.key).sort();
  assert.deepEqual(documented, Object.keys(DEFAULT_BUDGET).sort());
});

test('medianRun picks a real run, not an average', () => {
  const runs = [3, 1, 9].map((percent) => ({
    ...smoothAnalysis,
    frames: { ...smoothAnalysis.frames, droppedFramePercent: percent },
  }));
  const median = medianRun(runs);
  assert.equal(median.frames.droppedFramePercent, 3);
  assert.equal(median.meta.runs, 3);
  assert.deepEqual(median.meta.spread, { min: 1, max: 9 });
});

test('every reporter renders a non-empty report', () => {
  const report = evaluateBudget(jankyAnalysis, DEFAULT_BUDGET);
  for (const [name, render] of Object.entries(reporters)) {
    const output = render(jankyAnalysis, report);
    assert.equal(typeof output, 'string', name);
    assert.ok(output.length > 200, name);
  }
});

test('the json reporter emits valid, budget-aware JSON', () => {
  const report = evaluateBudget(jankyAnalysis, DEFAULT_BUDGET);
  const parsed = JSON.parse(reporters.json(jankyAnalysis, report));
  assert.equal(parsed.tool, 'scroll-jank-profiler');
  assert.equal(parsed.passed, false);
  assert.equal(parsed.frames.droppedFramePercent, 20);
  assert.equal(parsed.frames.frames, undefined, 'per-frame detail is omitted by default');
});

test('the html reporter is self-contained and escapes page content', () => {
  const report = evaluateBudget(jankyAnalysis, DEFAULT_BUDGET);
  const output = reporters.html(jankyAnalysis, report);
  assert.match(output, /^<!doctype html>/);
  assert.ok(!/<script/i.test(output), 'no scripts in the report');
  assert.ok(!/<link\s/i.test(output), 'no external stylesheets');
  assert.ok(!/\bsrc=/i.test(output), 'no external subresources');
  assert.ok(!/@import/i.test(output), 'no CSS imports');
  assert.match(output, /<style>/, 'styles are inlined');
});

test('the html reporter escapes untrusted page content', () => {
  const evil = {
    ...jankyAnalysis,
    meta: { ...jankyAnalysis.meta, url: 'http://x/"><img onerror=alert(1)>' },
  };
  const output = reporters.html(evil, evaluateBudget(evil, DEFAULT_BUDGET));
  assert.ok(!output.includes('<img onerror'), 'markup from the page is escaped');
  assert.match(output, /&lt;img onerror/);
});

test('the markdown reporter uses links rather than bare URLs for checks', () => {
  const report = evaluateBudget(jankyAnalysis, DEFAULT_BUDGET);
  const output = reporters.markdown(jankyAnalysis, report);
  assert.match(output, /\[Dropped frames\]\(https:\/\/www\.css-scroll-driven\.com/);
  assert.match(output, /Budget exceeded/);
});
