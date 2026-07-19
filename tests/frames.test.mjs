import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeFrames, extractFrames, longestStall } from '../src/analyze/frames.js';
import { fixture } from './helpers.mjs';

const janky = fixture('janky-trace.json');
const smooth = fixture('smooth-trace.json');

test('extracts frames from PipelineReporter spans', () => {
  const { frames, source } = extractFrames(janky);
  assert.equal(source, 'PipelineReporter');
  assert.equal(frames.length, 10);
  assert.equal(frames[0].durationMs, 10);
  assert.equal(frames[0].state, 'presented');
});

test('classifies dropped and partially presented frames', () => {
  const stats = analyzeFrames(janky);
  assert.equal(stats.totalFrames, 10);
  assert.equal(stats.droppedFrames, 1);
  assert.equal(stats.partialFrames, 1);
  assert.equal(stats.droppedFramePercent, 20);
});

test('reports frame duration percentiles and the worst frame', () => {
  const stats = analyzeFrames(janky);
  assert.equal(stats.p50Ms, 10);
  assert.equal(stats.p95Ms, 40);
  assert.equal(stats.p99Ms, 40);
  assert.equal(stats.worstFrameMs, 40);
  assert.equal(stats.overBudgetFrames, 2);
});

test('longest stall spans over dropped frames', () => {
  const stats = analyzeFrames(janky);
  assert.equal(stats.longestStallMs, 32);
});

test('idle time is not counted as a stall', () => {
  // Two presented frames a whole second apart, with the page explicitly not
  // wanting to draw in between. That is idleness, not jank.
  const frames = [
    { ts: 0, durationMs: 8, state: 'presented' },
    { ts: 500_000, durationMs: 1, state: 'no-update' },
    { ts: 1_000_000, durationMs: 8, state: 'presented' },
  ];
  assert.equal(longestStall(frames), 0);
});

test('a gap spanning dropped frames is a stall', () => {
  const frames = [
    { ts: 0, durationMs: 8, state: 'presented' },
    { ts: 16_000, durationMs: 40, state: 'dropped' },
    { ts: 48_000, durationMs: 8, state: 'presented' },
  ];
  assert.equal(longestStall(frames), 48);
});

test('a smooth trace has no dropped frames', () => {
  const stats = analyzeFrames(smooth);
  assert.equal(stats.totalFrames, 4);
  assert.equal(stats.droppedFramePercent, 0);
  assert.equal(stats.worstFrameMs, 8);
  assert.equal(stats.overBudgetFrames, 0);
});

test('reads the state from the modern frame_reporter payload', () => {
  const events = [
    { ph: 'M', name: 'thread_name', tid: 2, args: { name: 'Compositor' } },
    { ph: 'b', name: 'PipelineReporter', tid: 2, ts: 0, id2: { local: '0x1' }, args: {} },
    {
      ph: 'e',
      name: 'PipelineReporter',
      tid: 2,
      ts: 30000,
      id2: { local: '0x1' },
      args: { frame_reporter: { state: 'STATE_DROPPED', affects_smoothness: true } },
    },
  ];
  const stats = analyzeFrames(events);
  assert.equal(stats.droppedFrames, 1);
  assert.equal(stats.droppedFramePercent, 100);
});

test('STATE_NO_UPDATE_DESIRED frames are excluded, not counted as dropped', () => {
  const idle = (id, ts) => [
    { ph: 'b', name: 'PipelineReporter', tid: 2, ts, id2: { local: id }, args: {} },
    {
      ph: 'e',
      name: 'PipelineReporter',
      tid: 2,
      ts: ts + 1000,
      id2: { local: id },
      args: { frame_reporter: { state: 'STATE_NO_UPDATE_DESIRED' } },
    },
  ];
  const events = [
    { ph: 'M', name: 'thread_name', tid: 2, args: { name: 'Compositor' } },
    ...idle('0x1', 0),
    ...idle('0x2', 16000),
    { ph: 'b', name: 'PipelineReporter', tid: 2, ts: 32000, id2: { local: '0x3' }, args: {} },
    {
      ph: 'e',
      name: 'PipelineReporter',
      tid: 2,
      ts: 40000,
      id2: { local: '0x3' },
      args: { frame_reporter: { state: 'STATE_PRESENTED_ALL' } },
    },
  ];
  const stats = analyzeFrames(events);
  assert.equal(stats.totalFrames, 1, 'only the frame that wanted to update counts');
  assert.equal(stats.droppedFramePercent, 0);
});

test('recognises partial presentation under either state spelling', () => {
  for (const state of ['STATE_PRESENTED_PARTIAL', 'STATE_PRESENTED_PARTIAL_UPDATE']) {
    const events = [
      { ph: 'b', name: 'PipelineReporter', tid: 2, ts: 0, id2: { local: '0x1' }, args: {} },
      {
        ph: 'e',
        name: 'PipelineReporter',
        tid: 2,
        ts: 20000,
        id2: { local: '0x1' },
        args: { frame_reporter: { state } },
      },
    ];
    assert.equal(analyzeFrames(events).partialFrames, 1, state);
  }
});

test('falls back to DrawFrame events when no PipelineReporter is present', () => {
  const events = [
    { ph: 'M', name: 'thread_name', tid: 2, args: { name: 'Compositor' } },
    { ph: 'X', name: 'DrawFrame', tid: 2, ts: 0, dur: 8000 },
    { ph: 'X', name: 'DrawFrame', tid: 2, ts: 16000, dur: 25000 },
  ];
  const stats = analyzeFrames(events);
  assert.equal(stats.source, 'DrawFrame');
  assert.equal(stats.totalFrames, 2);
  assert.equal(stats.partialFrames, 1);
});

test('an empty trace yields zeroed stats rather than throwing', () => {
  const stats = analyzeFrames([]);
  assert.equal(stats.totalFrames, 0);
  assert.equal(stats.droppedFramePercent, 0);
  assert.equal(stats.worstFrameMs, 0);
  assert.equal(longestStall([]), 0);
});
