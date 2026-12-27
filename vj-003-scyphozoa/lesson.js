/* lesson.js
   The tutorial. Six gestures, one after the other. A drawn hand shows one in time with the music, the camera watches
   yours, and the next one only comes when you have done it. There is no other way forward.
     Pinch       thumb and index together, then wide
     Turn        the other side of the hand, then back
     Fist        closed until the music is under
     Open        open until it is back
     Apart       two hands, moved away from each other
     Two fists   closed together, opened together: the picture changes, and that is the end of the lesson
   The line under the word is how far you are. It follows your hand both ways, so letting go too early shows. */
(function () {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), ease = x => x * x * (3 - 2 * x), hyp = Math.hypot, N = 25;
  // path: where the drawn hand is at which beat. film: which of the four movements. cut: it does not go back, it starts again
  const STEPS = [
    { word: 'Pinch', film: 0, beats: 8, path: [[0, 0], [1, 0], [2.5, 1], [4, 1], [5.5, 0], [8, 0]] },
    { word: 'Turn', film: 1, beats: 8, path: [[0, 0], [1, 0], [3, 1], [4.5, 1], [6.5, 0], [8, 0]] },
    { word: 'Fist', film: 2, beats: 12, cut: 1, path: [[0, 0], [1, 0], [2.6, 1], [12, 1]] },
    { word: 'Open', film: 2, beats: 8, cut: 1, path: [[0, 1], [1, 1], [2.6, 0], [8, 0]] },
    { word: 'Apart', film: 3, beats: 8, two: 1, path: [[0, 0], [1, 0], [3.2, 1], [5, 1], [7, 0], [8, 0]] },
    { word: 'Two fists', film: 2, beats: 8, two: 1, path: [[0, 0], [1, 0], [2.5, 1], [4, 1], [5.5, 0], [8, 0]] }];

  function read(text) {
    const s = atob(text), b = new Uint8Array(s.length); for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i); const v = new DataView(b.buffer), films = []; let o = 0;
    for (let f = 0; f < 4; f++) { const film = []; for (let j = 0; j < N; j++) { const dx = v.getInt16(o, true) / 2400, n = v.getUint16(o + 2, true), lines = []; o += 4; for (let k = 0; k < n; k++) { const c = v.getUint16(o, true), P = new Float32Array(c * 2), W = new Float32Array(c); o += 2; for (let i = 0; i < c * 2; i++, o += 2) P[i] = v.getInt16(o, true) / 2400; for (let i = 0; i < c; i++, o++) W[i] = b[o] / 100; if (c % 2) o++; lines.push([P, W]); } film.push({ dx, lines }); } films.push(film); }
    return films;
  }
  // one stroke of the pen: its two edges
  function ink(path, P, W, w) {
    const n = W.length, L = [], R = []; if (n < 2) return;
    for (let i = 0; i < n; i++) { const a = Math.max(0, i - 1) * 2, b = Math.min(n - 1, i + 1) * 2, x = P[b] - P[a], y = P[b + 1] - P[a + 1], l = hyp(x, y) || 1, h = Math.max(W[i] * w, w * .10) / 2; L.push(P[i * 2] - y / l * h, P[i * 2 + 1] + x / l * h); R.push(P[i * 2] + y / l * h, P[i * 2 + 1] - x / l * h); }
    path.moveTo(L[0], L[1]); for (let i = 1; i < n; i++) path.lineTo(L[i * 2], L[i * 2 + 1]); for (let i = n - 1; i >= 0; i--) path.lineTo(R[i * 2], R[i * 2 + 1]); path.closePath();
  }

  /* host: the stage. on.next(i): a step has been done. on.end(done): the lesson is over */
  function make(host, on) {
    const el = q => host.querySelector(q), box = el('#lesson'), word = el('#word'), nth = el('#nth'), pads = [...host.querySelectorAll('.drawn')], L = { on: false, i: 0, p: 0, shown: 0, won: 0, alpha: 0 };
    let films = null, S = 0, wide = true, paths = new Map(), origin = 0, m = {}, last = '', age = 0, wonBeat = 0, lastBeat = null, dpr = 1;

    /* ---- what counts as done. Each returns how far, 0..1 ---- */
    const there = (x, from, to) => clamp((x - from) / (to - from), 0, 1);
    const hold = (key, yes, dt, s) => { m[key] = yes ? (m[key] || 0) + dt : 0; return m[key] > s; };
    const JUDGE = [
      s => { const h = s.hands[s.hands.length - 1]; if (!h) { m.h = m.w = 0; return m.a ? .5 : 0; } if (!m.a) { const a = h.shut ? 0 : there(h.gap, .70, .17); if (hold('h', a >= 1, s.dt, .08)) m.a = 1; return a * .5; } const b = h.shut ? 0 : there(h.gap, .20, .62), done = hold('w', b >= 1, s.dt, .08); return .5 + .5 * (b >= 1 && !done ? .98 : b); },
      s => { const h = s.hands[0]; if (!h) { m.s = m.h = m.w = 0; return m.a ? .5 : 0; } if (!m.side) { if (hold('s', Math.abs(h.turn) > .35, s.dt, .20)) m.side = Math.sign(h.turn); return 0; } const x = h.turn * m.side; if (!m.a) { const a = there(x, .45, -.50); if (hold('h', a >= 1, s.dt, .12)) m.a = 1; return a * .5; } const b = there(x, -.45, .45), done = hold('w', b >= 1, s.dt, .10); return .5 + .5 * (b >= 1 && !done ? .98 : b); },
      s => { if (s.shut && s.hands.length) { m.f = (m.f || 0) + s.dt; return Math.max(.06, there(s.deep, 0, .55), there(m.f, 0, 2)); } m.f = 0; return .8 * there(s.deep, 0, .55) * (s.deep > .1 ? 1 : 0); },
      s => s.hands.length && !s.shut ? (s.deep < .10 ? 1 : .30 + .65 * there(s.deep, .55, .10)) : 0,
      s => { const l = s.hands; if (l.length < 2) { m.low = undefined; return 0; } const a = l[0], b = l[l.length - 1], d = clamp((hyp((b.x - a.x) * s.aspect, b.y - a.y) - .28) / .72, 0, 1); m.low = Math.min(m.low === undefined ? 1 : m.low, d); return .2 + .8 * Math.min(there(d, 0, .60), there(d - m.low, 0, .22)); },
      s => s.turns !== m.turns ? 1 : s.armed ? (s.hands.some(h => h.wide) ? .75 : .5) : Math.min(.45, .225 * s.hands.filter(h => h.shut).length)];

    function enter(i, s) { L.i = i; L.p = L.shown = L.won = 0; m = { turns: s.turns }; age = 0; origin = Math.ceil(s.beat - .2); lastBeat = s.beat; last = ''; word.textContent = STEPS[i].word; nth.textContent = (i + 1) + '/6'; paint(); }
    function paint() { word.style.setProperty('--p', (L.shown * 100).toFixed(1) + '%'); }
    L.start = s => { if (!films && typeof window !== 'undefined' && window.LINES) films = read(window.LINES); L.on = true; box.hidden = false; L.alpha = 0; L.fit(); enter(0, s); };
    L.enter = enter; L.stop = done => { if (!L.on) return; L.on = false; box.hidden = true; on.end(!!done); };

    /* ---- the drawn hands stand outside the animal: beside it, or under it when the window is tall ---- */
    L.fit = () => {
      if (!L.on) return; const W = host.clientWidth, H = host.clientHeight, R = .43 * Math.min(W, H), side = W / 2 - .95 * R; wide = side > 165; dpr = Math.min(2, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
      let y, xs; if (wide) { S = Math.min(side / 2.08, H * .185, 230); y = H * .70; xs = [[side * .60], [side * .70, W - side * .70]]; } else { const top = H / 2 + R * 1.02, room = H - 62 - top; S = clamp(room / 2.85, 40, W * .2); y = Math.min(top + 2.08 * S, H - 66 - .75 * S); xs = [[W / 2 - S * .2], [W / 2 - S * 1.06, W / 2 + S * 1.06]]; }
      L.at = { xs, y }; pads.forEach(c => { c.width = Math.round(3.4 * S * dpr); c.height = Math.round(3.5 * S * dpr); c.style.width = 3.4 * S + 'px'; c.style.height = 3.5 * S + 'px'; }); paths.clear(); last = '';
    };
    const path = (f, j, w) => { const key = f + ',' + j + ',' + w; let p = paths.get(key); if (!p) { p = new Path2D(); const k = Math.max(w ? .0066 : .0112, (w ? .62 : 1.15) / S); for (const [P, W] of films[f][j].lines) ink(p, P, W, k); paths.set(key, p); } return p; };
    function pose(st, b) { const u = ((b % st.beats) + st.beats) % st.beats, q = st.path; for (let i = 1; i < q.length; i++) if (u <= q[i][0]) { const [a, x] = q[i - 1], [c, y] = q[i], k = (u - a) / (c - a); return x === y ? x : x + (y - x) * (on.calm ? Math.round(k) : ease(k)); } return q[q.length - 1][1]; }
    // the hand, and behind it where it was a moment ago, like the echo of the picture
    function draw(beat, colour) {
      const st = STEPS[L.i], b = beat - origin, u = ((b % st.beats) + st.beats) % st.beats, edge = st.cut ? Math.min(1, u / .45, (st.beats - u) / .45) : 1, al = L.alpha * edge, js = [0, .30, .62].map((d, i) => Math.round(pose(st, i && st.cut ? Math.max(b - d, b - u) : b - d) * (N - 1))), key = [L.i, js, al.toFixed(2), colour, S].join(); if (key === last) return; last = key;
      const xs = L.at.xs[st.two ? 1 : 0]; if (!films) return; pads.forEach((c, n) => {
        const show = n < xs.length; c.style.display = show ? '' : 'none'; if (!show) return; const m = n ? -1 : 1, x = c.getContext('2d'); c.style.left = xs[n] - 1.7 * S + 'px'; c.style.top = L.at.y - 2.35 * S + 'px'; x.setTransform(1, 0, 0, 1, 0, 0); x.clearRect(0, 0, c.width, c.height); x.fillStyle = colour;
        js.map((j, i) => [j, i]).reverse().forEach(([j, i]) => { if (i && j === js[0]) return; const F = films[st.film][j]; x.globalAlpha = al * [1, .24, .13][i]; x.setTransform(m * S * dpr, 0, 0, S * dpr, (1.7 * S + m * F.dx * S) * dpr, 2.35 * S * dpr); x.fill(path(st.film, j, i ? 1 : 0)); });
      });
    }

    /* s: dt, beat (as heard), hands, shut, armed, turns, deep, aspect, colour */
    L.step = s => {
      if (!L.on) return; age += s.dt; const st = STEPS[L.i], k = q => 1 - Math.exp(-s.dt / q);
      if (!L.won) { L.p = JUDGE[L.i](s); if (L.p >= 1 && age > .9) { L.p = 1; L.won = age; wonBeat = s.beat; on.next(L.i); } else L.p = Math.min(L.p, .98); }
      L.shown += (L.p - L.shown) * k(.07); if (L.won && L.p - L.shown < .01) L.shown = 1; paint(); const out = L.won && age - L.won > .35; L.alpha += ((out ? 0 : 1) - L.alpha) * k(out ? .10 : .16); draw(s.beat, s.colour);
      // the next one comes on a beat, never before the line is full
      const crossed = lastBeat !== null && Math.floor(s.beat) > Math.floor(lastBeat);
      lastBeat = s.beat;
      if (L.won && age - L.won > .75 && crossed) { if (L.i === 5) { if (s.beat - wonBeat > 3) L.stop(true); } else enter(L.i + 1, s); }
    };
    el('#skip').addEventListener('click', () => L.stop(false)); L.STEPS = STEPS; return L;
  }
  const api = { make }; if (typeof window !== 'undefined') window.Lesson = api; if (typeof module !== 'undefined') module.exports = api;
})();
