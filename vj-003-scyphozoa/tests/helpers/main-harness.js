'use strict';

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const { createFakeAudioContext } = require('./fake-audio-context.js');
const Sound = require('../../sound.js');
const Gel = require('../../gel.js');
const Ride = require('../../ride.js');
const Jelly = require('../../body.js');
const Stage = require('../../screen.js');

const ROOT = path.resolve(__dirname, '../..');

function parseHtmlButtons(html) {
  const buttons = [];
  const re = /<button\b([^>]*)>([^<]*)<\/button>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = {};
    const are = /([a-z0-9-]+)(?:="([^"]*)")?/gi;
    let a;
    while ((a = are.exec(m[1]))) attrs[a[1]] = a[2] === undefined ? '' : a[2];
    buttons.push({ attrs, text: m[2].trim() });
  }
  return buttons;
}

function createMainHarness(opts) {
  opts = opts || {};
  const width = opts.width || 1280;
  const height = opts.height || 720;
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const parsedButtons = parseHtmlButtons(html);

  function makeEl(tag, attrs, text) {
    const listeners = {};
    const attrMap = Object.assign({}, attrs || {});
    const dataset = {};
    for (const k in attrMap) {
      if (k.startsWith('data-')) dataset[k.slice(5)] = attrMap[k];
    }
    const classes = new Set((attrMap.class || '').split(/\s+/).filter(Boolean));
    return {
      tagName: tag.toUpperCase(),
      id: attrMap.id || '',
      dataset,
      textContent: text || '',
      value: attrMap.value || '0',
      defaultValue: attrMap.value || '0',
      hidden: 'hidden' in attrMap,
      disabled: false,
      clientWidth: width,
      clientHeight: height,
      style: { setProperty(k, v) { this[k] = v; } },
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        toggle(c, force) {
          if (force === undefined) {
            classes.has(c) ? classes.delete(c) : classes.add(c);
          } else {
            force ? classes.add(c) : classes.delete(c);
          }
          return classes.has(c);
        },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrMap[k] = String(v); },
      getAttribute(k) { return k in attrMap ? attrMap[k] : null; },
      addEventListener(type, fn) { (listeners[type] || (listeners[type] = [])).push(fn); },
      dispatch(type, ev) {
        for (const fn of listeners[type] || []) fn(Object.assign({ type }, ev));
      },
      click() { this.dispatch('click', {}); },
      setPointerCapture() {},
      getBoundingClientRect() { return { left: 0, top: 0, width, height }; },
      querySelector() { return null; },
      matches() { return false; },
      closest() { return null; },
    };
  }

  const allEls = [];
  const byId = {};
  const register = el => { allEls.push(el); if (el.id) byId[el.id] = el; return el; };

  const containerIds = ['stage', 'view', 'say', 'side', 'mon', 'beat', 'read', 'gate', 'lesson', 'panel', 'file', 'skip'];
  for (const id of containerIds) {
    const attrs = { id };
    if (id === 'side' || id === 'lesson' || id === 'panel' || id === 'file') attrs.hidden = '';
    register(makeEl(id === 'view' || id === 'mon' ? 'canvas' : 'div', attrs));
  }
  for (const b of parsedButtons) register(makeEl('button', b.attrs, b.text));
  const beatCells = [0, 1, 2, 3].map(() => makeEl('i'));
  const knobs = [
    ['k-force', 'force', '50'], ['k-colour', 'colour', '0'], ['k-echo', 'echo', '50'],
    ['k-blur', 'blur', '18'], ['k-grain', 'grain', '50'], ['k-ascii', 'ascii', '30'], ['k-glitch', 'glitch', '50'],
  ].map(([id, k, v]) => register(makeEl('input', { id, 'data-knob': k, value: v })));

  const winListeners = {};
  let turnsCalled = 0;
  const draws = [];
  const fakeStageInstance = {
    body: { NP: 6, lite: false, get() {}, prepare() { return Promise.resolve(); }, strike() {}, reseed() {} },
    lost: false,
    half: [1.6, 1.0],
    resize() {},
    letters() {},
    turn() { turnsCalled++; },
    draw(s) {
      draws.push({
        neg: s.neg,
        tint: s.tint ? s.tint.slice() : null,
        body: s.body ? Object.assign({}, s.body, { tilt: s.body.tilt ? s.body.tilt.slice() : null }) : null,
        metal: s.metal ? Object.assign({}, s.metal, {
          drops: s.metal.drops ? s.metal.drops.map(d => d.slice()) : [],
          humSpec: s.metal.humSpec ? s.metal.humSpec.slice() : null,
        }) : null,
      });
    },
  };

  let fakeCtx = null;
  let earFill = null;
  const analyserSamples = [];
  function FakeAudioContextCtor() {
    fakeCtx = createFakeAudioContext({ sampleRate: 48000, currentTime: 0 });
    const origCreateAnalyser = fakeCtx.createAnalyser.bind(fakeCtx);
    fakeCtx.createAnalyser = () => {
      const an = origCreateAnalyser();
      an.getByteFrequencyData = buf => {
        analyserSamples.push(an);
        if (earFill) earFill(buf, fakeCtx.sampleRate, an.fftSize, an);
        else buf.fill(0);
      };
      return an;
    };
    return fakeCtx;
  }

  const fakeHands = Object.assign({
    state: 'off',
    list: [],
    apart: 0,
    tilt: 0,
    aspect: 4 / 3,
    onError: null,
    step() {},
    pump() {},
    play() { return null; },
    monitor() {},
    start() { this.state = 'on'; return Promise.resolve(true); },
    stop() { this.state = 'off'; },
  }, opts.hands || {});

  const nav = Object.assign({
    userAgent: 'node-test',
    platform: 'MacIntel',
    maxTouchPoints: 0,
  }, opts.navigator || {});

  let bootFn = null;
  const sandbox = {
    Math, Float32Array, Int32Array, Uint8Array, DataView, Array, Object, Set, Map, Error, Promise, Date, RegExp, Number, String, Boolean, JSON,
    console: { log() {}, warn() {}, error() {} },
    matchMedia: () => ({ matches: !!opts.calm }),
    requestAnimationFrame: fn => { if (!bootFn) bootFn = fn; return 1; },
    setTimeout: (fn, ms) => { if (ms === 0) fn(); return 1; },
    clearTimeout() {},
    setInterval: () => 1,
    clearInterval() {},
    ResizeObserver: class { observe() {} },
    Image: class {},
    AudioContext: FakeAudioContextCtor,
    navigator: nav,
    addEventListener(type, fn) { (winListeners[type] || (winListeners[type] = [])).push(fn); },
    document: {
      hidden: false,
      querySelector(q) {
        if (q.startsWith('#')) return byId[q.slice(1)] || null;
        return null;
      },
      querySelectorAll(q) {
        if (q === '#beat i') return beatCells;
        if (q === '[data-look]') return allEls.filter(e => 'look' in e.dataset);
        if (q === '[data-body]') return allEls.filter(e => 'body' in e.dataset);
        if (q === '[data-tone]') return allEls.filter(e => 'tone' in e.dataset);
        if (q === '[data-hz]') return allEls.filter(e => 'hz' in e.dataset);
        if (q === '[data-lane]') return allEls.filter(e => 'lane' in e.dataset);
        if (q === 'input[data-knob]') return knobs;
        return [];
      },
      addEventListener() {},
    },
    Stage: { start: () => fakeStageInstance, TINT: Stage.TINT, tintAt: Stage.tintAt, spectrum: Stage.spectrum },
    Jelly: { morph: Jelly.morph, mixN: Jelly.mixN, NP: Jelly.NP, ND: Jelly.ND, RIM: Jelly.RIM },
    Hands: { make: () => fakeHands },
    Gel,
    Ride,
    Sound,
    Lesson: { make: () => ({ on: false, start() {}, stop() {}, step() {}, fit() {} }) },
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(path.join(ROOT, 'main.js'), 'utf8'), sandbox, { filename: 'main.js' });
  bootFn();

  const fireKey = (key, extra) => {
    const ev = Object.assign({ key, ctrlKey: false, metaKey: false, altKey: false, repeat: false, target: {}, preventDefault() {} }, extra);
    for (const fn of winListeners.keydown || []) fn(ev);
  };

  return {
    vj: sandbox.window.__vj,
    byId,
    allEls,
    draws,
    fakeHands,
    analyserSamples,
    get turnsCalled() { return turnsCalled; },
    resetTurns() { turnsCalled = 0; },
    setEarFill(fn) { earFill = fn; },
    fireKey,
    stepFrames(n, dt) {
      dt = dt || 1 / 60;
      for (let i = 0; i < n; i++) {
        if (fakeCtx) fakeCtx.currentTime += dt;
        sandbox.window.__vj.frame(dt);
      }
    },
    get ctx() { return fakeCtx; },
  };
}

module.exports = { createMainHarness, parseHtmlButtons };
