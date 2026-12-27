/* ride.js
   Between the hand and the sound. A hand trembles, hesitates and is never on the beat, so it only says where
   things should go. This decides how they get there:
     tremor      does nothing
     force       rises within a beat and sinks over two bars, like a Lag CHOP with two different values
     a flip      while the palm turns, the fingers are not read
     a fist      counts after a tenth of a second, and the force from before it closed is kept. A hand that is
                 on its way in or out of the picture is no fist, however much it curls
     two fists   closed together and opened together: another picture
     no hand     nothing moves, as on a mixer when the DJ lets go
   What has to be on the beat waits for it in sound.js. */
(function () {
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x)), near = (dt, s) => 1 - Math.exp(-dt / s);
  const smoothstep = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const softTone = x => { const a = Math.abs(x); if (a <= .18) return 0; return Math.sign(x) * Math.pow(clamp((a - .18) / .82, 0, 1), 1.25); };
  const PANEL_KEYS = ['echo', 'blur', 'grain', 'ascii', 'glitch'];
  function make() {
    const R = {
      force: .5, colour: 0, apart: 0, tilt: 0, level: 1,
      x: .5, y: .5, pan: 0, size: .14, prox: .33, flick: 0, flicks: 0,
      on: false, two: false, shut: false, away: 1e9, used: false, armed: false, turns: 0,
      aim: { force: .5, colour: 0, apart: 0, tilt: 0, level: 1, x: .5, y: .5, pan: 0, size: .14, prox: .33 },
      panel: { echo: .5, blur: .18, grain: .5, ascii: .30, glitch: .5, big: 0 },
      centering: { force: false, colour: false }
    };
    let past = [], clock = 0, face = 0, closing = 0, opening = 0, settle = 0, gone = 0, band = .5, first = true, held = 0, both2 = 0, wide2 = 0, lone = 0, lost = 0, flickCd = 0;
    let autoForce = false, autoColour = false, lastKF = null, lastKC = null;
    const panelInit = {};
    R.manual = key => {
      if (!key || key === 'force') { autoForce = false; R.centering.force = false; }
      if (!key || key === 'colour') { autoColour = false; R.centering.colour = false; }
      R.used = autoForce || autoColour;
    };
    // list: hands from left to right, each with gap, facing and shut
    R.step = (dt, list, both, knob, opt) => {
      const quant = opt === undefined ? true : typeof opt === 'boolean' ? opt : opt.quant !== false;
      clock += dt; held = R.shut ? held + dt : 0; flickCd = Math.max(0, flickCd - dt);
      R.flick *= Math.exp(-dt / .12); if (R.flick < .002) R.flick = 0;
      for (const h of list) { h.age = (h.age || 0) + dt; if (h.lx !== undefined && dt > 0) h.v = (h.v || 0) + (Math.hypot(h.x - h.lx, h.y - h.ly) / dt - (h.v || 0)) * near(dt, .09); h.lx = h.x; h.ly = h.y; }
      const l = list.filter(h => h.age > .12), A = R.aim; R.on = l.length > 0; settle = Math.max(0, settle - dt);
      if (R.on) {
        if (first || R.away > 2) { face = l[0].facing; settle = Math.max(settle, .10); first = false; } R.away = 0;
        autoForce = autoColour = true; R.used = true; R.centering.force = R.centering.colour = false;
        // a second hand gets a job of its own after it has stayed for a moment; when it leaves, the other one takes over just as calmly
        const pair = l.length > 1 && l.every(h => h.age > .4); if (pair) { R.two = true; gone = 0; } else if (R.two && (gone += dt) > .6) { R.two = false; gone = 0; }
        const old = l.reduce((a, b) => b.age > a.age ? b : a), L = pair ? l[0] : old, H = pair ? l[l.length - 1] : old, wait = R.two && !pair, seen = pair ? l : [old];
        // both hands closed, then both open. If only one of them opens it was an ordinary fist
        both2 = pair && l.every(h => h.shut && !(h.v > 1.2)) ? both2 + dt : 0; if (both2 > .07) { R.armed = true; lone = lost = 0; }
        if (R.armed) {
          wide2 = pair && l.every(h => h.wide) ? wide2 + dt : 0; lone = pair && l.some(h => h.wide) && l.some(h => h.shut) ? lone + dt : 0; lost = pair ? 0 : lost + dt;
          if (wide2 > .05) { R.armed = false; R.turns++; } else if (lone > .8 || lost > 1.5) R.armed = false;
        } else wide2 = 0;
        if (!R.shut) { closing = seen.some(h => h.shut && !(h.v > .9)) ? closing + dt : 0; if (closing > .10) { R.shut = true; opening = 0; const p = past.find(q => q[0] >= clock - .50); if (p) A.force = band = p[1]; } }
        else { opening = seen.every(h => h.wide) ? opening + dt : 0; if (opening > .07) { R.shut = false; closing = 0; settle = .30; past = []; } }
        face += (L.facing - face) * near(dt, .20); const turning = Math.abs(L.facing - face) > .38;
        if (!R.shut && !closing && !turning && !settle && !wait) { const f = H.gap; if (f < .03 || f > .97) band = f < .5 ? 0 : 1; else if (Math.abs(f - band) > .05) band = f - .05 * Math.sign(f - band); A.force = band; }
        if (!R.shut) { past.push([clock, A.force]); while (past.length > 1 && past[0][0] < clock - .60) past.shift(); }
        if (!wait) A.colour = softTone(L.facing);                                       // also inside a fist: turning it chooses what is left to hear
        if (!wait) { A.apart = pair ? both.apart : 0; A.tilt = pair ? both.tilt : 0; }
        const sx = pair ? (L.x + H.x) * .5 : old.x, sy = pair ? (L.y + H.y) * .5 : old.y, ss = pair ? ((L.size || .14) + (H.size || .14)) * .5 : (old.size || .14);
        A.x = clamp(sx, 0, 1); A.y = clamp(sy, 0, 1); A.pan = clamp((A.x - .5) * 2, -1, 1); A.size = ss; A.prox = clamp((ss - .08) / .18, 0, 1);
        const fv = !R.shut && !wait ? seen.reduce((m, h) => !h.lost && h.age > .20 && (h.v || 0) > m ? h.v : m, 0) : 0;
        if (fv > 2.1 && flickCd <= 0) { R.flick = Math.max(R.flick, clamp((fv - 1.9) / 1.8, .3, 1)); R.flicks++; flickCd = .35; }
        knob.force = A.force; knob.colour = A.colour; lastKF = knob.force; lastKC = knob.colour;   // the sliders follow, and stay where the hand left them
      } else {
        R.away += dt; if (R.away > 1.5) R.armed = false; R.two = false; gone = closing = 0;
        if (R.shut && R.away > (quant ? (held - R.away < 1 ? .4 : 7.5) : .4)) R.shut = false;      // a fist that left the picture lets go by itself
        if (lastKF !== null && Math.abs(knob.force - lastKF) > 1e-6) autoForce = false;
        if (lastKC !== null && Math.abs(knob.colour - lastKC) > 1e-6) autoColour = false;
        // nobody has played for a while: untouched hand axes slowly find their own middle again
        if (R.away > 15 && R.away <= 40) {
          const g = near(dt, 5);
          if (autoForce) knob.force += (.55 - knob.force) * g;
          if (autoColour) knob.colour -= knob.colour * g;
        } else if (R.away > 40) { autoForce = autoColour = false; }
        R.used = autoForce || autoColour;
        R.centering.force = autoForce && R.away > 15;
        R.centering.colour = autoColour && R.away > 15;
        lastKF = knob.force; lastKC = knob.colour;
        A.force = knob.force; A.colour = knob.colour; if (R.away > 15) { A.apart = 0; A.tilt = 0; }
        A.x = .5; A.y = .5; A.pan = 0; A.size = .14; A.prox = .33;
      }
      A.level = quant ? 1 : (R.shut ? 0 : 1);
      const tauF = !R.on && !autoForce ? .065 : quant ? (A.force > R.force ? .20 : .85) : .08;
      const tauC = !R.on && !autoColour ? .065 : quant ? .28 : .08;
      R.force += (A.force - R.force) * near(dt, tauF); if (A.force === 0 && R.force < .02) R.force = 0;
      R.colour += (A.colour - R.colour) * near(dt, tauC);
      R.apart += (A.apart - R.apart) * near(dt, quant ? (A.apart > R.apart ? .35 : .9) : .12);
      R.tilt += (A.tilt - R.tilt) * near(dt, quant ? .40 : .12);
      R.level += (A.level - R.level) * near(dt, .06); if (A.level === 0 && R.level < .002) R.level = 0; if (A.level === 1 && R.level > .998) R.level = 1;
      const dofK = near(dt, R.on ? .12 : .50);
      R.x += (A.x - R.x) * dofK; R.y += (A.y - R.y) * dofK; R.pan += (A.pan - R.pan) * dofK; R.size += (A.size - R.size) * dofK; R.prox += (A.prox - R.prox) * dofK;
      if (knob) {
        const pk = near(dt, .065);
        for (let i = 0; i < PANEL_KEYS.length; i++) {
          const k = PANEL_KEYS[i], tv = knob[k];
          if (tv === undefined) continue;
          if (!panelInit[k]) { R.panel[k] = tv; panelInit[k] = true; }
          else { R.panel[k] += (tv - R.panel[k]) * pk; if (Math.abs(tv - R.panel[k]) < 1e-5) R.panel[k] = tv; }
        }
        R.panel.big = smoothstep(.42, .78, R.panel.ascii);
      }
      return R;
    };
    return R;
  }
  const api = { make }; if (typeof window !== 'undefined') window.Ride = api; if (typeof module !== 'undefined') module.exports = api;
})();
