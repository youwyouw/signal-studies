'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const Lesson = require('../lesson.js');
const { createFakeLessonHost } = require('./helpers/fake-lesson-host.js');

test('Tutorial seam: starts at Step 0 (Pinch), advances on completion, and handles Skip', () => {
  const host = createFakeLessonHost();
  const nextCalls = [];
  const endCalls = [];
  const lesson = Lesson.make(host, {
    calm: false,
    next: i => nextCalls.push(i),
    end: done => endCalls.push(done),
  });

  assert.equal(lesson.STEPS.length, 6);
  assert.deepEqual(
    lesson.STEPS.map(s => s.word),
    ['Pinch', 'Turn', 'Fist', 'Open', 'Apart', 'Two fists']
  );

  let beat = 0;
  const rate = 2.14;
  const dt = 0.05;
  const makeState = hand => ({
    dt,
    beat,
    rate,
    hands: hand ? [hand] : [],
    shut: false,
    armed: false,
    turns: 0,
    deep: 0,
    aspect: 4 / 3,
    colour: '#0b0b0b',
  });

  lesson.start(makeState(null));
  assert.equal(lesson.on, true);
  assert.equal(lesson.i, 0);
  assert.equal(host.elements['#lesson'].hidden, false);
  assert.equal(host.elements['#word'].textContent, 'Pinch');
  assert.equal(host.elements['#nth'].textContent, '1/6');

  // Step 0 (Pinch): pinch closed (gap <= 0.17) past hold threshold
  for (let i = 0; i < 12; i++) {
    beat += dt * rate;
    lesson.step(makeState({ gap: 0.1, shut: false, wide: true, turn: 0, x: 0.5, y: 0.5 }));
  }
  assert.ok(lesson.p >= 0.49, `expected first half of Pinch complete, got p=${lesson.p}`);

  // Spread thumb and index wide (gap >= 0.62) past hold + age > 0.9 s
  for (let i = 0; i < 12; i++) {
    beat += dt * rate;
    lesson.step(makeState({ gap: 0.85, shut: false, wide: true, turn: 0, x: 0.5, y: 0.5 }));
  }
  assert.deepEqual(nextCalls, [0], 'expected on.next(0) after completing Pinch');

  // Continue stepping past beat crossing (>0.75 s after win) to enter Step 1 (Turn)
  for (let i = 0; i < 30 && lesson.i === 0; i++) {
    beat += dt * rate;
    lesson.step(makeState({ gap: 0.85, shut: false, wide: true, turn: 0, x: 0.5, y: 0.5 }));
  }
  assert.equal(lesson.i, 1);
  assert.equal(host.elements['#word'].textContent, 'Turn');
  assert.equal(host.elements['#nth'].textContent, '2/6');

  // Clicking Skip stops the tutorial cleanly
  host.elements['#skip'].click();
  assert.equal(lesson.on, false);
  assert.equal(host.elements['#lesson'].hidden, true);
  assert.deepEqual(endCalls, [false]);
});

test('Tutorial seam: Step 1 (Pinch) and Step 2 (Turn) reset hold timers cleanly on release', () => {
  // --- Step 1 (index 0: Pinch) ---
  {
    const host = createFakeLessonHost();
    const nextCalls = [];
    const lesson = Lesson.make(host, {
      calm: false,
      next: i => nextCalls.push(i),
      end: () => {},
    });

    let beat = 0;
    const dt = 0.05;
    const rate = 2.14;
    const step = hand => {
      beat += dt * rate;
      lesson.step({
        dt, beat, rate,
        hands: hand ? [hand] : [],
        shut: false, armed: false, turns: 0, deep: 0, aspect: 4 / 3, colour: '#0b0b0b',
      });
    };

    lesson.start({ dt: 0, beat: 0, rate, hands: [], shut: false, armed: false, turns: 0, deep: 0, aspect: 4 / 3, colour: '#0b0b0b' });

    // Complete first half (pinch closed) and pass age > 0.9 s
    for (let i = 0; i < 20; i++) step({ gap: 0.1, shut: false, wide: true, turn: 0, x: 0.5, y: 0.5 });
    assert.ok(lesson.p >= 0.49 && nextCalls.length === 0);

    // Repeated brief wide spreads (1 frame = 0.05 s < 0.08 s hold threshold) separated by release (gap = 0.35)
    // must NEVER accumulate to satisfy the 0.08 s hold requirement.
    for (let cycle = 0; cycle < 6; cycle++) {
      step({ gap: 0.85, shut: false, wide: true, turn: 0, x: 0.5, y: 0.5 });
      step({ gap: 0.35, shut: false, wide: true, turn: 0, x: 0.5, y: 0.5 });
    }
    assert.deepEqual(nextCalls, [], 'brief Pinch spread touches must not accumulate across releases');

    // A continuous spread held past 0.08 s completes Step 1 cleanly
    step({ gap: 0.85, shut: false, wide: true, turn: 0, x: 0.5, y: 0.5 });
    step({ gap: 0.85, shut: false, wide: true, turn: 0, x: 0.5, y: 0.5 });
    assert.deepEqual(nextCalls, [0], 'continuous Pinch spread past hold threshold must complete Step 1');
  }

  // --- Step 2 (index 1: Turn) ---
  {
    const host = createFakeLessonHost();
    const nextCalls = [];
    const lesson = Lesson.make(host, {
      calm: false,
      next: i => nextCalls.push(i),
      end: () => {},
    });

    let beat = 0;
    const dt = 0.06;
    const rate = 2.14;
    const step = hand => {
      beat += dt * rate;
      lesson.step({
        dt, beat, rate,
        hands: hand ? [hand] : [],
        shut: false, armed: false, turns: 0, deep: 0, aspect: 4 / 3, colour: '#0b0b0b',
      });
    };

    lesson.start({ dt: 0, beat: 0, rate, hands: [], shut: false, armed: false, turns: 0, deep: 0, aspect: 4 / 3, colour: '#0b0b0b' });
    lesson.enter(1, { beat: 0, turns: 0 });

    // Establish initial side (+1, turn = +0.7 for > 0.20 s)
    for (let i = 0; i < 6; i++) step({ gap: 0.5, shut: false, wide: true, turn: 0.7, x: 0.5, y: 0.5 });
    // Turn to opposite side (turn = -0.7 for > 0.12 s) and pass age > 0.9 s
    for (let i = 0; i < 14; i++) step({ gap: 0.5, shut: false, wide: true, turn: -0.7, x: 0.5, y: 0.5 });
    assert.ok(lesson.p >= 0.49 && nextCalls.length === 0);

    // Repeated brief turns back (1 frame = 0.06 s < 0.10 s hold threshold) separated by releasing to neutral (0)
    // must NEVER accumulate to satisfy the 0.10 s hold requirement.
    for (let cycle = 0; cycle < 6; cycle++) {
      step({ gap: 0.5, shut: false, wide: true, turn: 0.7, x: 0.5, y: 0.5 });
      step({ gap: 0.5, shut: false, wide: true, turn: 0.0, x: 0.5, y: 0.5 });
    }
    assert.deepEqual(nextCalls, [], 'brief Turn-back touches must not accumulate across releases');

    // Continuous turn back held past 0.10 s completes Step 2 cleanly
    step({ gap: 0.5, shut: false, wide: true, turn: 0.7, x: 0.5, y: 0.5 });
    step({ gap: 0.5, shut: false, wide: true, turn: 0.7, x: 0.5, y: 0.5 });
    assert.deepEqual(nextCalls, [1], 'continuous Turn back past hold threshold must complete Step 2');
  }
});

test('Tutorial seam: Step 3 (Fist) completes reliably despite post-Surface depth floor or suspended audio, and resets on release', () => {
  const runFistScenario = ({ deepValue, label }) => {
    const host = createFakeLessonHost();
    const nextCalls = [];
    const lesson = Lesson.make(host, {
      calm: false,
      next: i => nextCalls.push(i),
      end: () => {},
    });

    let beat = 0;
    const dt = 0.05;
    const rate = 2.14;
    const fistHand = { gap: 0.1, shut: true, wide: false, turn: 0, x: 0.5, y: 0.5 };
    const openHand = { gap: 0.8, shut: false, wide: true, turn: 0, x: 0.5, y: 0.5 };

    lesson.start({ dt: 0, beat: 0, rate, hands: [], shut: false, armed: false, turns: 0, deep: 0, aspect: 4 / 3, colour: '#0b0b0b' });
    lesson.enter(2, { beat: 0, turns: 0 });

    // Brief fist pulses separated by opening hand must NOT accumulate into completion
    for (let cycle = 0; cycle < 4; cycle++) {
      for (let i = 0; i < 16; i++) { // 0.8 s fist
        beat += dt * rate;
        lesson.step({ dt, beat, rate, hands: [fistHand], shut: true, armed: false, turns: 0, deep: deepValue, aspect: 4 / 3, colour: '#0b0b0b' });
      }
      for (let i = 0; i < 4; i++) { // release
        beat += dt * rate;
        lesson.step({ dt, beat, rate, hands: [openHand], shut: false, armed: false, turns: 0, deep: 0, aspect: 4 / 3, colour: '#0b0b0b' });
      }
    }
    assert.deepEqual(nextCalls, [], `${label}: brief repeated fists must not accumulate`);

    // Holding a continuous fist completes Step 3 within 2.5 s even when deep is floor-capped / 0
    for (let i = 0; i < 50 && nextCalls.length === 0; i++) {
      beat += dt * rate;
      lesson.step({ dt, beat, rate, hands: [fistHand], shut: true, armed: false, turns: 0, deep: deepValue, aspect: 4 / 3, colour: '#0b0b0b' });
    }
    assert.deepEqual(nextCalls, [2], `${label}: sustained fist must complete Step 3`);
  };

  // Case A: post-Surface 2-bar floor caps deep at 0.22
  runFistScenario({ deepValue: 0.22, label: 'post-Surface 0.22 depth floor' });
  // Case B: suspended AudioContext leaves deep stuck at 0
  runFistScenario({ deepValue: 0, label: 'suspended AudioContext (deep=0)' });
});

test('Tutorial seam: beat-crossing transition uses stored previous beat under frame jitter', () => {
  const host = createFakeLessonHost();
  const nextCalls = [];
  const lesson = Lesson.make(host, {
    calm: false,
    next: i => nextCalls.push(i),
    end: () => {},
  });

  const rate = 2.14;
  const openHand = { gap: 0.85, shut: false, wide: true, turn: 0, x: 0.5, y: 0.5 };
  const makeState = (dt, beat) => ({
    dt, beat, rate,
    hands: [openHand],
    shut: false, armed: false, turns: 0, deep: 0, aspect: 4 / 3, colour: '#0b0b0b',
  });

  // Start directly on Step 3 (Open) which completes once age > 0.9 s with open hand and deep < 0.10
  lesson.start(makeState(0, 0));
  lesson.enter(3, { beat: 0, turns: 0 });

  // Win Step 3 at age = 1.0 s, beat = 2.0
  for (let i = 1; i <= 20; i++) lesson.step(makeState(0.05, i * 0.1));
  assert.deepEqual(nextCalls, [3]);
  assert.equal(lesson.i, 3);

  // Advance past the 0.75 s post-win settle delay to beat = 4.02 without crossing an integer beat after settle
  for (let i = 1; i <= 16; i++) lesson.step(makeState(0.05, 4.01 + i * 0.0005));
  assert.equal(lesson.i, 3, 'must remain on Step 3 before next integer beat crossing');

  // Jitter case 1: large dt (0.04 => dt*rate = 0.0856) while beat stays inside beat 4 (4.018 -> 4.03)
  // Old estimate floor(4.03 - 0.0856)=3 != 4 would falsely advance; stored lastBeat must NOT advance.
  lesson.step(makeState(0.04, 4.03));
  assert.equal(lesson.i, 3, 'large dt without actual integer beat crossing must not falsely advance');

  // Move right up to 4.98 (still inside beat 4)
  lesson.step(makeState(0.016, 4.98));
  assert.equal(lesson.i, 3);

  // Jitter case 2: tiny dt (0.004 => dt*rate = 0.00856) while beat jumps from 4.98 -> 5.05
  // Old estimate floor(5.05 - 0.00856)=5 == 5 would MISS the crossing; stored lastBeat MUST advance.
  lesson.step(makeState(0.004, 5.05));
  assert.equal(lesson.i, 4, 'actual integer beat crossing with small dt must advance immediately');
});

const path = require('node:path');
const net = require('node:net');
const { execFileSync } = require('node:child_process');
const { createMainHarness } = require('./helpers/main-harness.js');

const ROOT = path.resolve(__dirname, '..');

test('Mobile ergonomics: index.html has collapsible panel toggle and main.js supports two-finger pinch (Intensity) and hold (Sink)', () => {
  const h = createMainHarness({
    width: 390,
    height: 844,
    navigator: { userAgent: 'node-test', platform: 'iPhone', maxTouchPoints: 5 },
  });
  h.vj.begin();
  h.stepFrames(5);

  // Mobile panel collapse/expand toggle exists and toggles folded state
  const fold = h.byId['fold'];
  const panel = h.byId['panel'];
  assert.ok(fold, 'expected mobile collapse toggle button #fold in index.html');
  assert.equal(panel.classList.contains('folded'), false);
  fold.click();
  assert.equal(panel.classList.contains('folded'), true);
  assert.equal(fold.getAttribute('aria-expanded'), 'false');
  fold.click();
  assert.equal(panel.classList.contains('folded'), false);
  assert.equal(fold.getAttribute('aria-expanded'), 'true');

  const view = h.byId['view'];
  const forceSlider = h.byId['k-force'];
  const sinkBtn = h.byId['sink'];

  // 1. Single-finger tap fires contraction (env.burst rises)
  h.vj.env.burst = 0;
  view.dispatch('pointerdown', { pointerId: 1, clientX: 200, clientY: 400 });
  view.dispatch('pointerup', { pointerId: 1, clientX: 202, clientY: 401 });
  assert.ok(h.vj.env.burst >= 0.45, `single-finger tap should trigger contraction burst, got ${h.vj.env.burst}`);

  // 2. Single-finger drag tilts jellyfish without firing tap contraction
  h.vj.env.burst = 0;
  h.stepFrames(30); // allow burst to decay
  h.vj.env.burst = 0;
  view.dispatch('pointerdown', { pointerId: 2, clientX: 150, clientY: 300 });
  view.dispatch('pointermove', { pointerId: 2, clientX: 260, clientY: 380 });
  view.dispatch('pointerup', { pointerId: 2, clientX: 260, clientY: 380 });
  h.stepFrames(30);
  assert.equal(h.vj.env.burst, 0, 'single-finger drag must not trigger tap contraction');
  assert.ok(Math.abs(h.vj.shown.body.tilt[1]) > 0.2, `single-finger drag should tilt body, got ${h.vj.shown.body.tilt}`);

  // 3. Two-finger pinch spread increases Intensity (knob.force + #k-force) with no spurious tap contraction on lift
  const startForce = h.vj.knob.force;
  h.vj.env.burst = 0;
  view.dispatch('pointerdown', { pointerId: 10, clientX: 160, clientY: 400 });
  view.dispatch('pointerdown', { pointerId: 11, clientX: 230, clientY: 400 }); // initial dist = 70
  view.dispatch('pointermove', { pointerId: 10, clientX: 100, clientY: 400 });
  view.dispatch('pointermove', { pointerId: 11, clientX: 290, clientY: 400 }); // dist = 190 (+120 px)
  assert.ok(h.vj.knob.force > startForce + 0.25, `two-finger spread must raise Intensity, got ${h.vj.knob.force} from ${startForce}`);
  assert.ok(Math.abs(Number(forceSlider.value) - h.vj.knob.force * 100) < 0.5, '#k-force slider must sync with two-finger pinch');
  // Lift one finger then the other: neither must trigger tap contraction
  view.dispatch('pointerup', { pointerId: 11, clientX: 290, clientY: 400 });
  view.dispatch('pointerup', { pointerId: 10, clientX: 100, clientY: 400 });
  assert.equal(h.vj.env.burst, 0, 'lifting fingers after two-finger pinch must not fire spurious tap contraction');

  // 4. Two-finger stationary hold engages Sink and releases cleanly when < 2 pointers remain
  view.dispatch('pointerdown', { pointerId: 20, clientX: 150, clientY: 420 });
  view.dispatch('pointerdown', { pointerId: 21, clientX: 240, clientY: 420 });
  h.stepFrames(25, 1 / 60); // ~0.42 s stationary hold
  h.vj.control();
  assert.equal(sinkBtn.classList.contains('down'), true, 'two-finger stationary hold must engage Sink');
  assert.equal(h.vj.S.sink, 1, 'two-finger hold must set S.sink = 1');

  // Lifting one finger immediately releases Sink
  view.dispatch('pointerup', { pointerId: 21, clientX: 240, clientY: 420 });
  h.stepFrames(2, 1 / 60);
  h.vj.control();
  assert.equal(sinkBtn.classList.contains('down'), false, 'releasing below 2 pointers must disengage Sink');
  assert.equal(h.vj.S.sink, 0, 'releasing below 2 pointers must clear S.sink');
  view.dispatch('pointerup', { pointerId: 20, clientX: 150, clientY: 420 });
  assert.equal(h.vj.env.burst, 0, 'lifting last finger after two-finger hold must not trigger tap contraction');
});

test('Helper server (serve.py): binds before opening browser and exits non-zero cleanly on port conflict', async () => {
  const blocker = net.createServer();
  await new Promise(resolve => blocker.listen(0, '127.0.0.1', resolve));
  const { port } = blocker.address();
  try {
    let failed = false;
    let stderr = '';
    try {
      execFileSync('python3', [path.join(ROOT, 'serve.py'), String(port)], {
        env: Object.assign({}, process.env, { BROWSER: 'false' }),
        stdio: ['ignore', 'pipe', 'pipe'],
        timeout: 4000,
      });
    } catch (err) {
      failed = true;
      stderr = String(err.stderr || '');
      assert.notEqual(err.status, 0, 'serve.py must exit non-zero on port conflict');
    }
    assert.equal(failed, true, 'serve.py must fail cleanly when port is already occupied');
    assert.match(stderr, /already in use|bind|address/i, `expected clean port-conflict error on stderr, got: ${stderr}`);
  } finally {
    await new Promise(resolve => blocker.close(resolve));
  }
});
