// 의존성 없는 TrueType(.ttf) 작성기 — glyf 2차 곡선 윤곽, Windows/Word/한글(HWP) 호환 테이블 포함

class Buf {
  constructor(n = 1024) { this.a = new Uint8Array(n); this.v = new DataView(this.a.buffer); this.p = 0; }
  need(k) {
    if (this.p + k <= this.a.length) return;
    const b = new Uint8Array(Math.max(this.a.length * 2, this.p + k));
    b.set(this.a); this.a = b; this.v = new DataView(b.buffer);
  }
  u8(x) { this.need(1); this.v.setUint8(this.p, x & 255); this.p += 1; return this; }
  u16(x) { this.need(2); this.v.setUint16(this.p, x & 0xffff); this.p += 2; return this; }
  i16(x) { this.need(2); this.v.setInt16(this.p, x); this.p += 2; return this; }
  u32(x) { this.need(4); this.v.setUint32(this.p, x >>> 0); this.p += 4; return this; }
  tag(s) { for (let i = 0; i < 4; i++) this.u8(s.charCodeAt(i)); return this; }
  bytes(b) { this.need(b.length); this.a.set(b, this.p); this.p += b.length; return this; }
  pad4() { while (this.p & 3) this.u8(0); return this; }
  done() { return this.a.slice(0, this.p); }
}

function checksum(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let s = 0, n = bytes.length & ~3;
  for (let i = 0; i < n; i += 4) s = (s + v.getUint32(i)) >>> 0;
  if (bytes.length & 3) {
    let last = 0;
    for (let i = n; i < n + 4; i++) last = (last << 8) | (i < bytes.length ? bytes[i] : 0);
    s = (s + (last >>> 0)) >>> 0;
  }
  return s;
}

function utf16be(s) {
  const b = new Buf(s.length * 2 + 2);
  for (let i = 0; i < s.length; i++) b.u16(s.charCodeAt(i));
  return b.done();
}

function encodeGlyph(contours) {
  // contours: [[{x,y,on}]] (정수 좌표)
  const b = new Buf(256);
  let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity, np = 0;
  for (const c of contours) for (const p of c) {
    if (p.x < xMin) xMin = p.x; if (p.x > xMax) xMax = p.x;
    if (p.y < yMin) yMin = p.y; if (p.y > yMax) yMax = p.y; np++;
  }
  b.i16(contours.length).i16(xMin).i16(yMin).i16(xMax).i16(yMax);
  let end = -1;
  for (const c of contours) { end += c.length; b.u16(end); }
  b.u16(0); // instructionLength
  const flags = [], xs = new Buf(np * 2), ys = new Buf(np * 2);
  let px = 0, py = 0;
  for (const c of contours) for (const p of c) {
    let f = p.on ? 1 : 0;
    const dx = p.x - px, dy = p.y - py;
    if (dx === 0) f |= 0x10;
    else if (dx > -256 && dx < 256) { f |= 0x02; if (dx > 0) f |= 0x10; xs.u8(Math.abs(dx)); }
    else xs.i16(dx);
    if (dy === 0) f |= 0x20;
    else if (dy > -256 && dy < 256) { f |= 0x04; if (dy > 0) f |= 0x20; ys.u8(Math.abs(dy)); }
    else ys.i16(dy);
    flags.push(f); px = p.x; py = p.y;
  }
  // 반복 플래그 압축
  for (let i = 0; i < flags.length;) {
    let r = 0;
    while (i + r + 1 < flags.length && flags[i + r + 1] === flags[i] && r < 255) r++;
    if (r > 0) { b.u8(flags[i] | 0x08).u8(r); } else b.u8(flags[i]);
    i += r + 1;
  }
  b.bytes(xs.done()).bytes(ys.done()).pad4();
  return { data: b.done(), xMin, yMin, xMax, yMax, np, nc: contours.length };
}

function cleanContours(contours) {
  const out = [];
  for (const c of contours) {
    const r = [];
    for (const p of c) {
      const q = { x: Math.round(p.x), y: Math.round(p.y), on: !!p.on };
      const l = r[r.length - 1];
      if (l && l.x === q.x && l.y === q.y) { l.on = l.on || q.on; continue; }
      r.push(q);
    }
    while (r.length > 1 && r[0].x === r[r.length - 1].x && r[0].y === r[r.length - 1].y) {
      r[0].on = r[0].on || r[r.length - 1].on; r.pop();
    }
    if (r.length >= 3) out.push(r);
  }
  return out;
}

const NOTDEF = [
  [{ x: 80, y: 0, on: true }, { x: 80, y: 700, on: true }, { x: 520, y: 700, on: true }, { x: 520, y: 0, on: true }],
  [{ x: 140, y: 60, on: true }, { x: 460, y: 60, on: true }, { x: 460, y: 640, on: true }, { x: 140, y: 640, on: true }],
];

/** 정렬된 유니코드 목록(글리프 ID = 인덱스 + 1) → cmap 테이블 (format 4, 연속 구간 병합) */
export function makeCmap(unicodes) {
  const segs = [];
  unicodes.forEach((u, i) => {
    const gid = i + 1, l = segs[segs.length - 1];
    if (l && l.end + 1 === u) l.end = u;
    else segs.push({ start: u, end: u, gid });
  });
  segs.push({ start: 0xffff, end: 0xffff, gid: 0, last: true });
  const sc = segs.length, es = Math.floor(Math.log2(sc)), sr = 2 * (1 << es);
  if (16 + sc * 8 > 65535) throw new Error('글자가 너무 흩어져 있어 cmap 테이블을 만들 수 없습니다.');
  const sub = new Buf(16 + sc * 8);
  sub.u16(4).u16(16 + sc * 8).u16(0).u16(sc * 2).u16(sr).u16(es).u16(sc * 2 - sr);
  for (const s of segs) sub.u16(s.end);
  sub.u16(0);
  for (const s of segs) sub.u16(s.start);
  for (const s of segs) sub.u16(s.last ? 1 : (s.gid - s.start) & 0xffff);
  for (const s of segs) sub.u16(0);
  const cmap = new Buf(sub.p + 20);
  cmap.u16(0).u16(2).u16(0).u16(3).u32(20).u16(3).u16(1).u32(20).bytes(sub.done());
  return cmap.done();
}

/** 테이블 목록 [[tag, bytes]] → sfnt 파일 (디렉터리·체크섬 계산) */
export function assembleSfnt(flavor, tables) {
  tables = [...tables].sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const nt = tables.length, e2 = Math.floor(Math.log2(nt)), s2 = 16 * (1 << e2);
  const out = new Buf(tables.reduce((n, t) => n + t[1].length + 4, 12 + nt * 16));
  out.u32(flavor).u16(nt).u16(s2).u16(e2).u16(nt * 16 - s2);
  let off = 12 + nt * 16, headOff = 0;
  for (const [tag, data] of tables) {
    if (tag === 'head') { headOff = off; new DataView(data.buffer, data.byteOffset).setUint32(8, 0); }
    out.tag(tag).u32(checksum(data)).u32(off).u32(data.length);
    off += (data.length + 3) & ~3;
  }
  for (const [, data] of tables) out.bytes(data).pad4();
  const bytes = out.done();
  new DataView(bytes.buffer).setUint32(headOff + 8, (0xb1b0afba - checksum(bytes)) >>> 0);
  return bytes;
}

/** sfnt 파일의 테이블 하나를 교체 */
export function replaceTable(sfnt, tag, data) {
  const dv = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength), nt = dv.getUint16(4), tables = [];
  for (let i = 0; i < nt; i++) {
    const o = 12 + i * 16, t = String.fromCharCode(sfnt[o], sfnt[o + 1], sfnt[o + 2], sfnt[o + 3]);
    tables.push([t, t === tag ? data : sfnt.slice(dv.getUint32(o + 8), dv.getUint32(o + 8) + dv.getUint32(o + 12))]);
  }
  return assembleSfnt(dv.getUint32(0), tables);
}

export function psName(s) {
  return (s || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 40) || 'MyHandwriting';
}

/**
 * opts: { glyphs:[{unicode, advanceWidth, contours}], familyName(영문), familyNameKo(선택), version, designer,
 *         unitsPerEm, ascender, descender, allowEmbedding }
 * 반환: Uint8Array (.ttf)
 */
export function buildTTF(opts) {
  const upm = opts.unitsPerEm || 1000;
  const family = (opts.familyName || 'My Handwriting').replace(/[^\x20-\x7e]/g, '').trim() || 'My Handwriting';
  const familyKo = (opts.familyNameKo || '').trim();
  const style = 'Regular';
  const ps = psName(family) + '-' + style;
  const src = [...opts.glyphs].filter(g => g.unicode > 0 && g.unicode <= 0xffff).sort((a, b) => a.unicode - b.unicode);
  const glyphs = [{ unicode: 0, advanceWidth: 600, contours: NOTDEF }, ...src];
  const n = glyphs.length;
  if (n > 65535) throw new Error('글리프가 너무 많습니다 (최대 65,535).');

  // glyf / loca / hmtx
  const glyf = new Buf(n * 200), loca = new Buf(n * 4 + 8), hmtx = new Buf(n * 4);
  let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity;
  let maxPoints = 0, maxContours = 0, advMax = 0, minLSB = Infinity, minRSB = Infinity, xExtent = -Infinity, advSum = 0, advCnt = 0;
  for (const g of glyphs) {
    loca.u32(glyf.p);
    const adv = Math.max(0, Math.round(g.advanceWidth));
    const cs = cleanContours(g.contours || []);
    let lsb = 0;
    if (cs.length) {
      const e = encodeGlyph(cs);
      glyf.bytes(e.data);
      lsb = e.xMin;
      xMin = Math.min(xMin, e.xMin); yMin = Math.min(yMin, e.yMin); xMax = Math.max(xMax, e.xMax); yMax = Math.max(yMax, e.yMax);
      maxPoints = Math.max(maxPoints, e.np); maxContours = Math.max(maxContours, e.nc);
      minLSB = Math.min(minLSB, e.xMin); minRSB = Math.min(minRSB, adv - e.xMax); xExtent = Math.max(xExtent, e.xMax);
    }
    hmtx.u16(adv).i16(lsb);
    advMax = Math.max(advMax, adv);
    if (adv > 0) { advSum += adv; advCnt++; }
  }
  loca.u32(glyf.p);
  if (!isFinite(xMin)) { xMin = yMin = xMax = yMax = 0; minLSB = minRSB = xExtent = 0; }

  const asc = opts.ascender ?? 880, desc = opts.descender ?? -120;
  const winAsc = Math.max(asc, yMax), winDesc = Math.max(-desc, -yMin);

  const cmap = makeCmap(src.map(g => g.unicode));

  // head
  const now = Math.floor(Date.now() / 1000) + 2082844800;
  const head = new Buf(54);
  head.u32(0x00010000).u32(0x00010000).u32(0).u32(0x5f0f3cf5).u16(0x000b).u16(upm)
    .u32(0).u32(now).u32(0).u32(now)
    .i16(xMin).i16(yMin).i16(xMax).i16(yMax).u16(0).u16(8).i16(2).i16(1).i16(0);

  const hhea = new Buf(36);
  hhea.u32(0x00010000).i16(winAsc).i16(-winDesc).i16(0).u16(advMax).i16(minLSB).i16(minRSB).i16(xExtent)
    .i16(1).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).i16(0).u16(n);

  const maxp = new Buf(32);
  maxp.u32(0x00010000).u16(n).u16(maxPoints).u16(maxContours).u16(0).u16(0).u16(2).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0).u16(0);

  // OS/2 (v4)
  const has = (lo, hi) => src.some(g => g.unicode >= lo && g.unicode <= hi);
  const hasKo = has(0xac00, 0xd7a3) || has(0x3131, 0x318e);
  let ur1 = 0, ur2 = 0;
  if (has(0x20, 0x7e)) ur1 |= 1;
  if (has(0xa0, 0xff)) ur1 |= 2;
  if (has(0x1100, 0x11ff)) ur1 |= (1 << 28);
  if (has(0x3130, 0x318f)) ur2 |= (1 << 20); // bit 52
  if (has(0xac00, 0xd7a3)) ur2 |= (1 << 24); // bit 56
  const cp1 = 1 | (hasKo ? (1 << 19) : 0); // Latin1 + Korean Wansung(949)
  const os2 = new Buf(96);
  os2.u16(4).i16(advCnt ? Math.round(advSum / advCnt) : 500).u16(400).u16(5).u16(opts.allowEmbedding === false ? 2 : 0)
    .i16(650).i16(600).i16(0).i16(75).i16(650).i16(600).i16(0).i16(350).i16(50).i16(300).i16(0);
  for (const x of [2, 0, 5, 3, 0, 0, 0, 0, 0, 0]) os2.u8(x);
  os2.u32(ur1).u32(ur2).u32(0).u32(0).tag('HWFM').u16(0x0040)
    .u16(src.length ? src[0].unicode : 0).u16(src.length ? src[src.length - 1].unicode : 0)
    .i16(asc).i16(desc).i16(Math.max(0, winAsc + winDesc - (asc - desc))).u16(winAsc).u16(winDesc)
    .u32(cp1).u32(0).i16(Math.round(upm * 0.34)).i16(Math.round(upm * 0.62)).u16(0).u16(32).u16(0);

  // name
  const ver = 'Version ' + (opts.version || '1.000');
  const recs = [];
  const add = (lang, id, s) => { if (s) recs.push({ lang, id, b: utf16be(s) }); };
  add(0x409, 1, family); add(0x409, 2, style); add(0x409, 3, `${ps};${ver};${now}`); add(0x409, 4, family);
  add(0x409, 5, ver); add(0x409, 6, ps); add(0x409, 9, opts.designer || '');
  if (familyKo) { add(0x412, 1, familyKo); add(0x412, 2, style); add(0x412, 4, familyKo); }
  recs.sort((a, b) => a.lang - b.lang || a.id - b.id);
  const name = new Buf(256);
  name.u16(0).u16(recs.length).u16(6 + recs.length * 12);
  let so = 0;
  for (const r of recs) { name.u16(3).u16(1).u16(r.lang).u16(r.id).u16(r.b.length).u16(so); so += r.b.length; }
  for (const r of recs) name.bytes(r.b);

  const post = new Buf(32);
  post.u32(0x00030000).u32(0).i16(-100).i16(50).u32(0).u32(0).u32(0).u32(0).u32(0);

  const gasp = new Buf(8);
  gasp.u16(1).u16(1).u16(0xffff).u16(0x000a);

  const tables = [
    ['OS/2', os2.done()], ['cmap', cmap], ['gasp', gasp.done()], ['glyf', glyf.done()], ['head', head.done()],
    ['hhea', hhea.done()], ['hmtx', hmtx.done()], ['loca', loca.done()], ['maxp', maxp.done()], ['name', name.done()], ['post', post.done()],
  ];
  return assembleSfnt(0x00010000, tables);
}
