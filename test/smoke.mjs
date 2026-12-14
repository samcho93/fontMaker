// 폰트 작성기 스모크 테스트: 합성 글리프로 TTF/OTF/WOFF/ZIP을 만들어 out/ 에 저장
// 실행: node test/smoke.mjs  →  (선택) python3 test/validate.py out
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { buildTTF } from '../public/js/ttf.js';
import { buildOTF } from '../public/js/otf.js';
import { sfntToWoff, makeZip } from '../public/js/pack.js';
import { traceAlpha, simplifyLoop, classify, signedArea } from '../public/js/trace.js';
import { createComposer, ks2350 } from '../public/js/hangul.js';

// UMD 번들을 CommonJS 방식으로 로드
const opentype = {};
new Function('exports', 'module', readFileSync(new URL('../public/vendor/opentype.min.js', import.meta.url), 'utf8'))(opentype, {});
const assert = (c, m) => { if (!c) { console.error('FAIL:', m); process.exit(1); } console.log('ok  ', m); };

// 1) 윤곽 추적: 구멍 뚫린 사각형(도넛) 비트맵
const W = 64, img = new Uint8ClampedArray(W * W * 4);
for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
  const ring = x >= 10 && x < 54 && y >= 10 && y < 54 && !(x >= 24 && x < 40 && y >= 24 && y < 40);
  img[(y * W + x) * 4 + 3] = ring ? 255 : 0;
}
const loops = traceAlpha(img, W, W);
assert(loops.length === 2, '도넛 → 윤곽 2개');
const cs = loops.map(l => classify(simplifyLoop(l, 0.4), 14));
assert(cs.every(c => c.length >= 4 && c.length <= 12), '단순화 후 점 수 적정 (' + cs.map(c => c.length) + ')');
assert(Math.sign(signedArea(cs[0])) !== Math.sign(signedArea(cs[1])), '바깥/구멍 윤곽 방향이 반대');

// 2) 한글 조합
const fake = ch => ({ t: 's', strokes: [[0.2, 0.2, 0.8, 0.8]], bbox: [0.2, 0.2, 0.8, 0.8] });
const basic = new Set('ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎㅏㅑㅓㅕㅗㅛㅜㅠㅡㅣ');
const comp = createComposer(ch => (basic.has(ch) ? fake(ch) : undefined));
let ok = 0;
for (let c = 0xac00; c <= 0xd7a3; c++) if (comp.syllable(c)) ok++;
assert(ok === 11172, '기본 자모 24자로 11,172자 모두 조합');
assert(comp.syllable('꽗'.codePointAt(0)).parts.length === 6, '꽗 = ㄱㄱ + ㅗ + ㅏ + ㄱㅅ (6부품)');
assert(ks2350().length === 2350, 'KS X 1001 한글 2,350자');

// 3) 폰트 파일
const sq = (x0, y0, x1, y1) => [{ x: x0, y: y0, on: true }, { x: x0, y: y1, on: true }, { x: x1, y: y1, on: true }, { x: x1, y: y0, on: true }];
const blob = [{ x: 100, y: 0, on: false }, { x: 100, y: 600, on: false }, { x: 500, y: 600, on: false }, { x: 500, y: 0, on: false }];
const glyphs = [
  { unicode: 32, advanceWidth: 320, contours: [] },
  { unicode: 65, advanceWidth: 600, contours: [sq(50, 0, 550, 700), sq(200, 200, 400, 500).reverse()] },
  { unicode: 66, advanceWidth: 600, contours: [blob] },
  { unicode: 0x3131, advanceWidth: 1000, contours: [sq(100, -50, 900, 800)] },
  { unicode: 0xac00, advanceWidth: 1000, contours: [sq(100, -50, 900, 800)] },
  { unicode: 0xac01, advanceWidth: 1000, contours: [sq(100, -100, 900, 850)] },
  { unicode: 0xd7a3, advanceWidth: 1000, contours: [sq(300, 300.4, 800.6, 700)] },
];
const meta = { glyphs, familyName: 'Smoke Test Hand', familyNameKo: '스모크 손글씨', designer: 'tester' };
const ttf = buildTTF(meta), otf = buildOTF(meta, opentype);
const woff = await sfntToWoff(ttf), woffO = await sfntToWoff(otf);
assert(ttf.length > 500 && new DataView(ttf.buffer).getUint32(0) === 0x00010000, 'TTF 헤더');
assert(String.fromCharCode(...otf.slice(0, 4)) === 'OTTO', 'OTF 헤더');
assert(String.fromCharCode(...woff.slice(0, 4)) === 'wOFF', 'WOFF 헤더');
const back = opentype.parse(ttf.buffer);
assert(back.charToGlyph('가').advanceWidth === 1000 && back.charToGlyph('A').path.commands.length > 8, 'opentype.js로 TTF 재파싱');
// 글자 수가 많아도 OTF cmap이 깨지지 않는지 (11,172자)
const many = Array.from({ length: 11172 }, (_, i) => ({ unicode: 0xac00 + i, advanceWidth: 1000, contours: [sq(100, 0, 900, 800)] }));
const bigO = buildOTF({ ...meta, glyphs: [...glyphs.slice(0, 3), ...many] }, opentype), bigT = buildTTF({ ...meta, glyphs: [...glyphs.slice(0, 3), ...many] });
assert(opentype.parse(bigO.buffer).charToGlyphIndex('힣') === 11175 && opentype.parse(bigT.buffer).charToGlyphIndex('힣') === 11175, '11,172자 TTF/OTF cmap');
const zip = makeZip([{ name: '폰트/a.ttf', data: ttf }, { name: 'README.txt', data: '안내' }]);
mkdirSync(new URL('../out/', import.meta.url), { recursive: true });
for (const [n, d] of [['big.otf', bigO], ['smoke.ttf', ttf], ['smoke.otf', otf], ['smoke.woff', woff], ['smoke-otf.woff', woffO], ['smoke.zip', zip]])
  writeFileSync(new URL('../out/' + n, import.meta.url), d);
console.log('모든 테스트 통과 → out/');
