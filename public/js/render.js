// 글리프 소스(펜 획 / 비트맵) 그리기와 폰트 빌드 파이프라인
import { traceAlpha, simplifyLoop, classify, signedArea } from './trace.js';
import { createComposer, ALL_JAMO, ks2350, isSquare } from './hangul.js';

export const MASK = 256; // 비트맵 소스 해상도 (셀 한 변)
export const LATIN = { base: 0.72, xh: 0.38, cap: 0.10 }; // 라틴 모드 안내선 (셀 비율)

/** 획 소스의 bbox (중심선 기준) */
export function strokeBBox(strokes) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (let i = 0; i < s.length; i += 2) {
    x0 = Math.min(x0, s[i]); x1 = Math.max(x1, s[i]); y0 = Math.min(y0, s[i + 1]); y1 = Math.max(y1, s[i + 1]);
  }
  return isFinite(x0) ? [x0, y0, x1, y1] : null;
}

/** 마스크 캔버스의 잉크 bbox (셀 단위) */
export function maskBBox(canvas) {
  const W = canvas.width, H = canvas.height;
  const d = canvas.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (d[(y * W + x) * 4 + 3] > 127) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  }
  return x1 < 0 ? null : [x0 / W, y0 / H, (x1 + 1) / W, (y1 + 1) / H];
}

/** 비트맵 소스의 런타임 캔버스 준비 */
export async function hydrate(src) {
  if (!src || src.t !== 'b' || src.canvas) return src;
  const img = new Image();
  img.src = src.data;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = MASK;
  c.getContext('2d').drawImage(img, 0, 0, MASK, MASK);
  src.canvas = c;
  return src;
}

/** parts: [{src, m:[sx,sy,tx,ty]}] 를 ctx(1단위 = 셀)에 그린다 */
export function drawParts(ctx, parts, penW, color = '#000') {
  ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.lineWidth = penW;
  ctx.strokeStyle = color; ctx.fillStyle = color;
  for (const { src, m } of parts) {
    if (src.t === 's') {
      for (const s of src.strokes) {
        const n = s.length / 2, X = i => s[i * 2] * m[0] + m[2], Y = i => s[i * 2 + 1] * m[1] + m[3];
        if (n === 1 || (n === 2 && Math.hypot(X(1) - X(0), Y(1) - Y(0)) < penW * 0.2)) {
          ctx.beginPath(); ctx.arc(X(0), Y(0), penW * 0.55, 0, Math.PI * 2); ctx.fill(); continue;
        }
        ctx.beginPath(); ctx.moveTo(X(0), Y(0));
        for (let i = 1; i < n - 1; i++) ctx.quadraticCurveTo(X(i), Y(i), (X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2);
        ctx.lineTo(X(n - 1), Y(n - 1));
        ctx.stroke();
      }
    } else if (src.canvas) {
      ctx.drawImage(src.canvas, m[2], m[3], m[0], m[1]);
    }
  }
}

export const single = src => [{ src, m: [1, 1, 0, 0] }];

const R = 192, PAD = 24, N = R + PAD * 2;

/**
 * project.glyphs: {글자: 소스}. opts: {penW, hangul:'written'|'ks2350'|'all', spaceWidth}
 * 반환: {glyphs:[{unicode, advanceWidth, contours}], stats}
 */
export async function buildGlyphs(project, opts, onProgress = () => {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = N;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const penW = opts.penW || 0.06;
  const getSrc = ch => { const s = project.glyphs[ch]; return s && s.bbox ? s : undefined; };
  for (const s of Object.values(project.glyphs)) await hydrate(s);
  const comp = createComposer(getSrc);

  const jobs = new Map(); // codepoint → {parts, square, composed}
  let written = 0, composed = 0;
  for (const ch of Object.keys(project.glyphs)) {
    const s = getSrc(ch), cp = ch.codePointAt(0);
    if (!s || cp > 0xffff || cp <= 32) continue;
    jobs.set(cp, { parts: single(s), square: isSquare(ch) }); written++;
  }
  for (const j of ALL_JAMO) {
    const cp = j.codePointAt(0);
    if (jobs.has(cp)) continue;
    const sh = comp.standalone(j);
    if (sh) { jobs.set(cp, { parts: sh.parts, square: true }); composed++; }
  }
  if (opts.hangul !== 'written') {
    const list = opts.hangul === 'all' ? Array.from({ length: 11172 }, (_, i) => 0xac00 + i) : ks2350();
    for (const cp of list) {
      if (jobs.has(cp)) continue;
      const sh = comp.syllable(cp);
      if (sh) { jobs.set(cp, { parts: sh.parts, square: true }); composed++; }
    }
  }

  const glyphs = [];
  const sw = opts.spaceWidth || 320;
  glyphs.push({ unicode: 32, advanceWidth: sw, contours: [] }, { unicode: 0xa0, advanceWidth: sw, contours: [] });
  if (jobs.size && [...jobs.keys()].some(c => c >= 0x1100)) glyphs.push({ unicode: 0x3000, advanceWidth: 1000, contours: [] });
  let done = 0, t = performance.now();
  for (const [cp, job] of jobs) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, N, N);
    ctx.setTransform(R, 0, 0, R, PAD, PAD);
    drawParts(ctx, job.parts, penW);
    const loops = traceAlpha(ctx.getImageData(0, 0, N, N).data, N, N);
    let contours = [];
    for (const lp of loops) {
      const pts = simplifyLoop(lp, 0.4);
      if (pts.length < 3) continue;
      const c = classify(pts, 14).map(p => {
        const u = (p.x - PAD) / R, v = (p.y - PAD) / R;
        return { x: u * 1000, y: job.square ? 880 - v * 1000 : (LATIN.base - v) * 1000, on: p.on };
      });
      if (Math.abs(signedArea(c)) > 30) contours.push(c);
    }
    if (contours.length) {
      // TrueType: 바깥 윤곽은 시계 방향
      let big = contours[0], ba = 0;
      for (const c of contours) { const a = Math.abs(signedArea(c)); if (a > ba) { ba = a; big = c; } }
      if (signedArea(big) > 0) contours = contours.map(c => c.slice().reverse());
      let adv = 1000;
      if (!job.square) {
        let x0 = Infinity, x1 = -Infinity;
        for (const c of contours) for (const p of c) { if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x; }
        const bear = 55;
        for (const c of contours) for (const p of c) p.x += bear - x0;
        adv = Math.round(x1 - x0 + bear * 2);
      }
      glyphs.push({ unicode: cp, advanceWidth: adv, contours });
    }
    if (++done % 40 === 0 && performance.now() - t > 30) {
      onProgress(done / jobs.size);
      await new Promise(r => setTimeout(r));
      t = performance.now();
    }
  }
  onProgress(1);
  return { glyphs, stats: { written, composed, total: glyphs.length } };
}
