import assert from 'node:assert/strict';
import { test } from 'node:test';
import { analyzeAnimations } from '../src/analyze/animations.js';
import { classifyProperty, suggestAlternative } from '../src/analyze/properties.js';
import { fixture } from './helpers.mjs';

const animations = fixture('animations.json');

test('classifies compositor-safe properties', () => {
  for (const prop of ['transform', 'opacity', 'translate', 'rotate', 'scale']) {
    assert.equal(classifyProperty(prop).impact, 'safe', prop);
  }
});

test('classifies layout- and paint-triggering properties', () => {
  assert.equal(classifyProperty('width').impact, 'layout');
  assert.equal(classifyProperty('top').impact, 'layout');
  assert.equal(classifyProperty('margin-left').impact, 'layout');
  assert.equal(classifyProperty('box-shadow').impact, 'paint');
  assert.equal(classifyProperty('background-position').impact, 'paint');
});

test('flags filter as a caveat rather than a hard failure', () => {
  const verdict = classifyProperty('filter');
  assert.equal(verdict.impact, 'caveat');
  assert.match(verdict.note, /layer|raster/i);
});

test('normalises property names before classifying', () => {
  assert.equal(classifyProperty('  WIDTH ').property, 'width');
});

test('unknown properties are not reported as hazards', () => {
  assert.equal(classifyProperty('--custom-thing').impact, 'unknown');
});

test('counts animations, scroll-driven ones and compositor-safe ones', () => {
  const stats = analyzeAnimations(animations);
  assert.equal(stats.total, 6);
  assert.equal(stats.scrollDriven, 5);
  assert.equal(stats.compositorAccelerated, 2);
});

test('counts each offending animation once but reports every bad property', () => {
  const stats = analyzeAnimations(animations);
  assert.equal(stats.nonCompositorCount, 4);
  assert.equal(stats.findings.length, 8);
  const properties = stats.findings.map((f) => f.property);
  assert.deepEqual(
    [...properties].sort(),
    [
      'background-position',
      'box-shadow',
      'filter',
      'height',
      'left',
      'margin-left',
      'top',
      'width',
    ]
  );
});

test('findings are ordered layout first, caveats last', () => {
  const impacts = analyzeAnimations(animations).findings.map((f) => f.impact);
  assert.equal(impacts[0], 'layout');
  assert.equal(impacts.at(-1), 'caveat');
});

test('findings carry the selector and a suggested fix', () => {
  const stats = analyzeAnimations(animations);
  const topFinding = stats.findings.find((f) => f.property === 'top');
  assert.equal(topFinding.selector, 'div.slider');
  assert.equal(topFinding.scrollDriven, true);
  assert.match(topFinding.fix, /translate/);
});

test('animations with only safe properties produce no findings', () => {
  const stats = analyzeAnimations([
    { name: 'fade', selector: '.x', properties: ['opacity', 'transform'], scrollDriven: true },
  ]);
  assert.equal(stats.nonCompositorCount, 0);
  assert.equal(stats.findings.length, 0);
});

test('handles missing or malformed input safely', () => {
  assert.equal(analyzeAnimations(undefined).total, 0);
  assert.equal(analyzeAnimations([{ name: 'x' }]).findings.length, 0);
});

test('suggests transform alternatives only where one exists', () => {
  assert.match(suggestAlternative('left'), /translate/);
  assert.match(suggestAlternative('width'), /scale/);
  assert.equal(suggestAlternative('transform'), undefined);
});
