// 한글 자모 → 음절 자동 조합 (자모 글리프를 배치 상자에 맞춰 합성)

export const CHO = [...'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ'];
export const JUNG = [...'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ'];
export const JONG = ['', ...'ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'];
export const ALL_JAMO = [...new Set([...CHO, ...JUNG, ...JONG.slice(1)])];

const PAIR = (a, b) => [[a, [0, 0.1, 0.47, 0.9]], [b, [0.53, 0.1, 1, 0.9]]];
const WITH_I = a => [[a, [0, 0.05, 0.62, 0.95]], ['ㅣ', [0.86, 0, 1, 1]]];
const MIXED = { 'ㅘ': ['ㅗ', 'ㅏ'], 'ㅙ': ['ㅗ', 'ㅐ'], 'ㅚ': ['ㅗ', 'ㅣ'], 'ㅝ': ['ㅜ', 'ㅓ'], 'ㅞ': ['ㅜ', 'ㅔ'], 'ㅟ': ['ㅜ', 'ㅣ'], 'ㅢ': ['ㅡ', 'ㅣ'] };
const DERIVE = {
  'ㄲ': PAIR('ㄱ', 'ㄱ'), 'ㄸ': PAIR('ㄷ', 'ㄷ'), 'ㅃ': PAIR('ㅂ', 'ㅂ'), 'ㅆ': PAIR('ㅅ', 'ㅅ'), 'ㅉ': PAIR('ㅈ', 'ㅈ'),
  'ㄳ': PAIR('ㄱ', 'ㅅ'), 'ㄵ': PAIR('ㄴ', 'ㅈ'), 'ㄶ': PAIR('ㄴ', 'ㅎ'), 'ㄺ': PAIR('ㄹ', 'ㄱ'), 'ㄻ': PAIR('ㄹ', 'ㅁ'),
  'ㄼ': PAIR('ㄹ', 'ㅂ'), 'ㄽ': PAIR('ㄹ', 'ㅅ'), 'ㄾ': PAIR('ㄹ', 'ㅌ'), 'ㄿ': PAIR('ㄹ', 'ㅍ'), 'ㅀ': PAIR('ㄹ', 'ㅎ'), 'ㅄ': PAIR('ㅂ', 'ㅅ'),
  'ㅐ': WITH_I('ㅏ'), 'ㅒ': WITH_I('ㅑ'), 'ㅔ': WITH_I('ㅓ'), 'ㅖ': WITH_I('ㅕ'),
};
for (const [k, [h, v]] of Object.entries(MIXED)) DERIVE[k] = [[h, [0, 0.35, 0.66, 0.95]], [v, [0.72, 0, 1, 1]]];

const VERT = new Set('ㅏㅐㅑㅒㅓㅔㅕㅖㅣ');
const HORI = new Set('ㅗㅛㅜㅠㅡ');
const WIDE = new Set('ㅐㅒㅔㅖ'); // 세로획이 둘인 모음은 자리를 더 넓게

// 배치 상자 [x0,y0,x1,y1] (셀 = 단위 정사각형, y는 아래 방향)
const LAYOUT = {
  V0: { cho: [0.10, 0.14, 0.56, 0.84], jung: [0.60, 0.08, 0.90, 0.92] },
  V1: { cho: [0.10, 0.08, 0.56, 0.52], jung: [0.60, 0.06, 0.90, 0.58], jong: [0.18, 0.63, 0.88, 0.92] },
  W0: { cho: [0.08, 0.14, 0.50, 0.84], jung: [0.54, 0.08, 0.92, 0.92] },
  W1: { cho: [0.08, 0.08, 0.50, 0.52], jung: [0.54, 0.06, 0.92, 0.58], jong: [0.18, 0.63, 0.88, 0.92] },
  H0: { cho: [0.20, 0.08, 0.80, 0.50], jung: [0.08, 0.56, 0.92, 0.90] },
  H1: { cho: [0.22, 0.06, 0.78, 0.34], jung: [0.08, 0.38, 0.92, 0.60], jong: [0.20, 0.66, 0.80, 0.92] },
  M0: { cho: [0.10, 0.08, 0.58, 0.48], h: [0.08, 0.54, 0.64, 0.88], v: [0.68, 0.08, 0.90, 0.92], jung: [0.08, 0.08, 0.90, 0.90] },
  M1: { cho: [0.10, 0.06, 0.58, 0.34], h: [0.08, 0.38, 0.64, 0.60], v: [0.68, 0.06, 0.90, 0.60], jung: [0.08, 0.06, 0.90, 0.60], jong: [0.18, 0.66, 0.88, 0.92] },
};

/** shape = {parts:[{src, m:[sx,sy,tx,ty]}], bbox} 를 box에 맞춤 (aniso: 허용 비등방 배율) */
export function fit(shape, box, aniso = 1.6) {
  const [x0, y0, x1, y1] = shape.bbox;
  const w = Math.max(x1 - x0, 0.02), h = Math.max(y1 - y0, 0.02);
  let sx = (box[2] - box[0]) / w, sy = (box[3] - box[1]) / h;
  const m = Math.min(sx, sy);
  sx = Math.min(sx, m * aniso); sy = Math.min(sy, m * aniso);
  const tx = (box[0] + box[2]) / 2 - sx * (x0 + x1) / 2, ty = (box[1] + box[3]) / 2 - sy * (y0 + y1) / 2;
  return {
    parts: shape.parts.map(p => ({ src: p.src, m: [p.m[0] * sx, p.m[1] * sy, p.m[2] * sx + tx, p.m[3] * sy + ty] })),
    bbox: [sx * x0 + tx, sy * y0 + ty, sx * x1 + tx, sy * y1 + ty],
  };
}

function merge(shapes) {
  const bbox = [Infinity, Infinity, -Infinity, -Infinity];
  const parts = [];
  for (const s of shapes) {
    parts.push(...s.parts);
    bbox[0] = Math.min(bbox[0], s.bbox[0]); bbox[1] = Math.min(bbox[1], s.bbox[1]);
    bbox[2] = Math.max(bbox[2], s.bbox[2]); bbox[3] = Math.max(bbox[3], s.bbox[3]);
  }
  return { parts, bbox };
}

/** getSrc(ch) → 사용자가 쓴 글리프 소스(없으면 undefined). 반환 객체로 자모/음절 모양을 만든다 */
export function createComposer(getSrc) {
  const memo = new Map();
  function jamo(ch) {
    if (memo.has(ch)) return memo.get(ch);
    let r = null;
    const s = getSrc(ch);
    if (s && s.bbox) r = { parts: [{ src: s, m: [1, 1, 0, 0] }], bbox: s.bbox };
    else if (DERIVE[ch]) {
      const subs = DERIVE[ch].map(([c, box]) => { const sh = jamo(c); return sh && fit(sh, box, 2.2); });
      if (subs.every(Boolean)) r = merge(subs);
    }
    memo.set(ch, r);
    return r;
  }
  function standalone(ch) {
    if (getSrc(ch)) return null; // 직접 쓴 글자는 그대로 사용
    const sh = jamo(ch);
    return sh && fit(sh, [0.15, 0.12, 0.85, 0.88], 1.3);
  }
  function syllable(code) {
    const i = code - 0xac00;
    if (i < 0 || i > 11171) return null;
    const cho = CHO[Math.floor(i / 588)], jung = JUNG[Math.floor(i / 28) % 21], jong = JONG[i % 28];
    const c = jamo(cho); if (!c) return null;
    const k = jong ? jamo(jong) : null; if (jong && !k) return null;
    const f = jong ? '1' : '0';
    const out = [];
    let L;
    if (VERT.has(jung) || HORI.has(jung)) {
      L = LAYOUT[(WIDE.has(jung) ? 'W' : VERT.has(jung) ? 'V' : 'H') + f];
      const j = jamo(jung); if (!j) return null;
      out.push(fit(j, L.jung, 1.8));
    } else {
      L = LAYOUT['M' + f];
      const [hc, vc] = MIXED[jung], hs = jamo(hc), vs = jamo(vc);
      if (hs && vs) out.push(fit(hs, L.h, 1.8), fit(vs, L.v, 1.8));
      else { const j = getSrc(jung) && jamo(jung); if (!j) return null; out.push(fit(j, L.jung, 1.4)); }
    }
    out.push(fit(c, L.cho, 1.6));
    if (k) out.push(fit(k, L.jong, 1.6));
    return merge(out);
  }
  return { jamo, standalone, syllable };
}

/** KS X 1001 완성형 한글 2,350자 */
export function ks2350() {
  const out = [];
  try {
    const dec = new TextDecoder('euc-kr');
    for (let a = 0xb0; a <= 0xc8; a++) for (let b = 0xa1; b <= 0xfe; b++) {
      const c = dec.decode(new Uint8Array([a, b])).codePointAt(0);
      if (c >= 0xac00 && c <= 0xd7a3) out.push(c);
    }
  } catch { /* TextDecoder 미지원 시 빈 목록 */ }
  return out;
}

export const isHangulSyllable = c => c >= 0xac00 && c <= 0xd7a3;
/** 정사각(전각) 셀을 쓰는 글자인지 (한글·한자·전각) — 아니면 가변폭 라틴 모드 */
export function isSquare(ch) {
  const c = ch.codePointAt(0);
  return (c >= 0x1100 && c <= 0x11ff) || (c >= 0x2e80 && c <= 0x9fff) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xffef);
}
