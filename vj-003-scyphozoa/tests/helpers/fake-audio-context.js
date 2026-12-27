'use strict';

/**
 * Lightweight zero-dependency recording fake Web AudioContext for Node tests.
 *
 * Records:
 * - All created AudioNodes and graph connections (`ctx.nodes`, `ctx.nodesByKind(kind)`)
 * - All created AudioBuffers (`ctx.buffers`)
 * - Chronological AudioParam automation calls (`ctx.automation` and `param.events`)
 * - Evaluable AudioParam timeline state (`param.valueAt(t)`, `ctx.getNodeStates(t)`)
 * - Emitted Sound rhythm events when wired via `ctx.watchEvents(sound)` (`ctx.rhythmEvents`)
 */
function createFakeAudioContext(options = {}) {
  let seq = 0;
  let nextNodeId = 1;

  const ctx = {
    sampleRate: options.sampleRate || 48000,
    currentTime: options.currentTime || 0,
    state: options.state || 'running',
    baseLatency: options.baseLatency || 0,
    outputLatency: options.outputLatency || 0,
    onstatechange: null,
    nodes: [],
    buffers: [],
    automation: [],
    rhythmEvents: [],
    destination: null,
  };

  function createParam(node, name, defaultValue = 0) {
    let baseValue = defaultValue;
    const events = [];
    let timeline = [];

    function record(entry) {
      const rec = Object.assign({
        seq: ++seq,
        nodeId: node.id,
        nodeKind: node.kind,
        param: name,
      }, entry);
      events.push(rec);
      ctx.automation.push(rec);
      return rec;
    }

    function insertTimeline(ev) {
      timeline.push(ev);
      timeline.sort((a, b) => a.time - b.time || a.seq - b.seq);
    }

    function valueAt(t = ctx.currentTime) {
      let val = baseValue;
      let prevTime = 0;
      let activeTarget = null;

      function advanceTarget(toTime) {
        if (!activeTarget) return;
        if (toTime <= activeTarget.startTime) return;
        val = activeTarget.target +
          (activeTarget.v0 - activeTarget.target) *
          Math.exp(-(toTime - activeTarget.startTime) / activeTarget.timeConstant);
      }

      for (const e of timeline) {
        if (e.op === 'linearRampToValueAtTime' || e.op === 'exponentialRampToValueAtTime') {
          if (t < e.time) {
            if (activeTarget) {
              advanceTarget(prevTime);
              activeTarget = null;
            }
            if (t <= prevTime || e.time <= prevTime) return val;
            const frac = (t - prevTime) / (e.time - prevTime);
            if (e.op === 'linearRampToValueAtTime') {
              return val + (e.value - val) * frac;
            }
            if (val > 0 && e.value > 0) {
              return val * Math.pow(e.value / val, frac);
            }
            return val + (e.value - val) * frac;
          }
          val = e.value;
          prevTime = e.time;
          activeTarget = null;
          continue;
        }

        if (t < e.time) {
          advanceTarget(t);
          return val;
        }

        advanceTarget(e.time);
        activeTarget = null;

        if (e.op === 'setValueAtTime') {
          val = e.value;
          prevTime = e.time;
        } else if (e.op === 'setTargetAtTime') {
          if (e.timeConstant <= 0) {
            val = e.target;
            prevTime = e.time;
          } else {
            activeTarget = {
              v0: val,
              target: e.target,
              startTime: e.time,
              timeConstant: e.timeConstant,
            };
            prevTime = e.time;
          }
        } else if (e.op === 'setValueCurveAtTime') {
          const vals = e.values;
          if (vals && vals.length > 0) {
            if (t < e.time + e.duration && e.duration > 0) {
              const pos = ((t - e.time) / e.duration) * (vals.length - 1);
              const idx = Math.floor(pos);
              const nextIdx = Math.min(vals.length - 1, idx + 1);
              const frac = pos - idx;
              return vals[idx] + (vals[nextIdx] - vals[idx]) * frac;
            }
            val = vals[vals.length - 1];
            prevTime = e.time + e.duration;
          }
        }
      }

      advanceTarget(t);
      return val;
    }

    const param = {
      name,
      node,
      defaultValue,
      events,
      get value() {
        return timeline.length ? valueAt(ctx.currentTime) : baseValue;
      },
      set value(v) {
        baseValue = v;
        record({ op: 'setValue', value: v, time: ctx.currentTime });
      },
      setValueAtTime(value, startTime) {
        const rec = record({ op: 'setValueAtTime', value, time: startTime });
        insertTimeline({ seq: rec.seq, op: 'setValueAtTime', value, time: startTime });
        return param;
      },
      linearRampToValueAtTime(value, endTime) {
        const rec = record({ op: 'linearRampToValueAtTime', value, time: endTime });
        insertTimeline({ seq: rec.seq, op: 'linearRampToValueAtTime', value, time: endTime });
        return param;
      },
      exponentialRampToValueAtTime(value, endTime) {
        const rec = record({ op: 'exponentialRampToValueAtTime', value, time: endTime });
        insertTimeline({ seq: rec.seq, op: 'exponentialRampToValueAtTime', value, time: endTime });
        return param;
      },
      setTargetAtTime(target, startTime, timeConstant) {
        const rec = record({ op: 'setTargetAtTime', value: target, target, time: startTime, timeConstant });
        insertTimeline({ seq: rec.seq, op: 'setTargetAtTime', target, time: startTime, timeConstant });
        return param;
      },
      setValueCurveAtTime(values, startTime, duration) {
        const copy = Array.from(values);
        const rec = record({ op: 'setValueCurveAtTime', values: copy, time: startTime, duration });
        insertTimeline({ seq: rec.seq, op: 'setValueCurveAtTime', values: copy, time: startTime, duration });
        return param;
      },
      cancelScheduledValues(cancelTime) {
        record({ op: 'cancelScheduledValues', time: cancelTime });
        timeline = timeline.filter(e => e.time < cancelTime);
        return param;
      },
      cancelAndHoldAtTime(cancelTime) {
        const held = valueAt(cancelTime);
        const rec = record({ op: 'cancelAndHoldAtTime', time: cancelTime, heldValue: held });
        timeline = timeline.filter(e => e.time < cancelTime);
        insertTimeline({ seq: rec.seq, op: 'setValueAtTime', value: held, time: cancelTime });
        return param;
      },
      valueAt,
      lastEvent() {
        return events.length ? events[events.length - 1] : null;
      },
      clearEvents() {
        events.length = 0;
      },
    };

    return param;
  }

  function createNode(kind, extra = {}) {
    const node = Object.assign({
      id: nextNodeId++,
      kind,
      context: ctx,
      connections: [],
      inputs: [],
      params: {},
      connect(dest) {
        if (!node.connections.includes(dest)) node.connections.push(dest);
        if (dest && Array.isArray(dest.inputs) && !dest.inputs.includes(node)) {
          dest.inputs.push(node);
        }
        return dest;
      },
      disconnect(dest) {
        if (dest === undefined) {
          for (const target of node.connections) {
            if (target && Array.isArray(target.inputs)) {
              const idx = target.inputs.indexOf(node);
              if (idx >= 0) target.inputs.splice(idx, 1);
            }
          }
          node.connections.length = 0;
          return;
        }
        const idx = node.connections.indexOf(dest);
        if (idx >= 0) node.connections.splice(idx, 1);
        if (dest && Array.isArray(dest.inputs)) {
          const inIdx = dest.inputs.indexOf(node);
          if (inIdx >= 0) dest.inputs.splice(inIdx, 1);
        }
      },
    }, extra);
    ctx.nodes.push(node);
    return node;
  }

  function attachParams(node, defs) {
    for (const [paramName, defaultVal] of Object.entries(defs)) {
      const p = createParam(node, paramName, defaultVal);
      node[paramName] = p;
      node.params[paramName] = p;
    }
    return node;
  }

  ctx.destination = createNode('destination');

  ctx.createGain = () => attachParams(createNode('gain'), { gain: 1 });

  ctx.createBiquadFilter = () => attachParams(createNode('biquadFilter', { type: 'lowpass' }), {
    frequency: 350,
    Q: 1,
    gain: 0,
    detune: 0,
  });

  ctx.createWaveShaper = () => createNode('waveShaper', { curve: null, oversample: 'none' });

  ctx.createDynamicsCompressor = () => attachParams(createNode('dynamicsCompressor'), {
    threshold: -24,
    knee: 30,
    ratio: 12,
    attack: 0.003,
    release: 0.25,
  });

  ctx.createAnalyser = () => {
    const node = createNode('analyser', {
      fftSize: 2048,
      smoothingTimeConstant: 0.8,
      getByteFrequencyData(arr) { arr.fill(0); },
      getFloatFrequencyData(arr) { arr.fill(-100); },
      getByteTimeDomainData(arr) { arr.fill(128); },
      getFloatTimeDomainData(arr) { arr.fill(0); },
    });
    Object.defineProperty(node, 'frequencyBinCount', {
      get() { return node.fftSize >> 1; },
      enumerable: true,
    });
    return node;
  };

  ctx.createDelay = (maxDelayTime = 1) => attachParams(createNode('delay', { maxDelayTime }), {
    delayTime: 0,
  });

  ctx.createStereoPanner = () => attachParams(createNode('stereoPanner'), { pan: 0 });

  ctx.createConvolver = () => createNode('convolver', { buffer: null, normalize: true });

  ctx.createOscillator = () => {
    const node = attachParams(createNode('oscillator', {
      type: 'sine',
      periodicWave: null,
      started: false,
      stopped: false,
      starts: [],
      stops: [],
      setPeriodicWave(wave) { node.periodicWave = wave; node.type = 'custom'; },
      start(when = 0) { node.started = true; node.starts.push({ when }); },
      stop(when = 0) { node.stopped = true; node.stops.push({ when }); },
    }), {
      frequency: 440,
      detune: 0,
    });
    return node;
  };

  ctx.createPeriodicWave = (real, imag) => ({
    real: Float32Array.from(real),
    imag: Float32Array.from(imag),
  });

  ctx.createBuffer = (numberOfChannels, length, sampleRate = ctx.sampleRate) => {
    const channels = [];
    for (let c = 0; c < numberOfChannels; c++) {
      channels.push(new Float32Array(length));
    }
    const buf = {
      numberOfChannels,
      length,
      sampleRate,
      duration: length / sampleRate,
      channels,
      getChannelData(c) { return channels[c]; },
    };
    ctx.buffers.push(buf);
    return buf;
  };

  ctx.createBufferSource = () => {
    const node = attachParams(createNode('bufferSource', {
      buffer: null,
      loop: false,
      loopStart: 0,
      loopEnd: 0,
      started: false,
      stopped: false,
      starts: [],
      stops: [],
      start(when = 0, offset = 0, duration) {
        node.started = true;
        node.starts.push({ when, offset, duration });
      },
      stop(when = 0) {
        node.stopped = true;
        node.stops.push({ when });
      },
    }), {
      playbackRate: 1,
      detune: 0,
    });
    return node;
  };

  ctx.createMediaElementSource = mediaElement => createNode('mediaElementSource', { mediaElement });
  ctx.createMediaStreamSource = mediaStream => createNode('mediaStreamSource', { mediaStream });

  ctx.advance = dt => {
    ctx.currentTime += dt;
    return ctx.currentTime;
  };

  ctx.setTime = t => {
    ctx.currentTime = t;
    return ctx.currentTime;
  };

  ctx.resume = async () => {
    ctx.state = 'running';
    if (ctx.onstatechange) ctx.onstatechange();
  };

  ctx.suspend = async () => {
    ctx.state = 'suspended';
    if (ctx.onstatechange) ctx.onstatechange();
  };

  ctx.close = async () => {
    ctx.state = 'closed';
    if (ctx.onstatechange) ctx.onstatechange();
  };

  ctx.nodesByKind = kind => ctx.nodes.filter(n => n.kind === kind);

  ctx.getNodeStates = (t = ctx.currentTime) => ({
    time: t,
    gains: ctx.nodesByKind('gain').map(n => ({
      id: n.id,
      gain: n.gain.valueAt(t),
      events: n.gain.events.length,
    })),
    filters: ctx.nodesByKind('biquadFilter').map(n => ({
      id: n.id,
      type: n.type,
      frequency: n.frequency.valueAt(t),
      Q: n.Q.valueAt(t),
    })),
    delays: ctx.nodesByKind('delay').map(n => ({
      id: n.id,
      delayTime: n.delayTime.valueAt(t),
      maxDelayTime: n.maxDelayTime,
    })),
    panners: ctx.nodesByKind('stereoPanner').map(n => ({
      id: n.id,
      pan: n.pan.valueAt(t),
    })),
  });

  ctx.watchEvents = sound => {
    if (!sound || !Array.isArray(sound.events)) {
      throw new TypeError('watchEvents expects a Sound instance with an events array');
    }
    if (sound.events.length) {
      ctx.rhythmEvents.push(...sound.events);
    }
    const origPush = sound.events.push;
    sound.events.push = function (...items) {
      ctx.rhythmEvents.push(...items);
      return origPush.apply(this, items);
    };
    return ctx.rhythmEvents;
  };

  ctx.clearLog = () => {
    ctx.automation.length = 0;
    ctx.rhythmEvents.length = 0;
    for (const n of ctx.nodes) {
      for (const p of Object.values(n.params)) {
        p.clearEvents();
      }
    }
  };

  return ctx;
}

module.exports = { createFakeAudioContext };
