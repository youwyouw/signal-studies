/* worker.js
   Finds hands in camera frames, off the main thread. Same model as the TouchDesigner MediaPipe plugin.
   Frames arrive as bitmaps, are read once and dropped. Nothing is stored or sent.
   vision_bundle.js, vision_wasm_internal.* and the networks in model.wasm: MediaPipe Tasks Vision 0.10.21,
   Copyright The MediaPipe Authors, Apache License 2.0. */
self.exports = {}; importScripts('vision_bundle.js');
let finder = null, clock = 0, packed = null;
function dispose() { if (finder) { try { finder.close(); } catch (e) { } finder = null; } }

// the two networks travel as data sections of model.wasm; MediaPipe wants them as one uncompressed archive
function crc(b) { let t = crc.t; if (!t) { t = crc.t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } } let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = t[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
function pack(files) {
  const parts = [], dir = []; let at = 0;
  for (const [name, data] of files) {
    const nm = new TextEncoder().encode(name), pad = (4 - ((at + 30 + nm.length) % 4)) % 4, h = new DataView(new ArrayBuffer(30)), sum = crc(data), n = data.length;
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint32(14, sum, true); h.setUint32(18, n, true); h.setUint32(22, n, true); h.setUint16(26, nm.length, true); h.setUint16(28, pad, true);
    const d = new DataView(new ArrayBuffer(46)); d.setUint32(0, 0x02014b50, true); d.setUint16(4, 20, true); d.setUint16(6, 20, true); d.setUint32(16, sum, true); d.setUint32(20, n, true); d.setUint32(24, n, true); d.setUint16(28, nm.length, true); d.setUint32(42, at, true);
    dir.push(new Uint8Array(d.buffer), nm); parts.push(new Uint8Array(h.buffer), nm, new Uint8Array(pad), data); at += 30 + nm.length + pad + n;
  }
  const size = dir.reduce((s, x) => s + x.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, at, true);
  const out = new Uint8Array(at + size + 22); let p = 0; for (const x of [...parts, ...dir, new Uint8Array(e.buffer)]) { out.set(x, p); p += x.length; } return out;
}

async function open(gpu) {
  dispose();
  if (!packed) {
    const r = await fetch('model.wasm'); if (!r.ok) throw new Error('model ' + r.status);
    const m = await WebAssembly.compile(await r.arrayBuffer());
    packed = pack(['hand_detector.tflite', 'hand_landmarks_detector.tflite'].map(n => [n, new Uint8Array(WebAssembly.Module.customSections(m, n)[0])]));
  }
  const at = n => new URL(n, self.location.href).href, files = { wasmLoaderPath: at('vision_wasm_internal.js'), wasmBinaryPath: at('vision_wasm_internal.wasm') };
  const make = delegate => self.exports.HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer: packed.slice(), delegate }, numHands: 2, runningMode: 'VIDEO', minHandDetectionConfidence: .5, minHandPresenceConfidence: .5, minTrackingConfidence: .5 });
  if (gpu) { try { finder = await make('GPU'); return 'GPU'; } catch (e) { dispose(); } }
  finder = await make('CPU'); return 'CPU';
}

self.onmessage = async e => {
  const d = e.data;
  if (d.open) { try { self.postMessage({ ready: await open(d.gpu) }); } catch (x) { dispose(); self.postMessage({ fail: String(x && x.message || x) }); } return; }
  if (d.frame) {
    if (!finder) { d.frame.close(); self.postMessage({ fail: 'hand tracker not ready' }); return; }
    const t0 = performance.now();
    try {
      clock = Math.max(clock + 1, Math.round(d.t));
      const r = finder.detectForVideo(d.frame, clock);
      const hands = r.landmarks.map((l, i) => ({ side: r.handedness[i][0].categoryName, p: l.flatMap(q => [q.x, q.y, q.z]), w: r.worldLandmarks[i].flatMap(q => [q.x, q.y, q.z]) }));
      self.postMessage({ hands, ms: performance.now() - t0, t: d.t });
    } catch (x) {
      self.postMessage({ fail: String(x && x.message || x) });
    } finally {
      d.frame.close();
    }
  }
};
