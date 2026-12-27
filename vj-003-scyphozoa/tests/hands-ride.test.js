'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const Hands = require('../hands.js');
const Ride = require('../ride.js');
const { makeHandFrame } = require('./helpers/synthetic-hand.js');

const HANDS_SRC = fs.readFileSync(path.resolve(__dirname, '../hands.js'), 'utf8');
const WORKER_SRC = fs.readFileSync(path.resolve(__dirname, '../hand/worker.js'), 'utf8');

function loadHandsInEnv(env = {}) {
  const sandbox = {
    Math,
    Float32Array,
    Uint8Array,
    Uint32Array,
    DataView,
    ArrayBuffer,
    Array,
    Object,
    Set,
    Map,
    Error,
    Promise,
    performance,
    setTimeout,
    clearTimeout,
    ...env,
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(HANDS_SRC, sandbox, { filename: 'hands.js' });
  return sandbox.window.Hands;
}

function makeFakeStream() {
  let stopped = false;
  const listeners = {};
  const track = {
    get stopped() { return stopped; },
    stop() { stopped = true; },
    addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
    emit(ev) { (listeners[ev] || []).forEach(fn => fn()); },
  };
  return {
    track,
    getTracks() { return [track]; },
    getVideoTracks() { return [track]; },
  };
}

function makeFakeDocument() {
  return {
    createElement(tag) {
      if (tag === 'video') {
        return {
          muted: false,
          playsInline: false,
          srcObject: null,
          readyState: 4,
          videoWidth: 640,
          videoHeight: 480,
          play() { return Promise.resolve(); },
        };
      }
      return {
        width: 0,
        height: 0,
        getContext() { return null; },
      };
    },
  };
}

test('Hand Tracking -> Conditioner: tracks open hand and conditions Intensity', () => {
  const hands = Hands.make();
  const ride = Ride.make();
  const knob = { force: 0.5, colour: 0 };

  let tMs = 1000;
  const dt = 0.02;

  // Feed 30 frames (600 ms) of a wide-open right hand facing palm-forward
  for (let i = 0; i < 30; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.9, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }

  assert.equal(hands.list.length, 1);
  assert.equal(hands.list[0].shut, false);
  assert.equal(hands.list[0].wide, true);
  assert.equal(ride.on, true);
  assert.equal(ride.shut, false);
  assert.ok(ride.force > 0.75, `expected conditioned Intensity to rise toward high gap, got ${ride.force}`);
  assert.ok(knob.force > 0.8, `expected knob.force to follow hand aim, got ${knob.force}`);
});

test('Hand Tracking -> Conditioner: closing a fist engages Dive (Sink) and opening surfaces', () => {
  const hands = Hands.make();
  const ride = Ride.make();
  const knob = { force: 0.5, colour: 0 };

  let tMs = 1000;
  const dt = 0.02;

  // Establish an active open hand past age gate
  for (let i = 0; i < 15; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.8, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  assert.equal(ride.on, true);
  assert.equal(ride.shut, false);

  // Close into a stationary fist for 400 ms -> engages Dive
  for (let i = 0; i < 20; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 0, gap: 0.4, palm: 1, pinchWorld: 0.5 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  assert.equal(hands.list[0].shut, true);
  assert.equal(ride.shut, true);

  // Open wide again for 300 ms -> surfaces
  for (let i = 0; i < 15; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.8, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  assert.equal(hands.list[0].wide, true);
  assert.equal(ride.shut, false);
});

test('Hand Tracking: newly entering hand initializes directly from first-frame measurements', () => {
  const hands = Hands.make();

  // Enter with pinched fingers, back-of-hand facing camera, and closed-ish fist pose
  const frame = makeHandFrame({ x: 0.4, y: 0.6, side: 'Right', open: 0, gap: 0.1, palm: -1, pinchWorld: 0.5 });
  hands.test([frame], 1000);
  hands.step(0.016);

  assert.equal(hands.list.length, 1);
  const h = hands.list[0];
  // First frame must reflect actual measurements immediately, not ramp from neutral defaults (gap=0.5, facing=0, open=1)
  assert.ok(h.gap < 0.25, `expected first-frame pinched gap < 0.25, got ${h.gap}`);
  assert.ok(h.facing < -0.7, `expected first-frame back-of-hand facing < -0.7, got ${h.facing}`);
  assert.ok(h.open < 0.15, `expected first-frame closed open < 0.15, got ${h.open}`);
  assert.ok(h.grip < 0.15, `expected first-frame closed grip < 0.15, got ${h.grip}`);
  assert.equal(h.shut, true, 'expected first-frame fist to register shut immediately');
});

test('Hand Tracking -> Conditioner: crossing two hands preserves handedness identity with zero Tone sign inversion', () => {
  const hands = Hands.make();
  const ride = Ride.make();
  const knob = { force: 0.5, colour: 0 };

  let tMs = 1000;
  const dt = 0.02;

  // Warm up two palm-forward hands (Left at x=0.25, Right at x=0.75) for 20 frames (400 ms) so votes saturate
  for (let i = 0; i < 20; i++) {
    tMs += dt * 1000;
    const fL = makeHandFrame({ x: 0.25, y: 0.5, side: 'Left', open: 1, gap: 0.8, palm: 1 });
    const fR = makeHandFrame({ x: 0.75, y: 0.5, side: 'Right', open: 1, gap: 0.8, palm: 1 });
    hands.test([fL, fR], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  assert.equal(hands.list.length, 2);
  const trackLeft = hands.list[0];
  const trackRight = hands.list[1];
  assert.ok(trackLeft.facing > 0.7 && trackRight.facing > 0.7);

  // Move Left hand from 0.25 -> 0.75 and Right hand from 0.75 -> 0.25, crossing at 0.50 and swapping detection order
  const steps = 40;
  for (let i = 1; i <= steps; i++) {
    tMs += dt * 1000;
    const u = i / steps;
    const xL = 0.25 + 0.50 * u;
    const xR = 0.75 - 0.50 * u;
    const fL = makeHandFrame({ x: xL, y: 0.5, side: 'Left', open: 1, gap: 0.8, palm: 1 });
    const fR = makeHandFrame({ x: xR, y: 0.5, side: 'Right', open: 1, gap: 0.8, palm: 1 });
    // Swap array ordering around and after crossing to simulate arbitrary MediaPipe detection order
    const frameOrder = i >= 18 ? [fR, fL] : [fL, fR];
    hands.test(frameOrder, tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);

    assert.equal(hands.list.length, 2, `expected 2 tracked hands at step ${i}`);
    for (const h of hands.list) {
      assert.ok(h.facing > 0.5, `expected zero Tone sign inversion at step ${i}, got facing=${h.facing}`);
    }
    assert.ok(ride.colour > 0, `expected Conditioner Tone to remain positive at step ${i}, got ${ride.colour}`);
  }

  // After full crossing, the original Left track should now be on the right (x > 0.65) and Right track on the left (x < 0.35)
  assert.ok(trackLeft.x > 0.65, `expected Left track to follow Left hand to right side, got x=${trackLeft.x}`);
  assert.ok(trackRight.x < 0.35, `expected Right track to follow Right hand to left side, got x=${trackRight.x}`);
});

test('Hand Tracking: single-frame handedness misread does not invert Tone or duplicate hand', () => {
  const hands = Hands.make();
  let tMs = 1000;
  const dt = 0.02;

  // Frame 1: Right hand palm forward
  hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.8, palm: 1 })], tMs);
  hands.step(dt);
  assert.ok(hands.list[0].facing > 0.7);

  // Frame 2: 1-frame handedness misread as Left (same physical palm geometry: Right palm = cross > 0)
  tMs += dt * 1000;
  const glitch = makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.8, palm: 1 });
  glitch.side = 'Left';
  hands.test([glitch], tMs);
  hands.step(dt);

  assert.equal(hands.list.length, 1, 'should not spawn duplicate hand on 1-frame handedness glitch');
  assert.ok(hands.list[0].facing > 0.5, `expected facing to stay positive on 1-frame glitch, got ${hands.list[0].facing}`);
});

test('Hand Tracking: 2D and 3D landmarks smooth consistently and frame-rate-independently across 30 Hz and 60 Hz', () => {
  // 1. Frame-rate independence for subtle fingertip adjustment (stationary palm)
  function runSmallStep(hz) {
    const hands = Hands.make();
    const stepMs = 1000 / hz;
    let tMs = 1000;
    const base = makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.2, palm: 1 });
    for (let i = 0; i < Math.round(hz * 0.2); i++) {
      tMs += stepMs;
      hands.test([base], tMs);
      hands.step(stepMs / 1000);
    }
    const startTipX = hands.list[0].p[8];
    const target = makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.26, palm: 1 });
    const targetTipX = (1 - target.p[4 * 3]) * hands.aspect;
    const steps = Math.round(hz * 0.1); // exactly 100 ms
    for (let i = 0; i < steps; i++) {
      tMs += stepMs;
      hands.test([target], tMs);
      hands.step(stepMs / 1000);
    }
    const endTipX = hands.list[0].p[8];
    return (endTipX - startTipX) / (targetTipX - startTipX);
  }

  const prog30 = runSmallStep(30);
  const prog60 = runSmallStep(60);
  assert.ok(
    Math.abs(prog30 - prog60) < 0.08,
    `expected 30 Hz (${prog30.toFixed(3)}) and 60 Hz (${prog60.toFixed(3)}) smoothing progress over 100 ms to match within 0.08`
  );

  // 2. 3D world landmarks are smoothed rather than passed through raw on a 1-frame spike
  const hands3d = Hands.make();
  let tMs = 1000;
  const openF = makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.9, palm: 1, pinchWorld: 0.9 });
  for (let i = 0; i < 10; i++) {
    tMs += 16.67;
    hands3d.test([openF], tMs);
    hands3d.step(1 / 60);
  }
  const beforeTipY = hands3d.list[0].w[12 * 3 + 1];
  const beforePinch = hands3d.list[0].pinch;

  // Inject 1-frame 3D-only spike (2D stays open, 3D jumps to tight pinch + curled fingers)
  const spike3d = makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.9, palm: 1 });
  const closedW = makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 0, gap: 0.1, palm: 1, pinchWorld: 0.1 }).w;
  spike3d.w = closedW;
  tMs += 16.67;
  hands3d.test([spike3d], tMs);
  hands3d.step(1 / 60);

  const afterTipY = hands3d.list[0].w[12 * 3 + 1];
  const rawDeltaY = Math.abs(closedW[12 * 3 + 1] - beforeTipY);
  const smoothedDeltaY = Math.abs(afterTipY - beforeTipY);
  assert.ok(smoothedDeltaY > 0, 'expected smoothed 3D landmarks to move toward new 3D sample');
  assert.ok(smoothedDeltaY < rawDeltaY * 0.7, `expected 3D landmark spike to be smoothed (<70% of raw step), got ${(smoothedDeltaY / rawDeltaY * 100).toFixed(1)}%`);
  assert.ok(hands3d.list[0].pinch > beforePinch - 0.18, `expected 3D pinch spike to be damped by 3D smoothing, got ${hands3d.list[0].pinch}`);

  // 3. Fast fingertip pinch with stationary palm accelerates landmark tracking beyond stationary base rate
  const handsPinch = Hands.make();
  tMs = 1000;
  const openPinch = makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.95, palm: 1 });
  for (let i = 0; i < 10; i++) {
    tMs += 16.67;
    handsPinch.test([openPinch], tMs);
    handsPinch.step(1 / 60);
  }
  const startThumbX = handsPinch.list[0].p[8];
  const endPinch = makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.1, palm: 1 });
  const endThumbX = (1 - endPinch.p[4 * 3]) * handsPinch.aspect;
  for (let i = 1; i <= 6; i++) { // 100 ms rapid pinch with stationary palm
    tMs += 16.67;
    const g = 0.95 - (0.85 * i) / 6;
    handsPinch.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: g, palm: 1 })], tMs);
    handsPinch.step(1 / 60);
  }
  const thumbProgress = (handsPinch.list[0].p[8] - startThumbX) / (endThumbX - startThumbX);
  assert.ok(thumbProgress > 0.72, `expected rapid stationary-palm pinch thumb landmark to cover >72% of travel in 100 ms, got ${(thumbProgress * 100).toFixed(1)}%`);
  // Hold closed 50 ms more: conditioned h.gap settles cleanly below 0.25
  for (let i = 0; i < 3; i++) {
    tMs += 16.67;
    handsPinch.test([endPinch], tMs);
    handsPinch.step(1 / 60);
  }
  assert.ok(handsPinch.list[0].gap < 0.25, `expected pinch gap to settle below 0.25 shortly after rapid pinch, got ${handsPinch.list[0].gap}`);
});

test('Hand Tracking -> Conditioner: moving hand exiting frame drops fist immediately with zero ghost Sink', () => {
  const hands = Hands.make();
  const ride = Ride.make();
  const knob = { force: 0.5, colour: 0 };

  let tMs = 1000;
  const dt = 0.02;

  // Establish open hand past age gate
  for (let i = 0; i < 15; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.4, y: 0.5, side: 'Right', open: 1, gap: 0.8, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  assert.equal(ride.on, true);
  assert.equal(ride.shut, false);

  // Hand sweeps rapidly toward the edge while curling into a fist-like exit pose (v > 0.9)
  for (let i = 1; i <= 10; i++) {
    tMs += dt * 1000;
    const x = 0.4 + 0.05 * i; // 2.5 units/sec > 0.9 velocity gate
    hands.test([makeHandFrame({ x, y: 0.5, side: 'Right', open: 0, gap: 0.4, palm: 1, pinchWorld: 0.5 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  assert.equal(ride.shut, false, 'fast-moving exit hand must not latch Sink while moving');
  assert.equal(hands.list[0].shut, true, 'hand curled on final detected frame before exiting');

  // Hand exits frame: MediaPipe returns empty frames for 400 ms (covering the 320 ms stale-hand persistence window)
  for (let i = 1; i <= 20; i++) {
    tMs += dt * 1000;
    hands.test([], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);

    if (i === 1 && hands.list.length > 0) {
      assert.equal(hands.list[0].shut, false, 'fist detection must drop immediately on first missing frame');
      assert.equal(hands.play().fist, false, 'hands.play().fist must also drop immediately on detection loss');
    }
    assert.equal(ride.shut, false, `ghost Sink must never latch during stale-hand persistence (frame ${i})`);
  }

  // After > 320 ms without detection, stale hand expires deterministically from hands.list
  assert.equal(hands.list.length, 0, 'stale hand should expire after persistence window');
});

test('Hand Tracking -> Conditioner: brief 1-frame detection blink during active Dive does not falsely Surface', () => {
  const hands = Hands.make();
  const ride = Ride.make();
  const knob = { force: 0.5, colour: 0 };

  let tMs = 1000;
  const dt = 0.02;

  for (let i = 0; i < 15; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.8, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  // Hold stationary fist to enter Dive
  for (let i = 0; i < 20; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 0, gap: 0.4, palm: 1, pinchWorld: 0.5 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  assert.equal(ride.shut, true);

  // Brief 2-frame detection blink (40 ms), then fist returns
  for (let i = 0; i < 2; i++) {
    tMs += dt * 1000;
    hands.test([], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
    assert.equal(ride.shut, true, 'brief tracking blink must not falsely Surface an active Dive');
  }
});

test('Hand Tracking: returning to one hand or zero hands resets apart and tilt cleanly without lingering Echo surge', () => {
  const hands = Hands.make();
  let tMs = 1000;
  const dt = 0.02;

  // Hold two hands wide apart and tilted for 500 ms
  for (let i = 0; i < 25; i++) {
    tMs += dt * 1000;
    const fL = makeHandFrame({ x: 0.1, y: 0.25, side: 'Left', open: 1, gap: 0.8, palm: 1 });
    const fR = makeHandFrame({ x: 0.9, y: 0.75, side: 'Right', open: 1, gap: 0.8, palm: 1 });
    hands.test([fL, fR], tMs);
    hands.step(dt);
  }
  assert.ok(hands.apart > 0.85, `expected high two-hand apart, got ${hands.apart}`);
  assert.ok(Math.abs(hands.tilt) > 0.35, `expected nonzero two-hand tilt, got ${hands.tilt}`);

  // Second hand leaves: keep only Left hand for 400 ms until Right expires
  for (let i = 0; i < 20; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.4, y: 0.5, side: 'Left', open: 1, gap: 0.8, palm: 1 })], tMs);
    hands.step(dt);
  }
  assert.equal(hands.list.length, 1);
  assert.equal(hands.apart, 0, `expected apart to reset to 0 on single hand, got ${hands.apart}`);
  assert.equal(hands.tilt, 0, `expected tilt to reset to 0 on single hand, got ${hands.tilt}`);

  // Re-enter Right hand close together and level with Left hand -> zero Echo surge
  for (let i = 0; i < 10; i++) {
    tMs += dt * 1000;
    const fL = makeHandFrame({ x: 0.42, y: 0.5, side: 'Left', open: 1, gap: 0.8, palm: 1 });
    const fR = makeHandFrame({ x: 0.56, y: 0.5, side: 'Right', open: 1, gap: 0.8, palm: 1 });
    hands.test([fL, fR], tMs);
    hands.step(dt);
    assert.ok(hands.apart < 0.05, `expected no lingering apart surge on close re-entry, got ${hands.apart}`);
    assert.ok(Math.abs(hands.tilt) < 0.05, `expected no lingering tilt on level re-entry, got ${hands.tilt}`);
  }

  // Spread wide again, then drop to zero hands -> resets cleanly too
  for (let i = 0; i < 25; i++) {
    tMs += dt * 1000;
    const fL = makeHandFrame({ x: 0.1, y: 0.25, side: 'Left', open: 1, gap: 0.8, palm: 1 });
    const fR = makeHandFrame({ x: 0.9, y: 0.75, side: 'Right', open: 1, gap: 0.8, palm: 1 });
    hands.test([fL, fR], tMs);
    hands.step(dt);
  }
  assert.ok(hands.apart > 0.85);
  for (let i = 0; i < 20; i++) {
    tMs += dt * 1000;
    hands.test([], tMs);
    hands.step(dt);
  }
  assert.equal(hands.list.length, 0);
  assert.equal(hands.apart, 0);
  assert.equal(hands.tilt, 0);
});

test('Hand Tracking: camera frame pacing allows 60 Hz on fast GPUs while preserving single-in-flight backpressure', async () => {
  const framesSent = [];
  let autoReply = true;
  let lastWorker = null;

  class FakeWorker {
    constructor() { lastWorker = this; this.terminated = false; }
    postMessage(msg) {
      if (msg.open) {
        queueMicrotask(() => this.onmessage({ data: { ready: msg.gpu ? 'GPU' : 'CPU' } }));
      } else if (msg.frame) {
        framesSent.push(msg.t);
        if (autoReply) {
          queueMicrotask(() => this.onmessage({ data: { hands: [], ms: 6, t: msg.t } }));
        }
      }
    }
    terminate() { this.terminated = true; }
  }

  const stream = makeFakeStream();
  const HandsEnv = loadHandsInEnv({
    navigator: {
      userAgent: 'Mozilla/5.0 Chrome/120.0.0.0',
      mediaDevices: { getUserMedia: async () => stream },
    },
    document: makeFakeDocument(),
    Worker: FakeWorker,
    OffscreenCanvas: function () {},
    createImageBitmap: async () => ({ close() {} }),
  });

  const hands = HandsEnv.make();
  await hands.start();
  assert.equal(hands.state, 'on');

  // Pump 10 frames at 60 Hz (16.67 ms apart) with fast 6 ms GPU replies
  let t = 1000;
  for (let i = 0; i < 10; i++) {
    hands.pump(t);
    await new Promise(r => setTimeout(r, 0));
    t += 16.67;
  }
  assert.equal(framesSent.length, 10, `expected all 10 60 Hz frames pumped on fast GPU, got ${framesSent.length}`);

  // Single-in-flight backpressure: pause worker replies and pump 5 more frames
  autoReply = false;
  const beforeBackpressure = framesSent.length;
  for (let i = 0; i < 5; i++) {
    hands.pump(t);
    await new Promise(r => setTimeout(r, 0));
    t += 16.67;
  }
  assert.equal(framesSent.length, beforeBackpressure + 1, 'must allow at most 1 in-flight frame when worker is busy');

  // Once worker replies, next frame is accepted
  lastWorker.onmessage({ data: { hands: [], ms: 6, t: framesSent[framesSent.length - 1] } });
  hands.pump(t);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(framesSent.length, beforeBackpressure + 2, 'should pump next frame once in-flight frame completes');

  hands.stop();
});

test('Hand Tracking Worker: GPU-to-CPU fallback closes previous tracker first, caches model, and handles CPU failure cleanly', async () => {
  const events = [];
  const posted = [];
  let fetchCount = 0;
  let failCpu = false;

  const sandbox = {
    Math,
    Uint8Array,
    Uint32Array,
    DataView,
    ArrayBuffer,
    TextEncoder,
    URL,
    Error,
    Promise,
    String,
    performance,
    importScripts() {},
    fetch: async () => {
      fetchCount++;
      return { ok: true, status: 200, arrayBuffer: async () => new ArrayBuffer(8) };
    },
    WebAssembly: {
      compile: async () => ({}),
      Module: {
        customSections: () => [new Uint8Array([1, 2, 3, 4]).buffer],
      },
    },
  };
  sandbox.self = sandbox;
  sandbox.location = { href: 'https://example.test/hand/worker.js' };
  sandbox.postMessage = msg => posted.push(msg);

  vm.createContext(sandbox);
  vm.runInContext(WORKER_SRC, sandbox, { filename: 'hand/worker.js' });

  sandbox.exports.HandLandmarker = {
    createFromOptions: async (_files, opts) => {
      const delegate = opts.baseOptions.delegate;
      events.push(`create:${delegate}`);
      if (delegate === 'CPU' && failCpu) {
        throw new Error('cpu delegate unavailable');
      }
      return {
        delegate,
        close() { events.push(`close:${delegate}`); },
        detectForVideo() { return { landmarks: [], handedness: [], worldLandmarks: [] }; },
      };
    },
  };

  // 1. Initial GPU open
  await sandbox.onmessage({ data: { open: 1, gpu: true } });
  assert.equal(posted.at(-1).ready, 'GPU');
  assert.equal(fetchCount, 1);

  // 2. Fallback GPU -> CPU must close GPU tracker BEFORE creating CPU tracker and reuse packed model
  await sandbox.onmessage({ data: { open: 1, gpu: false } });
  assert.equal(posted.at(-1).ready, 'CPU');
  assert.deepEqual(events, ['create:GPU', 'close:GPU', 'create:CPU']);
  assert.equal(fetchCount, 1, 'fallback should reuse cached packed model instead of re-fetching model.wasm');

  // 3. Failed fallback closes previous tracker and subsequent frame does not emit { hands }
  failCpu = true;
  posted.length = 0;
  await sandbox.onmessage({ data: { open: 1, gpu: false } });
  assert.equal(events.at(-2), 'close:CPU', 'previous tracker must be closed before failed fallback');
  assert.ok(posted.at(-1).fail, 'failed fallback must post { fail }');

  posted.length = 0;
  let frameClosed = false;
  await sandbox.onmessage({ data: { frame: { close() { frameClosed = true; } }, t: 1000 } });
  assert.equal(frameClosed, true, 'frame bitmap must be closed even when tracker is absent');
  assert.equal(posted.length, 1, 'must post only failure message, not trailing { hands }');
  assert.ok(posted[0].fail, 'missing tracker must report { fail }');
});

test('Hand Tracking: GPU-to-CPU fallback failure stops tracking cleanly without a 30 Hz error loop', async () => {
  const framesSent = [];
  const openCalls = [];
  let worker = null;

  class FailingFallbackWorker {
    constructor() { worker = this; this.terminated = false; }
    postMessage(msg) {
      if (msg.open) {
        openCalls.push(msg.gpu);
        if (msg.gpu) {
          queueMicrotask(() => this.onmessage({ data: { ready: 'GPU' } }));
        } else {
          queueMicrotask(() => this.onmessage({ data: { fail: 'cpu init failed' } }));
        }
      } else if (msg.frame) {
        framesSent.push(msg.t);
        queueMicrotask(() => this.onmessage({ data: { hands: [], ms: 95, t: msg.t } }));
      }
    }
    terminate() { this.terminated = true; }
  }

  const stream = makeFakeStream();
  const HandsEnv = loadHandsInEnv({
    navigator: {
      userAgent: 'Mozilla/5.0 Chrome/120.0.0.0',
      mediaDevices: { getUserMedia: async () => stream },
    },
    document: makeFakeDocument(),
    Worker: FailingFallbackWorker,
    OffscreenCanvas: function () {},
    createImageBitmap: async () => ({ close() {} }),
  });

  const hands = HandsEnv.make();
  await hands.start();
  assert.equal(hands.how, 'GPU');

  // Feed slow GPU frames (> 70 ms, > 12 frames) to trigger GPU -> CPU fallback
  let t = 1000;
  for (let i = 0; i < 16; i++) {
    hands.pump(t);
    await new Promise(r => setTimeout(r, 0));
    t += 33;
  }

  assert.deepEqual(openCalls, [true, false], 'expected GPU open followed by CPU fallback open');
  assert.equal(hands.state, 'off', 'failed CPU fallback must transition camera state to off');
  assert.equal(worker.terminated, true, 'broken worker must be terminated on fallback failure');
  assert.equal(stream.track.stopped, true, 'webcam track must be stopped on fallback failure');
  assert.ok(String(hands.error || '').includes('cpu init failed'), `expected error to surface, got ${hands.error}`);

  // Subsequent pumps must NOT continue sending frames into a failing error loop
  const sentBefore = framesSent.length;
  for (let i = 0; i < 10; i++) {
    t += 33;
    hands.pump(t);
    await new Promise(r => setTimeout(r, 0));
  }
  assert.equal(framesSent.length, sentBefore, 'no frames may be pumped after fallback failure');
});

test('Hand Tracking: stopping while getUserMedia or worker startup is in flight cancels cleanly without leaking streams', async () => {
  // Case A: stop() during pending getUserMedia
  let resolveGUM;
  const streamA = makeFakeStream();
  let workerConstructed = 0;

  class DeferredWorker {
    constructor() { workerConstructed++; this.terminated = false; }
    postMessage(msg) { this.lastMsg = msg; }
    terminate() { this.terminated = true; }
  }

  const HandsA = loadHandsInEnv({
    navigator: {
      userAgent: 'Mozilla/5.0 Chrome/120.0.0.0',
      mediaDevices: { getUserMedia: () => new Promise(r => { resolveGUM = r; }) },
    },
    document: makeFakeDocument(),
    Worker: DeferredWorker,
    OffscreenCanvas: function () {},
    createImageBitmap: async () => ({ close() {} }),
  });

  const handsA = HandsA.make();
  const startPromiseA = handsA.start();
  assert.equal(handsA.state, 'opening');
  handsA.stop();
  assert.equal(handsA.state, 'off');

  // Permission resolves after stop()
  resolveGUM(streamA);
  const startedA = await startPromiseA;
  assert.equal(startedA, false, 'cancelled start() should return false');
  assert.equal(handsA.state, 'off', 'state must remain off after cancelled getUserMedia resolves');
  assert.equal(handsA.stream, null, 'stream must not remain attached');
  assert.equal(streamA.track.stopped, true, 'late-resolving webcam track must be stopped immediately');
  assert.equal(workerConstructed, 0, 'worker must not be created after cancellation');

  // Case B: stop() during pending worker initialization
  const streamB = makeFakeStream();
  let workerB = null;
  class PendingInitWorker {
    constructor() { workerB = this; this.terminated = false; }
    postMessage() {}
    terminate() { this.terminated = true; }
  }

  const HandsB = loadHandsInEnv({
    navigator: {
      userAgent: 'Mozilla/5.0 Chrome/120.0.0.0',
      mediaDevices: { getUserMedia: async () => streamB },
    },
    document: makeFakeDocument(),
    Worker: PendingInitWorker,
    OffscreenCanvas: function () {},
    createImageBitmap: async () => ({ close() {} }),
  });

  const handsB = HandsB.make();
  const startPromiseB = handsB.start();
  await new Promise(r => setTimeout(r, 0));
  assert.ok(workerB, 'worker should be initializing');
  handsB.stop();
  const startedB = await startPromiseB;
  assert.equal(startedB, false, 'cancelled start() during worker init should return false');
  assert.equal(handsB.state, 'off');
  assert.equal(streamB.track.stopped, true, 'stream tracks must stop when cancelled during worker init');
  assert.equal(workerB.terminated, true, 'in-flight initializing worker must be terminated on stop()');

  // Case C: stop() + restart while a frame is still executing in worker must NOT allow concurrent frames
  let inFlightWorker = null;
  let frameCount = 0;
  class BusyWorker {
    constructor() { inFlightWorker = this; this.terminated = false; }
    postMessage(msg) {
      if (msg.open) queueMicrotask(() => this.onmessage({ data: { ready: 'GPU' } }));
      else if (msg.frame) frameCount++;
    }
    terminate() { this.terminated = true; }
  }
  const HandsC = loadHandsInEnv({
    navigator: {
      userAgent: 'Mozilla/5.0 Chrome/120.0.0.0',
      mediaDevices: { getUserMedia: async () => makeFakeStream() },
    },
    document: makeFakeDocument(),
    Worker: BusyWorker,
    OffscreenCanvas: function () {},
    createImageBitmap: async () => ({ close() {} }),
  });

  const handsC = HandsC.make();
  await handsC.start();
  handsC.pump(1000);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(frameCount, 1);

  // Stop and immediately restart while frame #1 is still executing inside worker
  handsC.stop();
  await handsC.start();
  handsC.pump(1050);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(frameCount, 1, 'restarting while a worker frame is still in flight must not reset busy and send concurrent frames');

  // Once frame #1 finishes, frame #2 is allowed
  inFlightWorker.onmessage({ data: { hands: [], ms: 8, t: 1000 } });
  handsC.pump(1080);
  await new Promise(r => setTimeout(r, 0));
  assert.equal(frameCount, 2, 'next frame should proceed once previous in-flight frame finishes');
  handsC.stop();
});

test('Hand Tracking: camera monitor mirror initializes auto-levels cleanly without opening white flash', async () => {
  const TW = 112, TH = 84;
  // Build a mid-tone frame with luminance spanning 60..180 (avg ~120)
  const srcPixels = new Uint8ClampedArray(TW * TH * 4);
  for (let i = 0; i < TW * TH; i++) {
    const v = 60 + (i % 121); // 60..180
    srcPixels[i * 4] = v;
    srcPixels[i * 4 + 1] = v;
    srcPixels[i * 4 + 2] = v;
    srcPixels[i * 4 + 3] = 255;
  }

  let putPixels = null;
  const fakeDoc = {
    createElement(tag) {
      if (tag === 'video') {
        return {
          muted: false,
          playsInline: false,
          srcObject: null,
          readyState: 4,
          videoWidth: 640,
          videoHeight: 480,
          play() { return Promise.resolve(); },
        };
      }
      // tiny monitor buffer canvas
      return {
        width: 0,
        height: 0,
        getContext() {
          return {
            save() {},
            translate() {},
            scale() {},
            drawImage() {},
            restore() {},
            getImageData() { return { data: srcPixels }; },
            createImageData(w, h) { return { data: new Uint8ClampedArray(w * h * 4) }; },
            putImageData(img) { putPixels = new Uint8ClampedArray(img.data); },
          };
        },
      };
    },
  };

  class ReadyWorker {
    postMessage(msg) {
      if (msg.open) queueMicrotask(() => this.onmessage({ data: { ready: 'GPU' } }));
    }
    terminate() {}
  }

  const HandsEnv = loadHandsInEnv({
    navigator: {
      userAgent: 'Mozilla/5.0 Chrome/120.0.0.0',
      mediaDevices: { getUserMedia: async () => makeFakeStream() },
    },
    document: fakeDoc,
    Worker: ReadyWorker,
    OffscreenCanvas: function () {},
    createImageBitmap: async () => ({ close() {} }),
  });

  const hands = HandsEnv.make();
  assert.ok(hands.levels[1] - hands.levels[0] >= 50, `initial levels should not be collapsed to [0, 1], got [${hands.levels}]`);

  await hands.start();
  const outCanvas = {
    width: 224,
    height: 168,
    getContext() {
      return {
        imageSmoothingEnabled: true,
        lineCap: '',
        lineWidth: 1,
        strokeStyle: '',
        fillStyle: '',
        globalAlpha: 1,
        drawImage() {},
        fillRect() {},
        beginPath() {},
        moveTo() {},
        lineTo() {},
        stroke() {},
        arc() {},
        fill() {},
        setLineDash() {},
      };
    },
  };

  // First rendered monitor frame must not blow out white
  hands.monitor(outCanvas, 100, false);
  assert.ok(putPixels, 'monitor should render Bayer-dithered pixels on first frame');
  assert.ok(hands.levels[1] >= 150, `first-frame auto-level hi should snap to frame range (~180), got ${hands.levels[1]}`);

  let sum = 0;
  for (let i = 0; i < TW * TH; i++) sum += putPixels[i * 4];
  const meanOut = sum / (TW * TH);
  // Output range is 40..230; a 60..180 ramp should average around ~135, NOT blown out near 230!
  assert.ok(meanOut < 175 && meanOut > 95, `expected balanced mid-grey opening frame (~135), got mean=${meanOut.toFixed(1)}`);

  hands.stop();
});

test('Conditioner: slow palm turn through neutral ramps Tone smoothly from 0 with no +/-0.22 cliff', () => {
  const ride = Ride.make();
  const knob = { force: 0.5, colour: 0 };
  const both = { apart: 0, tilt: 0 };
  const dt = 0.02;

  // Create a synthetic hand past the 0.12 s age gate
  const hand = { x: 0.5, y: 0.5, size: 0.14, gap: 0.5, facing: -1, open: 1, shut: false, wide: true, age: 0.5 };
  for (let i = 0; i < 10; i++) ride.step(dt, [hand], both, knob);

  // Sweep facing slowly from -1.0 to +1.0 in 0.02 increments
  const samples = [];
  for (let k = -50; k <= 50; k++) {
    const f = +(k * 0.02).toFixed(4);
    hand.facing = f;
    ride.step(dt, [hand], both, knob);
    samples.push({ facing: f, aim: ride.aim.colour, out: ride.colour });
  }

  // Inside neutral deadband |facing| <= 0.18 -> Tone aim must be exactly 0
  for (const s of samples) {
    if (Math.abs(s.facing) <= 0.18) {
      assert.equal(s.aim, 0, `expected Tone aim === 0 inside neutral band (facing=${s.facing}), got ${s.aim}`);
    }
  }

  // Outside neutral deadband, Tone aim must be continuous with zero cliff across +/-0.22
  let maxStep = 0;
  let maxNearBandStep = 0;
  for (let i = 1; i < samples.length; i++) {
    const prev = samples[i - 1];
    const curr = samples[i];
    const delta = curr.aim - prev.aim;
    assert.ok(delta >= -1e-9, `Tone aim must be monotonically non-decreasing (${prev.facing} -> ${curr.facing}: ${prev.aim} -> ${curr.aim})`);
    if (delta > maxStep) maxStep = delta;
    if (Math.abs(curr.facing) <= 0.30 && delta > maxNearBandStep) maxNearBandStep = delta;
  }
  assert.ok(maxNearBandStep < 0.04, `expected no discontinuity cliff near deadband edge (max step < 0.04), got ${maxNearBandStep.toFixed(4)}`);
  assert.ok(maxStep < 0.06, `expected smooth continuous ramp everywhere (max step < 0.06), got ${maxStep.toFixed(4)}`);

  // Endpoints must still reach full Heavy (-1) and Crisp (+1) and stay odd-symmetric
  assert.ok(samples[0].aim <= -0.99, `expected facing=-1 to reach -1, got ${samples[0].aim}`);
  assert.ok(samples[samples.length - 1].aim >= 0.99, `expected facing=+1 to reach +1, got ${samples[samples.length - 1].aim}`);
  const pos50 = samples.find(s => Math.abs(s.facing - 0.5) < 1e-6);
  const neg50 = samples.find(s => Math.abs(s.facing + 0.5) < 1e-6);
  assert.ok(pos50.aim > 0.2 && pos50.aim < 0.6, `expected moderate Tone at facing=0.5, got ${pos50.aim}`);
  assert.ok(Math.abs(pos50.aim + neg50.aim) < 1e-6, `expected symmetric deadband ramp, got ${pos50.aim} vs ${neg50.aim}`);
});

test('Conditioner: pre-Sink Intensity lookback retains a consistent ~0.50 s time window across 60 Hz, 120 Hz, and 240 Hz', () => {
  function runAtHz(hz) {
    const ride = Ride.make();
    const knob = { force: 0.5, colour: 0 };
    const both = { apart: 0, tilt: 0 };
    const dt = 1 / hz;
    const hand = { x: 0.5, y: 0.5, size: 0.14, gap: 0.90, facing: 0, open: 1, shut: false, wide: true, age: 0.5 };

    // 0.60 s of steady high Intensity (0.90)
    for (let i = 0; i < Math.round(0.60 * hz); i++) ride.step(dt, [hand], both, knob);
    assert.ok(ride.aim.force > 0.80, `${hz} Hz: expected high Intensity before curl, got ${ride.aim.force}`);

    // 0.34 s of pre-fist finger dip to 0.20 (still open, not yet fist)
    // Total time to fist latch (~0.105 s) is ~0.445 s < 0.50 s, so 0.50 s lookback MUST still recover ~0.85,
    // whereas a 90-frame cap at 240 Hz only spans 0.375 s and loses the pre-curl Intensity!
    hand.gap = 0.20;
    for (let i = 0; i < Math.round(0.34 * hz); i++) ride.step(dt, [hand], both, knob);
    assert.ok(ride.aim.force < 0.30, `${hz} Hz: expected Intensity to dip during pre-fist curl, got ${ride.aim.force}`);

    // Close stationary fist for 0.16 s to latch Sink
    hand.shut = true;
    hand.wide = false;
    for (let i = 0; i < Math.round(0.16 * hz); i++) ride.step(dt, [hand], both, knob);
    assert.equal(ride.shut, true, `${hz} Hz: expected Sink to latch`);
    return ride.aim.force;
  }

  const f60 = runAtHz(60);
  const f120 = runAtHz(120);
  const f240 = runAtHz(240);

  assert.ok(f60 > 0.78, `60 Hz: expected pre-Sink lookback to restore high Intensity (>0.78), got ${f60}`);
  assert.ok(f120 > 0.78, `120 Hz: expected pre-Sink lookback to restore high Intensity (>0.78), got ${f120}`);
  assert.ok(f240 > 0.78, `240 Hz: expected pre-Sink lookback to restore high Intensity (>0.78), got ${f240}`);
  assert.ok(Math.abs(f60 - f120) < 0.05 && Math.abs(f60 - f240) < 0.05,
    `expected 60/120/240 Hz restored Intensity to match within 0.05, got 60=${f60.toFixed(3)}, 120=${f120.toFixed(3)}, 240=${f240.toFixed(3)}`);
});

test('Hand Tracking -> Conditioner (Quantize OFF): retains 3D fist protection, entry age gate, flip blanking, dt-independent smoothing, and hand-leave persistence', () => {
  const dt = 0.02;

  // 1. Entry age gate + 3D fist protection vs true fist immediate attenuation
  const hands = Hands.make();
  const ride = Ride.make();
  const knob = { force: 0.5, colour: 0 };
  let tMs = 1000;

  // Newly entering hand for 0.08 s (< 0.12 s age gate) must NOT move force/colour yet
  for (let i = 0; i < 4; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.95, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob, { quant: false });
  }
  assert.equal(ride.on, false, 'Quantize OFF must enforce 0.12 s entry age gate');
  assert.ok(Math.abs(ride.force - 0.5) < 0.01, `expected force to hold during entry age gate, got ${ride.force}`);
  assert.equal(ride.level, 1, 'initial Quantize OFF level must be 1');

  // Continue past age gate -> hand takes control
  for (let i = 0; i < 20; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.90, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob, { quant: false });
  }
  assert.equal(ride.on, true);
  assert.ok(ride.force > 0.75, `expected Quantize OFF Intensity to track hand, got ${ride.force}`);
  assert.ok(ride.colour > 0.70, `expected Quantize OFF Tone to track hand, got ${ride.colour}`);

  // Tight thumb-index pinch with curled fingers (3D pinchWorld=0.12 < 0.27): MUST NOT falsely silence!
  for (let i = 0; i < 20; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 0.05, gap: 0.05, palm: 1, pinchWorld: 0.12 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob, { quant: false });
  }
  assert.equal(ride.shut, false, 'Quantize OFF tight pinch must NOT falsely trigger fist');
  assert.ok(ride.level > 0.95, `Quantize OFF tight pinch must NOT silence audio level, got ${ride.level}`);

  // True stationary fist (open=0, pinchWorld=0.5): MUST latch Sink and immediately attenuate level -> 0
  for (let i = 0; i < 22; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 0, gap: 0.4, palm: 1, pinchWorld: 0.5 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob, { quant: false });
  }
  assert.equal(ride.shut, true, 'Quantize OFF true fist must latch Sink');
  assert.ok(ride.level < 0.15, `Quantize OFF Sink must attenuate level immediately (<0.15), got ${ride.level}`);

  // Open hand again -> level recovers cleanly
  for (let i = 0; i < 20; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.88, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob, { quant: false });
  }
  assert.equal(ride.shut, false);
  assert.ok(ride.level > 0.90, `opening hand in Quantize OFF must restore level (>0.90), got ${ride.level}`);

  // 2. Flip blanking: rapid palm turn must blank gap changes mid-flip
  const beforeFlipAim = ride.aim.force;
  for (let i = 0; i < 5; i++) {
    tMs += dt * 1000;
    // Flip palm from +1 to -1 while gap glitches to 0.10
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.10, palm: -1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob, { quant: false });
  }
  assert.ok(Math.abs(ride.aim.force - beforeFlipAim) < 0.12,
    `Quantize OFF flip blanking should block gap glitch mid-turn (before=${beforeFlipAim.toFixed(3)}, after=${ride.aim.force.toFixed(3)})`);

  // 3. Hand-leave persistence: set high Intensity & positive Tone, then remove hand completely
  for (let i = 0; i < 25; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.5, y: 0.5, side: 'Right', open: 1, gap: 0.90, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob, { quant: false });
  }
  const heldForce = ride.force;
  const heldColour = ride.colour;
  assert.ok(heldForce > 0.78 && heldColour > 0.75);

  // Remove hand for 1.0 s (well past 320 ms hold) -> must stay near held values, not snap back to 0.5 / 0
  for (let i = 0; i < 50; i++) {
    tMs += dt * 1000;
    hands.test([], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob, { quant: false });
  }
  assert.equal(ride.on, false);
  assert.ok(Math.abs(ride.force - heldForce) < 0.08, `Quantize OFF hand-leave must hold Intensity (~${heldForce.toFixed(2)}), got ${ride.force.toFixed(2)}`);
  assert.ok(Math.abs(ride.colour - heldColour) < 0.08, `Quantize OFF hand-leave must hold Tone (~${heldColour.toFixed(2)}), got ${ride.colour.toFixed(2)}`);
  assert.ok(knob.force > 0.75 && knob.colour > 0.70, `knob must persist hand values in Quantize OFF, got force=${knob.force}, colour=${knob.colour}`);

  // 4. dt-independent smoothing across 60 Hz and 120 Hz in Quantize OFF
  function runStepRate(hz) {
    const r = Ride.make();
    const k = { force: 0.2, colour: 0 };
    const b = { apart: 0, tilt: 0 };
    const hdt = 1 / hz;
    const hL = { x: 0.2, y: 0.5, size: 0.14, gap: 0.2, facing: 0, open: 1, shut: false, wide: true, age: 1.0 };
    const hR = { x: 0.8, y: 0.5, size: 0.14, gap: 0.2, facing: 0, open: 1, shut: false, wide: true, age: 1.0 };
    for (let i = 0; i < Math.round(0.4 * hz); i++) r.step(hdt, [hL, hR], b, k, { quant: false });
    const startF = r.force;
    const startA = r.apart;
    hR.gap = 0.95;
    b.apart = 1.0;
    for (let i = 0; i < Math.round(0.10 * hz); i++) r.step(hdt, [hL, hR], b, k, { quant: false });
    return { df: r.force - startF, da: r.apart - startA };
  }
  const r60 = runStepRate(60);
  const r120 = runStepRate(120);
  assert.ok(Math.abs(r60.df - r120.df) < 0.05, `Quantize OFF force smoothing must be dt-independent (60=${r60.df.toFixed(3)}, 120=${r120.df.toFixed(3)})`);
  assert.ok(Math.abs(r60.da - r120.da) < 0.05, `Quantize OFF apart smoothing must be dt-independent (60=${r60.da.toFixed(3)}, 120=${r120.da.toFixed(3)})`);
});

test('Conditioner: manual panel sliders smooth dt-independently and ASCII block scaling ramps continuously without 55% pop', () => {
  const ride = Ride.make();
  const knob = { force: 0.5, colour: 0, echo: 0.5, blur: 0.18, grain: 0.5, ascii: 0.30, glitch: 0.5 };
  const both = { apart: 0, tilt: 0 };

  // First step initializes smoothed panel values directly to current slider positions
  ride.step(1 / 60, [], both, knob);
  assert.ok(ride.panel, 'Conditioner must expose smoothed panel slider state');
  assert.ok(Math.abs(ride.panel.blur - 0.18) < 1e-6);
  assert.ok(Math.abs(ride.panel.ascii - 0.30) < 1e-6);
  assert.equal(ride.panel.big, 0);

  // Instantaneous drag on all 5 panel sliders must smooth instead of snapping in 1 frame
  knob.echo = 0.90;
  knob.blur = 0.88;
  knob.grain = 0.10;
  knob.ascii = 0.90;
  knob.glitch = 0.05;
  ride.step(1 / 60, [], both, knob);
  for (const [k, start, end] of [['echo', 0.5, 0.9], ['blur', 0.18, 0.88], ['grain', 0.5, 0.1], ['ascii', 0.3, 0.9], ['glitch', 0.5, 0.05]]) {
    const frac = (ride.panel[k] - start) / (end - start);
    assert.ok(frac > 0.10 && frac < 0.50, `expected smooth 1-frame step for ${k}, got progress=${frac.toFixed(3)}`);
  }

  // After ~0.35 s, all 5 sliders settle cleanly near target
  for (let i = 0; i < 21; i++) ride.step(1 / 60, [], both, knob);
  assert.ok(Math.abs(ride.panel.echo - 0.90) < 0.02);
  assert.ok(Math.abs(ride.panel.blur - 0.88) < 0.02);
  assert.ok(Math.abs(ride.panel.grain - 0.10) < 0.02);
  assert.ok(Math.abs(ride.panel.ascii - 0.90) < 0.02);
  assert.ok(Math.abs(ride.panel.glitch - 0.05) < 0.02);

  // dt-independence across 60 Hz vs 120 Hz
  function panelProgress(hz) {
    const r = Ride.make();
    const k = { force: 0.5, colour: 0, echo: 0.2, blur: 0.2, grain: 0.2, ascii: 0.2, glitch: 0.2 };
    r.step(1 / hz, [], both, k);
    k.blur = 0.9;
    for (let i = 0; i < Math.round(0.08 * hz); i++) r.step(1 / hz, [], both, k);
    return (r.panel.blur - 0.2) / 0.7;
  }
  const p60 = panelProgress(60);
  const p120 = panelProgress(120);
  assert.ok(Math.abs(p60 - p120) < 0.03, `panel slider smoothing must be dt-independent (60=${p60.toFixed(3)}, 120=${p120.toFixed(3)})`);

  // Continuous ASCII block scaling across 55% (zero binary pop)
  const rAscii = Ride.make();
  const kAscii = { force: 0.5, colour: 0, echo: 0.5, blur: 0.18, grain: 0.5, ascii: 0.30, glitch: 0.5 };
  rAscii.step(1 / 60, [], both, kAscii);
  let prevBig = rAscii.panel.big;
  let maxJump = 0;
  let bigAt55 = 0;
  for (let v = 30; v <= 90; v += 2) {
    kAscii.ascii = v / 100;
    for (let i = 0; i < 35; i++) rAscii.step(1 / 60, [], both, kAscii);
    const b = rAscii.panel.big;
    assert.ok(b >= prevBig - 1e-6, `ASCII big scale must be monotonic (ascii=${v}%: ${prevBig} -> ${b})`);
    const jump = b - prevBig;
    if (jump > maxJump) maxJump = jump;
    if (v === 56) bigAt55 = b;
    prevBig = b;
  }
  assert.ok(maxJump < 0.15, `expected continuous ASCII block scaling with no 55% binary pop (maxJump < 0.15), got ${maxJump.toFixed(4)}`);
  assert.ok(bigAt55 > 0.15 && bigAt55 < 0.65, `expected intermediate partial ASCII scaling around 55%, got ${bigAt55.toFixed(3)}`);
  assert.ok(prevBig > 0.98, `expected full ASCII block scaling at 90%, got ${prevBig.toFixed(3)}`);
});

test('Conditioner: manual Intensity and Tone slider edits immediately override post-hand auto-centering', () => {
  const dt = 0.05;
  const both = { apart: 0, tilt: 0 };

  // Scenario A: hand sets high values, leaves > 15 s (auto-centering engages), then user edits sliders
  const ride = Ride.make();
  const knob = { force: 0.5, colour: 0, echo: 0.5, blur: 0.18, grain: 0.5, ascii: 0.30, glitch: 0.5 };
  const hand = { x: 0.5, y: 0.5, size: 0.14, gap: 0.92, facing: 0.95, open: 1, shut: false, wide: true, age: 0.5 };

  for (let i = 0; i < 20; i++) ride.step(dt, [hand], both, knob);
  assert.equal(ride.on, true);
  assert.ok(knob.force > 0.85 && knob.colour > 0.80);
  const leftForce = knob.force;
  const leftColour = knob.colour;

  // Hand leaves for 18 s -> past 15 s threshold, auto-centering begins pulling toward 0.55 and 0
  for (let i = 0; i < Math.round(18 / dt); i++) ride.step(dt, [], both, knob);
  assert.equal(ride.on, false);
  assert.ok(ride.away > 15);
  assert.equal(ride.centering.force, true, 'untouched Intensity should be auto-centering after 15 s away');
  assert.equal(ride.centering.colour, true, 'untouched Tone should be auto-centering after 15 s away');
  assert.ok(knob.force < leftForce - 0.05, `expected Intensity to drift toward 0.55 before manual edit, got ${knob.force}`);
  assert.ok(knob.colour < leftColour - 0.05, `expected Tone to drift toward 0 before manual edit, got ${knob.colour}`);

  // User manually drags Intensity slider to 0.20 (via ride.manual)
  knob.force = 0.20;
  ride.manual('force');
  assert.equal(ride.centering.force, false, 'manual Intensity edit must immediately clear force auto-centering');

  // Advance 10 s (away = 28 s, still inside 15..40 s auto-centering window)
  for (let i = 0; i < Math.round(10 / dt); i++) ride.step(dt, [], both, knob);
  assert.equal(knob.force, 0.20, `manual Intensity slider must NOT be pulled back toward 0.55, got ${knob.force}`);
  assert.ok(Math.abs(ride.force - 0.20) < 0.01, `conditioned Intensity must follow manual edit to 0.20, got ${ride.force}`);

  // User manually edits Tone slider directly to -0.75 (even without explicit ride.manual call)
  knob.colour = -0.75;
  for (let i = 0; i < Math.round(6 / dt); i++) ride.step(dt, [], both, knob);
  assert.equal(ride.centering.colour, false, 'direct manual Tone edit must cancel Tone auto-centering');
  assert.equal(knob.colour, -0.75, `manual Tone slider must NOT be pulled back toward 0, got ${knob.colour}`);
  assert.ok(Math.abs(ride.colour - (-0.75)) < 0.01, `conditioned Tone must follow manual edit to -0.75, got ${ride.colour}`);

  // Scenario B: user edits slider at away = 5 s (before 15 s), then away crosses 15 s -> still never pulled back
  const rideB = Ride.make();
  const knobB = { force: 0.5, colour: 0 };
  const handB = { x: 0.5, y: 0.5, size: 0.14, gap: 0.90, facing: 0.90, open: 1, shut: false, wide: true, age: 0.5 };
  for (let i = 0; i < 20; i++) rideB.step(dt, [handB], both, knobB);
  for (let i = 0; i < Math.round(5 / dt); i++) rideB.step(dt, [], both, knobB);
  knobB.force = 0.15;
  rideB.manual('force');
  for (let i = 0; i < Math.round(20 / dt); i++) rideB.step(dt, [], both, knobB);
  assert.equal(knobB.force, 0.15, `pre-15s manual Intensity edit must stay at 0.15 past 15 s, got ${knobB.force}`);
  assert.ok(Math.abs(rideB.force - 0.15) < 0.01);
});

test('Hand Tracking -> Conditioner: extracts smoothed single-hand DOFs (pan/x, y, prox/size, flick) and relaxes cleanly on exit', () => {
  const hands = Hands.make();
  const ride = Ride.make();
  const knob = { force: 0.5, colour: 0 };
  let tMs = 1000;
  const dt = 0.02;

  // 1. Hand upper-left and far (x=0.15, y=0.20, size=0.09)
  for (let i = 0; i < 30; i++) {
    tMs += dt * 1000;
    hands.test([makeHandFrame({ x: 0.15, y: 0.20, size: 0.09, side: 'Right', open: 1, gap: 0.6, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  assert.ok(ride.pan < -0.5, `expected negative stereo pan on left side, got ${ride.pan}`);
  assert.ok(ride.x < 0.25, `expected smoothed x < 0.25 on left side, got ${ride.x}`);
  assert.ok(ride.y < 0.30, `expected smoothed y < 0.30 near top, got ${ride.y}`);
  assert.ok(ride.prox < 0.20, `expected low proximity when far, got ${ride.prox}`);
  assert.ok(ride.size > 0.07 && ride.size < 0.12, `expected smoothed palm size ~0.09, got ${ride.size}`);
  const flicksBefore = ride.flicks;

  // 2. Hand lower-right and close (x=0.85, y=0.80, size=0.24), moved gently so no flick fires
  for (let i = 1; i <= 45; i++) {
    tMs += dt * 1000;
    const u = Math.min(1, i / 30);
    hands.test([makeHandFrame({ x: 0.15 + 0.70 * u, y: 0.20 + 0.60 * u, size: 0.09 + 0.15 * u, side: 'Right', open: 1, gap: 0.6, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  assert.ok(ride.pan > 0.5, `expected positive stereo pan on right side, got ${ride.pan}`);
  assert.ok(ride.x > 0.75, `expected smoothed x > 0.75 on right side, got ${ride.x}`);
  assert.ok(ride.y > 0.70, `expected smoothed y > 0.70 near bottom, got ${ride.y}`);
  assert.ok(ride.prox > 0.75, `expected high proximity when close, got ${ride.prox}`);
  assert.ok(ride.size > 0.20, `expected smoothed palm size ~0.24, got ${ride.size}`);
  assert.equal(ride.flicks, flicksBefore, 'gentle movement should not trigger flick');

  // 3. Crisp rapid flick: fast sweep across 4 frames (~3.5 units/sec)
  let peakFlick = 0;
  for (let i = 1; i <= 4; i++) {
    tMs += dt * 1000;
    const fx = 0.85 - 0.08 * i;
    hands.test([makeHandFrame({ x: fx, y: 0.80 - 0.03 * i, size: 0.16, side: 'Right', open: 1, gap: 0.6, palm: 1 })], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
    if (ride.flick > peakFlick) peakFlick = ride.flick;
  }
  assert.equal(ride.flicks, flicksBefore + 1, `expected single cooldown-gated flick trigger, got ${ride.flicks - flicksBefore}`);
  assert.ok(peakFlick > 0.25 && peakFlick <= 1, `expected flick intensity in (0.25, 1], got ${peakFlick}`);

  // 4. Hand exits frame -> DOFs relax smoothly toward neutral and flick decays to 0
  for (let i = 0; i < 120; i++) {
    tMs += dt * 1000;
    hands.test([], tMs);
    hands.step(dt);
    ride.step(dt, hands.list, hands, knob);
  }
  assert.equal(ride.on, false);
  assert.ok(Math.abs(ride.pan) < 0.08, `expected pan to relax near 0 after exit, got ${ride.pan}`);
  assert.ok(Math.abs(ride.x - 0.5) < 0.05, `expected x to relax near 0.5 after exit, got ${ride.x}`);
  assert.ok(Math.abs(ride.y - 0.5) < 0.05, `expected y to relax near 0.5 after exit, got ${ride.y}`);
  assert.ok(ride.flick < 0.01, `expected flick intensity to decay to ~0, got ${ride.flick}`);
});
