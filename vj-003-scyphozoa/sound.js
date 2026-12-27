/* sound.js
   Everything is made here, from a mains hum, clicks, noise and one minor chord. No samples.
   Pitch and tempo both come out of the wall socket: 60 Hz, seven cycles to a sixteenth, is 128.57 bpm;
   50 Hz, six cycles to a sixteenth, is 125 bpm. Because every sixteenth holds whole cycles, each hit starts on the same phase.
   The rim of the jellyfish has 19 segments and each owns a sound, so a loop of 19 turns against a bar of 16
   and only meets it again after 19 bars.
   Two values play it: force (how hard and how dense) and colour (-1 heavy kick and noise, +1 thin and crisp).
   Level closes the source but never the echo.
   Quantized (S.quant), drums come in on the half bar and leave on the bar, and S.sink takes the music under.
   There is no riser, no roll, no fill and no silence before anything: parts are only taken away and put back. */
(function () {
  const TAU = Math.PI * 2, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), mix = (a, b, t) => a + (b - a) * t, soft = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  function rng(seed) { let a = (seed * 2654435761) >>> 0; return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
  // levels of each part for the three ways of looking: metal, tissue, trace
  const MIX = [
    { kick: .92, rumble: .46, hum: .62, tick: .60, chord: .42, hiss: .20, drone: .16, arc: 1 },
    { kick: .74, rumble: .74, hum: .10, tick: .26, chord: .92, hiss: .55, drone: .42, arc: .7 },
    { kick: .40, rumble: .24, hum: .34, tick: .80, chord: .0, hiss: .30, drone: .22, arc: 1.1 }];
  const HUM = [[1, 0, 0, .7, 0, 0, .85, 0, 0, .6, 0, 0, .9, 0, .55, 0], [1, .5, 0, 0, 0, .5, 0, 0, 1, .5, 0, 0, 0, 0, .6, 0], [1, 0, .4, 0, 1, 0, .4, 0, 1, 0, .4, 0, 1, 0, .4, .3]];
  const STAB = [[3, 11], [3, 6, 14], []];
  // six Species sonic profiles: Aurelia, Corona, Specimen, Alarm, Chrysaora, Phyllorhiza
  const SPECIES = [
    {
      name: 'Aurelia',
      wave: [0, .18, .55, .14, .88, .12, .76, .10, .68, .08, .56, .06, .48, 0, .38, 0, .30, 0, .24, 0, .18, 0, .14, 0, .10],
      humFreq: 1.35, humQ: 2.8, humDrive: .85,
      ratios: [1, 1.2, 1.5, 1.8, 2.25], detune: 1.0, chordQ: 1.6, chordBright: 1.05,
      tickKind: 'glass', tickBright: 1.15, density: 1.0, arc: 1.0, room: 1.0, rumble: 1.0
    },
    {
      name: 'Corona',
      wave: [0, 1.0, .85, .42, .22, .12, .08, .05, .04, .02, .02, 0, .01, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      humFreq: .62, humQ: 4.8, humDrive: 1.35,
      ratios: [1, 1.2, 1.5, 1.8, 2.0], detune: .80, chordQ: 2.2, chordBright: .78,
      tickKind: 'flesh', tickBright: .68, density: .92, arc: .75, room: .92, rumble: 1.45
    },
    {
      name: 'Specimen',
      wave: [0, .55, .90, .28, .48, .22, .32, .16, .20, .10, .14, .06, .10, 0, .06, 0, .04, 0, 0, 0, 0, 0, 0, 0, 0],
      humFreq: .95, humQ: 2.0, humDrive: .65,
      ratios: [1, 1.25, 1.5, 1.875, 2.25], detune: .35, chordQ: 1.2, chordBright: 1.15,
      tickKind: 'clinical', tickBright: 1.25, density: 1.12, arc: .65, room: .58, rumble: .78
    },
    {
      name: 'Alarm',
      wave: [0, .25, .85, .52, .68, .46, .58, .34, .42, .26, .32, .18, .22, .12, .16, .08, .12, .06, .08, 0, .06, 0, .04, 0, .03],
      humFreq: 1.18, humQ: 4.2, humDrive: 1.10,
      ratios: [1, 1.2, 1.5, 1.75, 2.4], detune: 1.15, chordQ: 2.5, chordBright: 1.22,
      tickKind: 'alarm', tickBright: 1.30, density: 1.18, arc: 1.30, room: .88, rumble: .92
    },
    {
      name: 'Chrysaora',
      wave: [0, .30, 1.0, .42, .82, .38, .66, .30, .56, .24, .44, .18, .36, .14, .30, .12, .24, .10, .20, .08, .16, .06, .13, .04, .10],
      humFreq: 1.10, humQ: 3.4, humDrive: 1.20,
      ratios: [1, 1.2, 1.5, 1.8, 2.25], detune: 2.6, chordQ: 1.9, chordBright: 1.12,
      tickKind: 'sting', tickBright: 1.10, density: 1.05, arc: 1.85, room: 1.18, rumble: 1.05
    },
    {
      name: 'Phyllorhiza',
      wave: [0, .45, .95, .60, .40, .50, .26, .32, .18, .20, .12, .12, .08, .06, .05, 0, .04, 0, .02, 0, 0, 0, 0, 0, 0],
      humFreq: .78, humQ: 2.6, humDrive: .90,
      ratios: [1, 1.2, 1.5, 1.8, 2.667], detune: 1.65, chordQ: 1.5, chordBright: .92,
      tickKind: 'fm', tickBright: .92, density: 1.0, arc: .85, room: 1.48, rumble: 1.15
    }
  ];
  const ALARM_SEMI = [0, 2, 3, 5, 7, 10, 12, 14, 15, 17, 19, 22, 24, 26, 27, 29, 31, 34, 36];
  const FM_RAT = [1.414, 2.756, 2.41, 3.141, 1.732];

  function make(ctx, opt) {
    opt = opt || {}; const sr = ctx.sampleRate, S = { on: true, auto: false, mode: 0, species: 0, force: .5, colour: 0, pan: 0, mains: 60, sixteenth: 7 / 60, step: 0, seed: 3, events: [], density: .42, lanes: {}, level: 1, want: 0, quant: true, sink: 0, grid: 0, push: 0, hue: 0, bar: -1, zero: 0, tap: 3, free: false, last: null };
    const G = v => { const g = ctx.createGain(); g.gain.value = v; return g; }, F = (type, f, q) => { const b = ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q === undefined ? .7 : q; return b; };
    const shape = (k, n) => { const w = ctx.createWaveShaper(), c = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = (i - 512) / 512 * 1.0; c[i] = Math.tanh(x * k) / Math.tanh(k); } w.curve = c; w.oversample = n || '2x'; return w; };
    const tapeSat = (k, n) => { const w = ctx.createWaveShaper(), c = new Float32Array(1025); for (let i = 0; i < 1025; i++) { const x = (i - 512) / 512; c[i] = Math.tanh(x * k) / k; } w.curve = c; w.oversample = n || '2x'; return w; };
    const chain = (...n) => { for (let i = 0; i + 1 < n.length; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; };
    const buffer = (sec, ch, fn) => { const b = ctx.createBuffer(ch, Math.max(1, Math.round(sec * sr)), sr); for (let c = 0; c < ch; c++) fn(b.getChannelData(c), c); return b; };
    const SR0 = 48000, pole = a => 1 - Math.pow(1 - a, SR0 / sr), dec = r => Math.pow(r, SR0 / sr);
    const loop = (b, out, off) => { const s = ctx.createBufferSource(); s.buffer = b; s.loop = true; s.connect(out); s.start(0, off || 0); return s; };

    /* ---- desk ---- */
    const vol = G(opt.volume === undefined ? .8 : opt.volume), limit = ctx.createDynamicsCompressor(), clip = shape(1.15), sum = G(.62), dry = G(1), wet = G(1), air = F('highpass', 24, .5);
    limit.threshold.value = -7; limit.knee.value = 5; limit.ratio.value = 14; limit.attack.value = .002; limit.release.value = .14; chain(sum, air, limit, clip, vol, ctx.destination); dry.connect(sum); wet.connect(sum);
    const ear = ctx.createAnalyser(); ear.fftSize = 1024; ear.smoothingTimeConstant = .5; sum.connect(ear); S.ear = ear;
    const tone = F('lowpass', 9000, .6), tone2 = F('lowpass', 9000, .6), upper = G(1); const near = G(1); chain(upper, tone, tone2, near, dry);                       // the hand's filter, for everything above the drum
    const crushOn = G(0), crushOff = G(1);                                                                                                // coarse steps, the sound of the characters
    const steps = ctx.createWaveShaper(); { const c = new Float32Array(2049); for (let i = 0; i < 2049; i++) { const x = (i - 1024) / 1024; c[i] = Math.round(x * 14) / 14; } steps.curve = c; } const pre = G(1); pre.connect(crushOff); crushOff.connect(upper); chain(pre, steps, crushOn, F('lowpass', 7000, .6), upper);
    const pump = G(1); pump.connect(dry);                                                                                                  // ducked by the kick

    /* ---- tape: two loops, one in time (dual-tap crossfaded) and one free (264 ms), each darker with every turn ---- */
    const send = G(1), tape = [], extIn = F('lowpass', sr / 2, .5), extOut = G(1), extSend = G(0), extRoom = G(0);
    chain(extIn, extOut, pre); chain(extOut, extSend, send);
    {
      const in0 = G(1), sum0 = G(1), dA = ctx.createDelay(2), dB = ctx.createDelay(2), gA = G(1), gB = G(0), fb = G(.4), hp = F('highpass', 170, .5), lp = F('lowpass', 2300, .4), sat = tapeSat(1.6), p = ctx.createStereoPanner(), g = G(.75);
      dA.delayTime.value = dB.delayTime.value = S.sixteenth * 3;
      send.connect(in0); chain(in0, dA, gA, sum0); chain(in0, dB, gB, sum0);
      chain(sum0, hp, lp, sat, fb, in0); chain(lp, g, p, wet); p.pan.value = -.55;
      const wow = ctx.createOscillator(), wd = G(.0006); wow.frequency.value = .47; wow.connect(wd); wd.connect(dA.delayTime); wd.connect(dB.delayTime); wow.start();
      tape.push({ taps: [{ d: dA, g: gA }, { d: dB, g: gB }], active: 0, delay: S.sixteenth * 3, xfadeEnd: -1, fb, lp, g, n: 3 });
    }
    {
      const d = ctx.createDelay(2), fb = G(.4), hp = F('highpass', 170, .5), lp = F('lowpass', 2300, .4), sat = tapeSat(1.6), p = ctx.createStereoPanner(), g = G(.55);
      d.delayTime.value = .264;
      chain(send, d, hp, lp, sat, fb, d); chain(lp, g, p, wet); p.pan.value = .55;
      const wow = ctx.createOscillator(), wd = G(.0011); wow.frequency.value = .31; wow.connect(wd); wd.connect(d.delayTime); wow.start();
      tape.push({ d, fb, lp, g, n: 0 });
    }
    /* ---- room ---- */
    const room = ctx.createConvolver(); room.normalize = true; { const R = rng(91), mK = pole(.0045); room.buffer = buffer(3.4, 2, d => { let l = 0, m = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, k = pole(.34 * Math.exp(-t * 1.25) + .02); l += ((R() * 2 - 1) - l) * k; m += (l - m) * mK; d[i] = (l - m) * Math.exp(-t * 1.75) * Math.min(1, t / .012); } }); }
    const roomIn = G(1), roomOut = G(.85); chain(roomIn, F('highpass', 210, .5), room, roomOut, wet); tape[0].g.connect(roomIn); tape[1].g.connect(roomIn); const toRoom = G(.25); send.connect(toRoom); toRoom.connect(roomIn); chain(extOut, extRoom, roomIn);

    /* ---- raw matter ---- */
    const R0 = rng(17), noise = buffer(3.1, 2, d => { for (let i = 0; i < d.length; i++) d[i] = R0() * 2 - 1; });
    // tape hiss is not flat: it thins out below 1 kHz and carries a little dust
    const hiss = buffer(5.3, 2, d => { const aK = pole(.16), dDec = dec(.90); let a = 0, dust = 0; for (let i = 0; i < d.length; i++) { const w = R0() * 2 - 1; a += (w - a) * aK; if (R0() < 5 / sr) dust = (R0() - .5) * 2.4; dust *= dDec; d[i] = (w - a) * .30 + dust * .5; } });
    // a spark gap: bursts bunch together, each one rings for a moment
    const crackle = buffer(4.1, 2, d => { const r = dec(.93), r2 = r * r, f = 2 * Math.cos(TAU * 3100 / sr) * r, rGain = Math.sin(TAU * 3100 / sr) / Math.sin(TAU * 3100 / SR0), lDec = Math.exp(-26 / sr); let y1 = 0, y2 = 0, live = 0; for (let i = 0; i < d.length; i++) { if (R0() < 9 / sr) live = .5 + R0(); live *= lDec; let x = 0; if (R0() < live * 900 / sr) x = (R0() * 2 - 1) * (.4 + R0()); const y = x * rGain + f * y1 - r2 * y2; y2 = y1; y1 = y; d[i] = clamp(y * .55 + x * .6, -1, 1); } });

    let kickB, heavyB, hatB, openB, rumbleB, ticks = [], kitCache = {}, arcB, zapB;
    function cook() {
      const f0 = S.mains, cyc = f0 === 50 ? 6 : 7; S.sixteenth = cyc / f0; S.bpm = 15 / S.sixteenth; const beat = S.sixteenth * 4;
      // kick: falls onto the mains frequency and stays there
      kickB = buffer(.46, 1, d => { let ph = 0; const R = rng(5); for (let i = 0; i < d.length; i++) { const t = i / sr, f = f0 * (.86 + 4.6 * Math.exp(-t / .011) + 1.25 * Math.exp(-t / .046)); ph += TAU * f / sr; const e = Math.min(1, t / .0008) * Math.exp(-Math.pow(t / .150, 1.5)), c = (R() * 2 - 1) * Math.exp(-t / .0016) * .34; d[i] = Math.tanh((Math.sin(ph) * e * 1.5 + c)) * 1.05; } });
      // the heavy one: longer, driven until it is nearly square, with dirt on the front
      heavyB = buffer(.62, 1, d => { const lK = pole(.22), lGain = Math.sqrt((.22 / (2 - .22)) / (lK / (2 - lK))), R = rng(6); let ph = 0, l = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, f = f0 * (.80 + 3.4 * Math.exp(-t / .014) + 1.1 * Math.exp(-t / .070)); ph += TAU * f / sr; const e = Math.min(1, t / .0008) * Math.exp(-Math.pow(t / .270, 1.9)), w = R() * 2 - 1; l += (w - l) * lK; d[i] = Math.tanh(Math.sin(ph) * e * 3.4 + l * lGain * Math.exp(-t / .030) * 1.5) * 1.0; } });
      hatB = buffer(.12, 2, (d, c) => { const R = rng(81 + c), hK = pole(.62); let a = 0, b = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, w = R() * 2 - 1, r = Math.sign(Math.sin(TAU * f0 * 91.3 * t)) + Math.sign(Math.sin(TAU * f0 * 131.7 * t)) + Math.sign(Math.sin(TAU * f0 * 163.1 * t)); a += (w + r * .30 - a) * hK; b += (a - b) * hK; d[i] = (w + r * .30 - a - b * .25) * .42 * Math.min(1, t / .0003); } });
      // an open hat for the off-beat, dark enough to sit behind the chord
      openB = buffer(.42, 2, (d, c) => { const R = rng(85 + c), hpK = pole(.55), lpK = pole(.62); let a = 0, b = 0, l = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, w = R() * 2 - 1, r = Math.sign(Math.sin(TAU * f0 * 87.1 * t)) + Math.sign(Math.sin(TAU * f0 * 119.3 * t)) + Math.sign(Math.sin(TAU * f0 * 146.7 * t)); a += (w + r * .22 - a) * hpK; b += (a - b) * hpK; l += ((w + r * .22 - a - b * .2) - l) * lpK; d[i] = l * .46 * Math.min(1, t / .0012) * (.80 * Math.exp(-t / .062) + .34 * Math.exp(-t / .15)); } });
      // rumble: what a long dark room gives back between the kicks
      rumbleB = buffer(beat * 4, 2, (d, c) => { const R = rng(40 + c), k = 1 - Math.exp(-TAU * 105 / sr), hK = pole(.0024), nGain = Math.sqrt(sr / SR0), n = d.length; let a = 0, b = 0, h = 0; for (let pass = 0; pass < 2; pass++) for (let i = 0; i < n; i++) { const t = i / sr, w = (t % beat) / beat, e = Math.pow(clamp((w - .12) / .28, 0, 1), 1.4) * Math.exp(-Math.max(0, w - .42) * 2.1), x = (R() * 2 - 1) * nGain; a += (x - a) * k; b += (a - b) * k; h += (b - h) * hK; d[i] = Math.tanh(((b - h) * 6.0 + .34 * Math.sin(TAU * f0 * t) + .10 * Math.sin(TAU * f0 * 2 * t + 1)) * e * 1.5) * .62; } });
      // buzz: noise let through twice per mains cycle
      arcB = buffer(Math.round(1.5 * f0) / f0, 2, d => { const R = rng(60), lK = pole(.55); let l = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, g = Math.pow(Math.abs(Math.sin(TAU * f0 * t)), 9), w = R() * 2 - 1; l += (w - l) * lK; d[i] = clamp((w - l * .5) * g * .75 + Math.sign(Math.sin(TAU * f0 * t)) * .10 * g, -1, 1); } });
      zapB = buffer(.55, 2, (d, c) => { const R = rng(70 + c), r = dec(.992), r2 = r * r; let y1 = 0, y2 = 0; for (let i = 0; i < d.length; i++) { const t = i / sr, f = 300 + 7200 * Math.exp(-t / .045), k = 2 * r * Math.cos(TAU * f / sr), rGain = Math.sin(TAU * f / sr) / Math.sin(TAU * f / SR0), x = (R() * 2 - 1) * Math.exp(-t / .03) * .16 + (R() < 260 * Math.exp(-t / .13) / sr ? (R() * 2 - 1) * .9 : 0), y = x * rGain + k * y1 - r2 * y2; y2 = y1; y1 = y; d[i] = Math.tanh(y * .5 + x) * .8 * Math.exp(-t / .19); } });
      kit();
    }
    /* nineteen small sounds, one per segment of the rim, shaped by active Species */
    function buildTicks(sp) {
      if (kitCache[sp]) return kitCache[sp];
      const P = SPECIES[sp] || SPECIES[0], f0 = S.mains, lK = pole(.5), fleshK = pole(.22), fmK = pole(.36), out = [];
      for (let i = 0; i < 19; i++) {
        const { kind, oct } = S.score[i], r2 = rng(i + S.seed * 100 + sp * 37);
        if (P.tickKind === 'alarm') {
          const f = f0 * 5.5 * Math.pow(2, ALARM_SEMI[i] / 12), len = .028 + (18 - i) * .0016;
          out.push(buffer(len * 3, 1, d => { let l = 0; for (let n = 0; n < d.length; n++) { const t = n / sr, w = r2() * 2 - 1; l += (w - l) * lK; const ping = Math.sin(TAU * f * t) * Math.exp(-t / len * 2.2) + .26 * Math.sin(TAU * f * 2 * t) * Math.exp(-t / (len * .55) * 2.4) + .12 * (w - l) * Math.exp(-t / .0018); d[n] = Math.min(1, t / .00012) * ping * .82; } }));
        } else if (P.tickKind === 'fm') {
          const fc = f0 * [6, 8, 10, 14, 18, 24][(i * 5 + S.seed) % 6], fm = fc * FM_RAT[i % FM_RAT.length], len = .022 + (kind % 3) * .014;
          out.push(buffer(len * 3, 1, d => { let l = 0; for (let n = 0; n < d.length; n++) { const t = n / sr, e = Math.exp(-t / len * 2.6), mod = 2.8 * Math.exp(-t / (len * .75)) * Math.sin(TAU * fm * t), sig = Math.sin(TAU * fc * t + mod) * e; l += (sig - l) * fmK; d[n] = Math.min(1, t / .00012) * l * .9; } }));
        } else if (P.tickKind === 'clinical') {
          const f = f0 * oct * (kind === 3 ? .25 : 1), len = [.006, .005, .004, .016, .011][kind];
          out.push(buffer(len * 2.5, 1, d => { let l = 0; for (let n = 0; n < d.length; n++) { const t = n / sr, e = Math.exp(-t / len * 3.6), w = r2() * 2 - 1; l += (w - l) * lK; d[n] = Math.min(1, t / .00008) * (kind === 2 || kind === 4 ? (w - l) * 1.15 * Math.exp(-t / .0014) : Math.sin(TAU * f * t) * e); } }));
        } else if (P.tickKind === 'flesh') {
          const f = f0 * oct * (kind === 3 ? .09 : .45), len = [.022, .020, .014, .085, .036][kind];
          out.push(buffer(len * 3, 1, d => { let l = 0; for (let n = 0; n < d.length; n++) { const t = n / sr, e = Math.exp(-t / len * 2.1), w = r2() * 2 - 1, raw = kind === 2 ? w * Math.exp(-t / .004) : Math.sin(TAU * f * t * (1 + .5 * Math.exp(-t / .008))) * e; l += (raw - l) * fleshK; d[n] = Math.min(1, t / .00025) * l * 1.1; } }));
        } else if (P.tickKind === 'sting') {
          const f = f0 * oct * (kind === 3 ? .18 : 1.15), len = [.013, .012, .009, .052, .024][kind];
          out.push(buffer(len * 3, 1, d => { let l = 0; for (let n = 0; n < d.length; n++) { const t = n / sr, e = Math.exp(-t / len * 2.8), w = r2() * 2 - 1; l += (w - l) * lK; const snap = (w - l) * 1.2 * Math.exp(-t / .0016) + Math.sin(TAU * f * t * (1 + .9 * Math.exp(-t / .004))) * e * .72; d[n] = Math.min(1, t / .00010) * clamp(snap, -1, 1); } }));
        } else {
          const f = f0 * oct * (kind === 3 ? .125 : 1), len = [.015, .014, .010, .070, .030][kind];
          out.push(buffer(len * 3, 1, d => { let l = 0; for (let n = 0; n < d.length; n++) { const t = n / sr, e = Math.exp(-t / len * 2.4), w = r2() * 2 - 1; l += (w - l) * lK; d[n] = Math.min(1, t / .00012) * (kind === 0 ? (Math.sin(TAU * f * t) + .22 * Math.sin(TAU * f * 2 * t)) * e * .85 : kind === 1 ? (Math.sin(TAU * f0 * 13.3 * t) * .5 + Math.sin(TAU * f0 * 21.7 * t) * .35 + Math.sin(TAU * f0 * 88 * t) * .3) * Math.exp(-t / len * 4) : kind === 2 ? (w - l) * 1.1 * Math.exp(-t / .0022) : kind === 3 ? Math.sin(TAU * f * t * (1 + .7 * Math.exp(-t / .006))) * e * .9 : ((w - l) * Math.exp(-t / .0012) + (t > .0105 ? (w - l) * Math.exp(-(t - .0105) / .0012) : 0))); } }));
        }
      }
      kitCache[sp] = out;
      return out;
    }
    function kit() {
      const R = rng(S.seed * 31 + 7); S.score = []; kitCache = {};
      for (let i = 0; i < 19; i++) {
        const kind = [0, 1, 2, 0, 3, 1, 0, 4, 2, 1][(R() * 10) | 0], oct = [12, 16, 24, 96, 128, 144][(R() * 6) | 0];
        S.score.push({ kind, oct, gate: R(), level: .35 + .65 * R(), late: (R() - .35) * .010 });
      }
      ticks = buildTicks(S.species);
    }

    /* ---- voices that never stop ---- */
    // hum: Species-coupled PeriodicWave harmonics
    const humWaves = SPECIES.map(sp => ctx.createPeriodicWave(new Float32Array(sp.wave.length), Float32Array.from(sp.wave)));
    const humG = G(0), humOut = G(0), humF = F('lowpass', 420, 3.2), humD = shape(3.4), humPre = G(.7); const hum = ctx.createOscillator(); hum.setPeriodicWave(humWaves[S.species]);
    chain(hum, humG, humPre, humD, humF, humOut, pre); const humSend = G(.10); humOut.connect(humSend); humSend.connect(send); hum.start();
    // chord: Species-coupled pure-ratio voicing & detune spread
    const osc = [], chordIn = G(.16), chuff = G(0), stab = G(0), f1 = F('lowpass', 300, 1.6), f2 = F('lowpass', 300, .8), chHP = F('highpass', 150, .6), chOut = G(0), chP = ctx.createStereoPanner(), chDry = G(.42), chSend = G(.95);
    SPECIES[0].ratios.forEach((r, i) => [-1, 1].forEach(s => { const o = ctx.createOscillator(), g = G([.30, .27, .24, .22, .13][i]); o.type = s < 0 ? 'sawtooth' : 'square'; o.detune.value = s * (3 + i * 1.3); o.connect(g); g.connect(chordIn); o.start(); osc.push([o, i, s]); })); loop(noise, chuff, .3); chuff.connect(chordIn);
    chain(chordIn, stab, f1, f2, chHP, chOut, chP, chDry, pre); chain(chOut, chSend, send);
    // the same chord, held, far away
    const drG = G(0), drF = F('lowpass', 260, 1.2), drP = G(.5); chain(chordIn, drF, drP, drG, pump); const drSend = G(.5); drG.connect(drSend); drSend.connect(roomIn);
    const hissF = F('bandpass', 3200, .35), hissG = G(0); loop(hiss, hissF); hissF.connect(hissG); hissG.connect(pump);
    const wallF = F('bandpass', 180, 1.1), wallD = shape(4), wallG = G(0), wallGate = G(1); loop(noise, wallF, 1.1); chain(wallF, wallD, wallG, wallGate, pump);      // a wall of low noise
    const crG = G(0), buG = G(0); let arcSrc; loop(crackle, crG); const arcOut = G(1), arcP = ctx.createStereoPanner(); crG.connect(arcOut); buG.connect(arcOut); chain(arcOut, F('highpass', 320, .5), arcP, dry); const arcSend = G(.16); arcOut.connect(arcSend); arcSend.connect(send);
    const rumG = G(0), rumF = F('lowpass', 150, .6), rums = []; chain(rumG, rumF, pump); const kickG = G(0), kickF = F('lowpass', 3400, .5); chain(kickG, kickF, dry); const tickG = G(0), tickF = F('lowpass', 12000, .5), tickP = ctx.createStereoPanner(); chain(tickG, tickF, tickP, near); const tickSend = G(.17); tickG.connect(tickSend); tickSend.connect(send);

    const to = (p, v, t, k) => p.setTargetAtTime(v, t, k);
    const hold = (p, t) => { if (typeof p.cancelAndHoldAtTime === 'function') p.cancelAndHoldAtTime(t); else { p.cancelScheduledValues(t); p.setValueAtTime(p.value, t); } };
    function applySpecies(idx, t, instant) {
      const spIdx = clamp(idx | 0, 0, SPECIES.length - 1), sp = SPECIES[spIdx];
      S.species = spIdx;
      hum.setPeriodicWave(humWaves[spIdx]);
      const at = t === undefined ? ctx.currentTime : t, f0 = S.mains, key = S.key || 1;
      osc.forEach(([o, i, s]) => {
        const freq = f0 * 4 * sp.ratios[i] * key, det = s * (3 + i * 1.3) * sp.detune;
        if (instant) { o.frequency.setValueAtTime(freq, at); o.detune.setValueAtTime(det, at); }
        else { to(o.frequency, freq, at, .04); to(o.detune, det, at, .04); }
      });
      ticks = buildTicks(spIdx);
    }
    function tune() { const t = ctx.currentTime, f0 = S.mains; hum.frequency.setValueAtTime(f0, t); applySpecies(S.species, t, true); if (arcSrc) { arcSrc.stop(); arcSrc.disconnect(); } arcSrc = loop(arcB, buG); }
    cook(); tune();
    function stopRumbles(t, fade) {
      const f = fade === undefined ? .02 : fade;
      while (rums.length) {
        const v = rums.pop(), at = Math.max(t, v.startAt);
        hold(v.gain.gain, at);
        v.gain.gain.linearRampToValueAtTime(0, at + f);
        v.src.stop(at + f + .005);
      }
    }
    /* hypnotic form: nothing changes but which parts are there. 64 bars, then again */
    const PLAN = { hum: [[0, 1]], tick: [[0, 1]], kick: [[4, 1], [28, 0], [32, 1], [60, 0]], chord: [[0, 0], [8, 1], [40, 0], [48, 1]] };
    const plan = (k, bar) => { const b = bar % 64, p = PLAN[k]; if (!p) return 1; let v = bar >= 64 ? 1 : k === 'kick' ? 0 : 1; if (k === 'kick' && bar >= 64 && b < 4) v = 1; for (const [at, x] of p) if (b >= at && !(bar >= 64 && at === 0)) v = x; return v; };
    S.plan = k => S.auto ? plan(k, Math.max(0, S.bar)) : 1;
    // quantized, the piece on its own never loses its kick: every 28 bars it goes under for four instead
    const calm = (k, bar) => k === 'kick' ? (bar >= 4 ? 1 : 0) : plan(k, bar), tide = () => S.auto && S.bar % 32 >= 28;

    /* ---- which drums play. A step up needs a little more than the mark and a step down a little less, so a trembling hand changes nothing ---- */
    const MARK = [.06, .20, .40, .80], raw = F => F > .80 ? 4 : F > .40 ? 3 : F > .20 ? 2 : F > .06 ? 1 : 0, latch = (F, k) => { while (k < 4 && F > MARK[k] + .03) k++; while (k > 0 && F < MARK[k - 1] - .035) k--; return k; };

    /* ---- going under ----
       A fist never adds a sound. It takes away, slowly, and the room keeps what was there. With the back of the hand the
       top goes first and then the bodies of the sounds, until a pulse behind a wall and one long chord are left. With the
       palm it is the floor that goes, and the light parts stay in the echo. Opening the hand puts everything back on the
       next half bar, and nothing announces it. A bar later the off-beat hat comes in, and that is the whole reward.
       Depth is one slow number, so short or repeated fists cannot pile up: they only move it a little. */
    const sea = { g: 0, z: 0, seen: 0, at: -99, from: 0, rising: false, hat: -999, hov: 0, out: false }, bars = n => n * 16 * S.sixteenth;
    S.depth = t => !S.quant || sea.rising && t >= sea.at ? 0 : sea.z;
    S.where = t => ({ z: S.depth(t), hov: sea.hov, wait: S.quant && !S.sink && !tide() && !sea.rising && sea.z > .25 ? 1 : 0, since: t - sea.at });
    S.beat = t => (t - S.zero) / (4 * S.sixteenth);
    S.calm = () => { sea.g = sea.z = sea.from = 0; sea.at = -99; sea.rising = sea.out = false; };
    /* another picture brings another mix. It starts on a beat and has crossed over by the next one;
       what played before stays behind in the echo */
    const swap = { from: 0, at: -9, step: -1, mode: 0 };
    const mixAt = t => { const b = MIX[S.mode]; if (!S.quant || swap.from === S.mode) return b; const u = soft(0, 1, (t - swap.at) / (4 * S.sixteenth)); if (u >= 1) { swap.from = S.mode; return b; } const a = MIX[swap.from], o = {}; for (const k in b) o[k] = mix(a[k], b[k], u); return o; };
    S.change = (mode, grid, lead) => { const t = ctx.currentTime; if (S.free) { S.mode = S.want = swap.from = mode; return t + lead; } let m = S.step, at = next; while (m % grid || at < t + lead) { m++; at += S.sixteenth; } swap.step = m; swap.mode = mode; return at; };
    // how far the hats have come forward after a return: they wait a bar, fade in over one, stay for eight and fade out again
    const roll = t => { const u = (t - sea.hat) / bars(1); return u < 1 || u > 13 ? 0 : Math.min(1, u - 1, (13 - u) / 4); };
    function drift(t, colour) {
      const dt = clamp(t - sea.seen, 0, .1), k = s => 1 - Math.exp(-dt / s), want = S.sink || tide(); sea.seen = t; sea.hov += (soft(.25, .75, colour) - sea.hov) * k(.8);
      if (sea.rising) { if (t >= sea.at) { sea.rising = sea.out = false; sea.g = sea.z = 0; } return; }
      if (want) { const goal = t < sea.at + bars(2) ? .22 : 1; sea.g += (goal - sea.g) * k(.45); sea.z += (sea.g - sea.z) * k(1.25); }          // two bars of floor after every return
      else if (S.free && sea.z > .03) surface(t); else if (sea.z <= .25) { sea.g += (0 - sea.g) * k(.12); sea.z += (0 - sea.z) * k(.45); if (sea.z < .004) sea.z = 0; }
    }
    function surface(t) { sea.at = t; sea.from = sea.z; sea.rising = true; if (sea.from > .55 && t > sea.hat + bars(12)) sea.hat = t; if (S.last) desk(S.last, t, 0, true); S.events.push({ type: 'surface', t, v: sea.from }); }
    const play = (b, out, v, t, rate) => { const s = ctx.createBufferSource(), g = G(v); s.buffer = b; if (rate) s.playbackRate.value = rate; s.connect(g); g.connect(out); s.start(t); return g; };
    /* one sixteenth */
    function hit(n, t) {
      const Q = S.quant, L = S.lanes, bar = Math.floor(n / 16), q = n % 16, seg = n % 19, s16 = S.sixteenth, E = (type, d) => S.events.push(Object.assign({ type, t, n }, d)); if (S.auto && q === 0) S.bar++;
      if (swap.step >= 0 && n >= swap.step) { swap.from = S.mode; S.mode = S.want = swap.mode; swap.at = t; swap.step = -1; if (Q) S.thrown = t; }
      if (Q && q % 8 === 0) {
        if (!S.sink && !tide() && !sea.rising && sea.z > .25) surface(t); const h = S.depth(t) * sea.hov; sea.out = h > .34 || sea.out && h > .20;
        const to = latch(S.force, S.grid); if (q === 0 && to < S.grid) S.thrown = t; if (to > S.grid || q === 0) { S.grid = to; S.push = S.force; } S.hue = S.colour;
      } else if (!Q) { S.grid = raw(S.force); S.push = S.force; S.hue = S.colour; }
      const z = S.depth(t), d = z * (1 - sea.hov), m = MIX[S.mode], live = k => (L[k] === undefined ? 1 : L[k]) * (S.auto ? (Q ? calm(k, S.bar) : plan(k, bar)) : 1), P = S.push;
      if (q === 0 && live('kick') > .01 && P > .15 && m.rumble) {
        const xfade = .025;
        stopRumbles(t, xfade);
        const src = ctx.createBufferSource(), vg = G(0);
        src.buffer = rumbleB; src.loop = true;
        vg.gain.setValueAtTime(0, t); vg.gain.linearRampToValueAtTime(1, t + xfade);
        chain(src, vg, rumG); src.start(t);
        rums.push({ src, gain: vg, startAt: t });
      }
      const heavy = Math.max(0, -S.hue), crisp = Math.max(0, S.hue), four = q % 4 === 0, lvl = live('kick') < .02 || Q && sea.out ? 0 : S.grid;
      if (lvl > 0 && (q === 0 || q === 8 && lvl > 1 || four && lvl > 2 || !four && lvl > 3 && z < .3 && (q === 14 && bar % 2 === 1 || q === 11 && bar % 4 === 3))) {
        const v = (q === 0 ? 1 : .94) * (four ? 1 : .7); for (const [bf, x] of [[kickB, 1 - heavy], [heavyB, heavy]]) if (x > .02) play(bf, kickG, v * Math.sqrt(x), t);
        hold(pump.gain, t); pump.gain.linearRampToValueAtTime(mix(.22, .62, d), t + .008); pump.gain.setTargetAtTime(1, t + .05, .085); E('kick', { v: v * (1 - .7 * d) });
        if (S.mode === 0) { hold(upper.gain, t); upper.gain.linearRampToValueAtTime(mix(.55, .85, d), t + .008); upper.gain.setTargetAtTime(1, t + .04, .05); }
      }
      // crisp: short metal noise between the kicks, sixteenths when it gets hard
      const back = Q ? roll(t) * (1 - soft(.05, .4, d)) : 0, brush = Math.max(crisp, P > .35 ? .16 * (1 - heavy) : 0) * (1 - soft(.05, .5, d)); if (back > .02 && live('tick') > .01) { if (q % 4 === 2) { play(openB, tickG, back * (.62 + .20 * P), t); E('hat', { v: back }); } else play(hatB, tickG, back * [.10, .19, 0, .25][q % 4] * (.7 + .5 * P), t, 1.12); }
      if (brush > .05 && back < .5 && live('tick') > .01 && (q % 4 === 2 || crisp > .3 && (P > .55 && q % 2 === 0 || P > .78))) { const long = q % 4 === 2, v = brush * (long ? .80 : .34 + .2 * ((n * 7) % 3 === 0)) * (.45 + .55 * P), b = ctx.createBufferSource(), g = G(0); b.buffer = hatB; b.playbackRate.value = long ? 1 : 1.18; chain(b, g, tickG); g.gain.setValueAtTime(v, t); g.gain.setTargetAtTime(0, t + .001, long ? .026 : .008); b.start(t); E('hat', { v }); }
      // heavy: the wall of noise is cut into the rhythm
      if (heavy > .05) { const on = four ? .25 : q % 2 === 0 ? 1 : .55; wallGate.gain.setTargetAtTime(on, t, .012); }
      const k = S.score[seg], accent = n % 304 === 0;
      if (k.gate < S.density * live('tick') * (1 - .7 * d) || accent && z < .2) { const b = ctx.createBufferSource(), v = k.level * (accent ? 1.3 : 1), g = G(v), p = ctx.createStereoPanner(), a = seg / 19 * TAU; p.pan.value = clamp(Math.cos(a) * .85 * (1 - .35 * Math.abs(S.pan)) + S.pan * .55, -.95, .95); b.buffer = ticks[seg]; chain(b, g, p, tickG); b.start(Math.max(t, t + k.late)); E('tick', { seg, v }); }
      const h = HUM[S.mode][q] * (live('hum') > .01 ? 1 : 0), cy = 1 / S.mains; if (h) { const len = (S.mode === 1 ? 5 : 3 + (seg % 3)) * cy; hold(humG.gain, t); humG.gain.linearRampToValueAtTime(h, t + .0012); humG.gain.setValueAtTime(h, t + len - .0015); humG.gain.linearRampToValueAtTime(0, t + len); E('hum', { v: h, len }); }
      let stabV = 0;
      if (STAB[S.mode].includes(q) && live('chord') > .01) { const skip = q === 14 && bar % 4 !== 3 || q === 6 && bar % 2 === 0; if (!skip) stabV = q === 3 ? 1 : .72; }
      if (queuedStab > 0) { if (live('chord') > .01) stabV = Math.max(stabV, queuedStab); queuedStab = 0; }
      if (stabV > 0) chord(t, stabV);
      // parallel motion: the whole chord slides down a tone for two bars out of eight
      if (q === 0) { const key = bar % 8 >= 6 ? 8 / 9 : 1; if (key !== S.key) { S.key = key; const rats = SPECIES[S.species].ratios; osc.forEach(([o, i]) => o.frequency.setValueAtTime(S.mains * 4 * rats[i] * key, t)); } if (bar % 8 === 7 && bar) { const R = rng(bar + S.seed * 9), i = (R() * 19) | 0; S.score[i].gate = R(); } }
    }
    function chord(t, v) {
      const sp = SPECIES[S.species] || SPECIES[0], c = S.cut || (S.quant ? 0 : .5), z = S.depth(t) * (1 - .6 * sea.hov), w = 1 + 1.9 * z, top = 340 + 3000 * c * c * (.75 + .25 * v) * sp.chordBright;
      hold(stab.gain, t); stab.gain.linearRampToValueAtTime(v, t + .004 + .030 * z); stab.gain.setTargetAtTime(0, t + .055 * w, .062 * w);
      hold(chuff.gain, t); chuff.gain.linearRampToValueAtTime(.5 * (1 - z), t + .002); chuff.gain.setTargetAtTime(0, t + .004, .012);
      // the filter opens late, after the attack: that slow onset is what makes it a dub chord
      for (const f of [f1, f2]) { hold(f.frequency, t); f.frequency.linearRampToValueAtTime(240, t + .003); f.frequency.linearRampToValueAtTime(top, t + .003 + .038 * w); f.frequency.setTargetAtTime(230, t + .003 + .05 * w, .075 * w); } S.events.push({ type: 'chord', t, v });
    }
    /* contact broken: the spark and the glitch */
    let queuedStab = 0;
    S.zap = (v, pan) => { const t = ctx.currentTime + .002, b = ctx.createBufferSource(), g = G(.62 * v), p = ctx.createStereoPanner(); p.pan.value = clamp(pan || 0, -.9, .9); b.buffer = zapB; b.playbackRate.value = .8 + Math.random() * .5; chain(b, g, p, dry); const s = G(.5); g.connect(s); s.connect(send); b.start(t); };
    S.stab = v => { const vel = clamp(v === undefined ? .85 : v, .1, 1.2); if (S.quant && !S.free && S.on) queuedStab = Math.max(queuedStab, vel); else chord(ctx.currentTime + .004, vel); };
    S.flick = (v, pan) => { const vel = clamp(v === undefined ? .85 : v, .2, 1.0); S.zap(vel, pan === undefined ? S.pan : pan); if (!S.free) S.stab(vel); };

    let next = 0; S.start = t => { if (swap.step >= 0) S.mode = S.want = swap.from = swap.mode; swap.step = -1; queuedStab = 0; next = t; S.step = 0; S.bar = -1; S.zero = t; S.grid = 0; sea.rising = false; };
    S.resume = t => { if (swap.step >= 0) S.mode = S.want = swap.from = swap.mode; swap.step = -1; next = t; S.zero = t - S.step * S.sixteenth; sea.rising = false; };
    S.run = until => { if (!S.on) return; while (next < until) { hit(S.step, next); S.step++; next += S.sixteenth; } };
    S.late = () => { if (next < ctx.currentTime) { S.zero += ctx.currentTime + .03 - next; next = ctx.currentTime + .03; } };
    S.prune = before => { const q = S.events; if (!q.length) return 0; q.sort((a, b) => a.t - b.t); let i = 0; while (i < q.length && q[i].t < before) i++; if (i) q.splice(0, i); return i; };
    S.drain = (now, maxAge) => { const q = S.events; if (!q.length) return []; q.sort((a, b) => a.t - b.t); const floor = maxAge === undefined ? -Infinity : now - maxAge, due = []; let i = 0; while (i < q.length && q[i].t <= now) { const e = q[i++]; if (e.t >= floor) due.push(e); } q.splice(0, i); return due; };
    S.setSpecies = (idx, t) => { const spIdx = clamp(idx | 0, 0, SPECIES.length - 1); if (spIdx !== S.species) applySpecies(spIdx, t); if (S.last) desk(S.last, t === undefined ? ctx.currentTime : t, S.depth(t === undefined ? ctx.currentTime : t)); };
    /* force, level, echo, filter, hiss, crush, cut: 0..1. colour, turn, pan: -1..1. species: 0..5 */
    S.set = (c, t) => { t = t === undefined ? ctx.currentTime : t; S.last = c; if (c.species !== undefined) { const spIdx = clamp(c.species | 0, 0, SPECIES.length - 1); if (spIdx !== S.species) applySpecies(spIdx, t); } if (S.quant) drift(t, c.colour); desk(c, t, S.depth(t)); };
    // z: how deep. d is the part of it behind the wall (no top), h the part above the floor (no bottom)
    function desk(c, t, z, back) {
      const sp = SPECIES[S.species] || SPECIES[0], Q = S.quant, intOn = S.free ? 0 : 1, d = z * (1 - sea.hov), h = z * sea.hov, put = back ? (p, v, at) => p.setTargetAtTime(v, at, .022) : to, surf = !!(back || (sea.from > .05 && t >= sea.at && t < sea.at + .35)), m = mixAt(t), k = .045, L = n => intOn * (S.lanes[n] === undefined ? 1 : S.lanes[n]), F = c.force, heavy = Math.max(0, -c.colour), crisp = Math.max(0, c.colour), lv = c.level, open = clamp(c.filter + (c.turn || 0) * .30 + crisp * .22 - heavy * .20 - .46 * d - .10 * h, 0, 1), thr = Q && S.thrown !== undefined && t >= S.thrown && t < S.thrown + 8 * S.sixteenth ? 1 : 0;
      const pan = clamp(c.pan || 0, -1, 1), prox = c.prox === undefined ? .33 : clamp(c.prox, 0, 1), proxD = prox - .33, elev = c.y === undefined ? 0 : clamp((.5 - c.y) * 2, -1, 1);
      S.cut = open; S.force = F * (lv > .12 ? 1 : 0); S.colour = c.colour; S.pan = pan; S.density = clamp((.06 + .58 * F + .16 * crisp - .14 * heavy) * sp.density, 0, 1) * (lv > .12 ? 1 : 0); const wall = mix(700, 7500, open);
      put(kickG.gain, m.kick * L('kick') * (.42 + .32 * F - .02 * heavy - .20 * crisp) * lv * (1 - .40 * d), t, .02); put(kickF.frequency, wall * Math.pow(96 / wall, soft(.05, .85, d)), t, k); put(rumG.gain, m.rumble * sp.rumble * L('kick') * (.12 + .28 * F) * (1 + .5 * heavy) * (1 - .8 * crisp) * lv * (Q && !S.grid ? 0 : 1) * (1 - .72 * d) * (1 - h), t, Q && !S.grid ? .4 : k); put(rumF.frequency, 150 - 62 * d, t, k);
      put(humOut.gain, m.hum * L('hum') * (.50 + .60 * F) * (1 + .35 * heavy) * (1 - .55 * crisp) * 1.15 * mix(.10, 1, lv) * (1 - .35 * z), t, k); put(humPre.gain, (.75 + .9 * F + 1.5 * heavy * (1 - .7 * z)) * sp.humDrive, t, k); put(humF.frequency, clamp(260 * sp.humFreq * Math.pow(2, open * 3.6 + F * .7), 120, sr * .42), t, k); put(humF.Q, clamp(sp.humQ + elev * 1.6, 1.0, 8.0), t, k);
      put(tickG.gain, m.tick * L('tick') * (1.0 + 1.0 * F) * (1 + .7 * crisp) * (1 - .45 * heavy) * lv, t, k); put(tickF.frequency, clamp((2500 + 15000 * open - 1700 * d) * sp.tickBright, 900, sr * .45), t, k); put(tickP.pan, clamp(pan * .55, -.75, .75), t, .045); put(chOut.gain, m.chord * L('chord') * 2.3 * (.55 + .45 * F) * lv, t, k); put(chP.pan, clamp(pan * .65, -.75, .75), t, .045); put(f1.Q, clamp(sp.chordQ + elev * 1.1, .6, 5.5), t, k); put(drG.gain, intOn * (m.drone * L('chord') * .55 + (1 - lv) * .10 + (c.apart || 0) * .16 + (.13 * d + .04 * h) * L('chord')) * .9, t, .15); put(drF.frequency, 180 + 700 * open * open + 120 * d + 420 * h, t, .1);
      put(hissG.gain, intOn * m.hiss * c.hiss * 1.25 * (.6 + .8 * heavy + .4 * crisp) * mix(.25, 1, lv) * (1 - .35 * d), t, k); put(hissF.frequency, 900 + 5200 * open, t, .2); put(wallG.gain, intOn * heavy * (.10 + .26 * F) * m.arc * lv * (1 - .85 * z), t, k); put(wallF.frequency, 130 + 520 * F + 420 * open, t, k);
      put(crG.gain, intOn * m.arc * sp.arc * lv * clamp(heavy * (.15 + .55 * F) + F * F * .10, 0, 1) * .85 * (1 - .9 * z), t, .02); put(buG.gain, intOn * m.arc * sp.arc * lv * heavy * F * F * .085 * (1 - z), t, .02); put(arcP.pan, clamp(pan, -.9, .9), t, .03);
      const extOpen = clamp(open / .50, 0, 1), topF = Math.min(18000, sr * .45);
      put(tone.frequency, S.free ? 320 * Math.pow(topF / 320, extOpen) : 320 * Math.pow(2, open * 5.6), t, k); put(tone2.frequency, S.free ? 500 * Math.pow(topF / 500, extOpen) : 500 * Math.pow(2, open * 5.2), t, k); put(tone.Q, S.free ? clamp(.6 + Math.max(0, elev) * 1.8, .5, 3.5) : .6, t, k); put(crushOn.gain, c.crush * (1 - z), t, k); put(crushOff.gain, 1 - c.crush * .85 * (1 - z), t, k);
      // hands apart lengthen the tape. Quantized, the first loop only stops at lengths that sit on the beat, and the second keeps its own 264 ms
      const ap = c.apart || 0, warp = 1 + .5 * ap; if (Q) { if (S.tap === 3 && ap > .36) S.tap = 4; if (S.tap === 4 && ap > .72) S.tap = 6; if (S.tap === 6 && ap < .60) S.tap = 4; if (S.tap === 4 && ap < .26) S.tap = 3; }
      let fb = clamp(c.echo * .62 + ap * .26, 0, .88); fb = Math.min(.88, Math.max(fb, .50 * thr, mix(fb, .44, d), mix(fb, .35, h)));
      const t0 = tape[0], target0 = S.sixteenth * (Q ? S.tap : 3 * warp);
      if (Q) {
        if (Math.abs(target0 - t0.delay) > 1e-4) {
          const sw = Math.max(t, t0.xfadeEnd), start = sw + .003, xfade = .045, prev = t0.taps[t0.active], nextIdx = 1 - t0.active, nxt = t0.taps[nextIdx];
          nxt.d.delayTime.cancelScheduledValues(sw); nxt.d.delayTime.setValueAtTime(target0, sw);
          hold(prev.g.gain, start); prev.g.gain.linearRampToValueAtTime(0, start + xfade);
          hold(nxt.g.gain, start); nxt.g.gain.linearRampToValueAtTime(1, start + xfade);
          t0.active = nextIdx; t0.delay = target0; t0.xfadeEnd = start + xfade + .003;
        }
      } else {
        to(t0.taps[t0.active].d.delayTime, target0, t, .35);
        t0.delay = target0;
      }
      to(tape[1].d.delayTime, Q ? .264 : .264 * warp, t, .25);
      const cut = clamp(c.cut || 0, 0, 1), keep = 1 - cut, cutTau = cut > .5 ? .008 : .004;
      const extFx = clamp(Math.max(0, c.echo - .5) * 1.5 + ap * .85 + z * .65 + Math.abs(c.colour) * .25 + Math.max(0, -proxD) * .30, 0, 1);
      put(tape[0].fb.gain, fb * .82, t, .05); put(tape[1].fb.gain, fb, t, .05); to(send.gain, (.35 + c.echo * .75) * (1 + .40 * thr) * keep, t, cut > .5 ? .008 : k); to(extSend.gain, extFx * .78 * keep, t, cut > .5 ? .008 : k); to(extRoom.gain, extFx * .52 * sp.room * keep, t, cut > .5 ? .008 : k); to(wet.gain, (1 - .38 * d - .06 * h) * keep, t, cut > .5 ? .008 : surf ? .25 : k); put(sum.gain, .62 * (1 - .20 * d - .04 * h), t, k); tape.forEach(q => put(q.lp.frequency, 1100 + 4200 * open, t, .1)); to(roomOut.gain, (.35 + .75 * c.echo + .25 * z) * sp.room * clamp(1 - proxD * .36, .68, 1.25) * keep, t, cut > .5 ? .008 : surf ? .30 : .1); put(toRoom.gain, .25 * sp.room, t, .1);
      // further away: less of the thing itself, as much of the room as before
      put(near.gain, clamp((1 - .62 * d - .04 * h) * (1 + proxD * .36), .18, 1.18), t, k); put(air.frequency, 24 * Math.pow(150 / 24, h) * (S.free ? Math.pow(4, crisp * .7) : 1), t, k); put(extIn.frequency, sr / 2 * Math.pow(340 / (sr / 2), d), t, k); to(dry.gain, keep, t, cutTau); to(extOut.gain, keep, t, cutTau);
    }
    S.setMains = hz => { S.mains = hz; const was = ctx.currentTime; stopRumbles(was, .02); cook(); tune(); S.start(was + .05); };
    S.reseed = v => { S.seed = v; kit(); }; S.volume = (v, t) => to(vol.gain, v, t === undefined ? ctx.currentTime : t, .03); S.input = extIn; S.ctx = ctx;
    return S;
  }
  function onset() {
    const st = { max: [.05, .05, .05], prev: 0, hi: 0, avg: 0, hit: -9, hiHit: -9, beat: .47 };
    st.reset = () => { st.max = [.05, .05, .05]; st.prev = 0; st.hi = 0; st.avg = 0; st.hit = -9; st.hiHit = -9; };
    st.step = (bins, sr, fftSize, dt, T) => {
      const hz = sr / fftSize, band = (a, b) => {
        let s = 0; const i0 = Math.max(1, a / hz | 0), i1 = Math.min(bins.length - 1, b / hz | 0);
        for (let i = i0; i <= i1; i++) s += bins[i] * bins[i];
        return Math.sqrt(s / Math.max(1, i1 - i0 + 1)) / 255;
      };
      const stepDt = Math.max(1e-4, dt || 1 / 60), agc = Math.pow(.9993, stepDt * 60), kBase = 1 - Math.exp(-stepDt / .024), kAvg = 1 - Math.exp(-stepDt / .325);
      const e = [band(35, 125), band(250, 2200), band(4500, 12000)].map((x, i) => { st.max[i] = Math.max(st.max[i] * agc, x, .05); return x / st.max[i]; });
      const flux = Math.max(0, e[0] - st.prev), up = Math.max(0, e[2] - st.hi);
      st.prev += (e[0] - st.prev) * kBase; st.hi += (e[2] - st.hi) * kBase; st.avg += (flux - st.avg) * kAvg;
      let kick = 0, tick = 0;
      if (flux > .10 + st.avg * 2.6 && e[0] > .45 && T - st.hit > .16) {
        const g = T - st.hit; if (g > .33 && g < .75) st.beat = mix(st.beat, g, .35);
        st.hit = T; kick = e[0];
      }
      if (up > .22 && T - st.hiHit > .06) { st.hiHit = T; tick = clamp(e[2], .3, 1); }
      return { kick, tick, hum: e[1] * .8, beat: st.beat, hit: st.hit };
    };
    return st;
  }

  function transport() {
    const lanes = { kick: 1, hum: 1, tick: 1, chord: 1 };
    const tr = { lanes, form: true, auto: true, echoWarp: 1 };
    tr.toggleLane = name => {
      if (!(name in lanes)) return;
      lanes[name] = lanes[name] ? 0 : 1;
      tr.form = !!(lanes.kick && lanes.hum && lanes.tick && lanes.chord);
    };
    tr.setAuto = on => {
      tr.auto = !!on;
      if (tr.auto) { for (const k in lanes) lanes[k] = 1; tr.form = true; }
    };
    tr.syncAuto = (S, state) => {
      if (!S) return;
      const nextAuto = tr.form && (state.quant ? state.alone : !state.playOn);
      if (state.run && state.quant && nextAuto && !S.auto) S.bar = 32 + (S.bar + 1) % 4;
      S.auto = nextAuto;
    };
    tr.stepWarp = (dt, quant, tap, apart) => {
      const target = quant ? tap / 3 : 1 + .5 * apart;
      tr.echoWarp += (target - tr.echoWarp) * (1 - Math.exp(-Math.max(0, dt) / .18));
      return tr.echoWarp;
    };
    return tr;
  }

  const api = { make, MIX, SPECIES, onset, transport }; if (typeof window !== 'undefined') window.Sound = api; if (typeof module !== 'undefined') module.exports = api;
})();
