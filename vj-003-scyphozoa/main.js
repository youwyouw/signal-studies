/* main.js
   Plays the piece. The sound engine sends events and the events move the jellyfish.
   Hands, sliders and mouse only turn values: force, heavy or crisp, echo. With Quantize on, ride.js calms the hand
   and sound.js puts every change on the beat; a fist takes the music under, opening it brings it back. With
   Quantize off the hand is wired straight to the sound, and a fist is quiet. */
function boot() {
  const TAU = Math.PI * 2, $ = q => document.querySelector(q), $$ = q => [...document.querySelectorAll(q)], clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t;
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches, canvas = $('#view'), hands = Hands.make(), gel = Gel.make(21), ride = Ride.make();
  let E = null;
  try {
    E = Stage.start(canvas, {
      onLost() { say('Graphics reset — recovering', 5000); },
      onRestore() { half = 2; once = true; fit(); warmFields(); say('Graphics restored'); }
    });
  } catch (e) { console.error(e); }
  if (!E) { $('#stage').classList.add('dead'); return; }

  /* six animals. T: length of a contraction, lag: how long it takes to run round the rim */
  const BODY = [
    { T: 2.3, sq: .74, lag: .62, tail: 1.0, trail: .26, glow: .26, gloss: .12, flow: .55, veil: .95, lamp: { tubes: 8, tubeW: .030, relief: .045 } },
    { T: 2.1, sq: .62, lag: .70, tail: .7, trail: .34, glow: .34, gloss: .55, flow: .25, flesh: 1, lamp: { soft: 1, relief: .24 } },
    { T: 1.6, sq: .80, lag: .30, tail: .30, trail: .20, glow: .16, gloss: .10, flow: .45, veil: .62, lamp: { panel: 1, relief: 0 } },
    { T: 1.2, sq: .52, lag: .18, tail: .42, trail: .44, glow: .46, gloss: 0, flow: 1.4, alarm: 1, dim: .36, lamp: { tubes: 19, tubeW: .020, relief: .05 } },
    { T: 1.9, sq: .78, lag: .42, tail: .60, trail: .30, glow: .24, gloss: .30, flow: .40, lamp: { tubes: 16, tubeW: .017, relief: .03 } },
    { T: 2.0, sq: .70, lag: .46, tail: .55, trail: .28, glow: .22, gloss: .40, flow: .45, water: .35, lamp: { soft: 1, relief: .24 } }];
  /* eight ways to read them. sound: which mix belongs to the reading (0 pulse, 1 dub, 2 laboratory) */
  const LOOK = [
    { name: 'film', surf: 1, limbs: 1, veil: 1, sound: 1 }, { name: 'rays', rays: 1, surf: .04, limbs: .55, sound: 0 }, { name: 'rings', rings: 1, surf: .03, limbs: .35, sound: 0 }, { name: 'spiral', dots: .95, web: .55, lay: 1, limbs: .25, sound: 1 },
    { name: 'matrix', dots: 1, lay: 0, limbs: 0, sound: 0 }, { name: 'trace', surf: .62, limbs: 1, veil: .35, piv: 1, trace: 1, sound: 2 }, { name: 'metal', sound: 0 }, { name: 'polar', dots: 1, lay: 2, limbs: .35, surf: .02, sound: 0 }];
  // programme: look, body, seconds
  const SHOW = [[0, 0, 22], [1, 0, 15], [4, 3, 15], [7, 0, 16], [0, 1, 22], [2, 1, 15], [5, 2, 24], [0, 4, 20], [3, 5, 15], [7, 3, 16], [6, 0, 18], [0, 3, 18], [1, 4, 15], [4, 1, 15], [0, 5, 20], [6, 2, 15]];

  const now = { look: 0, body: 0, neg: 1 }, knob = { force: .5, colour: 0, echo: .5, blur: .18, grain: .5, ascii: .30, glitch: .5 }, play = { force: .5, colour: 0, level: 1, apart: 0, tilt: 0, on: 0 };
  const v = { surf: 0, rays: 0, rings: 0, dots: 0, web: 0, limbs: 0, veil: 0, water: 0, piv: 0, trace: 0, flesh: 0, alarm: 0, dim: 1, sq: .7, lag: .5, tail: .6, trail: .3, glow: .3, gloss: .2, flow: .4, lay: 1, twist: 0, dark: 0, calm: 0 };
  const env = { kick: 0, tick: 0, hum: 0, chord: 0, hat: 0, burst: 0 }, lamps = new Float32Array(64), panel = new Float32Array(64).fill(.85), tr = Sound.transport(), morph = Jelly.morph(0), spec = Stage.spectrum(); let quant = true, pressed = false, shut = false, sea = { z: 0, hov: 0, wait: 0 }, deep = 0, hover = 0, slowly = 0, T = 0, flowT = 0, humPhase = 0, run = true, live = false, slot = 0, slotT = 0, pulses = [], drops = [], ring = [0, 0, 0, 0], held = false, black = false, growT = 0, breath = 1.2, lastSqueeze = -9, half = 0, boltAt = -9, boltA = 0, boltSeen = -1, tilt = [0, 0], tiltTo = [0, 0], prevHandX = .5, prevHandY = .5, hadHand = false, rippleCd = 0, shown = null;

  /* ---- one contraction. It starts at one point, runs both ways round the rim, and the body answers again only once it is round ---- */
  const beat = q => { if (q <= 0) return 0; if (q < .20) { const x = q / .20; return x * x * (3 - 2 * x); } if (q < .52) { const x = (q - .20) / .32; return 1 - x * x * (3 - 2 * x); } return 0; };
  function squeeze(k, angle, force) { const B = BODY[now.body]; if (!force && turn && turn.u < .93) return false; if (!force && T - lastSqueeze < B.T * .52 + B.lag * .78 + .04) return false; lastSqueeze = T; pulses.unshift({ t: T, a: angle === undefined ? Math.random() * TAU - Math.PI : angle, k, T: B.T * (1 + .8 * deep) }); pulses.length = Math.min(pulses.length, E.body.NP); return true; }
  gel.muscle = (u, a) => { let s = 1; for (const p of pulses) { const age = T - p.t; if (age > 3) continue; const d = Math.abs(((a - p.a + Math.PI * 9) % TAU) - Math.PI) / Math.PI; s -= p.k * beat((age - .32 * d) / 1.15) * (.10 + .30 * u * u); } return s; };

  /* ---- another picture ----
     It starts on a beat. A ring runs out from the centre with the new picture already behind it; the old one is pushed
     ahead of it, goes soft and leaves as an echo. The ring reaches the outline exactly on the next beat, and becomes it. */
  const goal = { look: 0, body: 0 }, bag = []; let wait = null, turn = null, ink = 1, ready = 0, turns = 0, named = 0;
  const heard = () => ctx.currentTime - (ctx.outputLatency || ctx.baseLatency || 0);
  function go(l, b, grid) {
    if (l === goal.look && b === goal.body) return; goal.look = l; goal.body = b; slotT = 0; if (calm || !live) { setLook(l); setBody(b); return; }
    const own = !!(S && run && ext.from), audio = !!(S && run && !ext.from && ctx.state === 'running'), at = audio ? S.change(LOOK[l].sound, quant ? grid || 4 : 1, .13) : T + (own ? .9 : .13); if (S && !audio) S.mode = S.want = LOOK[l].sound;
    wait = { at, audio, own, from: T + .06, limit: T + Math.max(0, audio ? at - heard() : 1) + .6, beat: own ? ext.beat : S ? S.sixteenth * 4 : .47 }; mark();
  }
  // 39 Reading/Species pairs in a shuffled bag: every pair comes up once before any returns, and neither the Reading nor the Species repeats
  function another() {
    if (!bag.length) { for (let l = 0; l < LOOK.length; l++) for (let b = 0; b < 6; b++) if (LOOK[l].trace ? b === 2 : LOOK[l].name === 'metal' ? b === 0 || b === 2 : true) bag.push([l, b]); for (let i = bag.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0, c = bag[i]; bag[i] = bag[j]; bag[j] = c; } }
    let i = bag.findIndex(p => p[0] !== goal.look && p[1] !== goal.body); if (i < 0) i = 0; const p = bag.splice(i, 1)[0]; named = T; go(p[0], p[1], deep > .2 ? 8 : 4);
  }
  function turning(dt) {
    if (wait && T > wait.limit) { wait.audio = false; wait.at = T; }          // the sound has stopped: the picture does not wait for it
    if (wait && wait.own && ext.hit > wait.from) wait.at = ext.hit;           // with a track of your own: its next kick
    const k = s => 1 - Math.exp(-dt / s), t = wait && wait.audio ? heard() : T, soon = wait && (wait.own || wait.at - t < .16); ready += ((ride.armed ? 1 : 0) - ready) * k(.10);
    const speciesOnly = !!(wait && goal.look === now.look && goal.body !== now.body && !LOOK[goal.look].trace && LOOK[goal.look].name !== 'metal');
    ink += ((soon && !speciesOnly ? 0 : 1) - ink) * k(soon && !speciesOnly ? .035 : .30);
    if (wait && t >= wait.at && !(turn && turn.u < .95)) {
      const prevSp = LOOK[now.look].trace ? 2 : (morph.active ? (morph.mix > .5 ? morph.b : morph.a) : now.body);
      const nextSp = LOOK[goal.look].trace ? 2 : goal.body;
      const nextMetal = LOOK[goal.look].name === 'metal';
      if (speciesOnly) {
        wait = null; now.body = goal.body;
        morph.start(prevSp, nextSp, { dur: 1.25 + .55 * deep });
        control(); mark();
      } else {
        E.turn(); turn = Object.assign(wait, { at: Math.max(wait.at, t - dt), soft: clamp(deep * 1.3, 0, 1), u: 0, since: T }); wait = null;
        now.look = goal.look; now.body = goal.body; half = 2; pulses = []; lastSqueeze = -9; growT = 0; ink = 0;
        if (!nextMetal && !LOOK[goal.look].trace && prevSp !== nextSp && !calm) morph.start(prevSp, nextSp, { dur: 1.25 + .55 * deep });
        else morph.snap(nextSp);
        control(); mark();
      }
    }
    if (turn) { turn.u = turn.audio && run && !ext.from ? Math.max(turn.u, (heard() - turn.at) / turn.beat) : turn.u + dt / turn.beat; if (T - turn.since > 4 || turn.u > 1 && 1 + (turn.u - 1) * 2.1 > Math.hypot(E.half[0], E.half[1]) * 1.25 + .1) turn = null; }
  }
  const ringOut = () => { const u = turn.u, f = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }; turnOut[0] = u < 1 ? 1 - Math.pow(1 - Math.max(0, u), 1.9) : 1 + (u - 1) * 2.1; turnOut[1] = 1 - f(.30, 1.25, u); turnOut[2] = Math.max(turn.soft, f(0, .55, u)); turnOut[3] = .95 * f(0, .10, u) * (u < 1 ? 1 : Math.exp(-(u - 1) * 8)); return turnOut; };

  /* ---- sound ---- */
  let ctx = null, S = null, muted = false, lag = .016; const lanes = tr.lanes, ext = { from: '', an: null, bins: null, onset: Sound.onset(), hit: -9, beat: .47, player: null, node: null, stream: null };
  /* On an iPhone, Web Audio obeys the silent switch and a camera prompt can interrupt it. Asking for a playback session
     gets past the switch; before iOS 17 a silent media element does the same. Anything that wakes the page wakes the sound. */
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || /Mac/.test(navigator.platform) && navigator.maxTouchPoints > 1; let hush = null;
  function session(type) {
    if (navigator.audioSession) { try { navigator.audioSession.type = type; } catch (e) { } return; } if (!ios || hush) return;
    const n = 4000, b = new Uint8Array(44 + n), v = new DataView(b.buffer), w = (o, t) => { for (let i = 0; i < t.length; i++) b[o + i] = t.charCodeAt(i); }; w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true); b.fill(128, 44);
    hush = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); hush.loop = true; hush.setAttribute('playsinline', ''); hush.play().catch(() => { hush = null; });
  }
  const awake = () => { if (ctx && live && !document.hidden && ctx.state !== 'running' && ctx.state !== 'closed') ctx.resume().catch(() => { }); };
  function sound() {
    session('playback'); if (ctx) return ctx.resume(); ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); S = Sound.make(ctx, { volume: 0 }); S.auto = true; S.mode = S.want = LOOK[now.look].sound; S.setSpecies(LOOK[now.look].trace ? 2 : now.body); S.start(ctx.currentTime + .25); control(); S.volume(.9);
    setInterval(() => { if (!run || ext.from) return; S.late(); S.run(ctx.currentTime + (document.hidden ? 1.3 : .12 + Math.min(.25, lag * 1.6))); if (document.hidden) S.prune(ctx.currentTime - .15); }, 25); ctx.onstatechange = awake; return ctx.resume();
  }
  function control() {
    if (!S) return; const off = ext.from ? 0 : 1; for (const n in lanes) S.lanes[n] = lanes[n] * off; S.free = !!ext.from; S.quant = quant;
    if (quant && document.hidden) pressed = shut = false;
    tr.syncAuto(S, { run, quant, alone: ride.away > 15 && !shut, playOn: play.on });
    if (quant) S.sink = shut ? 1 : 0;
    const kp = ride.panel;
    S.set({ species: LOOK[now.look].trace ? 2 : now.body, force: play.force, colour: play.colour, level: play.level * (run ? 1 : 0), turn: play.tilt, apart: play.apart, pan: ride.pan, y: ride.y, prox: ride.prox, echo: kp.echo, filter: clamp(.62 - kp.blur * .66, 0, 1), hiss: kp.grain * off, crush: clamp(kp.ascii * 1.5 - .80, 0, 1), cut: black || !run ? 1 : 0 });
  }
  function events() {
    if (!S) return;
    for (const e of S.drain(heard(), .15)) {
      if (e.type === 'kick') kick(e.v, e.n); else if (e.type === 'tick') tick(e.seg, e.v); else if (e.type === 'hum') env.hum = Math.max(env.hum, e.v); else if (e.type === 'hat') env.hat = Math.max(env.hat, e.v); else if (e.type === 'chord') { env.chord = e.v; if (play.level > .2) squeeze(.45 + .4 * play.force); }
    }
  }
  function kick(x) { env.kick = Math.max(env.kick, x * (.45 + .55 * play.force)); ring[0] = gel.cx; ring[1] = gel.cy; ring[2] = .06; ring[3] = .0045 * (.4 + play.force) * x; if (play.force > .30) squeeze((.30 + .65 * play.force) * mix(1, .6, deep)); }
  function tick(seg, x) {
    env.tick = Math.max(env.tick, x); const a = seg / 19 * TAU, r = .84, n = BODY[now.body].lamp.tubes || 8; drops.push([gel.cx + Math.cos(a + gel.angle) * r, gel.cy + Math.sin(a + gel.angle) * r, .055, .010 * x]); lamps[Math.floor(seg / 19 * n) % 64] = 1.25;
    for (let i = 0; i < 9; i++) panel[(seg * 7 + i * 5 + (Math.random() * 64 | 0)) % 64] = Math.random() < .5 ? 0 : 1.25; if (x > .80 && play.force > .45 && T - boltAt > .5) { boltAt = T; boltA = a; boltSeen = -1; }
  }
  /* music from outside: only its attacks are used */
  function listen(dt) {
    if (!ext.from || !ext.an) return; ext.an.getByteFrequencyData(ext.bins);
    const r = ext.onset.step(ext.bins, ctx.sampleRate, ext.an.fftSize, dt, T);
    ext.beat = r.beat; ext.hit = r.hit; env.hum = Math.max(env.hum, r.hum);
    if (r.kick > 0) kick(r.kick); if (r.tick > 0) tick(Math.random() * 19 | 0, r.tick);
  }
  function outside(from) { if (!ext.an) { ext.an = ctx.createAnalyser(); ext.an.fftSize = 2048; ext.an.smoothingTimeConstant = .25; ext.bins = new Uint8Array(ext.an.frequencyBinCount); } ext.from = from; ext.onset.reset(); S.events.length = 0; mark(); }
  function inside() { if (ext.player) ext.player.pause(); if (ext.stream) { ext.stream.getTracks().forEach(t => t.stop()); ext.node.disconnect(); ext.stream = null; session('playback'); } ext.from = ''; if (S) S.start(ctx.currentTime + .1); mark(); }
  function load(file) {
    if (!file || !/^audio|^video/.test(file.type) && !/\.(mp3|wav|flac|m4a|aac|ogg)$/i.test(file.name)) { say('That is not an audio file'); return; } begin(); if (ext.stream) inside();
    if (!ext.player) { ext.player = new Audio(); ext.player.loop = true; outside('file'); const n = ctx.createMediaElementSource(ext.player); n.connect(ext.an); n.connect(S.input); } if (ext.player.src) URL.revokeObjectURL(ext.player.src); ext.player.src = URL.createObjectURL(file); ext.player.play().then(() => { outside('file'); say(file.name); }, () => { inside(); say('This file could not be played'); });
  }
  async function line() {
    if (ext.from === 'line') { inside(); return; }
    session('play-and-record');
    try { const s = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }); begin(); inside(); session('play-and-record'); outside('line'); ext.stream = s; ext.node = ctx.createMediaStreamSource(s); ext.node.connect(ext.an); ext.node.connect(S.input); say('Listening'); } catch (e) { say(e && e.name === 'NotFoundError' ? 'No microphone or interface found' : 'No audio input available here'); session('playback'); }
  }

  /* ---- camera ---- */
  const mon = $('#mon'), out = $('#read'), beatEl = $('#beat');
  const hideMon = () => { mon.hidden = true; out.hidden = true; if (beatEl) beatEl.hidden = true; };
  const showMon = () => { mon.hidden = false; out.hidden = false; if (beatEl) beatEl.hidden = false; };
  hands.onError = err => {
    console.warn('camera', err && err.message || err);
    hideMon(); mark(); say('Hand tracking stopped', 5200);
  };
  async function camera() {
    if (hands.state === 'on' || hands.state === 'opening') { hands.stop(); hideMon(); mark(); say('Camera off'); return false; }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { say('No camera available here'); return false; }
    say('Waking the camera', 9000); mark(true);
    try {
      const ok = await hands.start();
      if (!ok || hands.state !== 'on') return false;
      awake(); showMon(); say('Camera on'); mark(); return true;
    } catch (e) { console.warn('camera', e && e.name, e && e.message); say(e && e.name === 'NotFoundError' ? 'No camera found' : e && e.name === 'NotAllowedError' ? 'No camera access here' : 'Hand tracking did not start', 5200); mark(); return false; }
  }

  /* ---- values: hands when there are any, sliders otherwise ---- */
  let reading = null, flicks = 0, flickEdge = false;
  const swapped = () => { if (ride.turns === turns) return; turns = ride.turns; if (live && run) { control(); another(); } };
  const onFlick = () => {
    flickEdge = ride.flicks !== flicks;
    if (!flickEdge) return;
    flicks = ride.flicks;
    if (!live || !run || black) return;
    const v = clamp(ride.flick || .65, .35, 1);
    if (S && !muted) S.flick(v * .9, ride.pan);
    boltAt = T; boltA = Math.atan2(.5 - ride.y, ride.x - .5); boltSeen = 0;
    env.burst = Math.max(env.burst, .35 * v);
    if (!LOOK[now.look].trace && LOOK[now.look].name !== 'metal') E.body.strike(boltA, 2 + (v * 4 | 0), .022 + .02 * Math.max(0, -play.colour));
  };
  function values(dt) {
    if (S && quant) sea = S.where(heard()); else sea = { z: 0, hov: 0, wait: 0 };
    deep += (sea.z - deep) * (1 - Math.exp(-dt / (sea.z < deep ? .15 : .30))); hover += (sea.hov - hover) * (1 - Math.exp(-dt / .4)); if (deep < .001) deep = 0;
    hands.step(dt); reading = hands.state === 'on' ? hands.play() : null;
    ride.step(dt, hands.state === 'on' ? hands.list : [], hands, knob, { quant });
    play.on = ride.on ? 1 : 0; shut = quant && run && (ride.shut || pressed);
    swapped(); onFlick();
    play.force = ride.force; play.colour = ride.colour; play.level = quant ? 1 : ride.level; play.apart = ride.apart; play.tilt = ride.tilt;
  }

  /* ---- the tutorial. It only watches: everything your hand does here, it does to the piece ---- */
  const lesson = Lesson.make($('#stage'), { calm, next: i => { if (i < 5) squeeze(.8, undefined, true); }, end: () => { $('#stage').classList.remove('learn'); mark(); wake(); } });
  const watched = dt => ({ dt, beat: S && run && !ext.from && ctx.state === 'running' ? S.beat(heard()) : T * 2.14, rate: S ? 1 / (4 * S.sixteenth) : 2.14, hands: hands.state === 'on' ? hands.list.filter(h => h.age > .25) : [], shut: ride.shut, armed: ride.armed, turns: ride.turns, deep, aspect: hands.aspect, colour: now.neg ? '#0b0b0b' : '#ededed' });
  let teachWake = 0;
  function teach(dt) { if (hands.state !== 'on') { lesson.stop(); return; } if (ctx && ctx.state !== 'running') { teachWake += dt; if (teachWake >= .5) { teachWake = 0; awake(); } } else teachWake = 0; lesson.step(watched(dt)); }
  async function learn() { begin(); if (hands.state !== 'on' && !await camera()) return; awake(); if (!run) { run = true; control(); if (S && !ext.from) S.resume(ctx.currentTime + .05); } if (ext.from) inside(); if (!quant) wire(); if (mon.hidden) watch(); $('#say').classList.remove('on'); $('#stage').classList.add('learn'); teachWake = 0; lesson.start(watched(0)); }

  /* ---- one frame ---- */
  const pulseBuf = new Float32Array(E.body.NP * 4), zeroPan = [0, 0], turnOut = [0, 0, 0, 0], viewTilt = [0, 0], tint = Stage.TINT[0].slice(), tintTarget = [1, 1, 1], humSpec = [0, 0], handDrop = [0, 0, .065, 0], flickDrop = [0, 0, .075, 0];
  const tg = { surf: 0, rays: 0, rings: 0, dots: 0, web: 0, limbs: 0, veil: 0, water: 0, piv: 0, trace: 0, flesh: 0, alarm: 0, dim: 1, sq: .7, lag: .5, tail: .6, trail: .3, glow: .3, gloss: .2, flow: .4 };
  const layers = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const shownMetal = { gel, dt: 0, t: 0, kind: 0, drops, ring, lamps, panel, dome: 0, relief: 0, tubes: 0, tubeW: 0, softbox: 0, panelL: 0, size: 1, rot: 0, hum: 0, humSpec, swell: 0, rim: .96, rimW: .14 };
  const shownBody = { a: 0, b: 0, mix: 0, front: -1, pulses: pulseBuf, lag: 0, twist: 0, t: 0, flowT: 0, idle: 0, focus: 1, sq: .7, flesh: 0, alarm: 0, step19: 0, dim: 1, noise: 0, tilt: viewTilt, pan: zeroPan, zoom: .80, water: 0, limbs: 0, veil: 0, surf: 0, edge: 0, edgeW: 0, gloss: 0, flow: 0, rings: 0, rays: 0, dots: 0, web: 0, lay: 0, div: 0, relief: 1, dt: 0, tail: .6, grow: .05, spin: 0, trail: .3, glow: .3, bolt: 0, head: 2, trace: 0, grown: 0, piv: 0, cut: false };
  const shownObj = { dt: 0, t: 0, neg: 1, dark: 0, step: 0, hard: 0, blur: 0, grain: 0, ascii: 0, big: 0, dots: 0, rough: 0, tear: 0, tint, layers, turn: null, body: null, metal: null };
  function frame(dt) {
    T += dt; drops.length = 0; ring[0] = ring[1] = ring[2] = ring[3] = 0;
    if (pinch && !pinch.moved && !pinch.sink) { pinch.held += dt; if (pinch.held >= .24) { pinch.sink = true; press(true); } }
    values(dt); events(); listen(dt); turning(dt); morph.step(dt); if (lesson.on) teach(dt); breath -= dt; if (breath < 0 && !S) { squeeze(.7); breath = 3.4; }
    const earNode = (S && S.ear) || ext.an;
    if (earNode && ctx && run && !black) spec.sample(earNode, ctx.sampleRate, dt); else spec.decay(dt);
    flowT += dt * (1 + 1.25 * spec.mid + .95 * spec.air);
    humPhase = (humPhase + dt * (1.2 + 3.2 * spec.low + 2.4 * spec.mid)) % (TAU * 16);
    if (deep > .5 && live) { slowly -= dt; if (slowly < 0) { squeeze(.42); slowly = 3.7; } }
    if (tr.auto && live && !lesson.on && !play.on && !shut && (!quant || ride.away > 15) && deep < .02) { slotT += dt; if (slotT > SHOW[slot][2]) { slotT = 0; slot = (slot + 1) % SHOW.length; go(SHOW[slot][0], SHOW[slot][1], 16); } }
    const B = BODY[now.body], L = LOOK[now.look], d = (e, s) => Math.exp(-dt / s) * e, k = 1 - Math.exp(-dt / .14), heavy = Math.max(0, -play.colour), crisp = Math.max(0, play.colour), F = play.force, lv = play.level, metal = L.name === 'metal', D = deep * (1 - hover), H = deep * hover;
    env.kick = d(env.kick, .085); env.tick = d(env.tick, .045); env.hum = d(env.hum, .06); env.hat = d(env.hat, .035); env.chord = d(env.chord, .28); env.burst = held ? 1.43 : d(env.burst, .16);
    tg.surf = L.surf || 0; tg.rays = L.rays || 0; tg.rings = L.rings || 0; tg.dots = L.dots || 0; tg.web = L.web || 0; tg.limbs = L.limbs || 0; tg.veil = (L.veil || 0) * (B.veil || 0); tg.water = L.name === 'film' ? B.water || 0 : 0; tg.piv = L.piv || 0; tg.trace = L.trace || 0; tg.flesh = B.flesh || 0; tg.alarm = B.alarm || 0; tg.dim = B.dim || 1; tg.sq = B.sq; tg.lag = B.lag; tg.tail = B.tail; tg.trail = B.trail; tg.glow = B.glow; tg.gloss = B.gloss; tg.flow = B.flow;
    const hadDots = v.dots >= .05, snapped = half > 0;
    for (const n in tg) v[n] = mix(v[n], tg[n], snapped ? 1 : k); half = Math.max(0, half - 1);
    if (L.lay !== undefined) {
      if (!hadDots || calm) v.lay = L.lay;
      else { const rate = Math.abs(L.lay - v.lay) > 1.05 ? dt / .55 : dt / .85; v.lay = clamp(v.lay + Math.sign(L.lay - v.lay) * rate, Math.min(v.lay, L.lay), Math.max(v.lay, L.lay)); }
    }
    v.dark = mix(v.dark, black ? 1 : 0, 1 - Math.exp(-dt / .03));
    for (let i = 0; i < 2; i++) tilt[i] = mix(tilt[i], tiltTo[i], 1 - Math.exp(-dt / .22));
    viewTilt[0] = clamp(tilt[0] + (calm ? 0 : (ride.y - .5) * .42), -1.2, 1.2);
    viewTilt[1] = clamp(tilt[1] + (calm ? 0 : (ride.x - .5) * .48), -1.2, 1.2);
    const proxOff = calm ? 0 : (ride.prox - .33) * .09;
    rippleCd = Math.max(0, rippleCd - dt);
    if (metal && !calm && ride.on && !ride.shut) {
      let hx = (ride.x - .5) * 1.4, hy = (.5 - ride.y) * 1.4;
      const hr = Math.hypot(hx, hy); if (hr > .78) { hx *= .78 / hr; hy *= .78 / hr; }
      if (flickEdge) {
        flickDrop[0] = gel.cx + hx; flickDrop[1] = gel.cy + hy; flickDrop[2] = .075; flickDrop[3] = .014 * Math.max(.4, ride.flick);
        drops.push(flickDrop);
      } else if (hadHand && dt > 0) {
        const sp = Math.hypot(ride.x - prevHandX, ride.y - prevHandY) / dt;
        if (sp > .35 && rippleCd <= 0) { handDrop[0] = gel.cx + hx; handDrop[1] = gel.cy + hy; handDrop[2] = .065; handDrop[3] = clamp(sp * .0035, .0025, .0095); drops.push(handDrop); rippleCd = .085; }
      }
    }
    if (ride.on) { prevHandX = ride.x; prevHandY = ride.y; hadHand = true; } else hadHand = false;
    const spNow = L.trace ? 2 : now.body;
    if (!metal && !L.trace && morph.active) Stage.tintAt(tintTarget, morph.a, morph.b, morph.mix);
    else Stage.tintAt(tintTarget, spNow, spNow, 0);
    const tk = snapped ? 1 : 1 - Math.exp(-dt / .18);
    for (let i = 0; i < 3; i++) tint[i] = mix(tint[i], tintTarget[i], tk);
    let wp = 0; for (let i = 0; i < pulses.length; i++) if (T - pulses[i].t < 9) pulses[wp++] = pulses[i]; pulses.length = wp;
    pulseBuf.fill(0); for (let i = 0; i < pulses.length; i++) { const p = pulses[i]; pulseBuf[i * 4] = T - p.t; pulseBuf[i * 4 + 1] = p.a; pulseBuf[i * 4 + 2] = p.k; pulseBuf[i * 4 + 3] = p.T; }
    growT = L.trace ? growT + dt : 0; const grown = clamp(growT / 6, 0, 1.2), ba = T - boltAt; let bolt = 0, head = 2; if (ba < .4 && !metal && !L.trace) { const n = ba / .045 | 0; if (n !== boltSeen) { boltSeen = n; E.body.strike(boltA, 2 + (F * 4 | 0), .020 + .02 * heavy); } head = ba / .075; bolt = (ba < .10 ? 1.7 : 1.7 * Math.exp(-(ba - .10) / .07) * (.45 + .55 * Math.random())) * (.3 + .7 * F); }
    const kp = ride.panel, s16 = S ? S.sixteenth : .117, e = clamp((kp.echo * (.75 + .5 * F) + play.apart * .4) * (1 + .55 * deep), 0, 1.2) * mix(.45, 1, lv), warp = tr.stepWarp(dt, quant && !!S, S ? S.tap : 3, play.apart), stepN = S ? S.step : Math.floor(T * 8), flick = .74 + .26 * clamp(env.hum * 1.4, 0, 1);
    layers[0][0] = s16 * 3 * warp; layers[0][1] = 1.10 + .10 * play.apart; layers[0][2] = .40 * e;
    layers[1][0] = s16 * 6 * warp; layers[1][1] = 1.32 + .25 * play.apart; layers[1][2] = .32 * e;
    layers[2][0] = Math.min(1.9, s16 * 12 * warp); layers[2][1] = 1.85 + .5 * play.apart; layers[2][2] = .24 * e;
    shownObj.dt = dt; shownObj.t = T; shownObj.neg = now.neg; shownObj.dark = v.dark; shownObj.step = stepN; shownObj.hard = env.burst;
    shownObj.blur = Math.pow(kp.blur, 1.7) * 46 + heavy * 1.6 * lv + 24 * Math.pow(D, 1.6) + 3 * H;
    shownObj.grain = (.30 + 1.0 * kp.grain) * (1 + .55 * heavy * F * lv);
    shownObj.ascii = (.10 + .85 * kp.ascii) * (1 - .55 * D);
    shownObj.big = kp.big;
    shownObj.dots = clamp(kp.ascii * 4 - 3.1, 0, 1);
    shownObj.rough = clamp(heavy * (.18 + .42 * F) * lv * (1 - deep) + clamp(kp.grain * 1.6 - 1.05, 0, 1) * .5, 0, .8);
    shownObj.tear = calm ? 0 : Math.min(1.62, kp.glitch * 1.5 * lv * (1 - .92 * deep) * (.35 + 1.1 * F) * (.012 + env.kick * .20 + env.tick * .12 + env.hat * .10 * crisp) + env.burst * 1.07 * (.3 + kp.glitch) + (held ? .8 : 0));
    shownObj.turn = turn ? ringOut() : null; shownObj.body = null; shownObj.metal = null;
    shown = shownObj;
    if (metal) {
      gel.step(dt); const q = B.lamp; for (let i = 0; i < 64; i++) { lamps[i] = Math.max((B.alarm ? .10 : .92) * flick, d(lamps[i], .16)); panel[i] = mix(panel[i], .82, 1 - Math.exp(-dt / .5)); }
      shownMetal.dt = dt; shownMetal.t = T; shownMetal.kind = now.body; shownMetal.dome = .55 + .10 * env.kick; shownMetal.relief = q.relief * (1 + 2.2 * env.chord);
      shownMetal.tubes = q.tubes || 0; shownMetal.tubeW = (q.tubeW || .03) * (1 + .5 * env.kick); shownMetal.softbox = (q.soft || 0) * flick; shownMetal.panelL = q.panel || 0;
      shownMetal.size = 1 - .12 * D + .04 * H - .03 * ready + proxOff * .75; shownMetal.rot = T * .045 + play.tilt * .8;
      shownMetal.hum = (.0035 * env.hum + .0038 * spec.sub + .0026 * spec.low + .0016 * spec.mid) * mix(.35, 1, lv);
      humSpec[0] = clamp(spec.mid * .75 + spec.air * .85, 0, 1); humSpec[1] = humPhase;
      shownMetal.swell = (.045 + .05 * env.chord + .16 * heavy * F + .055 * spec.low + .035 * spec.mid) * mix(.35, 1, lv); shownMetal.rim = .96; shownMetal.rimW = .14 + .55 * env.kick;
      shown.metal = shownMetal;
    } else {
      const sb = shownBody, morphing = !L.trace && morph.active;
      sb.a = morphing ? morph.a : spNow; sb.b = morphing ? morph.b : spNow; sb.mix = morphing ? morph.mix : 0; sb.front = morphing ? morph.front : -1; sb.lag = v.lag;
      sb.twist = (B.flesh ? .05 : .06) * Math.sin(T * .21) + play.tilt * 1.1 + (L.name === 'spiral' ? .7 * Math.sin(T * .19 + .6) : 0);
      sb.t = T; sb.flowT = flowT; sb.idle = .020 * env.kick - .12 * D + .04 * H - .03 * ready; sb.zoom = clamp(.80 + proxOff, .74, .88);
      sb.focus = 1 - .92 * clamp(Math.max(D * 1.35 - .08, .40 * ready), 0, 1) - .22 * H * (1 - ready);
      sb.sq = v.sq; sb.flesh = L.trace ? 0 : v.flesh * mix(.25, 1, lv); sb.alarm = L.trace ? 0 : v.alarm; sb.step19 = stepN % 361;
      sb.dim = L.trace ? 1 : v.dim + .35 * env.kick * v.alarm;
      sb.noise = clamp(.012 + .15 * heavy * F * lv * (1 - .5 * deep) + .05 * env.chord + .05 * D + .042 * spec.low + .028 * spec.air + .022 * spec.sub, 0, .32) * (L.trace ? .3 : 1);
      sb.water = v.water; sb.limbs = v.limbs; sb.veil = v.veil; sb.surf = v.surf * (1 - .40 * H);
      sb.edge = L.trace ? 0 : .95 * (1 - .45 * H); sb.edgeW = .010 + .060 * env.kick + .014 * ready; sb.gloss = v.gloss;
      sb.flow = v.flow * (.5 + F + .8 * crisp * env.hat + .55 * spec.mid + .45 * spec.air); sb.rings = v.rings; sb.rays = v.rays; sb.dots = v.dots; sb.web = v.web; sb.lay = v.lay;
      sb.div = calm ? 0 : (play.tilt * .00075 + env.chord * .00035 * Math.sin(T * .6)) * (1 - .6 * D); sb.relief = 1; sb.dt = dt; sb.tail = v.tail; sb.grow = .05 + .25 * F * heavy;
      sb.spin = calm || L.trace ? 0 : (play.tilt * .42 + env.chord * .18 * Math.sin(T * .35)) * (1 - .5 * D);
      sb.trail = v.trail * mix(.3, 1, lv); sb.glow = v.glow * (1 + .8 * D); sb.bolt = bolt * (1 - deep); sb.head = head;
      sb.trace = v.trace * (1 - .90 * D - .4 * H) * ink; sb.grown = grown; sb.piv = v.piv * (1 - .85 * deep) * ink; sb.cut = snapped;
      shown.body = sb;
    }
    if (turn) shown.turn[0] *= metal ? .84 * shown.metal.size : (1 + shown.body.idle) * (shown.body.zoom / .80);   // the ring is measured in outlines, whatever size the body has now. On the metal the line one sees lies at .84
    E.draw(shown);
  }

  /* ---- size: one printed dot is one css pixel, so the grain stays coarse on sharp screens ---- */
  let scale = 1, slow = 0, fast = 0, recoverWait = 0, last = 0, once = true;
  const baseLite = E.body.lite;
  function fit() { const w = Math.max(64, canvas.clientWidth), h = Math.max(64, canvas.clientHeight); let k = scale; const cap = 1.9e6; if (w * h * k * k > cap) k = Math.sqrt(cap / (w * h)); E.resize(Math.round(w * k), Math.round(h * k), .33); canvas.style.imageRendering = k === 1 ? 'pixelated' : 'auto'; }
  const cells = $$('#beat i'), sinkEl = $('#sink'); let bars = '';
  function words() {
    const tone = play.colour > .33 ? '  crisp' : play.colour < -.33 ? '  heavy' : ''; if (ride.armed) return 'Open both'; if (named && T - named < 2.4) return LOOK[goal.look].name[0].toUpperCase() + LOOK[goal.look].name.slice(1) + ', ' + $$('[data-body]')[LOOK[goal.look].trace ? 2 : goal.body].textContent; if (!quant) return !ride.on ? (ride.away < 15 ? 'Away' : 'No hand') : ride.shut ? 'Quiet' : Math.round(play.force * 100) + tone + (ride.two ? '  echo ' + Math.round(play.apart * 100) : '');
    if (sea.wait) return 'Up'; if (shut) return 'Under';
    return !ride.on ? (ride.away < 15 ? 'Away' : 'No hand') : Math.round(play.force * 100) + tone + (ride.two ? '  echo ' + Math.round(play.apart * 100) : '');
  }
  // four marks: the beats of the bar; while the music is under they fill up with depth
  function marks() {
    const under = deep > .10, f = under ? deep * 4 : S && run && !ext.from ? ((S.beat(heard()) % 4) + 4) % 4 : -1, key = (under ? 'd' + f.toFixed(1) : 'b' + Math.floor(f)); if (key === bars) return; bars = key;
    cells.forEach((c, i) => c.style.setProperty('--f', (under ? clamp(f - i, 0, 1) : Math.floor(f) === i ? 1 : 0) * 100 + '%')); sinkEl.style.setProperty('--f', (under ? deep : 0) * 100 + '%');
  }
  function monitor(t) {
    marks(); const f = $('#k-force'), c = $('#k-colour'); if (ride.on || ride.centering.force) f.value = knob.force * 100; if (ride.on || ride.centering.colour) c.value = knob.colour * 100;
    if (hands.state !== 'on' || mon.hidden) return; hands.monitor(mon, t, now.neg); const w = words(); if (w !== out.textContent) out.textContent = w;
  }
  function loop(t) {
    requestAnimationFrame(loop); if (document.hidden) { last = 0; return; }
    const raw = last ? (t - last) / 1000 : .016; last = t; lag += (Math.max(.004, raw) - lag) * (raw > lag ? .5 : .02);
    hands.pump(t); monitor(t); if (E.lost) return; if (!run && !once) return; once = false;
    frame(clamp(raw, .004, .04));
    if (raw > .25) return;
    if (raw > .040) {
      slow++; fast = 0;
      if (slow > 45) { slow = 0; recoverWait = Math.min(600, Math.max(180, recoverWait * 2 || 180)); if (scale > .5) { scale = Math.max(.5, scale * .82); fit(); } else if (!E.body.lite) E.body.lite = true; }
    } else {
      slow = Math.max(0, slow - 1);
      if (recoverWait > 0) recoverWait--;
      else if (raw < .022 && (scale < 1 || E.body.lite !== baseLite)) {
        fast++;
        if (fast > 180) { fast = 0; recoverWait = 90; if (E.body.lite && !baseLite) E.body.lite = false; else if (scale < 1) { scale = scale / .82 > .96 ? 1 : scale / .82; fit(); } }
      } else if (raw >= .028) fast = Math.max(0, fast - 2);
    }
  }

  /* ---- words and buttons ---- */
  let sayT = 0; function say(t, ms) { const e = $('#say'); e.textContent = t; e.classList.add('on'); clearTimeout(sayT); sayT = setTimeout(() => e.classList.remove('on'), ms || 2600); }
  const panelEl = $('#panel'); let idle = 0; function wake() { if (!live) return; panelEl.classList.remove('off'); clearTimeout(idle); idle = setTimeout(() => { if (!panelEl.querySelector(':focus-visible')) panelEl.classList.add('off'); }, 4200); }
  function mark(opening) {
    const traceOn = !!LOOK[goal.look].trace, shownSpecies = traceOn ? 2 : goal.body;
    $$('[data-look]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.look === goal.look)); $$('[data-body]').forEach(b => { b.setAttribute('aria-pressed', +b.dataset.body === shownSpecies); b.disabled = traceOn; }); $$('[data-tone]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.tone === now.neg)); $$('[data-hz]').forEach(b => b.setAttribute('aria-pressed', S ? +b.dataset.hz === S.mains : +b.dataset.hz === 60)); $$('[data-lane]').forEach(b => b.setAttribute('aria-pressed', !!lanes[b.dataset.lane]));
    const on = hands.state === 'on'; $('#cam').setAttribute('aria-pressed', on); $('#cam').textContent = opening ? 'Opening' : 'Camera'; $('#watch').hidden = !on; $('#watch').setAttribute('aria-pressed', !mon.hidden); $('#side').hidden = !on || mon.hidden; $('#auto').setAttribute('aria-pressed', tr.auto); $('#line').setAttribute('aria-pressed', ext.from === 'line'); $('#song').setAttribute('aria-pressed', ext.from === 'file'); $('#mute').setAttribute('aria-pressed', muted); $('#quant').setAttribute('aria-pressed', quant); sinkEl.disabled = !quant; $('#stage').classList.toggle('pos', !now.neg);
  }
  const own = () => { tr.setAuto(false); };
  function setLook(i) { goal.look = i; if (now.look === i) return; now.look = i; half = 2; morph.snap(LOOK[i].trace ? 2 : now.body); if (S) S.mode = S.want = LOOK[i].sound; env.burst = Math.max(env.burst, .75); growT = 0; control(); mark(); }
  function setBody(i) { goal.body = i; if (now.body === i) return; now.body = i; half = 2; morph.snap(LOOK[now.look].trace ? 2 : i); pulses = []; lastSqueeze = -9; env.burst = Math.max(env.burst, .6); control(); mark(); }
  function setTone(i) { now.neg = i; env.burst = Math.max(env.burst, .6); mark(); }
  function begin() { if (!live) { live = true; $('#gate').hidden = true; $('#stage').classList.remove('wait'); panelEl.hidden = false; run = true; wake(); } sound(); mark(); }
  const quiet = on => { muted = on; if (S) S.volume(on ? 0 : .9); mark(); };
  function fresh() { const s = 1 + (Math.random() * 9e4 | 0), f = now.body; [0, 2].includes(f) || LOOK[now.look].trace ? [0, 2].forEach(k => E.body.reseed(k, s)) : E.body.reseed(f, s); if (S) S.reseed(s); growT = 0; squeeze(1, undefined, true); env.burst = .8; say('Individual ' + s); }
  $('#go').addEventListener('click', async () => { begin(); await camera(); }); $('#learn').addEventListener('click', learn); $('#again').addEventListener('click', learn);
  $$('[data-look]').forEach(b => b.addEventListener('click', () => { own(); go(+b.dataset.look, goal.body); mark(); })); $$('[data-body]').forEach(b => b.addEventListener('click', () => { own(); go(goal.look, +b.dataset.body); mark(); })); $$('[data-tone]').forEach(b => b.addEventListener('click', () => setTone(+b.dataset.tone))); $$('[data-lane]').forEach(b => b.addEventListener('click', () => { tr.toggleLane(b.dataset.lane); control(); mark(); })); $$('[data-hz]').forEach(b => b.addEventListener('click', () => { if (S && S.mains !== +b.dataset.hz) { S.events.length = 0; S.setMains(+b.dataset.hz); say(b.dataset.hz + ' Hz mains, ' + S.bpm.toFixed(2) + ' bpm'); mark(); } }));
  const press = on => { if (quant && live) pressed = on; else pressed = false; sinkEl.classList.toggle('down', pressed); }, wire = () => { quant = !quant; press(false); if (S) { S.calm(); S.mode = S.want; } ride.shut = false; control(); say(quant ? 'Quantize on' : 'Quantize off'); mark(); };
  sinkEl.addEventListener('pointerdown', e => { sinkEl.setPointerCapture(e.pointerId); press(true); }); for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) sinkEl.addEventListener(n, () => press(false)); sinkEl.addEventListener('keydown', e => { if ((e.key === ' ' || e.key === 'Enter') && !e.repeat) press(true); }); sinkEl.addEventListener('keyup', e => { if (e.key === ' ' || e.key === 'Enter') press(false); }); sinkEl.addEventListener('contextmenu', e => e.preventDefault()); $('#quant').addEventListener('click', wire);
  const watch = () => { mon.hidden ? showMon() : hideMon(); mark(); }, fullscreen = () => { const d = document, p = d.fullscreenElement ? d.exitFullscreen() : $('#stage').requestFullscreen && $('#stage').requestFullscreen(); if (p && p.catch) p.catch(() => say('Full screen is not available here')); };
  $('#auto').addEventListener('click', () => { tr.setAuto(!tr.auto); slotT = 0; control(); mark(); }); $('#cam').addEventListener('click', () => { camera(); }); $('#watch').addEventListener('click', watch); $('#line').addEventListener('click', line); $('#song').addEventListener('click', () => { if (ext.from === 'file') inside(); else $('#file').click(); }); $('#file').addEventListener('change', e => { load(e.target.files[0]); e.target.value = ''; }); $('#mute').addEventListener('click', () => quiet(!muted)); $('#born').addEventListener('click', fresh); $('#shuffle').addEventListener('click', another); $('#full').addEventListener('click', fullscreen);
  $$('input[data-knob]').forEach(r => { const k = r.dataset.knob, set = user => { knob[k] = +r.value / 100; if (user) ride.manual(k); }; r.addEventListener('input', () => set(true)); r.addEventListener('dblclick', () => { r.value = r.defaultValue; set(true); }); set(false); });
  const foldEl = $('#fold');
  if (foldEl) foldEl.addEventListener('click', () => { panelEl.classList.toggle('folded'); const folded = panelEl.classList.contains('folded'); foldEl.setAttribute('aria-expanded', String(!folded)); foldEl.textContent = folded ? 'Controls' : 'Hide controls'; wake(); });
  // mouse & touch: single tap contracts, single drag tilts, two-finger pinch sets Intensity, two-finger hold engages Sink
  const ptrs = new Map(); let drag = null, pinch = null, multi = false;
  const pairOf = () => { const it = ptrs.values(); return [it.next().value, it.next().value]; };
  const clearTouch = () => { if (pinch && pinch.sink) press(false); ptrs.clear(); drag = null; pinch = null; multi = false; };
  canvas.addEventListener('pointerdown', e => {
    if (!live) return;
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { }
    wake();
    if (ptrs.size === 1 && !multi) {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, a: tiltTo[0], b: tiltTo[1], far: false };
    } else if (ptrs.size >= 2) {
      drag = null; multi = true;
      if (!pinch) {
        const [a, b] = pairOf();
        pinch = { d0: Math.hypot(b.x - a.x, b.y - a.y), mx: (a.x + b.x) / 2, my: (a.y + b.y) / 2, f0: knob.force, moved: false, sink: false, held: 0 };
      }
    }
  });
  canvas.addEventListener('pointermove', e => {
    wake();
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size >= 2 && pinch) {
      const [a, b] = pairOf(), d = Math.hypot(b.x - a.x, b.y - a.y), dd = d - pinch.d0, dm = Math.hypot((a.x + b.x) / 2 - pinch.mx, (a.y + b.y) / 2 - pinch.my);
      if (!pinch.sink && !pinch.moved && Math.abs(dd) > 12) pinch.moved = true;
      if (!pinch.sink && !pinch.moved && dm > 28) pinch.held = 0;
      if (pinch.moved) {
        const span = Math.max(160, Math.min(canvas.clientWidth || 390, canvas.clientHeight || 667) * .55), eff = Math.abs(dd) > 12 ? dd - Math.sign(dd) * 12 : 0;
        knob.force = clamp(pinch.f0 + eff / span, 0, 1); ride.manual('force'); $('#k-force').value = knob.force * 100;
      }
    } else if (drag && drag.id === e.pointerId) {
      const x = e.clientX - drag.x, y = e.clientY - drag.y;
      if (Math.hypot(x, y) > 7) drag.far = true;
      if (drag.far) tiltTo = [clamp(drag.a + y / 260, -1.1, 1.1), clamp(drag.b + x / 260, -1.1, 1.1)];
    }
  });
  const up = e => {
    ptrs.delete(e.pointerId);
    if (ptrs.size < 2 && pinch) { if (pinch.sink) press(false); pinch = null; }
    if (ptrs.size === 0) {
      if (!multi && drag && drag.id === e.pointerId && !drag.far && e.type === 'pointerup') {
        const b = canvas.getBoundingClientRect();
        if (squeeze(1, Math.atan2(-(e.clientY - b.top - b.height / 2), e.clientX - b.left - b.width / 2))) { env.burst = Math.max(env.burst, .5); if (S && !muted) S.zap(.4, 0); }
      }
      drag = null; multi = false;
    }
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up); canvas.addEventListener('dblclick', () => { tiltTo = [0, 0]; });
  addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); });
  addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || !live) return; if (lesson.on && !/^(m|f)$/i.test(e.key)) { if (e.key === 'Escape') lesson.stop(); return; } const k = e.key.toLowerCase(), i = '123456'.indexOf(k), j = 'qwertyuo'.indexOf(k); if (e.target.matches && e.target.matches('input[type=range]') && /^arrow/.test(k)) return;
    if (i >= 0) { own(); if (!LOOK[goal.look].trace) go(goal.look, i); mark(); } else if (j >= 0) { own(); go(j, goal.body); mark(); } else if (k === 'x') another(); else if (k === 'i') setTone(now.neg ? 0 : 1); else if (k === 'g') held = true; else if (k === 'd') { if (!e.repeat) press(true); } else if (k === 'k') wire(); else if (k === 'b') { black = !black; control(); } else if (k === 'm') quiet(!muted); else if (k === 'c') $('#cam').click(); else if (k === 'v') watch(); else if (k === 'a') $('#auto').click(); else if (k === 'n') fresh(); else if (k === 'f') fullscreen(); else if (k === 'h') panelEl.classList.toggle('off');
    else if (k === ' ' && !(e.target.closest && e.target.closest('button'))) { e.preventDefault(); run = !run; if (!run && S) S.events.length = 0; control(); if (run && S && !ext.from) S.resume(ctx.currentTime + .05); if (ext.player && ext.from === 'file') run ? ext.player.play() : ext.player.pause(); say(run ? 'Running' : 'Paused'); }
  }); addEventListener('keyup', e => { const k = e.key.toLowerCase(); if (k === 'g') held = false; if (k === 'd') press(false); }); addEventListener('blur', () => { held = false; clearTouch(); press(false); }); panelEl.addEventListener('pointermove', wake); panelEl.addEventListener('focusin', wake);

  document.addEventListener('visibilitychange', () => { if (!document.hidden && S && ctx) S.prune(heard()); awake(); }); addEventListener('pageshow', awake); for (const n of ['pointerdown', 'touchend', 'keydown']) addEventListener(n, awake, true);
  setInterval(control, 33);
  const im = new Image(); im.onload = () => E.letters(im); im.src = 'letters.png'; half = 2; new ResizeObserver(() => { fit(); lesson.fit(); once = true; }).observe(canvas); fit(); mark();  if (calm) { run = false; frame(.016); }
  let warmGen = 0;
  function warmFields() {
    const gen = ++warmGen; let next = 0;
    const step = () => {
      if (gen !== warmGen || E.lost || next >= 6) return;
      const k = next++;
      const p = E.body.prepare ? E.body.prepare(k) : (E.body.get(k), Promise.resolve());
      p.then(() => setTimeout(step, 40), () => setTimeout(step, 160));
    };
    setTimeout(step, 120);
  }
  warmFields();
  requestAnimationFrame(loop);
  window.__vj = { lesson, learn, watched, E, gel, hands, ride, tr, morph, spec, press, wire, go, another, goal, get turn() { return turn; }, get wait() { return wait; }, time: () => T, get sea() { return sea; }, get deep() { return deep; }, get hover() { return hover; }, get scale() { return scale; }, now, v, knob, play, env, frame, values, control, setLook, setBody, setTone, begin, camera, squeeze, monitor, mon, get S() { return S; }, get ctx() { return ctx; }, get shown() { return shown; }, get live() { return live; }, get reading() { return reading; }, get auto() { return tr.auto; }, set auto(x) { tr.setAuto(x); }, get form() { return tr.form; }, set run(x) { run = x; }, set held(x) { held = x; }, ext };
}
requestAnimationFrame(() => setTimeout(boot, 0));
