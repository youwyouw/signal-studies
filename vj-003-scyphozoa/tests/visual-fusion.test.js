'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Jelly = require('../body.js');
const Stage = require('../screen.js');

test('Cross-Species radial morph sweeps front and mix cleanly and settles to single-field fast path', () => {
  const m = Jelly.morph(0);
  assert.equal(m.active, false);
  assert.equal(m.a, 0);
  assert.equal(m.b, 0);
  assert.equal(m.front, -1);
  assert.equal(m.mix, 0);

  // Start morph from Aurelia (0) to Alarm (3)
  m.start(0, 3, { dur: 1.2 });
  assert.equal(m.active, true);
  assert.equal(m.a, 0);
  assert.equal(m.b, 3);
  assert.ok(m.front >= 0 && m.front < 0.1, `expected initial front near 0, got ${m.front}`);
  assert.equal(m.mix, 0);

  let prevFront = m.front;
  let prevMix = m.mix;
  let sawMidSeam = false;
  for (let i = 0; i < 60; i++) {
    m.step(1 / 60);
    if (m.active) {
      assert.ok(m.front >= prevFront - 1e-9, `front regressed: ${m.front} < ${prevFront}`);
      assert.ok(m.mix >= prevMix - 1e-9, `mix regressed: ${m.mix} < ${prevMix}`);
      if (m.front > 0.3 && m.front < 0.8) sawMidSeam = true;
      prevFront = m.front;
      prevMix = m.mix;
    }
  }
  assert.equal(sawMidSeam, true, 'expected radial growth front to sweep through the disc');

  // Finish stepping past duration (1.2s total; we stepped 1.0s so step 0.4s more)
  for (let i = 0; i < 30; i++) m.step(1 / 60);

  assert.equal(m.active, false, 'morph should settle after duration');
  assert.equal(m.a, 3);
  assert.equal(m.b, 3);
  assert.equal(m.front, -1, 'settled morph must restore front = -1 single-field fast path');
  assert.equal(m.mix, 0, 'settled morph must restore mix = 0 single-limb fast path');
});

test('Cross-Species morph handles mid-transition retargeting and calm snap cleanly', () => {
  const m = Jelly.morph(1);
  m.start(1, 4, { dur: 1.0 });
  for (let i = 0; i < 20; i++) m.step(1 / 60); // ~0.33s (< half)
  assert.equal(m.active, true);

  // Retarget mid-morph to Phyllorhiza (5)
  m.start(m.active && m.mix > 0.5 ? m.b : m.a, 5, { dur: 1.0 });
  assert.equal(m.active, true);
  assert.equal(m.b, 5);
  assert.ok(m.front >= 0 && m.front < 0.1);

  for (let i = 0; i < 70; i++) m.step(1 / 60);
  assert.equal(m.active, false);
  assert.equal(m.a, 5);
  assert.equal(m.b, 5);
  assert.equal(m.front, -1);

  // Instant snap (calm / reduced motion)
  m.start(5, 2, { dur: 1.0 });
  m.snap(2);
  assert.equal(m.active, false);
  assert.equal(m.a, 2);
  assert.equal(m.b, 2);
  assert.equal(m.front, -1);
  assert.equal(m.mix, 0);
});

test('Polar lattice dot count fills complete 192-ray rings while preserving Matrix and Spiral counts', () => {
  assert.equal(Jelly.mixN(0), 3600);
  assert.equal(Math.round(Jelly.mixN(1)), 1368);
  const polarN = Jelly.mixN(2);
  assert.equal(polarN % 192, 0, `Polar dot count (${polarN}) must be an exact multiple of 192 rays`);
  assert.ok(polarN >= 3072 && polarN <= 3600, `expected dense complete Polar lattice, got ${polarN}`);
});

test('Species Positive dark-field tints are distinct, restrained, luminance-balanced, and crossfade in place', () => {
  assert.equal(Stage.TINT.length, 6);
  const seen = new Set();
  for (let i = 0; i < 6; i++) {
    const t = Stage.TINT[i];
    assert.equal(t.length, 3);
    const key = t.map(v => v.toFixed(2)).join(',');
    assert.ok(!seen.has(key), `duplicate tint for Species ${i}`);
    seen.add(key);
    for (const c of t) {
      assert.ok(c >= 0.78 && c <= 1.22, `Species ${i} tint channel ${c} exceeds restrained scientific range`);
    }
    const luma = 0.2126 * t[0] + 0.7152 * t[1] + 0.0722 * t[2];
    assert.ok(luma >= 0.94 && luma <= 1.06, `Species ${i} tint luminance ${luma} is unbalanced`);
  }

  const out = [0, 0, 0];
  const ref = Stage.tintAt(out, 0, 3, 0.5);
  assert.equal(ref, out, 'tintAt should mutate and return preallocated out array');
  for (let c = 0; c < 3; c++) {
    const exp = (Stage.TINT[0][c] + Stage.TINT[3][c]) * 0.5;
    assert.ok(Math.abs(out[c] - exp) < 1e-6, `channel ${c} mismatch: ${out[c]} vs ${exp}`);
  }
});

test('Spectral band reader extracts 4 logarithmic bands across sample rates and decays cleanly on silence', () => {
  const sp = Stage.spectrum();

  const makeBins = (sr, fftSize, hz, amp) => {
    const bins = new Uint8Array(fftSize / 2);
    const idx = Math.round(hz / (sr / fftSize));
    if (idx >= 0 && idx < bins.length) bins[idx] = amp;
    if (idx + 1 < bins.length) bins[idx + 1] = Math.round(amp * 0.8);
    return bins;
  };

  // Feed pure 80 Hz tone at 48 kHz -> should light sub band predominantly
  for (let i = 0; i < 20; i++) sp.step(makeBins(48000, 1024, 80, 220), 48000, 1024, 1 / 60);
  assert.ok(sp.sub > 0.35, `expected strong sub band for 80 Hz, got ${sp.sub}`);
  assert.ok(sp.sub > sp.mid * 3 && sp.sub > sp.air * 3, `80 Hz should isolate sub: ${JSON.stringify(sp)}`);

  // Feed 1500 Hz tone at 96 kHz (sample-rate invariant!) -> should light mid band
  sp.reset();
  for (let i = 0; i < 20; i++) sp.step(makeBins(96000, 2048, 1500, 220), 96000, 2048, 1 / 60);
  assert.ok(sp.mid > 0.10, `expected mid band response at 96 kHz, got ${sp.mid}`);
  assert.ok(sp.mid > sp.sub * 3 && sp.mid > sp.air * 3, `1500 Hz should isolate mid: ${JSON.stringify(sp)}`);

  // Feed 6000 Hz tone via fake AnalyserNode.sample() -> reuses single preallocated Uint8Array
  sp.reset();
  let calls = 0;
  let lastBuf = null;
  const fakeAnalyser = {
    fftSize: 1024,
    frequencyBinCount: 512,
    getByteFrequencyData(buf) {
      calls++;
      if (lastBuf) assert.equal(buf, lastBuf, 'spectrum.sample must reuse preallocated Uint8Array');
      lastBuf = buf;
      buf.fill(0);
      const bin = Math.round(6000 / (48000 / 1024));
      for (let k = bin - 4; k <= bin + 4; k++) buf[k] = 200;
    },
  };
  for (let i = 0; i < 20; i++) sp.sample(fakeAnalyser, 48000, 1 / 60);
  assert.equal(calls, 20);
  assert.ok(sp.air > 0.08, `expected air band response for 6 kHz, got ${sp.air}`);

  // Silence decays cleanly toward 0
  const peakAir = sp.air;
  for (let i = 0; i < 60; i++) sp.decay(1 / 60);
  assert.ok(sp.air < peakAir * 0.15, `expected spectral energy to decay on silence: ${sp.air} vs ${peakAir}`);
});

const fs = require('node:fs');
const path = require('node:path');
const { createMainHarness: bootMainHarness, parseHtmlButtons } = require('./helpers/main-harness.js');

const ROOT = path.resolve(__dirname, '..');

test('index.html exposes Polar as the sole new Reading button (shortcut O) with zero extra palette/Spatial knobs', () => {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const buttons = parseHtmlButtons(html);
  const looks = buttons.filter(b => 'data-look' in b.attrs);
  assert.equal(looks.length, 8, `expected 8 Reading buttons, got ${looks.length}`);
  assert.deepEqual(looks.map(b => b.text), ['Film', 'Rays', 'Rings', 'Spiral', 'Matrix', 'Trace', 'Metal', 'Polar']);
  assert.equal(looks[7].attrs['data-look'], '7');
  assert.equal(looks[7].attrs.title, 'O');

  const tones = buttons.filter(b => 'data-tone' in b.attrs);
  assert.equal(tones.length, 2, 'must not add extra palette buttons');
  assert.ok(!buttons.some(b => /spatial|palette|tint|color/i.test(b.text)), 'must not add Spatial or palette toggle buttons');
});

test('main.js: switching Species runs radial cross-Species growth morph and settles back to single-field fast path', () => {
  const h = bootMainHarness();
  h.vj.begin();
  h.stepFrames(5);
  h.resetTurns();

  // Switch from Aurelia (0) to Alarm (3) in Film Reading via key '4'
  h.fireKey('4');
  // Advance past beat quantization so morph triggers
  h.stepFrames(40);
  const mid = h.draws[h.draws.length - 1];
  assert.equal(h.turnsCalled, 0, 'Species-only switch in Film should morph radially without a full-screen E.turn() wipe');
  assert.equal(mid.body.a, 0);
  assert.equal(mid.body.b, 3);
  assert.ok(mid.body.front > 0 && mid.body.front < 1.08, `expected active radial front, got ${mid.body.front}`);
  assert.ok(mid.body.mix > 0 && mid.body.mix < 1, `expected active limb crossfade mix, got ${mid.body.mix}`);

  // Let morph finish (~1.5s)
  h.stepFrames(110);
  const settled = h.draws[h.draws.length - 1];
  assert.equal(settled.body.a, 3);
  assert.equal(settled.body.b, 3);
  assert.equal(settled.body.front, -1, 'settled morph must return to front = -1 fast path');
  assert.equal(settled.body.mix, 0, 'settled morph must return to mix = 0');
});

test('main.js: Polar Reading (key O) activates uLay=2 cleanly and couples two-hand tilt & chord into div and spin', () => {
  const h = bootMainHarness();
  h.vj.begin();
  h.stepFrames(4);

  // Press 'o' for Polar Reading from Film -> should snap straight to lay = 2 once turned
  h.fireKey('o');
  h.stepFrames(45);
  const polarDraw = h.draws[h.draws.length - 1];
  assert.equal(h.vj.now.look, 7);
  assert.ok(polarDraw.body.dots > 0.9, `expected Polar dots active, got ${polarDraw.body.dots}`);
  assert.equal(polarDraw.body.lay, 2, 'entering Polar from non-dot Reading must set lay = 2 immediately');

  // Drive two-hand tilt + chord energy and confirm implicit div and spin modulation
  h.fakeHands.state = 'on';
  h.fakeHands.apart = 0.5;
  h.fakeHands.tilt = 0.8;
  h.fakeHands.list.push(
    { id: 1, x: 0.3, y: 0.5, gap: 0.5, facing: 0, shut: false, wide: true, size: 0.16, age: 1.0 },
    { id: 2, x: 0.7, y: 0.5, gap: 0.5, facing: 0, shut: false, wide: true, size: 0.16, age: 1.0 }
  );
  h.vj.env.chord = 0.8;
  h.stepFrames(35);
  const tilted = h.draws[h.draws.length - 1];
  assert.ok(Math.abs(tilted.body.div) > 0.0001 && Math.abs(tilted.body.div) < 0.002, `expected subtle bounded uDiv, got ${tilted.body.div}`);
  assert.ok(Math.abs(tilted.body.spin) > 0.05 && Math.abs(tilted.body.spin) < 1.0, `expected subtle bounded uSpin, got ${tilted.body.spin}`);
});

test('main.js: S.ear spectral energy modulates packet flow/velocity, membrane turbulence, and Metal standing waves', () => {
  const h = bootMainHarness();
  h.vj.begin();
  // Quiet baseline
  h.stepFrames(30);
  const quiet = h.draws[h.draws.length - 1];
  const quietFlowTDelta = h.draws[h.draws.length - 1].body.flowT - h.draws[h.draws.length - 2].body.flowT;

  // Inject reverb-tail / echo spectral energy into S.ear with zero discrete env triggers
  h.setEarFill((buf, sr, fft) => {
    buf.fill(0);
    for (let i = 1; i < buf.length; i++) {
      const f = i * sr / fft;
      if (f >= 60 && f <= 8000) buf[i] = 190;
    }
  });
  h.vj.env.kick = h.vj.env.tick = h.vj.env.hum = h.vj.env.chord = h.vj.env.hat = 0;
  h.stepFrames(25);
  const wet = h.draws[h.draws.length - 1];
  const wetFlowTDelta = h.draws[h.draws.length - 1].body.flowT - h.draws[h.draws.length - 2].body.flowT;

  assert.ok(wet.body.flow > quiet.body.flow + 0.15, `expected spectral boost to uFlow: ${wet.body.flow} vs ${quiet.body.flow}`);
  assert.ok(wetFlowTDelta > quietFlowTDelta * 1.4, `expected spectral acceleration of packet velocity uFlowT: ${wetFlowTDelta} vs ${quietFlowTDelta}`);
  assert.ok(wet.body.noise > quiet.body.noise + 0.02, `expected spectral micro-turbulence in uNoise: ${wet.body.noise} vs ${quiet.body.noise}`);

  // Switch to Metal Reading (6) and verify spectral standing-wave response even with env.hum = 0
  h.vj.setLook(6);
  h.vj.env.hum = 0;
  h.stepFrames(10);
  const metalDraw = h.draws[h.draws.length - 1];
  assert.ok(metalDraw.metal.hum > 0.002, `expected continuous Metal standing wave from S.ear, got ${metalDraw.metal.hum}`);
  assert.ok(metalDraw.metal.humSpec[0] > 0.4, `expected spectral harmonic order shift in humSpec[0], got ${metalDraw.metal.humSpec[0]}`);
});

test('main.js: Positive tint binds to Species and crossfades on morph while Trace highlights Specimen accurately', () => {
  const h = bootMainHarness();
  h.vj.begin();
  h.vj.setTone(0); // Positive mode
  h.vj.setBody(3); // Alarm
  h.stepFrames(30);
  const alarmDraw = h.draws[h.draws.length - 1];
  assert.equal(alarmDraw.neg, 0);
  for (let c = 0; c < 3; c++) {
    assert.ok(Math.abs(alarmDraw.tint[c] - Stage.TINT[3][c]) < 0.03, `expected Alarm tint on channel ${c}`);
  }

  // Enter Trace Reading (5) while goal.body is Alarm (3)
  h.fireKey('y');
  const bodyBtns = h.allEls.filter(e => 'body' in e.dataset);
  const pressed = bodyBtns.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => +b.dataset.body);
  assert.deepEqual(pressed, [2], 'Trace Reading must highlight Specimen (2), not stale Alarm (3)');
  assert.ok(bodyBtns.every(b => b.disabled), 'Species buttons must be disabled in Trace Reading');

  // Leave Trace back to Film (0) -> original Alarm (3) button highlight restored and re-enabled
  h.fireKey('q');
  const restored = bodyBtns.filter(b => b.getAttribute('aria-pressed') === 'true').map(b => +b.dataset.body);
  assert.deepEqual(restored, [3], 'leaving Trace must restore saved Species highlight (3)');
  assert.ok(bodyBtns.every(b => !b.disabled), 'Species buttons must re-enable after leaving Trace');

  // Morph Alarm (3, cool blue) -> Corona (1, warm amber) and confirm Positive tint crossfades mid-morph
  h.stepFrames(50);
  h.fireKey('2');
  h.stepFrames(45);
  const midTint = h.draws[h.draws.length - 1].tint;
  assert.ok(midTint[0] > Stage.TINT[3][0] + 0.02 && midTint[0] < Stage.TINT[1][0] - 0.02,
    `expected Positive tint R channel to crossfade between Alarm (${Stage.TINT[3][0]}) and Corona (${Stage.TINT[1][0]}), got ${midTint[0]}`);
});

test('main.js: single-hand spatial coupling adds parallax tilt without overwriting pointer drag and injects Metal wave drops', () => {
  const h = bootMainHarness();
  h.vj.begin();
  h.stepFrames(5);

  // Pointer drag to tilt the jellyfish
  const view = h.byId.view;
  view.dispatch('pointerdown', { pointerId: 1, clientX: 400, clientY: 300 });
  view.dispatch('pointermove', { pointerId: 1, clientX: 530, clientY: 430 }); // dx=130 (+0.5 yaw), dy=130 (+0.5 pitch)
  view.dispatch('pointerup', { pointerId: 1, clientX: 530, clientY: 430 });
  h.stepFrames(90);
  const dragOnly = h.draws[h.draws.length - 1].body.tilt.slice();
  assert.ok(dragOnly[0] > 0.45 && dragOnly[1] > 0.45, `expected pointer drag tilt ~0.5, got ${dragOnly}`);

  // Introduce a hand off-center and close to camera -> additive tilt & zoom breathing
  h.fakeHands.state = 'on';
  const hand = { id: 1, x: 0.9, y: 0.1, gap: 0.5, facing: 0, shut: false, wide: true, size: 0.24, age: 1.0 };
  h.fakeHands.list.push(hand);
  h.stepFrames(40);
  const withHand = h.draws[h.draws.length - 1].body;
  assert.ok(withHand.tilt[1] > dragOnly[1] + 0.12, `expected positive additive yaw from hand right: ${withHand.tilt[1]} vs ${dragOnly[1]}`);
  assert.ok(withHand.tilt[0] < dragOnly[0] - 0.10, `expected negative additive pitch from hand high: ${withHand.tilt[0]} vs ${dragOnly[0]}`);
  assert.ok(withHand.zoom > 0.82, `expected subtle zoom increase when hand is close, got ${withHand.zoom}`);

  // Remove hand -> relaxes back to preserved pointer drag baseline (not overwritten!)
  h.fakeHands.list.length = 0;
  h.stepFrames(180);
  const afterLeave = h.draws[h.draws.length - 1].body.tilt;
  assert.ok(Math.abs(afterLeave[0] - dragOnly[0]) < 0.03 && Math.abs(afterLeave[1] - dragOnly[1]) < 0.03,
    `hand exit must preserve pointer drag tilt (${dragOnly}), got (${afterLeave})`);

  // Metal Reading: crisp hand flick injects wave drops into Metal ripple solver
  h.vj.setLook(6);
  const flickHand = { id: 2, x: 0.3, y: 0.5, gap: 0.5, facing: 0, shut: false, wide: true, size: 0.16, age: 0.5 };
  h.fakeHands.list.push(flickHand);
  h.stepFrames(10);
  let totalDrops = 0;
  for (let i = 0; i < 6; i++) {
    flickHand.x += 0.10; // rapid flick velocity (> 2.1 units/s)
    h.stepFrames(1);
    totalDrops += h.draws[h.draws.length - 1].metal.drops.length;
  }
  assert.ok(totalDrops > 0, 'expected hand flick/motion in Metal Reading to inject ripple drops');
});

test('main.js: rapid camera toggle during opening aborts cleanly and hands.onError updates UI', async () => {
  let resolveStart;
  let stopCalls = 0;
  const h = bootMainHarness({
    navigator: { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [] }) } },
    hands: {
      start() {
        this.state = 'opening';
        return new Promise(resolve => { resolveStart = resolve; });
      },
      stop() {
        stopCalls++;
        this.state = 'off';
        if (resolveStart) {
          const r = resolveStart;
          resolveStart = null;
          r(false);
        }
      },
    },
  });
  h.vj.begin();

  // 1) Start camera -> enters 'opening'
  const firstStart = h.vj.camera();
  assert.equal(h.fakeHands.state, 'opening');
  assert.equal(h.byId.cam.textContent, 'Opening');

  // 2) Rapid second toggle while still 'opening' -> must abort, hide monitor, reset UI, announce 'Camera off'
  const secondToggle = await h.vj.camera();
  assert.equal(secondToggle, false);
  assert.equal(stopCalls, 1, 'toggling camera during opening must call hands.stop()');
  assert.equal(h.fakeHands.state, 'off');
  assert.equal(h.byId.mon.hidden, true, 'aborting camera must hide monitor');
  assert.equal(h.byId.side.hidden, true, 'aborting camera must hide #side');
  assert.equal(h.byId.cam.getAttribute('aria-pressed'), 'false');
  assert.equal(h.byId.cam.textContent, 'Camera');
  assert.equal(h.byId.say.textContent, 'Camera off');

  // 3) First cancelled start() settles to false -> must NOT announce 'Camera on' or reactivate UI
  const firstRes = await firstStart;
  assert.equal(firstRes, false, 'cancelled start() must return false from camera()');
  assert.equal(h.byId.say.textContent, 'Camera off', 'cancelled start must not overwrite status with Camera on');
  assert.equal(h.byId.cam.getAttribute('aria-pressed'), 'false');
  assert.equal(h.byId.side.hidden, true);

  // 4) Subsequent successful camera start restores monitor and activates UI
  h.fakeHands.start = async function () { this.state = 'on'; return true; };
  const restarted = await h.vj.camera();
  assert.equal(restarted, true);
  assert.equal(h.byId.cam.getAttribute('aria-pressed'), 'true');
  assert.equal(h.byId.mon.hidden, false);
  assert.equal(h.byId.side.hidden, false);
  assert.equal(h.byId.say.textContent, 'Camera on');

  // 5) Runtime/GPU-fallback error invokes hands.onError -> UI updates cleanly instead of staying stale
  assert.equal(typeof h.fakeHands.onError, 'function', 'main.js must wire hands.onError');
  h.fakeHands.state = 'off';
  h.fakeHands.onError(new Error('cpu init failed'));
  assert.equal(h.byId.mon.hidden, true, 'hands.onError must hide monitor');
  assert.equal(h.byId.side.hidden, true, 'hands.onError must hide #side');
  assert.equal(h.byId.cam.getAttribute('aria-pressed'), 'false', 'hands.onError must clear #cam aria-pressed');
  assert.match(h.byId.say.textContent, /stopped|hand tracking/i);
});

test('main.js: Line in reads post-FX S.ear spectrum rather than bypassing to raw ext.an', async () => {
  const fakeStream = { getTracks: () => [{ stop() {} }] };
  const h = bootMainHarness({
    navigator: {
      mediaDevices: {
        getUserMedia: async () => fakeStream,
      },
    },
  });
  h.vj.begin();

  // Click Line in button and await async getUserMedia setup
  h.byId.line.click();
  await new Promise(r => setTimeout(r, 10));
  assert.equal(h.vj.ext.from, 'line', 'expected Line in to be active');
  assert.ok(h.vj.ext.an && h.vj.S && h.vj.S.ear, 'expected both ext.an and post-FX S.ear analysers');
  assert.notEqual(h.vj.ext.an, h.vj.S.ear);

  // Fill ONLY post-FX S.ear with reverb/echo tail energy while raw ext.an is silent
  h.setEarFill((buf, sr, fft, an) => {
    buf.fill(0);
    if (an === h.vj.S.ear) {
      for (let i = 1; i < buf.length; i++) {
        const f = i * sr / fft;
        if (f >= 80 && f <= 6000) buf[i] = 200;
      }
    }
  });

  h.analyserSamples.length = 0;
  h.stepFrames(20);
  assert.ok(
    h.analyserSamples.includes(h.vj.S.ear),
    'Line in must sample post-FX S.ear for visual spectral reactivity'
  );
  assert.ok(
    h.vj.spec.mid > 0.15 && h.vj.spec.low > 0.15,
    `expected S.ear Dub-FX tail to drive visual spectrum during Line in, got ${JSON.stringify(h.vj.spec)}`
  );
});
