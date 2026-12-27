/* fields.js
   Draws the discrete parts of one jellyfish, seen from above, into a square canvas.
   Red   = added thickness (canals, membranes' edges, spots)
   Green = pigment that blocks light (stripes, speckles)
   Blue  = flow mask (where a signal can travel)
   Every call takes a seed, so each individual is different. */
(function () {
  const TAU = Math.PI * 2, EXT = 1.06;
  const IN_WORKER = typeof WorkerGlobalScope !== 'undefined' && typeof self !== 'undefined' && self instanceof WorkerGlobalScope;
  const SCRIPT_URL = typeof document !== 'undefined' && document.currentScript ? document.currentScript.src : '';
  function makeCanvas(S) {
    if (IN_WORKER || (typeof document === 'undefined' && typeof OffscreenCanvas !== 'undefined')) {
      return new OffscreenCanvas(S, S);
    }
    const c = document.createElement('canvas'); c.width = c.height = S; return c;
  }
  function rng(seed) {
    let a = (seed * 2654435761) >>> 0;
    return function () {
      a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  const clamp = (x, a, b) => x < a ? a : x > b ? b : x;
  const sm = (a, b, x) => { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); };
  const lerp = (a, b, t) => a + (b - a) * t;
  function curve(pts) { return x => { for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) { const a = pts[i - 1], b = pts[i]; return lerp(a[1], b[1], clamp((x - a[0]) / (b[0] - a[0]), 0, 1)); } return pts[pts.length - 1][1]; }; }
  const angd = (a, b) => { let d = (a - b) % TAU; if (d > Math.PI) d -= TAU; if (d < -Math.PI) d += TAU; return d; };

  function board(S) {
    const c = makeCanvas(S);
    const x = c.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, S, S);
    x.globalCompositeOperation = 'lighter'; x.lineCap = 'round'; x.lineJoin = 'round';
    x.translate(S / 2, S / 2);
    const U = S / 2 / EXT, k = S / 2048;                       // U: pixels per bell radius, k: line-weight unit
    const P = (u, a) => [Math.cos(a) * u * U, Math.sin(a) * u * U];
    const col = (r, g, b) => 'rgb(' + Math.round(clamp(r, 0, 1) * 255) + ',' + Math.round(clamp(g, 0, 1) * 255) + ',' + Math.round(clamp(b, 0, 1) * 255) + ')';
    function path(pts, close) { x.beginPath(); pts.forEach((p, i) => { const q = P(p[0], p[1]); i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1]); }); if (close) x.closePath(); }
    function line(pts, w, c, close) { path(pts, close); x.lineWidth = Math.max(.35, w * k); x.strokeStyle = c; x.stroke(); }
    function fill(pts, c) { path(pts, true); x.fillStyle = c; x.fill(); }
    function dot(u, a, r, c) { const q = P(u, a); x.beginPath(); x.arc(q[0], q[1], r * k, 0, TAU); x.fillStyle = c; x.fill(); }
    function ell(u, a, rr, rt, c, rot) { const q = P(u, a); x.beginPath(); x.ellipse(q[0], q[1], Math.max(.3, rr * k), Math.max(.3, rt * k), a + (rot || 0), 0, TAU); x.fillStyle = c; x.fill(); }
    function poly(u, a, r, n, ph, c) { const q = P(u, a); x.beginPath(); for (let i = 0; i < n; i++) { const t = ph + i / n * TAU; const X = q[0] + Math.cos(t) * r * k, Y = q[1] + Math.sin(t) * r * k; i ? x.lineTo(X, Y) : x.moveTo(X, Y); } x.closePath(); x.fillStyle = c; x.fill(); }
    function ring(u, w, c) { x.beginPath(); x.arc(0, 0, u * U, 0, TAU); x.lineWidth = Math.max(.35, w * k); x.strokeStyle = c; x.stroke(); }
    return { c, x, U, k, P, col, line, fill, dot, ell, poly, ring };
  }


  /* Canal network. A canal starts at the rim and grows inward until it meets a neighbour, and about
     four in five join the younger one (Song et al. 2023). From .74 of the radius outward the number of
     canals follows a count made on the dark-field reference (97 at .74, 192 near the rim). Further in
     the count also catches the oral arms, so the values there are set lower by hand. */
  function network(R, target, uMin, wave) {
    const n0 = Math.round(target(1)), act = [], done = [], nodes = [], du = .004; let id = 0;
    for (let i = 0; i < n0; i++) act.push({ id: id++, a: (i + .5 + (R() - .5) * .6) / n0 * TAU, size: 1, born: 1, pts: [], seed: R() * 99, drift: R() - .5 });
    for (let i = 0; i < 8; i++) { const b = act[Math.round((i + .5) / 8 * n0) % n0]; b.keep = true; b.a = (i + .5) / 8 * TAU; }   // eight adradial canals stay straight
    let u = 1; act.forEach(b => b.pts.push([1, b.a, 1]));
    while (u > uMin) {
      u -= du; const want = target(u); let live = 0; for (const b of act) if (!b.to) live++;
      while (live > want) {
        let best = null, bs = 1e9;
        for (let t = 0; t < 9; t++) {
          const i = (R() * act.length) | 0, b = act[i]; if (b.to || b.keep) continue;
          const l = act[(i + act.length - 1) % act.length], r = act[(i + 1) % act.length], dl = Math.abs(angd(b.a, l.a)), dr = Math.abs(angd(r.a, b.a));
          let to = R() < .8 ? (l.born < r.born ? l : r) : (dl < dr ? l : r); if (to.to || to.keep) to = to === l ? r : l; if (to.to || to.keep || to === b) continue;
          const s = Math.abs(angd(to.a, b.a)) * (1 + b.size * .03); if (s < bs) { bs = s; best = [b, to]; }
        }
        if (!best) break; const b = best[0]; b.to = best[1]; b.m0 = u; b.m1 = u - (.018 + R() * .045); b.a0 = b.a; live--;
      }
      for (let i = 0; i < act.length; i++) {
        const b = act[i];
        if (b.to) {
          let tg = b.to; while (tg.dead) tg = tg.to; const t = sm(b.m0, b.m1, u); b.a = b.a0 + angd(tg.a, b.a0) * t; b.pts.push([u, b.a, b.size]);
          if (u <= b.m1) { b.dead = true; b.host = tg; b.end = u; tg.size += b.size; tg.born = u; nodes.push([u, tg.a, tg.size]); done.push(b); act.splice(i, 1); i--; }
        } else if (b.keep) { b.a += Math.sin(u * 13 + b.seed) * .00025; b.pts.push([u, b.a, b.size + 6]); }
        else {
          const l = act[(i + act.length - 1) % act.length], r = act[(i + 1) % act.length], s0 = b.seed, w = Math.sin(u * 17 + s0 * 7) + .8 * Math.sin(u * 31.3 + s0 * 13) + .6 * Math.sin(u * 67.7 + s0 * 29);
          b.a += angd(l.a + angd(r.a, l.a) / 2, b.a) * .012 + w * .00085 * wave * (1.2 - u) / Math.max(.3, u) + b.drift * .0004 * wave; b.pts.push([u, b.a, b.size]);
        }
      }
    }
    act.forEach(b => { b.end = u; }); const branches = done.concat(act);
    // generation: straight, first tree, first sprouts, late sprouts (the four colours of the published figure)
    branches.forEach(b => { b.cls = b.keep ? 0 : b.end < .54 ? 1 : b.end < .74 ? 2 : 3; });
    return { branches, nodes };
  }
  const CANALS = curve([[0, 14], [.32, 20], [.42, 34], [.5, 50], [.56, 62], [.62, 72], [.68, 86], [.74, 97], [.8, 123], [.85, 137], [.9, 161], [.94, 192], [1, 200]]);
  const nets = new Map(), MAX_NETS = 4;
  function aureliaNet(seed) {
    if (nets.has(seed)) { const v = nets.get(seed); nets.delete(seed); nets.set(seed, v); return v; }
    const v = network(rng(seed), CANALS, .30, 1.6); nets.set(seed, v);
    while (nets.size > MAX_NETS) nets.delete(nets.keys().next().value);
    return v;
  }

  /* union of all canals as one shape: outer strokes minus inner strokes leaves the double wall */
  function bands(b, net, width, wall, ringU, ringW) {
    const S = b.c.width, m = makeCanvas(S); const x = m.getContext('2d'); x.fillStyle = '#000'; x.fillRect(0, 0, S, S); x.translate(S / 2, S / 2); x.lineCap = x.lineJoin = 'round';
    const go = (shrink, c) => {
      x.strokeStyle = c;
      net.branches.forEach(br => { const p = br.pts; for (let i = 0; i < p.length - 1; i += 4) { const e = Math.min(p.length - 1, i + 5), u = p[i][0]; if (u < .315) break; const w = width(p[i][2], u, br) * (1 + .16 * Math.sin(u * 83 + br.seed * 11) + .10 * Math.sin(u * 171 + br.seed * 5)) - shrink; if (w <= .2) continue; x.lineWidth = w * b.k; x.beginPath(); for (let q = i; q <= e; q++) { const P = b.P(p[q][0], p[q][1]); q === i ? x.moveTo(P[0], P[1]) : x.lineTo(P[0], P[1]); } x.stroke(); } });
      if (ringU) { x.lineWidth = (ringW - shrink) * b.k; x.beginPath(); x.arc(0, 0, ringU * b.U, 0, TAU); x.stroke(); }
    };
    go(0, '#fff'); go(wall * 2, '#3c3c3c'); return m;
  }
  function stamp(b, m, r, bl) { const x = m.getContext('2d'); x.setTransform(1, 0, 0, 1, 0, 0); x.globalCompositeOperation = 'multiply'; x.fillStyle = b.col(r, 0, bl); x.fillRect(0, 0, m.width, m.height); b.x.save(); b.x.setTransform(1, 0, 0, 1, 0, 0); b.x.drawImage(m, 0, 0); b.x.restore(); }

  function horseshoe(a0, uc, hw, hh, j) {
    return (t, g) => { const ph = lerp(-2.55, 2.55, t), w = 1 + .05 * Math.sin(ph * 3 + j) + .03 * Math.sin(ph * 7 + j * 2), X = uc + Math.cos(ph) * hh * g * w, Y = Math.sin(ph) * hw * g * w; return [Math.hypot(X, Y), a0 + Math.atan2(Y, X)]; };
  }

  /* ---------- 0 Aurelia as light: thin glowing lines on nothing ---------- */
  function halo(S, seed) {
    const net = aureliaNet(seed), R = rng(seed + 5), b = board(S), c = b.col;
    net.branches.forEach(br => { const p = br.pts; for (let i = 0; i < p.length - 1; i += 5) { const seg = p.slice(i, i + 6), s = seg[0][2], u = seg[0][0], f = sm(.27, .40, u), w = 1.15 + .95 * Math.pow(s, .38) * (1.25 - .55 * u), lit = .30 + .46 * sm(.80, .34, u) + .16 * sm(.84, 1, u); b.line(seg, w * 9, c(.012 * f, 0, 0)); b.line(seg, w * 3.6, c(.036 * f, 0, 0)); b.line(seg, w, c(lit * f, 0, .8 * f)); } });
    net.nodes.forEach(n => b.dot(n[0], n[1], 1.8 + 1.1 * Math.pow(n[2], .4), c(.7, 0, .6)));
    for (let i = 0; i < 4; i++) {
      const sh = horseshoe(i / 4 * TAU + TAU / 8 * 0, .235, .118, .112, R() * 9);
      for (let k = 0; k < 11; k++) { const g = lerp(.56, 1, k / 10), p = []; for (let q = 0; q <= 90; q++) p.push(sh(q / 90, g)); const last = k === 10; if (last) { b.line(p, 40, c(.03, 0, 0)); b.line(p, 18, c(.10, 0, 0)); } b.line(p, last ? 3.4 : 1.1, c(last ? .95 : .10 + .028 * k, 0, last ? .9 : 0)); }
      for (let q = 0; q <= 58; q++) { const p = sh(q / 58, 1.015 + .015 * R()); b.dot(p[0], p[1], 4.2 + R() * 3.8, c(.62, 0, .8)); b.dot(p[0], p[1], 12, c(.05, 0, 0)); }
      for (let q = 0; q < 150; q++) { const t = (q + R() * .7) / 150, l = .10 + R() * .30, p = []; for (let s = 0; s <= 6; s++) p.push(sh(t + .010 * Math.sin(s * .8 + q), lerp(.98, .98 - l, s / 6))); b.line(p, 1.0, c(.30, 0, .1)); }
    }
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; b.dot(.978, a, 7, c(.9, 0, .9)); b.dot(.978, a, 24, c(.12, 0, 0)); }
    for (let i = 0; i < 1080; i++) { const a = (i + R() * .4) / 1080 * TAU; b.line([[.966, a], [.998, a]], 1, c(.17, 0, .5)); }
    b.ring(.964, 12, c(.05, 0, 0)); b.ring(.964, 1.5, c(.42, 0, .5)); b.ring(.998, 2.2, c(.95, 0, .4));
    return b.c;
  }

  /* ---------- 2 Aurelia under dark field ---------- */
  function darkfield(S, seed) {
    const net = aureliaNet(seed), R = rng(seed + 9), b = board(S), c = b.col;
    const m = bands(b, net, (s, u, br) => br.keep ? 17 : 8.5 + 3.4 * Math.pow(s, .42) * (1.35 - .55 * u), 1.9, .955, 15); stamp(b, m, .50, .75);
    // small irregular cells close to the stomach
    for (let i = 0; i < 70; i++) { const a0 = ((i % 4) + .0) / 4 * TAU + (R() - .5) * .55, u = .37 + R() * .09, n = 7, p = []; for (let q = 0; q < n; q++) { const t = q / n * TAU; p.push([u + Math.sin(t) * (.008 + R() * .008), a0 + Math.cos(t) * (.020 + R() * .016)]); } b.line(p, 1.3, c(.18, 0, 0), true); }
    for (let i = 0; i < 4; i++) {
      const a0 = i / 4 * TAU, uc = .262, X = (r, t) => { const e = r > 0 ? 1 : .62; const x = uc + r * .082 * e, y = t * .128; return [Math.hypot(x, y), a0 + Math.atan2(y, x)]; };
      const out = []; for (let q = 0; q <= 60; q++) { const t = q / 60 * TAU, k = 1 + .03 * Math.sin(t * 5 + i); out.push(X(Math.cos(t) * k * Math.pow(Math.abs(Math.cos(t)), -.12), Math.sin(t) * k)); }
      b.fill(out, c(.46, 0, .4)); for (let k = 0; k < 4; k++) b.line(out, 30 - k * 7, c(.045, 0, 0)); b.line(out.map(p => [p[0] * 1.0 + .018, p[1]]), 1.2, c(.14, 0, 0), true);
      for (let q = 0; q < 900; q++) { const r = Math.sqrt(R()) * .95, t = R() * TAU, p = X(Math.cos(t) * r, Math.sin(t) * r), d = R() * TAU, l = .006 + R() * .010; b.line([[p[0], p[1]], [p[0] + Math.cos(d) * l, p[1] + Math.sin(d) * l / p[0]]], 1.3, c(R() < .5 ? .10 : .20, 0, 0)); if (R() < .5) b.line([[p[0], p[1]], [p[0] + Math.sin(d) * l, p[1] + Math.cos(d) * l / p[0]]], 1.1, c(0, .22, 0)); }
      for (let q = 0; q < 620; q++) { const t = R() * TAU, r = 1 + (R() - .35) * .22, p = X(Math.cos(t) * r, Math.sin(t) * r); b.dot(p[0], p[1], 1.6 + R() * 4.4, c(.12 + R() * .24, 0, .3)); }
      const x0 = a0 + TAU / 8; for (let q = 0; q < 760; q++) { const s = R(), w = (.012 + .030 * s) * (R() + R() - 1); b.dot(.02 + s * .235, x0 + w / (.02 + s * .235) + (s - .5) * .22 * (i % 2 ? 1 : -1), 1.4 + R() * 4.6, c(.12 + R() * .26, 0, .5)); }
    }
    for (let i = 0; i < 90; i++) { const u = .3 + R() * .5, a = R() * TAU, d = R() * TAU; if (R() < .6) b.dot(u, a, 1.5 + R() * 2, c(.6, 0, 0)); else b.fill([[u, a], [u + .008 * Math.cos(d), a + .008 * Math.sin(d) / u], [u + .02 * Math.cos(d + .3), a + .02 * Math.sin(d + .3) / u]], c(.4, 0, 0)); }
    // rim: 359 tentacles, each a small hammer; eight notches carry a sense organ
    for (let i = 0; i < 359; i++) { const a = (i + .5) / 359 * TAU, o = Math.abs(((a / TAU * 8 + .5) % 1) - .5) / 8 * TAU; if (o < .026) continue; const w = .0032; b.line([[.967, a - w], [.989, a - w * .8]], 1.2, c(.45, 0, .3)); b.line([[.967, a + w], [.989, a + w * .8]], 1.2, c(.45, 0, .3)); b.dot(.9905, a, 4.6 + R() * 1.8, c(.92, 0, 1)); }
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; b.dot(.980, a, 5.5, c(1, 0, 1)); b.line([[.955, a], [.980, a]], 3, c(.7, 0, .8)); for (let s = -1; s <= 1; s += 2) { const p = []; for (let q = 0; q <= 16; q++) { const t = q / 16; p.push([.966 + .030 * Math.sin(t * Math.PI), a + s * lerp(.006, .030, t)]); } b.line(p, 1.6, c(.5, 0, .2)); } }
    b.ring(.998, 1.6, c(.55, 0, .3));
    return b.c;
  }

  /* ---------- 1 crown jelly, flesh. 19 segments and eight pairs of lobes, as counted ---------- */
  const SEG = 19;
  function flesh(S, seed) {
    const R = rng(seed + 41), b = board(S), c = b.col, G = v => c(0, v, 0), st = TAU / SEG;
    for (let i = 0; i < 1500; i++) { const a = R() * TAU, u = .50 + R() * .2; b.line([[u, a], [u + .03 + R() * .06, a + (R() - .5) * .02]], 1 + R() * 2, c(.02 + R() * .05, 0, 0)); }
    for (let k = 0; k < 26; k++) b.ring(.50 + k * .0105, 1, c(.035 + .03 * R(), 0, 0));
    // red coronal ring with tongues reaching in between the slits
    const wob = a => .004 * Math.sin(a * SEG) + .003 * Math.sin(a * 7 + 1);
    for (let k = 0; k < 9; k++) { const p = []; for (let q = 0; q <= 420; q++) { const a = q / 420 * TAU; p.push([.800 + (k - 4) * .0062 + wob(a), a]); } b.line(p, 13, c(.055 + .035 * (4 - Math.abs(k - 4)), 0, .10), true); }
    for (let q = 0; q < 2400; q++) { const a = R() * TAU; b.line([[.778 + R() * .044, a], [.778 + R() * .044, a + .010 + R() * .03]], 1.2, c(.05 + R() * .10, 0, 0)); }
    for (let i = 0; i < SEG * 2; i++) { const a = (i + .5) / SEG / 2 * TAU + (R() - .5) * .02, L = .055 + R() * .035, w = .052 + R() * .02; for (let k = 0; k < 7; k++) { const g = 1 - k / 8, p = []; for (let q = 0; q <= 22; q++) { const t = q / 22 * Math.PI; p.push([.776 - Math.sin(t) * L * g, a - Math.cos(t) * w * .5 * g / .74]); } b.fill(p, c(.055, 0, .02)); if (!k) b.line(p, 1.6, c(.16, 0, .1)); } }
    // slits: dark beans with a bright midrib
    for (let i = 0; i < SEG; i++) { const a = i * st, bean = g => { const p = []; for (let q = 0; q <= 34; q++) { const t = q / 34 * TAU; p.push([.672 + Math.cos(t) * .050 * g, a + Math.sin(t) * .021 * g / .67 * (1 + .15 * Math.cos(t))]); } return p; }; b.fill(bean(1.05), G(.92)); b.line(bean(1.12), 3, c(.30, 0, .3), true); b.line(bean(.62), 1.4, c(.32, 0, .2), true); b.line([[.628, a], [.716, a]], 3.2, c(.55, 0, .6)); for (let s = -1; s <= 1; s += 2) b.line([[.634, a + s * .009], [.672, a + s * .013], [.710, a + s * .009]], 1.4, c(.25, 0, .1)); }
    for (let i = 0; i < SEG; i++) { const a = (i + .5) * st; b.line([[.49, a], [.70, a]], 1.4, c(.16, 0, .4)); }
    // eight pairs of swollen lobes, shaded as volumes, tips covered in pale grain
    for (let i = 0; i < 16; i++) {
      const pair = i >> 1, side = i & 1 ? 1 : -1, a0 = (pair + .25) / 8 * TAU + side * .172, uc = .430 + R() * .022, len = .088 + R() * .016, wid = .058 + R() * .008, tilt = side * (.22 + R() * .25), j = R() * 9;
      const at = (r, t, sx, sy) => { const k = 1 + .07 * Math.sin(t * 3 + j) + .04 * Math.sin(t * 5 + j), x = Math.cos(t) * len * r * k + (sx || 0), y = Math.sin(t) * wid * r * k * (1 + .25 * Math.cos(t)) + (sy || 0), X = uc + x * Math.cos(tilt) - y * Math.sin(tilt), Y = x * Math.sin(tilt) + y * Math.cos(tilt); return [Math.hypot(X, Y), a0 + Math.atan2(Y, X)]; };
      const out = r => { const p = []; for (let q = 0; q <= 44; q++) p.push(at(r, q / 44 * TAU, (1 - r) * .034, (1 - r) * .012 * side)); return p; };
      b.fill(out(1.10), G(.75)); for (let k = 0; k < 15; k++) b.fill(out(1 - k * .062), c(.047, 0, .02)); b.line(out(1), 2, c(.18, 0, .3), true);
      for (let q = 0; q < 26; q++) { const t = R() * TAU, r = .3 + R() * .6; b.line([at(r, t), at(r + .1, t + .12), at(r + .14, t + .3)], 1.2, c(.10, 0, 0)); }
      for (let q = 0; q < 230; q++) { const t = (R() + R() - 1) * 1.15, r = .52 + R() * .46, p = at(r, t); b.dot(p[0], p[1], 1.4 + R() * 3.8, c(.10 + R() * .22, 0, .4)); }
    }
    // stomach: folded, wet, dark
    b.dot(0, 0, .335 * b.U / b.k, G(.55));
    for (let i = 0; i < 4; i++) { const a0 = (i + .5) / 4 * TAU + .2, j = R() * 9; for (let k = 0; k < 15; k++) { const g = 1 - k / 17, p = []; for (let q = 0; q <= 56; q++) { const t = q / 56 * TAU, w = 1 + .11 * Math.sin(t * 3 + j) + .06 * Math.sin(t * 6 + j + k * .2), X = .150 + Math.cos(t) * .135 * g * w, Y = Math.sin(t) * .128 * g * w; p.push([Math.hypot(X, Y), a0 + Math.atan2(Y, X)]); } if (k < 7) b.fill(p, c(.020, 0, .01)); b.line(p, k ? 1.3 : 2.4, c(k ? .06 : .20, 0, k % 4 ? 0 : .4), true); } }
    for (let q = 0; q < 170; q++) { const a = R() * TAU, u = R() * .27; b.line([[u, a], [u + .012, a + .12 * R()], [u + .02 * R(), a + .3 * R()]], 1.2 + R() * 2.6, c(.12 + R() * .2, 0, .2)); }
    // lappets: frilled, blue, full of small lights
    for (let i = 0; i < SEG; i++) for (let s = -1; s <= 1; s += 2) {
      const a0 = (i + .5) * st + s * .076, j = R() * 9; b.line([[.826, a0 + s * .01], [.862, a0]], 6, c(.32, 0, .3));
      for (let k = 0; k < 9; k++) { const g = 1 - k * .10, p = []; for (let q = 0; q <= 46; q++) { const t = q / 46 * Math.PI, fr = 1 + .10 * Math.sin(t * 13 + j + k * .5) + .06 * Math.sin(t * 27 + j); p.push([.842 + Math.pow(Math.sin(t), .8) * .142 * g * fr, a0 - Math.cos(t) * .078 * (.5 + .5 * g) * (1 + .1 * Math.sin(t * 9 + j))]); } if (k < 5) b.fill(p, c(.045, 0, 0)); b.line(p, k ? 1.2 : 2, c(k ? .20 : .50, 0, k ? .1 : .5)); }
      for (let q = 0; q < 46; q++) b.dot(.85 + Math.sqrt(R()) * .135, a0 + (R() + R() - 1) * .072, 1 + R() * R() * 4.5, c(.35 + R() * .6, 0, .9));
    }
    b.ring(.998, 1.6, c(.6, 0, .3));
    return b.c;
  }

  /* ---------- 3 crown jelly, luminous. 19 arcs, 38 streaks, everything else dark ---------- */
  function luminous(S, seed) {
    const R = rng(seed + 53), b = board(S), c = b.col, st = TAU / SEG;
    for (let i = 0; i < SEG; i++) {
      const a = i * st, bend = R() * 9;
      for (let k = 0; k < 3; k++) { const p = [], u = .515 + k * .010; for (let q = 0; q <= 26; q++) { const t = q / 26; p.push([u + .004 * Math.sin(t * 9 + bend + k), a + lerp(.13, .87, t) * st]); } if (!k) { b.line(p, 15, c(.07, 0, .2)); } b.line(p, k ? 1.2 : 2.6, c(k ? .24 : .85, 0, k ? .3 : 1)); }
      for (let q = 0; q < 42; q++) b.dot(.522 + (R() + R() - 1) * .016, a + lerp(.12, .88, R()) * st, 1.2 + R() * 3.2, c(.6, 0, .9));
      for (let s = 0; s < 2; s++) { const x = a + (s ? .80 : .20) * st; b.line([[.618, x], [.672, x + (s ? -.012 : .012)]], 4.6, c(.50, 0, .8)); b.line([[.618, x], [.672, x + (s ? -.012 : .012)]], 14, c(.05, 0, .1)); }
      // the faint machine housing: pedalia and lappet outlines
      for (let k = 0; k < 4; k++) { const g = 1 - k * .13, p = []; for (let q = 0; q <= 30; q++) { const t = q / 30 * TAU; p.push([.640 + Math.cos(t) * .078 * g, a + st * .5 + Math.sin(t) * .5 * st * .92 * g]); } b.line(p, 1, c(.085, 0, .15), true); }
      for (let s = 0; s < 2; s++) for (let k = 0; k < 4; k++) { const x = a + (.25 + s * .5) * st, g = 1 - k * .15, p = []; for (let q = 0; q <= 26; q++) { const t = q / 26 * Math.PI; p.push([.725 + Math.pow(Math.sin(t), .6) * .262 * g, x - Math.cos(t) * .235 * st * g]); } b.line(p, 1, c(.095, 0, .15)); }
      for (let s = 0; s < 2; s++) {
        const x = a + (.25 + s * .5) * st + (R() - .5) * .03, rich = .45 + R() * .75, lean = (R() - .5) * .07, n = 40 + rich * 95, r1 = .93 + R() * .06, j = R() * 9;
        for (let q = 0; q < n; q++) { const t = Math.pow(R(), .85), u = lerp(.705, r1, t), side = R() < .72 ? -1 : 1, w = (.010 + .034 * t) * side * .5 + (R() + R() + R() - 1.5) * .020; b.dot(u, x + lean * t + .012 * Math.sin(t * 7 + j) + w / u, 1.2 + Math.pow(R(), 2.2) * 6.2, c(.40 + R() * .6, 0, 1)); if (R() < .25) b.dot(u, x + lean * t + w / u, 11, c(.035 * rich, 0, .1)); }
      }
    }
    for (let i = 0; i < 19; i++) { const u = .06 + R() * .41, a = R() * TAU, n = 1 + R() * 5; for (let q = 0; q < n; q++) b.dot(u + (R() - .5) * .024, a + (R() - .5) * .024 / u, 2.4 + R() * 4.4, c(.55 + R() * .4, 0, 1)); }
    for (let k = 0; k < 22; k++) b.ring(.05 + k * .021, .9, c(.040, 0, .06));
    for (let i = 0; i < 152; i++) { const a = i / 152 * TAU; b.line([[.05 + (i % 8 === 0 ? 0 : i % 4 === 0 ? .08 : i % 2 === 0 ? .18 : .30), a], [.49, a]], .9, c(.045, 0, .10)); }
    b.ring(.497, 1.2, c(.20, 0, .3)); b.ring(.700, 1.0, c(.13, 0, .2)); b.ring(.998, 1.6, c(.50, 0, .5));
    return b.c;
  }

  /* ---------- 2 Chrysaora ---------- */
  function chrysaora(S, seed) {
    const R = rng(seed + 11), b = board(S), c = b.col, rot = R() * TAU, G = v => c(0, v, 0);
    // dark fraction by radius, measured from the unrolled photo
    const dark = curve([[0, .16], [.1, .15], [.2, .2], [.33, .22], [.42, .33], [.5, .5], [.58, .55], [.66, .42], [.71, .12], [.76, .0], [1, 0]]);
    // fibres of the clear tissue
    for (let i = 0; i < 1300; i++) { const a = R() * TAU, u0 = .05 + R() * .55, L = .05 + R() * .25; b.line([[u0, a], [Math.min(.70, u0 + L), a + (R() - .5) * .015]], 1 + R() * 2.2, c(.03 + R() * .07, 0, 0)); }
    // stripes: 16 main, weaker ones inserted between them further out
    const st = []; for (let i = 0; i < 16; i++) st.push([rot + (i + (R() - .5) * .16) / 16 * TAU, .07, .66 + R() * .06, 1]);
    for (let i = 0; i < 16; i++) st.push([rot + (i + .5 + (R() - .5) * .3) / 16 * TAU, .20 + R() * .18, .60 + R() * .07, .55 + R() * .2]);
    st.forEach(s => {
      const L = [], Rr = [], j = R() * 50; for (let q = 0; q <= 90; q++) { const t = q / 90, u = lerp(s[1], s[2], t), body = Math.pow(Math.sin(Math.PI * clamp(t * .93 + .05, 0, 1)), .55), w = (.0052 + .0165 * t) * s[3] * body, rag = 1 + .34 * Math.sin(u * 61 + j) * t + .3 * Math.sin(u * 137 + j * 2) * t * t, dr = .010 * Math.sin(u * 9 + j) / Math.max(u, .2) * .3; L.push([u, s[0] + dr - w * rag / Math.max(u, .05)]); Rr.push([u, s[0] + dr + w * (2 - rag) / Math.max(u, .05)]); }
      b.fill(L.concat(Rr.reverse()), G(1)); b.line(L, 1.4, c(.10, 0, .35)); 
    });
    // speckles: drawn out along the radius, denser and larger towards the dark band
    let made = 0; for (let i = 0; i < 9000 && made < 2600; i++) {
      const u = Math.sqrt(R()) * .72, d = dark(u); if (R() > Math.pow(d, 1.5) * 1.25) continue; made++;
      const a = R() * TAU, big = R() < .05 + .16 * d, r = (big ? 4 + R() * 6 : 1.5 + R() * 2.7) * (.6 + 1.0 * d), asp = 1.15 + R() * 1.4 + (big ? R() * 2.2 : 0);
      b.ell(u, a, r * asp, r, G(1), (R() - .5) * .5);
      if (big && R() < .6) { const n = 2 + R() * 3; for (let q = 1; q < n; q++) b.ell(u + q * r * .0011 * asp, a + (R() - .5) * .012, r * .8 * asp * .7, r * (.75 - q * .13), G(1), (R() - .5) * .6); }
    }
    for (let i = 0; i < 150; i++) { const u = .60 + (R() + R() - 1) * .07, a = R() * TAU, r = 6 + R() * 15; for (let q = 0; q < 5; q++) b.ell(u + (R() - .5) * .035, a + (R() - .5) * .05, r * (.6 + R() * 1.1), r * (.4 + R() * .5), G(1), (R() - .5) * .8); }
    b.ring(.062, 7, G(1)); b.dot(0, 0, 20, G(1)); b.ring(.075, 1.4, c(.4, 0, .4)); b.ring(.045, 1.2, c(.35, 0, .3));
    // lappets: two overlapping rows, clear, with bright folded edges
    const petal = (a0, u0, u1, w, lev) => {
      const j = R() * 9, shape = (t, g) => { const ph = t * Math.PI, h = u0 + (u1 - u0) * Math.pow(Math.sin(ph), .62) * g, lat = -Math.cos(ph) * w * (.70 + .30 * Math.sin(ph)) * (.35 + .65 * g) * (1 + .05 * Math.sin(ph * 5 + j)); return [h, a0 + lat / Math.max(h, .5)]; };
      const out = []; for (let q = 0; q <= 48; q++) out.push(shape(q / 48, 1));
      b.fill(out, c(.17 * lev, 0, 0)); b.line(out, 17, c(.07 * lev, 0, 0)); b.line(out, 3.6, c(.92 * lev, 0, .8 * lev));
      for (let k = 1; k < 8; k++) { const g = 1 - k * .115, p = []; for (let q = 0; q <= 40; q++) p.push(shape(q / 40, g)); b.line(p, 1.15, c((.34 - k * .028) * lev, 0, 0)); }
      for (let k = 0; k < 15; k++) { const t = .10 + .8 * (k + R() * .4) / 15, p = []; for (let q = 0; q <= 8; q++) p.push(shape(t, .12 + .82 * q / 8)); b.line(p, .9, c(.17 * lev, 0, .1)); }
    };
    for (let i = 0; i < 32; i++) petal(rot + (i + .5) / 32 * TAU, .665, .905 + .012 * Math.sin(i * 2.4), .105, .72);
    for (let i = 0; i < 32; i++) petal(rot + i / 32 * TAU, .735, .996, .112, 1);
    b.ring(.998, 2.2, c(.9, 0, .5));
    return b.c;
  }

  /* ---------- 3 Phyllorhiza / Mastigias ---------- */
  function phyllorhiza(S, seed) {
    const R = rng(seed + 23), b = board(S), c = b.col, rot = R() * TAU;
    // inner dome: a second bell seen through the first
    for (let k = 0; k < 26; k++) { const u = .10 + k * .0205, p = []; for (let q = 0; q <= 240; q++) { const a = q / 240 * TAU; p.push([u * (1 + .045 * Math.cos(8 * (a - rot)) * sm(.25, .6, u)), a]); } b.line(p, k === 25 ? 2.6 : 1, c(k === 25 ? .5 : .13, 0, k === 25 ? .5 : 0), true); }
    // two families of spirals make a lattice of lozenges in the outer band
    for (let s = -1; s <= 1; s += 2) for (let i = 0; i < 144; i++) { const p = []; for (let q = 0; q <= 26; q++) { const t = q / 26; p.push([lerp(.735, .985, t), rot + i / 144 * TAU + s * t * .19]); } b.line(p, 1.05, c(.17, 0, .12)); }
    for (let i = 0; i < 9000; i++) { const u = .735 + Math.sqrt(R()) * .25; b.dot(u, R() * TAU, .8 + R() * 1.5, c(.10 + R() * .16, 0, 0)); }       // algae in the gel
    for (let i = 0; i < 3800; i++) { const u = Math.sqrt(R()) * .73; b.dot(u, R() * TAU, .7 + R() * 1.0, c(.14 + R() * .16, 0, 0)); }
    for (let i = 0; i < 192; i++) { const a = rot + i / 192 * TAU, m = i % 4 === 0; b.line([[m ? .60 : .70, a], [m ? .985 : .80, a]], m ? 1.5 : 1, c(m ? .26 : .2, 0, m ? .7 : 0)); }
    // white spots: more even than chance (Clark-Evans 1.14 in the photo) and about twice the area near the rim
    const pts = []; for (let i = 0; i < 9000 && pts.length < 176; i++) { const u = .05 + Math.sqrt(R()) * .87, a = R() * TAU, X = Math.cos(a) * u, Y = Math.sin(a) * u, d = lerp(.062, .098, u); if (pts.every(p => Math.hypot(p[2] - X, p[3] - Y) > d * (.82 + .36 * p[4]))) pts.push([u, a, X, Y, R()]); }
    pts.forEach(p => { const r = lerp(8.2, 13.2, sm(.1, .8, p[0])) * (.62 + .85 * p[4] * p[4]), n = 5 + (R() * 3 | 0), ph = R() * TAU; b.poly(p[0], p[1], r * 2.3, 28, 0, c(.07, 0, 0)); b.poly(p[0], p[1], r, n, ph, c(1, 0, 1)); const q = b.P(p[0], p[1]); b.x.beginPath(); b.x.arc(q[0], q[1], r * 2.3 * b.k, 0, TAU); b.x.lineWidth = Math.max(.35, 1.1 * b.k); b.x.strokeStyle = c(.34, 0, .2); b.x.stroke(); });
    for (let i = 0; i < 96; i++) { const a = rot + (i + .5) / 96 * TAU; b.poly(.735 + .006 * Math.sin(i * 5), a, 4.4 + R() * 3.6, 6, R() * 6, c(.95, 0, .8)); }
    // crenulated margin
    for (let i = 0; i < 128; i++) { const a = rot + i / 128 * TAU, p = []; for (let q = 0; q <= 10; q++) { const t = q / 10; p.push([.972 + .024 * Math.sin(t * Math.PI), a + t / 128 * TAU]); } b.line(p, 2, c(.55, 0, .3)); }
    b.ring(.735, 1.4, c(.3, 0, .4)); b.ring(.998, 2.4, c(.95, 0, .4));
    return b.c;
  }

  /* The canal system of a young jellyfish, after the traced figure (day 9 to day 12):
     eight straight canals (0), one tree in every gap between them (1), later sprouts that reach a tree (2)
     and the youngest, short and blind (3). Lines are lists of [radius, angle], from the rim inwards. */
  function traced(seed) {
    const R = rng(seed + 401), out = [], oct = TAU / 8, wob = (a, k) => { const p = R() * 9, q = R() * 9; return u => a + (.020 * Math.sin(u * 11 + p) + .011 * Math.sin(u * 27 + q)) * k / Math.max(.35, u); };
    const run = (cls, u1, u0, f, t0) => { const p = [], n = Math.max(3, Math.round((u1 - u0) / .02)); for (let i = 0; i <= n; i++) { const u = lerp(u1, u0, i / n); p.push([Math.min(u, .985), f(u)]); } out.push({ cls, p, t: t0 }); };
    for (let i = 0; i < 8; i++) {
      const a0 = (i + .5) * oct + (R() - .5) * .05, red = wob(a0, .35); run(0, 1, .40, red, R() * .04);
      const mid = i * oct + (R() - .5) * .06, ends = [], n = 4 + (R() * 3 | 0), trunk = wob(mid, .5), root = .36 + R() * .05, first = .50 + R() * .07; run(1, first, root, trunk, .10 + R() * .1);
      // the tree splits again and again on its way to the rim
      const grow = (u, a, lo, hi, k) => { if (k === 1 || u > .90) { const b = lerp(lo, hi, .3 + .4 * R()), w = wob(0, .45); run(1, 1, u, x => lerp(a, b, sm(u, Math.min(1, u + .16), x)) + w(x) * sm(u, u + .1, x), .12 + R() * .2); ends.push(b); return; } const l = Math.max(1, Math.min(k - 1, Math.round(k / 2 + (R() - .5)))), m = lerp(lo, hi, l / k), v = u + .10 + R() * .13; [[lo, m, l], [m, hi, k - l]].forEach(([p, q, c]) => { const b = (p + q) / 2, w = wob(0, .3); if (c === 1) { grow(u, a, p, q, 1); return; } run(1, Math.min(.97, v), u, x => lerp(a, b, sm(u, Math.min(.97, v), x)) + w(x) * sm(u, u + .05, x) * sm(v, v - .05, x), .12 + R() * .1); grow(Math.min(.97, v), b, p, q, c); }); };
      grow(first, trunk(first), mid - oct * .36, mid + oct * .36, n);
      ends.sort((a, b) => a - b); const gaps = [a0 - oct + .03, ...ends, a0 - .03]; for (let g = 0; g + 1 < gaps.length; g++) { const w = gaps[g + 1] - gaps[g]; if (w < .055) continue; const a = lerp(gaps[g], gaps[g + 1], .35 + .3 * R()), late = R() < .45, len = late ? .07 + R() * .14 : .20 + R() * .24, f = wob(a, .4), to = !late && R() < .8 ? (R() < .5 ? gaps[g] : gaps[g + 1]) : null; run(late ? 3 : 2, 1, 1 - len, x => to === null ? f(x) : lerp(to, f(x), sm(1 - len, 1 - len + .05, x)), late ? .72 + R() * .2 : .42 + R() * .2); }
    }
    return out;
  }

  const draw = [halo, flesh, darkfield, luminous, chrysaora, phyllorhiza];

  // OffscreenCanvas worker baking with clean main-thread fallback
  let worker = null, workerDead = false, reqId = 0;
  const pending = new Map();
  function canOffscreenWorker() {
    return !IN_WORKER && !workerDead && !!SCRIPT_URL &&
      typeof Worker === 'function' &&
      typeof OffscreenCanvas === 'function' &&
      typeof OffscreenCanvas.prototype.getContext === 'function' &&
      typeof OffscreenCanvas.prototype.transferToImageBitmap === 'function';
  }
  function fallbackBake(kind, size, seed, resolve, reject) {
    setTimeout(() => {
      try {
        const fn = draw[kind];
        if (!fn) throw new Error('Unknown species ' + kind);
        resolve(fn(size, seed));
      } catch (err) { reject(err); }
    }, 0);
  }
  function failWorker() {
    workerDead = true;
    if (worker) { try { worker.terminate(); } catch (e) { } worker = null; }
    for (const [id, job] of pending) {
      pending.delete(id);
      fallbackBake(job.kind, job.size, job.seed, job.resolve, job.reject);
    }
  }
  function ensureWorker() {
    if (worker) return worker;
    if (!canOffscreenWorker()) return null;
    try {
      const w = new Worker(SCRIPT_URL);
      w.onmessage = e => {
        const m = e.data; if (!m) return;
        const job = pending.get(m.id);
        if (!job) { if (m.bitmap && m.bitmap.close) m.bitmap.close(); return; }
        pending.delete(m.id);
        if (m.error || !m.bitmap) {
          failWorker();
          fallbackBake(job.kind, job.size, job.seed, job.resolve, job.reject);
        } else job.resolve(m.bitmap);
      };
      w.onerror = () => failWorker();
      worker = w;
      return w;
    } catch (e) { workerDead = true; return null; }
  }
  function bakeAsync(kind, size, seed) {
    return new Promise((resolve, reject) => {
      const w = ensureWorker();
      if (w) {
        const id = ++reqId;
        pending.set(id, { kind, size, seed, resolve, reject });
        try { w.postMessage({ id, kind, size, seed }); return; }
        catch (e) { pending.delete(id); failWorker(); }
      }
      fallbackBake(kind, size, seed, resolve, reject);
    });
  }
  function evict(seed) {
    if (seed === undefined) nets.clear(); else nets.delete(seed);
    if (worker && !workerDead) { try { worker.postMessage({ evict: seed === undefined ? null : seed }); } catch (e) { } }
  }

  if (IN_WORKER) {
    self.onmessage = e => {
      const m = e.data; if (!m) return;
      if ('evict' in m) { if (m.evict === null) nets.clear(); else nets.delete(m.evict); return; }
      try {
        const fn = draw[m.kind]; if (!fn) throw new Error('Unknown species ' + m.kind);
        const c = fn(m.size, m.seed), bitmap = c.transferToImageBitmap();
        self.postMessage({ id: m.id, bitmap }, [bitmap]);
      } catch (err) {
        self.postMessage({ id: m.id, error: err && err.message ? err.message : String(err) });
      }
    };
  }

  const api = { traced, EXT, SEG, rng, net: aureliaNet, evict, bakeAsync, draw };
  if (typeof window !== 'undefined') window.Fields = api;
  if (typeof module !== 'undefined') module.exports = api;
})();

/* continuous tissue under the drawn lines; written once into a texture */
(function () {
  if (typeof window === 'undefined') return;
  const NOISE = `
  float h11(float p){p=fract(p*.1031);p*=p+33.33;p*=p+p;return fract(p);}
  float h21(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
  float vn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y);}
  float fbm(vec2 p){float s=0.,a=.5;for(int i=0;i<5;i++){s+=a*vn(p);p=p*2.03+17.1;a*=.5;}return s;}`;
  const HEAD = '#version 300 es\nprecision highp float;precision highp int;precision highp sampler2D;\n#define EXT 1.06\n';
  window.JellyCompose = HEAD + NOISE + `
  in vec2 v;out vec4 o;uniform sampler2D uC;uniform int uKind;uniform float uSeed;
  void main(){
    vec2 p=(v*2.-1.)*EXT;float u=length(p),th=atan(p.y,p.x);vec2 d=p/max(u,1e-4);
    vec3 c=texture(uC,vec2(v.x,1.-v.y)).rgb;float inside=1.-smoothstep(.9985,1.0012,u);
    float fine=vn(d*74.+u*2.3+uSeed),fib=vn(d*31.+u*1.6-uSeed),mist=fbm(p*4.2+uSeed),y=0.;
    if(uKind==0){
      y=.016+.075*exp(-pow(u/.34,2.))*(.4+1.1*mist)+.075*smoothstep(.80,1.,u)*(.5+.6*fib)+.10*exp(-pow((u-.37)/.085,2.))*(.2+1.1*fib);
      y=1.-(1.-y)*(1.-c.r*(.55+.45*smoothstep(.25,.75,vn(p*2.6+uSeed*3.))+.22*exp(-pow((u-.36)/.2,2.))));
    }else if(uKind==1){
      float z1=smoothstep(.54,.58,u)*(1.-smoothstep(.775,.785,u)),z2=1.-smoothstep(.52,.58,u);
      y=(.045+.085*smoothstep(.27,.36,u))*z2*(.6+.8*mist)+z1*(.335+.10*(fib-.5)+.09*(fine-.5)+.10*(mist-.5))+smoothstep(.80,.83,u)*.030;
      y=y*(1.-c.g)+c.r*(.93+.14*fine);
    }else if(uKind==2){
      vec2 q=p/.0112;q.x+=mod(floor(q.y/.866),2.)*.5;vec2 id=floor(vec2(q.x,q.y/.866));vec2 jt=vec2(h21(id),h21(id+7.7))-.5;vec2 fp=vec2(fract(q.x),fract(q.y/.866))-.5-jt*.42;
      float dt=smoothstep(.21,.10,length(fp*vec2(1.,.866)))*(.55+.45*h21(id+3.1));
      y=.285+.055*(mist-.5)+.04*exp(-pow(u/.5,2.))+.035*(fib-.5);
      y+=dt*(.17-.09*smoothstep(.02,.12,c.r))*smoothstep(.30,.36,u);
      y=y*(1.-c.g*.8);y=1.-(1.-y)*(1.-c.r*.98);
    }else if(uKind==3){
      y=.012+.022*smoothstep(.5,.7,u)*fib;y=1.-(1.-y)*(1.-c.r);
    }else if(uKind==4){
      float in1=1.-smoothstep(.655,.70,u+.03*(fine-.5));
      float t=.70-.05*u+.17*(fine-.5)+.12*(fib-.5)+.10*(mist-.5);
      y=t*(1.-c.g)*in1+c.g*in1*(.035+.20*smoothstep(.44,.64,u)*(.35+.9*fib));
      y+=(1.-in1)*(.10+.09*fib)*(1.-c.g*.8);
      y=1.-(1.-y)*(1.-c.r*(1.-c.g*.75*in1));
    }else if(uKind==5){
      float out1=smoothstep(.715,.755,u);float lob=smoothstep(.60,.54,u*(1.-.045*cos(8.*th)));
      y=mix(.37+.12*lob*(.6+.6*mist)+.05*(fine-.5),.62+.13*(fib-.5)+.10*(fine-.5)-.16*smoothstep(.93,1.,u),out1);
      y=1.-(1.-y)*(1.-c.r);
    }
    o=vec4(clamp(y,0.,1.)*inside,0.,c.b*inside,1.);
  }`;
})();
