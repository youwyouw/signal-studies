'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Gel = require('../gel.js');

test('Liquid Metal Simulation seam: resting disc stays finite, centered, and calm', () => {
  const gel = Gel.make(21);

  // 21 concentric hex rings around center -> 1 + 3 * 21 * 22 = 1387 particles
  assert.equal(gel.N, 1387);
  assert.ok(Math.abs(gel.RMAX - 0.945) < 1e-6);

  for (let step = 0; step < 10; step++) {
    gel.step(1 / 60);
  }

  for (let i = 0; i < gel.N; i++) {
    assert.ok(Number.isFinite(gel.x[i]) && Number.isFinite(gel.y[i]), `non-finite position at particle ${i}`);
    assert.ok(Math.hypot(gel.x[i], gel.y[i]) < 1.2, `particle ${i} escaped resting disc`);
  }
  assert.ok(Math.hypot(gel.cx, gel.cy) < 0.02, `expected center near origin, got (${gel.cx}, ${gel.cy})`);
  assert.ok(gel.energy < 0.05, `expected low resting energy, got ${gel.energy}`);
});

test('Liquid Metal Simulation seam: muscle contraction adds kinetic energy and reset restores rest state', () => {
  const gel = Gel.make(8);
  assert.equal(gel.N, 1 + 3 * 8 * 9);

  gel.muscle = (u, a) => 1 - 0.25 * u * u * (0.7 + 0.3 * Math.cos(a));
  for (let step = 0; step < 8; step++) {
    gel.step(1 / 60);
  }
  assert.ok(Number.isFinite(gel.energy) && gel.energy > 0.05, `expected nonzero muscle energy, got ${gel.energy}`);

  gel.reset();
  assert.equal(gel.angle, 0);
  for (let i = 0; i < gel.N; i++) {
    assert.equal(gel.x[i], gel.qx[i]);
    assert.equal(gel.y[i], gel.qy[i]);
    assert.equal(gel.vx[i], 0);
    assert.equal(gel.vy[i], 0);
  }
});

test('Liquid Metal Simulation seam: asymmetric contraction stays bounded and relaxes toward rest', () => {
  const gel = Gel.make(10);
  gel.muscle = (u, a) => 1 - 0.30 * u * u * Math.max(0, Math.cos(a - 0.7));

  for (let step = 0; step < 24; step++) {
    gel.step(1 / 60);
  }

  let meanR = 0;
  for (let i = 0; i < gel.N; i++) {
    assert.ok(Number.isFinite(gel.x[i]) && Number.isFinite(gel.y[i]), `non-finite pos at ${i}`);
    assert.ok(Number.isFinite(gel.vx[i]) && Number.isFinite(gel.vy[i]), `non-finite vel at ${i}`);
    const r = Math.hypot(gel.x[i], gel.y[i]);
    assert.ok(r < 1.35, `particle ${i} escaped under contraction: r=${r}`);
    meanR += r;
  }
  meanR /= gel.N;
  assert.ok(meanR > 0.35 && meanR < 0.95, `unexpected mean radius under contraction: ${meanR}`);
  assert.ok(Math.hypot(gel.cx, gel.cy) < 0.2, `center of mass drifted excessively: (${gel.cx}, ${gel.cy})`);

  // Remove muscle forcing and verify elastic shape-memory relaxation
  gel.muscle = null;
  for (let step = 0; step < 90; step++) {
    gel.step(1 / 60);
  }
  assert.ok(gel.energy < 0.08, `expected relaxed low energy, got ${gel.energy}`);
  assert.ok(Math.hypot(gel.cx, gel.cy) < 0.03, `expected center to return near origin, got (${gel.cx}, ${gel.cy})`);
});

test('Liquid Metal Simulation seam: compressed particles rebound smoothly under pressure', () => {
  const gel = Gel.make(8);
  for (let i = 0; i < gel.N; i++) {
    gel.x[i] = gel.qx[i] * 0.78;
    gel.y[i] = gel.qy[i] * 0.78;
  }

  const maxR = () => {
    let m = 0;
    for (let i = 0; i < gel.N; i++) m = Math.max(m, Math.hypot(gel.x[i], gel.y[i]));
    return m;
  };
  const before = maxR();
  for (let step = 0; step < 30; step++) {
    gel.step(1 / 60);
  }
  const after = maxR();

  assert.ok(after > before + 0.10, `expected pressure rebound from ${before}, got ${after}`);
  assert.ok(after < 1.15, `expected bounded rebound radius, got ${after}`);
  for (let i = 0; i < gel.N; i++) {
    assert.ok(Number.isFinite(gel.x[i]) && Number.isFinite(gel.y[i]), `non-finite pos after rebound at ${i}`);
  }
});

test('Liquid Metal Simulation seam: multi-framerate stepping (30/60/120 Hz) remains stable and consistent', () => {
  const runAt = (hz) => {
    const gel = Gel.make(8);
    gel.muscle = (u, a) => 1 - 0.22 * u * u * (0.6 + 0.4 * Math.cos(a * 2));
    const steps = Math.round(hz * 0.5);
    for (let s = 0; s < steps; s++) gel.step(1 / hz);
    let maxR = 0;
    for (let i = 0; i < gel.N; i++) {
      assert.ok(Number.isFinite(gel.x[i]) && Number.isFinite(gel.y[i]), `non-finite at ${hz}Hz`);
      maxR = Math.max(maxR, Math.hypot(gel.x[i], gel.y[i]));
    }
    return { maxR, energy: gel.energy };
  };

  const r30 = runAt(30);
  const r60 = runAt(60);
  const r120 = runAt(120);

  for (const [hz, res] of [[30, r30], [60, r60], [120, r120]]) {
    assert.ok(res.maxR > 0.6 && res.maxR < 1.15, `unexpected maxR at ${hz}Hz: ${res.maxR}`);
    assert.ok(Number.isFinite(res.energy) && res.energy < 2.0, `unstable energy at ${hz}Hz: ${res.energy}`);
  }
  assert.ok(Math.abs(r30.maxR - r60.maxR) < 0.08, `30Hz vs 60Hz radius diverged: ${r30.maxR} vs ${r60.maxR}`);
  assert.ok(Math.abs(r120.maxR - r60.maxR) < 0.08, `120Hz vs 60Hz radius diverged: ${r120.maxR} vs ${r60.maxR}`);
});
