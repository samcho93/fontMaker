// OTF(CFF) 출력 — opentype.js(vendor) 사용
import { contourToPath } from './trace.js';
import { psName, makeCmap, replaceTable } from './ttf.js';

export function buildOTF(opts, opentype = globalThis.opentype) {
  if (!opentype) throw new Error('opentype.js를 불러오지 못했습니다.');
  const family = (opts.familyName || 'My Handwriting').replace(/[^\x20-\x7e]/g, '').trim() || 'My Handwriting';
  const mk = (g, name) => {
    const path = new opentype.Path();
    // CFF는 바깥 윤곽이 반시계 방향 → TrueType 윤곽을 뒤집는다
    for (const c of g.contours) contourToPath(path, c.map(p => ({ x: Math.round(p.x), y: Math.round(p.y), on: p.on })).reverse());
    return new opentype.Glyph({ name, unicode: g.unicode || undefined, advanceWidth: Math.round(g.advanceWidth), path });
  };
  const box = (x0, y0, x1, y1) => [{ x: x0, y: y0, on: true }, { x: x0, y: y1, on: true }, { x: x1, y: y1, on: true }, { x: x1, y: y0, on: true }];
  const list = [mk({ unicode: 0, advanceWidth: 600, contours: [box(80, 0, 520, 700), box(140, 60, 460, 640).reverse()] }, '.notdef')];
  const src = [...opts.glyphs].filter(g => g.unicode > 0 && g.unicode <= 0xffff).sort((a, b) => a.unicode - b.unicode);
  let yMax = 880, yMin = -120;
  for (const g of src) {
    for (const c of g.contours) for (const p of c) { if (p.y > yMax) yMax = p.y; if (p.y < yMin) yMin = p.y; }
    list.push(mk(g, g.unicode === 32 ? 'space' : 'uni' + g.unicode.toString(16).toUpperCase().padStart(4, '0')));
  }
  const hasKo = src.some(g => (g.unicode >= 0xac00 && g.unicode <= 0xd7a3) || (g.unicode >= 0x3131 && g.unicode <= 0x318e));
  const font = new opentype.Font({
    familyName: family, styleName: 'Regular', unitsPerEm: 1000,
    ascender: Math.ceil(yMax), descender: Math.floor(yMin),
    designer: opts.designer || ' ', version: 'Version ' + (opts.version || '1.000'), glyphs: list,
  });
  font.names.postScriptName = { en: psName(family) + '-Regular' };
  if (opts.familyNameKo) {
    font.names.fontFamily.ko = opts.familyNameKo;
    font.names.fontSubfamily.ko = 'Regular';
    font.names.fullName.ko = opts.familyNameKo;
  }
  Object.assign(font.tables.os2, {
    achVendID: 'HWFM', fsType: opts.allowEmbedding === false ? 2 : 0,
    ulCodePageRange1: (1 | (hasKo ? (1 << 19) : 0)) >>> 0,
    sTypoAscender: 880, sTypoDescender: -120,
    usWinAscent: Math.ceil(yMax), usWinDescent: Math.ceil(-yMin),
  });
  // opentype.js의 cmap은 글자마다 구간을 하나씩 써서 글자가 많으면 64KB 한도를 넘는다 → 병합된 cmap으로 교체
  return replaceTable(new Uint8Array(font.toArrayBuffer()), 'cmap', makeCmap(src.map(g => g.unicode)));
}
