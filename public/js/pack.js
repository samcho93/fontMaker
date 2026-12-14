// WOFF 1.0 래퍼, ZIP(무압축) 작성기

async function zlib(bytes) {
  const cs = new CompressionStream('deflate'); // zlib 형식 (RFC 1950)
  const stream = new Blob([bytes]).stream().pipeThrough(cs);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** sfnt(TTF/OTF) 바이트 → WOFF */
export async function sfntToWoff(sfnt) {
  const dv = new DataView(sfnt.buffer, sfnt.byteOffset, sfnt.byteLength);
  const flavor = dv.getUint32(0), nt = dv.getUint16(4);
  const ents = [];
  for (let i = 0; i < nt; i++) {
    const o = 12 + i * 16;
    const e = { tag: dv.getUint32(o), sum: dv.getUint32(o + 4), off: dv.getUint32(o + 8), len: dv.getUint32(o + 12) };
    const raw = sfnt.subarray(e.off, e.off + e.len);
    const z = await zlib(raw);
    e.data = z.length < raw.length ? z : raw;
    ents.push(e);
  }
  let off = 44 + nt * 20, sfntSize = 12 + nt * 16;
  for (const e of ents) { e.woff = off; off += (e.data.length + 3) & ~3; sfntSize += (e.len + 3) & ~3; }
  const out = new Uint8Array(off), o = new DataView(out.buffer);
  o.setUint32(0, 0x774f4646); o.setUint32(4, flavor); o.setUint32(8, off); o.setUint16(12, nt);
  o.setUint32(16, sfntSize); o.setUint16(20, 1); o.setUint16(22, 0);
  ents.forEach((e, i) => {
    const p = 44 + i * 20;
    o.setUint32(p, e.tag); o.setUint32(p + 4, e.woff); o.setUint32(p + 8, e.data.length); o.setUint32(p + 12, e.len); o.setUint32(p + 16, e.sum);
    out.set(e.data, e.woff);
  });
  return out;
}

let CRC;
function crc32(b) {
  if (!CRC) {
    CRC = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** files: [{name, data: Uint8Array|string}] → ZIP Uint8Array (store) */
export function makeZip(files) {
  const enc = new TextEncoder();
  const items = files.map(f => {
    const data = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
    return { name: enc.encode(f.name), data, crc: crc32(data) };
  });
  const d = new Date();
  const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
  const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
  let size = 22;
  for (const it of items) size += 30 + it.name.length + it.data.length + 46 + it.name.length;
  const out = new Uint8Array(size), v = new DataView(out.buffer);
  let p = 0;
  for (const it of items) {
    it.off = p;
    v.setUint32(p, 0x04034b50, true); v.setUint16(p + 4, 20, true); v.setUint16(p + 6, 0x0800, true); v.setUint16(p + 8, 0, true);
    v.setUint16(p + 10, time, true); v.setUint16(p + 12, date, true); v.setUint32(p + 14, it.crc, true);
    v.setUint32(p + 18, it.data.length, true); v.setUint32(p + 22, it.data.length, true);
    v.setUint16(p + 26, it.name.length, true); v.setUint16(p + 28, 0, true);
    out.set(it.name, p + 30); out.set(it.data, p + 30 + it.name.length);
    p += 30 + it.name.length + it.data.length;
  }
  const cd = p;
  for (const it of items) {
    v.setUint32(p, 0x02014b50, true); v.setUint16(p + 4, 20, true); v.setUint16(p + 6, 20, true); v.setUint16(p + 8, 0x0800, true);
    v.setUint16(p + 10, 0, true); v.setUint16(p + 12, time, true); v.setUint16(p + 14, date, true); v.setUint32(p + 16, it.crc, true);
    v.setUint32(p + 20, it.data.length, true); v.setUint32(p + 24, it.data.length, true); v.setUint16(p + 28, it.name.length, true);
    v.setUint32(p + 42, it.off, true);
    out.set(it.name, p + 46);
    p += 46 + it.name.length;
  }
  v.setUint32(p, 0x06054b50, true); v.setUint16(p + 8, items.length, true); v.setUint16(p + 10, items.length, true);
  v.setUint32(p + 12, p - cd, true); v.setUint32(p + 16, cd, true);
  return out;
}
