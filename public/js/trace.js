// 비트맵(알파 채널) → 윤곽선 추적 (marching squares + 선형 보간) → 단순화 → TrueType 2차 곡선 점

/** rgba: ImageData.data, 알파 채널을 잉크로 사용. 반환: 닫힌 루프 배열 [[x,y,x,y,...]] (픽셀 좌표) */
export function traceAlpha(rgba, W, H, thr = 128) {
  const S = W + 2, T = H + 2;
  const v = new Uint8Array(S * T);
  for (let y = 0; y < H; y++) {
    let o = (y + 1) * S + 1, i = y * W * 4 + 3;
    for (let x = 0; x < W; x++, i += 4) v[o++] = rgba[i];
  }
  const next = new Int32Array(S * T * 2).fill(-1);
  const px = new Float32Array(S * T * 2), py = new Float32Array(S * T * 2);
  const starts = [];
  for (let y = 0; y < T - 1; y++) {
    for (let x = 0; x < S - 1; x++) {
      const i = y * S + x;
      const a = v[i], b = v[i + 1], c = v[i + S + 1], d = v[i + S];
      const A = a >= thr, B = b >= thr, C = c >= thr, D = d >= thr;
      const code = (A ? 1 : 0) | (B ? 2 : 0) | (C ? 4 : 0) | (D ? 8 : 0);
      if (code === 0 || code === 15) continue;
      const eT = 2 * i, eL = 2 * i + 1, eR = 2 * (i + 1) + 1, eB = 2 * (i + S);
      if (A !== B) { px[eT] = x + (thr - a) / (b - a); py[eT] = y; }
      if (B !== C) { px[eR] = x + 1; py[eR] = y + (thr - b) / (c - b); }
      if (D !== C) { px[eB] = x + (thr - d) / (c - d); py[eB] = y + 1; }
      if (A !== D) { px[eL] = x; py[eL] = y + (thr - a) / (d - a); }
      const link = (f, t) => { next[f] = t; starts.push(f); };
      switch (code) {
        case 1: link(eT, eL); break;
        case 2: link(eR, eT); break;
        case 4: link(eB, eR); break;
        case 8: link(eL, eB); break;
        case 3: link(eR, eL); break;
        case 6: link(eB, eT); break;
        case 12: link(eL, eR); break;
        case 9: link(eT, eB); break;
        case 14: link(eL, eT); break;
        case 13: link(eT, eR); break;
        case 11: link(eR, eB); break;
        case 7: link(eB, eL); break;
        case 5: link(eT, eL); link(eB, eR); break;
        case 10: link(eR, eT); link(eL, eB); break;
      }
    }
  }
  const loops = [];
  for (const s of starts) {
    if (next[s] < 0) continue;
    const loop = [];
    let e = s;
    while (e >= 0 && next[e] >= 0) {
      loop.push(px[e] - 0.5, py[e] - 0.5); // 패딩(1) 제거 + 픽셀 중심(0.5)
      const n = next[e];
      next[e] = -1;
      e = n;
    }
    if (loop.length >= 6) loops.push(loop);
  }
  return loops;
}

function dpRange(p, i0, i1, eps2, keep) {
  const stack = [[i0, i1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    if (b - a < 2) continue;
    const ax = p[a * 2], ay = p[a * 2 + 1], bx = p[b * 2], by = p[b * 2 + 1];
    const dx = bx - ax, dy = by - ay, len2 = dx * dx + dy * dy;
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const qx = p[i * 2] - ax, qy = p[i * 2 + 1] - ay;
      let d2;
      if (len2 < 1e-9) d2 = qx * qx + qy * qy;
      else { const cr = qx * dy - qy * dx; d2 = cr * cr / len2; }
      if (d2 > best) { best = d2; bi = i; }
    }
    if (best > eps2) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
}

/** 닫힌 루프 단순화 (Douglas–Peucker). 반환: [[x,y],...] */
export function simplifyLoop(loop, eps) {
  const n = loop.length / 2;
  if (n < 4) return [];
  let far = 0, fd = -1;
  for (let i = 1; i < n; i++) {
    const dx = loop[i * 2] - loop[0], dy = loop[i * 2 + 1] - loop[1], d = dx * dx + dy * dy;
    if (d > fd) { fd = d; far = i; }
  }
  const p = Array.from(loop); p.push(loop[0], loop[1]);
  const keep = new Uint8Array(n + 1);
  keep[0] = keep[far] = keep[n] = 1;
  dpRange(p, 0, far, eps * eps, keep);
  dpRange(p, far, n, eps * eps, keep);
  const out = [];
  for (let i = 0; i < n; i++) if (keep[i]) out.push([p[i * 2], p[i * 2 + 1]]);
  return out;
}

/** 꼭짓점을 모서리(on-curve) / 곡선 제어점(off-curve)으로 분류. longLen: "긴 직선"으로 볼 길이 */
export function classify(pts, longLen) {
  const n = pts.length;
  return pts.map((p, i) => {
    const a = pts[(i + n - 1) % n], b = pts[(i + 1) % n];
    const ux = p[0] - a[0], uy = p[1] - a[1], wx = b[0] - p[0], wy = b[1] - p[1];
    const lu = Math.hypot(ux, uy), lw = Math.hypot(wx, wy);
    let on = true;
    if (n >= 4 && lu > 1e-6 && lw > 1e-6) {
      const cos = Math.max(-1, Math.min(1, (ux * wx + uy * wy) / (lu * lw)));
      const th = Math.acos(cos);
      on = th > 0.9 || (Math.min(lu, lw) > longLen && th > 0.25);
    }
    return { x: p[0], y: p[1], on };
  });
}

/** on/off 점 윤곽 → 경로 명령 (M/L/Q/Z). sink: {moveTo,lineTo,quadraticCurveTo,closePath|close} */
export function contourToPath(sink, pts) {
  const n = pts.length;
  if (n < 2) return;
  const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
  let i0 = pts.findIndex(p => p.on), start, seq = [];
  if (i0 >= 0) {
    start = pts[i0];
    for (let k = 1; k <= n; k++) seq.push(pts[(i0 + k) % n]);
  } else {
    start = mid(pts[n - 1], pts[0]);
    seq = pts.concat([start]);
  }
  sink.moveTo(start.x, start.y);
  let ctrl = null;
  for (const p of seq) {
    if (p.on) {
      if (ctrl) { sink.quadraticCurveTo(ctrl.x, ctrl.y, p.x, p.y); ctrl = null; }
      else sink.lineTo(p.x, p.y);
    } else {
      if (ctrl) { const m = mid(ctrl, p); sink.quadraticCurveTo(ctrl.x, ctrl.y, m.x, m.y); }
      ctrl = p;
    }
  }
  (sink.closePath || sink.close).call(sink);
}

export function signedArea(pts) {
  let s = 0;
  for (let i = 0, n = pts.length; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    s += a.x * b.y - b.x * a.y;
  }
  return s / 2;
}
