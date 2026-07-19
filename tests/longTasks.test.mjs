import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeLongTasks } from '../src/analyze/longTasks.js';
import {
  analyzeForcedReflows,
  analyzeStyleRecalcs,
  analyzeThreads,
} from '../src/analyze/mainThread.js';
import { fixture } from './helpers.mjs';

const janky = fixture('janky-trace.json');
const smooth = fixture('smooth-trace.json');

test('detects tasks longer than 50ms on the main thread', () => {
  const stats = analyzeLongTasks(janky);
  assert.equal(stats.count, 1);
  assert.equal(stats.longestMs, 90);
  assert.equal(stats.totalBlockingMs, 40);
});

test('attributes a long task to the script that dominated it', () => {
  const [task] = analyzeLongTasks(janky).tasks;
  assert.equal(task.url, 'http://localhost:8000/app.js');
  assert.equal(task.functionName, 'onScroll');
  assert.equal(task.attributedTo, 'FunctionCall');
});

test('a short-task trace reports no long tasks', () => {
  const stats = analyzeLongTasks(smooth);
  assert.equal(stats.count, 0);
  assert.equal(stats.totalBlockingMs, 0);
  assert.equal(stats.longestMs, 0);
});

test('the long-task threshold is configurable', () => {
  assert.equal(analyzeLongTasks(smooth, { thresholdMs: 2 }).count, 1);
});

test('detects a forced synchronous layout inside a script call', () => {
  const stats = analyzeForcedReflows(janky);
  assert.equal(stats.count, 1);
  assert.equal(stats.totalMs, 12);
  assert.equal(stats.reflows[0].trigger, 'FunctionCall');
  assert.equal(stats.reflows[0].url, 'http://localhost:8000/app.js');
});

test('layout outside a script call is not a forced reflow', () => {
  const events = [
    { ph: 'M', name: 'thread_name', tid: 1, args: { name: 'CrRendererMain' } },
    { ph: 'X', name: 'RunTask', tid: 1, ts: 0, dur: 10000 },
    { ph: 'X', name: 'Layout', tid: 1, ts: 1000, dur: 3000 },
  ];
  assert.equal(analyzeForcedReflows(events).count, 0);
});

test('sums style recalculation cost and affected elements', () => {
  const stats = analyzeStyleRecalcs(janky);
  assert.equal(stats.count, 2);
  assert.equal(stats.totalMs, 8);
  assert.equal(stats.elementsAffected, 160);
  assert.equal(stats.longestMs, 5);
});

test('splits work between main thread and compositor without double counting', () => {
  const threads = analyzeThreads(janky);
  assert.equal(threads.mainThreadMs, 113);
  assert.equal(threads.compositorMs, 5);
  assert.equal(threads.byStage.script, 85);
  assert.equal(threads.byStage.style, 8);
  assert.equal(threads.byStage.layout, 12);
});
