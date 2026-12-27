'use strict';

/**
 * Generates a synthetic MediaPipe-style 21-landmark hand frame for Hands.test().
 *
 * Coordinates are in normalized image space (x, y in 0..1) before hands.js
 * mirrors x via `(1 - x) * aspect`. Passing `x` specifies the desired mirrored
 * hand center in 0..1 screen space so callers can reason directly in monitor coordinates.
 */
function makeHandFrame(opts = {}) {
  const {
    x = 0.5,
    y = 0.5,
    size = 0.14,
    aspect = 4 / 3,
    side = 'Right',
    open = 1,
    gap = 0.8,
    palm = 1, // +1 palm facing camera, -1 back of hand
    pinchWorld = null,
    includeWorld = true,
  } = opts;

  const p = new Float32Array(21 * 3);
  const w = includeWorld ? new Float32Array(21 * 3) : null;

  // Center landmark 9 (middle MCP) at mirrored (x * aspect, y)
  const mx = x * aspect;
  const my = y;
  const wristX = mx;
  const wristY = my + size;

  // Palm orientation sign: for a Right hand, index MCP left of pinky MCP in
  // mirrored coords yields positive cross -> palm (+1). Flip for Left or back.
  const sideSign = side === 'Right' ? 1 : -1;
  const orient = (palm >= 0 ? 1 : -1) * sideSign;
  const palmSpread = size * 0.34;

  // Helper to place landmark i at mirrored coordinates (qx, qy)
  function set2D(i, qx, qy, qz = 0) {
    p[i * 3] = 1 - qx / aspect;
    p[i * 3 + 1] = qy;
    p[i * 3 + 2] = qz;
  }

  // Wrist (0)
  set2D(0, wristX, wristY);

  // MCP knuckles: index (5), middle (9), ring (13), pinky (17)
  const mcps = [
    [5, mx - orient * palmSpread, my + size * 0.04],
    [9, mx, my],
    [13, mx + orient * palmSpread * 0.65, my + size * 0.05],
    [17, mx + orient * palmSpread * 1.2, my + size * 0.14],
  ];

  // Finger extension length relative to palm size:
  // flat = clamp((tipDist/s - 1.22) / 0.34, 0, 1)
  // open=0 -> 0.90*s (fist), open=1 -> 1.90*s (open)
  const tipScale = 0.9 + open * 1.0;

  for (const [mcpIdx, kx, ky] of mcps) {
    const dx = kx - wristX;
    const dy = ky - wristY;
    const len = Math.hypot(dx, dy) || size;
    const ux = dx / len;
    const uy = dy / len;
    const tipDist = size * tipScale;

    set2D(mcpIdx, kx, ky);
    set2D(mcpIdx + 1, wristX + ux * (size + (tipDist - size) * 0.35), wristY + uy * (size + (tipDist - size) * 0.35));
    set2D(mcpIdx + 2, wristX + ux * (size + (tipDist - size) * 0.7), wristY + uy * (size + (tipDist - size) * 0.7));
    set2D(mcpIdx + 3, wristX + ux * tipDist, wristY + uy * tipDist);
  }

  // Thumb (1..4): place tip (4) at desired distance from index tip (8)
  // gap = clamp((d(4, 8) / s - 0.20) / 0.78, 0, 1)
  const idxTipX = (1 - p[8 * 3]) * aspect;
  const idxTipY = p[8 * 3 + 1];
  const thumbDist = size * (0.12 + gap * 1.0);
  const thumbTipX = idxTipX - orient * thumbDist;
  const thumbTipY = idxTipY + size * 0.18;

  set2D(1, wristX - orient * palmSpread * 0.5, wristY - size * 0.22);
  set2D(2, wristX - orient * palmSpread * 0.85, wristY - size * 0.45);
  set2D(3, (wristX - orient * palmSpread + thumbTipX) * 0.5, (wristY - size * 0.55 + thumbTipY) * 0.5);
  set2D(4, thumbTipX, thumbTipY);

  if (w) {
    const scaleM = 0.08; // ~8 cm palm in 3D world space
    function set3D(i, wx, wy, wz = 0) {
      w[i * 3] = wx;
      w[i * 3 + 1] = wy;
      w[i * 3 + 2] = wz;
    }

    set3D(0, 0, 0, 0);
    const wMcps = [
      [5, -0.028, -scaleM],
      [9, 0, -scaleM],
      [13, 0.02, -scaleM],
      [17, 0.038, -scaleM],
    ];
    // reach = clamp((maxTipRatio - 1.16) / 0.40, 0, 1)
    const wTipRatio = 0.85 + open * 1.05;
    for (const [mcpIdx, kx, ky] of wMcps) {
      set3D(mcpIdx, kx, ky, 0);
      set3D(mcpIdx + 1, kx * (1 + (wTipRatio - 1) * 0.35), ky * (1 + (wTipRatio - 1) * 0.35), 0);
      set3D(mcpIdx + 2, kx * (1 + (wTipRatio - 1) * 0.7), ky * (1 + (wTipRatio - 1) * 0.7), 0);
      set3D(mcpIdx + 3, kx * wTipRatio, ky * wTipRatio, 0);
    }

    // World pinch = D(4, 8) / mean(m). For a fist, thumb sits away from index tip (>0.27).
    const idxWx = w[8 * 3];
    const idxWy = w[8 * 3 + 1];
    const desiredPinch = pinchWorld !== null ? pinchWorld : (open < 0.2 ? 0.5 : 0.12 + gap * 0.95);
    set3D(1, -0.02, -0.02, 0);
    set3D(2, -0.035, -0.04, 0);
    set3D(3, -0.045, -0.06, 0);
    set3D(4, idxWx - desiredPinch * scaleM, idxWy, 0);
  }

  return { p, w, side };
}

module.exports = { makeHandFrame };
