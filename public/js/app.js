import { buildGlyphs, drawParts, single, strokeBBox, maskBBox, hydrate, MASK, LATIN } from './render.js';
import { isSquare } from './hangul.js';
import { buildTTF, psName } from './ttf.js';
import { buildOTF } from './otf.js';
import { sfntToWoff, makeZip } from './pack.js';
import { PROVIDERS, callLLM, listModels, cliHealth, extractJSON, recognizePrompt, reviewPrompt } from './llm.js';
import { GUIDES } from './guides.js';

const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const uniq = s => [...new Set([...s].filter(c => c.trim() && c.codePointAt(0) <= 0xffff))];

const SETS = [
  { id: 'jamo', name: '한글 기본 자모 24자', desc: '이 24자만 써도 한글 전체가 자동 조합됩니다. (추천)', chars: 'ㄱㄴㄷㄹㅁㅂㅅㅇㅈㅊㅋㅌㅍㅎㅏㅑㅓㅕㅗㅛㅜㅠㅡㅣ' },
  { id: 'jamo2', name: '쌍자음 · 복합모음 · 겹받침', desc: '직접 쓰면 조합 품질이 더 좋아집니다. 안 쓰면 기본 자모로 만듭니다.', chars: 'ㄲㄸㅃㅆㅉㅐㅒㅔㅖㅘㅙㅚㅝㅞㅟㅢㄳㄵㄶㄺㄻㄼㄽㄾㄿㅀㅄ' },
  { id: 'sentence', name: '한글 예시 문장', desc: '"다람쥐 헌 쳇바퀴에 타고파" 등 — 음절을 직접 써서 더 자연스럽게.', chars: '다람쥐헌쳇바퀴에타고파동해물과백두산이마르닳도록하느님보우사리나라만세' },
  { id: 'common', name: '자주 쓰는 한글 60자', desc: '사용 빈도가 높은 음절. 직접 쓴 글자가 조합보다 우선합니다.', chars: '이다는을의에가하고도로지서한기리사어자대시아니그나라인수있해부정전상일게면스으만원들장여성제주보소과동구것신와우선공조중' },
  { id: 'upper', name: '영문 대문자', desc: 'A – Z', chars: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ' },
  { id: 'lower', name: '영문 소문자', desc: 'a – z', chars: 'abcdefghijklmnopqrstuvwxyz' },
  { id: 'digit', name: '숫자', desc: '0 – 9', chars: '0123456789' },
  { id: 'punct', name: '문장부호 · 기호', desc: '마침표, 쉼표, 물음표, 괄호 등', chars: '.,!?\'"()-~:;@#%&*+=/' },
];

const state = {
  sets: ['jamo', 'digit'], custom: '', glyphs: {}, cur: 0,
  font: { name: 'My Handwriting', nameKo: '내 손글씨', designer: '', targets: ['windows', 'word', 'hwp'], formats: ['ttf'], hangul: 'ks2350', penW: 0.06 },
};
let chars = [];
const ai = { provider: 'anthropic', apiKey: '', model: '', baseUrl: '', remember: false };
const issues = new Map();

// ───────── 저장 (IndexedDB) ─────────
const db = new Promise((res, rej) => {
  const r = indexedDB.open('hwfont', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const plain = () => ({ ...state, glyphs: Object.fromEntries(Object.entries(state.glyphs).map(([k, s]) => [k, s.t === 's' ? { t: 's', strokes: s.strokes, bbox: s.bbox } : { t: 'b', data: s.data, bbox: s.bbox }])) });
let saveT;
function save() {
  clearTimeout(saveT);
  saveT = setTimeout(async () => {
    try { (await db).transaction('kv', 'readwrite').objectStore('kv').put(plain(), 'project'); } catch (e) { console.warn('저장 실패', e); }
  }, 300);
}
async function load() {
  try {
    const d = await db;
    const v = await new Promise(r => { const q = d.transaction('kv').objectStore('kv').get('project'); q.onsuccess = () => r(q.result); q.onerror = () => r(null); });
    if (v) await adopt(v);
  } catch (e) { console.warn(e); }
  try { Object.assign(ai, JSON.parse(localStorage.getItem('hwfont-ai') || sessionStorage.getItem('hwfont-ai') || '{}')); } catch { /* 무시 */ }
}
async function adopt(v) {
  state.sets = Array.isArray(v.sets) ? v.sets.filter(id => SETS.some(s => s.id === id)) : state.sets;
  state.custom = String(v.custom || '');
  state.glyphs = {};
  for (const [k, s] of Object.entries(v.glyphs || {})) {
    if (s?.t === 's' && Array.isArray(s.strokes)) state.glyphs[k] = { t: 's', strokes: s.strokes, bbox: strokeBBox(s.strokes) };
    else if (s?.t === 'b' && /^data:image\/png;base64,/.test(s.data || '')) state.glyphs[k] = await hydrate({ t: 'b', data: s.data, bbox: s.bbox });
  }
  Object.assign(state.font, v.font || {});
  state.cur = 0;
}

function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => (t.hidden = true), ms);
}
const note = (el, msg, cls = '') => { el.hidden = !msg; el.textContent = msg || ''; el.className = 'note ' + cls; };
const has = ch => !!state.glyphs[ch]?.bbox;

// ───────── 탭 ─────────
function go(tab) {
  $$('.tabs button').forEach(b => b.classList.toggle('on', b.dataset.tab === tab));
  $$('.panel').forEach(p => p.classList.toggle('on', p.id === 'tab-' + tab));
  if (tab === 'write') { rebuildGrid(); drawPad(); }
  if (tab === 'build') checkBuild();
}
$$('.tabs button').forEach(b => (b.onclick = () => go(b.dataset.tab)));
$$('[data-go]').forEach(b => (b.onclick = () => go(b.dataset.go)));
$$('.seg button').forEach(b => (b.onclick = () => {
  $$('.seg button').forEach(x => x.classList.toggle('on', x === b));
  $$('.sub').forEach(s => s.classList.toggle('on', s.id === 'sub-' + b.dataset.sub));
}));

// ───────── ① 글자 선택 ─────────
function computeChars() {
  const cur = chars[state.cur];
  const list = [];
  for (const s of SETS) if (state.sets.includes(s.id)) list.push(...s.chars);
  list.push(...state.custom, ...Object.keys(state.glyphs));
  chars = uniq(list.join(''));
  state.cur = Math.max(0, chars.indexOf(cur));
  $('#setSummary').textContent = `총 ${chars.length}자 선택 · ${chars.filter(has).length}자 작성 완료`;
  $('#badgeDone').textContent = chars.length ? `${chars.filter(has).length}/${chars.length}` : '';
}
function renderSets() {
  $('#setList').innerHTML = '';
  for (const s of SETS) {
    const l = document.createElement('label');
    l.className = 'set';
    l.innerHTML = `<input type="checkbox"><b></b><small></small><div class="sample"></div><span class="cnt"></span>`;
    l.querySelector('b').textContent = s.name; l.querySelector('small').textContent = s.desc;
    l.querySelector('.sample').textContent = s.chars; l.querySelector('.cnt').textContent = [...s.chars].length + '자';
    const cb = l.querySelector('input');
    cb.checked = state.sets.includes(s.id);
    cb.onchange = () => { state.sets = SETS.filter(x => x.id === s.id ? cb.checked : state.sets.includes(x.id)).map(x => x.id); computeChars(); save(); };
    $('#setList').append(l);
  }
  $('#customChars').value = state.custom;
}
$('#customChars').oninput = e => { state.custom = e.target.value; computeChars(); save(); };

// ───────── ② 직접 쓰기 ─────────
const pad = $('#pad'), pctx = pad.getContext('2d');
let live = null;

function drawThumb(cv, ch) {
  const c = cv.getContext('2d'), S = cv.width;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, S, S);
  const s = state.glyphs[ch];
  if (s?.bbox) { c.setTransform(S, 0, 0, S, 0, 0); drawParts(c, single(s), state.font.penW, '#1d2a44'); }
  else { c.fillStyle = '#c9c0aa'; c.font = `${S * 0.55}px sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText(ch, S / 2, S / 2 + 2); }
}
function rebuildGrid() {
  computeChars();
  const g = $('#grid'); g.innerHTML = '';
  chars.forEach((ch, i) => {
    const b = document.createElement('button');
    b.className = 'cell'; b.title = ch; b.setAttribute('aria-label', ch + ' 쓰기');
    b.innerHTML = '<canvas width="96" height="96"></canvas><i></i>';
    b.querySelector('i').textContent = ch;
    b.onclick = () => select(i);
    g.append(b);
    refreshCell(i);
  });
  select(Math.min(state.cur, Math.max(0, chars.length - 1)), false);
}
function refreshCell(i) {
  const b = $('#grid').children[i], ch = chars[i];
  if (!b) return;
  drawThumb(b.firstChild, ch);
  b.classList.toggle('done', has(ch));
  b.classList.toggle('issue', issues.has(ch));
  b.title = issues.get(ch) ? `${ch} — ${issues.get(ch)}` : ch;
  const n = chars.filter(has).length;
  $('#progress').textContent = `${n} / ${chars.length}자 완료`;
  $('#badgeDone').textContent = chars.length ? `${n}/${chars.length}` : '';
}
function select(i, scroll = true) {
  if (!chars.length) { $('#curChar').textContent = '–'; $('#curInfo').textContent = '① 글자 선택에서 글자를 골라 주세요.'; drawPad(); return; }
  state.cur = (i + chars.length) % chars.length;
  [...$('#grid').children].forEach((b, k) => b.classList.toggle('cur', k === state.cur));
  const ch = chars[state.cur];
  $('#curChar').textContent = ch;
  $('#curInfo').textContent = issues.get(ch) ? 'AI 검수: ' + issues.get(ch) : isSquare(ch) ? '칸 가운데에 크게 써 주세요' : '기준선(빨간 선)에 맞춰 써 주세요';
  if (scroll) $('#grid').children[state.cur]?.scrollIntoView({ block: 'nearest' });
  drawPad();
}
function drawPad() {
  const S = pad.width, c = pctx, ch = chars[state.cur];
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.fillStyle = '#fff'; c.fillRect(0, 0, S, S);
  if (!ch) return;
  const sq = isSquare(ch);
  c.lineWidth = 1; c.setLineDash([6, 6]); c.strokeStyle = '#d5cdb8';
  const hl = (y, col) => { c.strokeStyle = col; c.beginPath(); c.moveTo(0, y * S); c.lineTo(S, y * S); c.stroke(); };
  if (sq) {
    hl(0.5, '#d5cdb8'); c.beginPath(); c.moveTo(S / 2, 0); c.lineTo(S / 2, S); c.stroke();
    c.strokeRect(S * 0.08, S * 0.08, S * 0.84, S * 0.84);
  } else {
    hl(LATIN.cap, '#d5cdb8'); hl(LATIN.xh, '#d5cdb8'); c.setLineDash([]); hl(LATIN.base, '#e3a093');
  }
  c.setLineDash([]);
  if ($('#chkGhost').checked) {
    c.fillStyle = 'rgba(29,42,68,.09)'; c.textAlign = 'center';
    if (sq) { c.font = `${S * 0.74}px "Malgun Gothic","Apple SD Gothic Neo","Noto Sans KR",sans-serif`; c.textBaseline = 'middle'; c.fillText(ch, S / 2, S * 0.53); }
    else { c.font = `${S * 0.86}px Arial, Helvetica, sans-serif`; c.textBaseline = 'alphabetic'; c.fillText(ch, S / 2, S * LATIN.base); }
  }
  c.setTransform(S, 0, 0, S, 0, 0);
  const s = state.glyphs[ch];
  if (s?.bbox) drawParts(c, single(s), state.font.penW, '#1d2a44');
  if (live) drawParts(c, single({ t: 's', strokes: [live] }), state.font.penW, '#1d2a44');
}
const pos = e => { const r = pad.getBoundingClientRect(); return [Math.round((e.clientX - r.left) / r.width * 1000) / 1000, Math.round((e.clientY - r.top) / r.height * 1000) / 1000]; };
pad.onpointerdown = e => { if (!chars.length) return; e.preventDefault(); pad.setPointerCapture(e.pointerId); live = pos(e); drawPad(); };
pad.onpointermove = e => {
  if (!live) return;
  for (const ev of (e.getCoalescedEvents?.() || [e])) {
    const [x, y] = pos(ev), n = live.length;
    if (Math.hypot(x - live[n - 2], y - live[n - 1]) > 0.006) live.push(x, y);
  }
  drawPad();
};
pad.onpointerup = pad.onpointercancel = () => {
  if (!live) return;
  const ch = chars[state.cur];
  let s = state.glyphs[ch];
  if (!s || s.t !== 's') s = state.glyphs[ch] = { t: 's', strokes: [] }; // 사진 글리프 위에 쓰면 새로 쓰기
  s.strokes.push(live); s.bbox = strokeBBox(s.strokes);
  live = null; issues.delete(ch);
  refreshCell(state.cur); drawPad(); save();
};
function undo() {
  const ch = chars[state.cur], s = state.glyphs[ch];
  if (!s) return;
  if (s.t === 's' && s.strokes.length > 1) { s.strokes.pop(); s.bbox = strokeBBox(s.strokes); } else delete state.glyphs[ch];
  refreshCell(state.cur); drawPad(); save();
}
$('#btnUndo').onclick = undo;
$('#btnClear').onclick = () => { delete state.glyphs[chars[state.cur]]; refreshCell(state.cur); drawPad(); save(); };
$('#btnPrev').onclick = () => select(state.cur - 1);
$('#btnNext').onclick = () => select(state.cur + 1);
$('#btnNextEmpty').onclick = () => {
  for (let k = 1; k <= chars.length; k++) { const i = (state.cur + k) % chars.length; if (!has(chars[i])) return select(i); }
  toast('모든 글자를 다 썼습니다! ④ 폰트 만들기로 이동하세요.');
};
$('#chkGhost').onchange = drawPad;
$('#penW').oninput = e => {
  state.font.penW = e.target.value / 1000; $('#penWOut').textContent = e.target.value;
  drawPad(); clearTimeout(rebuildGrid.t); rebuildGrid.t = setTimeout(() => chars.forEach((_, i) => refreshCell(i)), 150); save();
};
document.addEventListener('keydown', e => {
  if (!$('#tab-write').classList.contains('on') || !$('#sub-draw').classList.contains('on') || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  if (e.key === 'ArrowRight') select(state.cur + 1); else if (e.key === 'ArrowLeft') select(state.cur - 1);
  else if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
});

// 번호가 붙은 격자 이미지(AI 전송용). draw(ctx, i, size): i번째 칸 그리기
function contactSheet(n, draw) {
  const C = 96, L = 20, cols = Math.min(10, n), rows = Math.ceil(n / cols);
  const cv = document.createElement('canvas'); cv.width = cols * C; cv.height = rows * (C + L);
  const c = cv.getContext('2d');
  c.fillStyle = '#fff'; c.fillRect(0, 0, cv.width, cv.height);
  for (let i = 0; i < n; i++) {
    const x = (i % cols) * C, y = Math.floor(i / cols) * (C + L);
    c.save(); c.translate(x + 6, y + 6); draw(c, i, C - 12); c.restore();
    c.strokeStyle = '#bbb'; c.lineWidth = 1; c.strokeRect(x + .5, y + .5, C - 1, C + L - 1);
    c.fillStyle = '#c00'; c.font = 'bold 14px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic'; c.fillText(String(i + 1), x + C / 2, y + C + L - 5);
  }
  return cv.toDataURL('image/jpeg', 0.9);
}
async function busy(btn, fn) {
  const t = btn.textContent; btn.disabled = true; btn.textContent = '처리 중…';
  try { return await fn(); } finally { btn.disabled = false; btn.textContent = t; }
}
$('#btnReview').onclick = () => busy($('#btnReview'), async () => {
  const done = chars.filter(has);
  if (!done.length) return toast('먼저 글자를 써 주세요.');
  issues.clear();
  try {
    for (let o = 0; o < done.length; o += 100) {
      const part = done.slice(o, o + 100);
      const img = contactSheet(part.length, (c, i, S) => { c.scale(S, S); drawParts(c, single(state.glyphs[part[i]]), state.font.penW); });
      const r = extractJSON(await callLLM(ai, { prompt: reviewPrompt(part), image: img }));
      for (const it of r.issues || []) { const ch = part[it.n - 1]; if (ch) issues.set(ch, String(it.reason || '확인 필요').slice(0, 80)); }
    }
    note($('#reviewMsg'), issues.size ? `AI가 ${issues.size}자를 다시 확인해 보라고 표시했습니다 (빨간 칸): ${[...issues.keys()].join(' ')}` : `AI 검수 완료 — ${done.length}자 모두 문제없어 보입니다.`, issues.size ? 'warn' : 'ok');
  } catch (e) { note($('#reviewMsg'), e.message, 'warn'); }
  chars.forEach((_, i) => refreshCell(i));
});

// ───────── ② 사진으로 가져오기 ─────────
const photo = { img: null, ink: null, boxes: [], W: 0, H: 0 };
const pcv = $('#photoCanvas');
async function loadPhoto(file) {
  if (!file) return;
  const bmp = await createImageBitmap(file).catch(() => null);
  if (!bmp) return toast('이미지를 열 수 없습니다.');
  const k = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
  photo.W = Math.round(bmp.width * k); photo.H = Math.round(bmp.height * k);
  const c = document.createElement('canvas'); c.width = photo.W; c.height = photo.H;
  c.getContext('2d').drawImage(bmp, 0, 0, photo.W, photo.H);
  photo.img = c;
  $('#photoEmpty').hidden = true; pcv.style.display = 'block';
  segment();
}
function segment() {
  if (!photo.img) return;
  const { W, H } = photo;
  const src = photo.img.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H).data;
  const gray = new Uint8Array(W * H), hist = new Uint32Array(256);
  for (let i = 0; i < W * H; i++) { const g = (src[i * 4] * 77 + src[i * 4 + 1] * 150 + src[i * 4 + 2] * 29) >> 8; gray[i] = g; hist[g]++; }
  // Otsu 임계값
  let sum = 0; for (let i = 0; i < 256; i++) sum += i * hist[i];
  let sb = 0, wb = 0, best = 0, thr = 128;
  for (let t = 0; t < 256; t++) {
    wb += hist[t]; if (!wb) continue; const wf = W * H - wb; if (!wf) break;
    sb += t * hist[t]; const mb = sb / wb, mf = (sum - sb) / wf, v = wb * wf * (mb - mf) ** 2;
    if (v > best) { best = v; thr = t; }
  }
  thr += Number($('#thr').value);
  const ink = new Uint8Array(W * H);
  const inkCv = document.createElement('canvas'); inkCv.width = W; inkCv.height = H;
  const id = new ImageData(W, H);
  for (let i = 0; i < W * H; i++) if (gray[i] < thr) { ink[i] = 1; id.data[i * 4 + 3] = 255; }
  inkCv.getContext('2d').putImageData(id, 0, 0);
  photo.ink = inkCv;

  const tight = (x0, y0, x1, y1) => { // 영역 안 잉크의 bbox
    let a = x1, b = y1, c = x0 - 1, d = y0 - 1;
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (ink[y * W + x]) { if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; }
    return c < a ? null : [a, b, c + 1, d + 1];
  };
  const runs = (flags, minGap) => { // 참인 구간 묶기 (minGap 미만의 틈은 합침)
    const out = []; let s = -1, last = -1;
    flags.forEach((f, i) => { if (!f) return; if (s < 0) s = i; else if (i - last - 1 >= minGap) { out.push([s, last + 1]); s = i; } last = i; });
    if (s >= 0) out.push([s, last + 1]);
    return out;
  };
  const boxes = [];
  if ($('#segMode').value === 'grid') {
    const R = Math.max(1, +$('#gRows').value || 1), C = Math.max(1, +$('#gCols').value || 1), cw = W / C, chh = H / R;
    for (let r = 0; r < R; r++) for (let c = 0; c < C; c++) {
      const b = tight(Math.round((c + .07) * cw), Math.round((r + .07) * chh), Math.round((c + .93) * cw), Math.round((r + .93) * chh));
      if (b) boxes.push({ b, band: chh * 0.8 });
    }
  } else {
    const g = Number($('#gap').value) / 100;
    const rowF = Array.from({ length: H }, (_, y) => { let n = 0; for (let x = 0; x < W; x++) n += ink[y * W + x]; return n >= 2; });
    const raw = runs(rowF, 1), maxH = Math.max(8, ...raw.map(r => r[1] - r[0]));
    for (const [y0, y1] of runs(rowF, Math.max(2, Math.round(maxH * g)))) {
      if (y1 - y0 < 5) continue;
      const colF = Array.from({ length: W }, (_, x) => { for (let y = y0; y < y1; y++) if (ink[y * W + x]) return true; return false; });
      for (const [x0, x1] of runs(colF, Math.max(2, Math.round((y1 - y0) * g)))) {
        const b = tight(x0, y0, x1, y1);
        if (b && (b[2] - b[0] >= 4 || b[3] - b[1] >= 4)) boxes.push({ b, band: y1 - y0 });
      }
    }
  }
  photo.boxes = boxes;
  pcv.width = W; pcv.height = H;
  const c = pcv.getContext('2d');
  c.drawImage(photo.img, 0, 0);
  c.lineWidth = Math.max(1.5, W / 600); c.font = `bold ${Math.max(12, W / 70)}px sans-serif`; c.textBaseline = 'bottom';
  boxes.forEach(({ b }, i) => { c.strokeStyle = '#c8432f'; c.strokeRect(b[0] - 2, b[1] - 2, b[2] - b[0] + 4, b[3] - b[1] + 4); c.fillStyle = '#c8432f'; c.fillText(i + 1, b[0] - 2, b[1] - 3); });
  photoCount();
}
function photoCount() {
  const n = uniqSeq($('#photoText').value).length;
  $('#photoCount').textContent = photo.img ? `(칸 ${photo.boxes.length}개 · 입력 ${n}자)` : '';
}
const uniqSeq = s => [...s].filter(c => c.trim());
const TOPS = new Set('\'"`^*'), LOWS = new Set('.,_'), MIDS = new Set('-~+=:;');
const DESC = new Set('gpqy'), XH = new Set('acemnorsuvwxz');
/** 사진의 한 칸 → 비트맵 글리프 소스 */
function cropToSource(box, ch) {
  const [x0, y0, x1, y1] = box.b, w = x1 - x0, h = y1 - y0;
  let dx, dy, dw, dh;
  if (isSquare(ch)) {
    const k = Math.min(0.76 / w, 0.76 / h); dw = w * k; dh = h * k; dx = (1 - dw) / 2; dy = (1 - dh) / 2;
  } else {
    let top = LATIN.cap, bot = LATIN.base, k;
    if (TOPS.has(ch) || LOWS.has(ch) || MIDS.has(ch)) {
      k = 0.62 / box.band; dh = h * k;
      if (TOPS.has(ch)) top = LATIN.cap; else if (LOWS.has(ch)) top = LATIN.base - dh + (ch === ',' ? dh * 0.4 : 0); else top = 0.45 - dh / 2;
    } else {
      if (DESC.has(ch)) { top = LATIN.xh; bot = 0.97; } else if (ch === 'j') bot = 0.97; else if (XH.has(ch)) top = LATIN.xh;
      k = (bot - top) / h; dh = bot - top;
    }
    if (w * k > 0.9) { k = 0.9 / w; dh = h * k; }
    dw = w * k; dx = Math.max(0.05, (1 - dw) / 2); dy = top;
  }
  const cv = document.createElement('canvas'); cv.width = cv.height = MASK;
  const c = cv.getContext('2d'); c.imageSmoothingQuality = 'high';
  c.drawImage(photo.ink, x0, y0, w, h, dx * MASK, dy * MASK, dw * MASK, dh * MASK);
  const bbox = maskBBox(cv);
  return bbox && { t: 'b', data: cv.toDataURL('image/png'), canvas: cv, bbox };
}
$('#filePhoto').onchange = e => loadPhoto(e.target.files[0]);
const drop = $('#drop');
drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
drop.ondragleave = () => drop.classList.remove('over');
drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); loadPhoto(e.dataTransfer.files[0]); };
$('#segMode').onchange = () => { const g = $('#segMode').value === 'grid'; $('#gridOpts').hidden = !g; $('#gapRow').hidden = g; segment(); };
for (const id of ['#thr', '#gap', '#gRows', '#gCols']) $(id).oninput = segment;
$('#photoText').oninput = photoCount;
$('#btnRecognize').onclick = () => busy($('#btnRecognize'), async () => {
  const n = photo.boxes.length;
  if (!n) return toast('먼저 이미지를 올려 주세요.');
  try {
    let out = [];
    for (let o = 0; o < n; o += 100) {
      const part = photo.boxes.slice(o, o + 100);
      const img = contactSheet(part.length, (c, i, S) => {
        const [x0, y0, x1, y1] = part[i].b, w = x1 - x0, h = y1 - y0, k = Math.min(S / w, S / h, 4);
        c.drawImage(photo.img, x0, y0, w, h, (S - w * k) / 2, (S - h * k) / 2, w * k, h * k);
      });
      const r = extractJSON(await callLLM(ai, { prompt: recognizePrompt(part.length), image: img }));
      const got = (r.chars || []).map(x => [...String(x)][0] || '?');
      while (got.length < part.length) got.push('?');
      out.push(...got.slice(0, part.length));
    }
    $('#photoText').value = out.join(''); photoCount();
    note($('#photoMsg'), `AI가 ${n}칸을 읽었습니다. 틀린 글자는 고친 뒤 "글자 적용"을 누르세요. ("?"는 건너뜁니다)`, 'ok');
  } catch (e) { note($('#photoMsg'), e.message, 'warn'); }
});
$('#btnApplyPhoto').onclick = () => {
  const text = uniqSeq($('#photoText').value);
  if (!photo.boxes.length) return toast('먼저 이미지를 올려 주세요.');
  if (!text.length) return toast('칸 순서대로 글자를 입력하거나 AI 인식을 사용하세요.');
  let n = 0;
  photo.boxes.forEach((box, i) => {
    const ch = text[i];
    if (!ch || ch === '?' || ch.codePointAt(0) > 0xffff) return;
    const s = cropToSource(box, ch);
    if (s) { state.glyphs[ch] = s; n++; }
  });
  save(); computeChars();
  const diff = text.length !== photo.boxes.length ? `\n⚠ 칸(${photo.boxes.length})과 입력 글자(${text.length}) 수가 다릅니다. 순서가 밀리지 않았는지 확인하세요.` : '';
  note($('#photoMsg'), `${n}자를 가져왔습니다. "직접 쓰기"에서 확인하고 고쳐 쓸 수 있습니다.${diff}`, diff ? 'warn' : 'ok');
  rebuildGrid();
};

// ───────── ③ AI 설정 ─────────
function renderAI() {
  const sel = $('#aiProvider');
  if (!sel.options.length) for (const [id, p] of Object.entries(PROVIDERS)) sel.add(new Option(p.name, id));
  const P = PROVIDERS[ai.provider] || PROVIDERS.anthropic;
  sel.value = ai.provider;
  $('#rowKey').hidden = !P.key; $('#aiKey').value = ai.apiKey; $('#aiKey').placeholder = P.hint || '';
  $('#rowBase').hidden = !('baseUrl' in P); $('#aiBase').value = ai.baseUrl; $('#aiBase').placeholder = P.baseUrl || '비우면 현재 주소 (npm start로 실행한 경우)';
  $('#aiModel').value = ai.model; $('#aiModel').placeholder = P.model || P.modelHint || '';
  $('#aiModels').innerHTML = ''; for (const m of P.models || []) $('#aiModels').append(new Option(m));
  $('#btnModels').hidden = ai.provider === 'claude-cli';
  $('#aiRemember').checked = ai.remember;
  $('#aiHelp').textContent = ai.provider === 'claude-cli'
    ? 'Claude CLI 모드는 API 키 없이, 이 PC에 로그인된 Claude Code(claude 명령)를 사용합니다.\n1) 저장소를 내려받아  npm start  실행  2) http://localhost:8787 로 접속  3) "연결 테스트"\n(배포된 웹 페이지에서는 보안상 동작하지 않을 수 있습니다. 로컬 실행을 권장합니다.)'
    : ai.provider === 'compat' ? 'OpenAI 호환 API(예: OpenRouter, Ollama·LM Studio 등 로컬 서버)를 사용합니다. 이미지를 볼 수 있는(비전) 모델을 고르세요.'
      : '이미지를 볼 수 있는(비전) 모델이 필요합니다. 모델 칸을 비우면 기본값을 사용합니다.';
}
function saveAI() {
  localStorage.removeItem('hwfont-ai'); sessionStorage.removeItem('hwfont-ai');
  (ai.remember ? localStorage : sessionStorage).setItem('hwfont-ai', JSON.stringify(ai));
}
$('#aiProvider').onchange = e => { ai.provider = e.target.value; ai.model = ''; ai.baseUrl = ''; ai.apiKey = ''; $('#aiStatus').textContent = ''; renderAI(); saveAI(); };
$('#aiKey').oninput = e => { ai.apiKey = e.target.value.trim(); saveAI(); };
$('#aiBase').oninput = e => { ai.baseUrl = e.target.value.trim(); saveAI(); };
$('#aiModel').oninput = e => { ai.model = e.target.value.trim(); saveAI(); };
$('#aiRemember').onchange = e => { ai.remember = e.target.checked; saveAI(); };
$('#btnModels').onclick = () => busy($('#btnModels'), async () => {
  try {
    const list = await listModels(ai);
    $('#aiModels').innerHTML = ''; list.forEach(m => $('#aiModels').append(new Option(m)));
    $('#aiStatus').textContent = `모델 ${list.length}개를 불러왔습니다. 모델 칸을 눌러 고르세요.`;
  } catch (e) { $('#aiStatus').textContent = e.message; }
});
$('#btnAiTest').onclick = () => busy($('#btnAiTest'), async () => {
  const st = $('#aiStatus'); st.textContent = '확인 중…';
  try {
    if (ai.provider === 'claude-cli') {
      const h = await cliHealth(ai.baseUrl);
      if (!h.claudeCli) throw new Error('로컬 서버는 실행 중이지만 claude 명령을 찾지 못했습니다.');
    }
    const r = await callLLM(ai, { prompt: '연결 테스트입니다. "OK" 한 단어만 답하세요.' });
    st.textContent = '✅ 연결 성공: ' + r.trim().slice(0, 40);
  } catch (e) { st.textContent = '❌ ' + e.message; }
});

// ───────── ④ 폰트 만들기 ─────────
let built = null, prevFace = null;
function renderBuild() {
  const f = state.font;
  $('#fName').value = f.name; $('#fNameKo').value = f.nameKo; $('#fDesigner').value = f.designer;
  $$('[name=target]').forEach(c => (c.checked = f.targets.includes(c.value)));
  $$('[name=format]').forEach(c => (c.checked = f.formats.includes(c.value)));
  $$('[name=hangul]').forEach(c => (c.checked = f.hangul === c.value));
  $('#penW').value = Math.round(f.penW * 1000); $('#penWOut').textContent = $('#penW').value;
}
function readBuild() {
  const f = state.font;
  f.name = $('#fName').value.trim() || 'My Handwriting'; f.nameKo = $('#fNameKo').value.trim(); f.designer = $('#fDesigner').value.trim();
  f.targets = $$('[name=target]:checked').map(c => c.value); f.formats = $$('[name=format]:checked').map(c => c.value);
  f.hangul = $('[name=hangul]:checked')?.value || 'ks2350';
  save(); checkBuild();
}
function checkBuild() {
  const f = state.font, w = [];
  const n = Object.keys(state.glyphs).filter(has).length;
  if (!n) w.push('아직 쓴 글자가 없습니다. ② 손글씨 입력에서 글자를 써 주세요.');
  if (!f.formats.length) w.push('파일 형식을 하나 이상 선택하세요.');
  if (!f.targets.length) w.push('사용할 곳을 하나 이상 선택하세요.');
  if (/[^\x20-\x7e]/.test($('#fName').value)) w.push('영문 이름에는 영문·숫자만 쓸 수 있습니다. 한글 이름은 아래 칸에 넣으세요.');
  if (f.targets.some(t => t !== 'web') && f.formats.length && !f.formats.includes('ttf')) w.push('Windows·Word·한글에는 TTF가 가장 안정적입니다. TTF도 함께 선택하는 것을 권장합니다.');
  if (f.targets.includes('web') && f.formats.length && !f.formats.includes('woff')) w.push('웹용으로는 WOFF도 함께 선택하는 것을 권장합니다.');
  const basic = [...SETS[0].chars].filter(has).length;
  if (f.hangul !== 'written' && basic < 24 && n) w.push(`한글 자동 조합에는 기본 자모 24자가 필요합니다 (현재 ${basic}/24). 부족한 자모가 들어가는 글자는 폰트에서 빠집니다.`);
  if (f.targets.includes('hwp') && n && !Object.keys(state.glyphs).some(isSquare)) w.push('한글(HWP)용을 선택했지만 한글 글자가 없습니다.');
  note($('#buildWarn'), w.join('\n'), 'warn');
  return n && f.formats.length && f.targets.length;
}
$('#tab-build').addEventListener('input', e => { if (e.target.closest('.form')) readBuild(); });
const fmtSize = n => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB';
function download(name, data, type = 'application/octet-stream') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type })); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
$('#btnBuild').onclick = () => busy($('#btnBuild'), async () => {
  readBuild();
  if (!checkBuild()) return toast('위의 안내를 확인해 주세요.');
  const f = state.font, prog = $('#buildProg'), msg = $('#buildMsg');
  prog.hidden = false; prog.value = 0; msg.textContent = '글자 윤곽을 만드는 중…';
  try {
    const t0 = performance.now();
    const { glyphs, stats } = await buildGlyphs(state, { penW: f.penW, hangul: f.hangul }, p => (prog.value = p * 0.85));
    const meta = { glyphs, familyName: f.name, familyNameKo: f.nameKo, designer: f.designer, allowEmbedding: true };
    const base = psName(f.name), files = [];
    const tick = async (p, m) => { prog.value = p; msg.textContent = m; await new Promise(r => setTimeout(r, 20)); };
    await tick(0.86, 'TTF 작성 중…');
    const ttf = buildTTF(meta);
    if (f.formats.includes('ttf')) files.push({ name: base + '.ttf', data: ttf });
    if (f.formats.includes('otf')) { await tick(0.9, 'OTF 작성 중…'); files.push({ name: base + '.otf', data: buildOTF(meta) }); }
    if (f.formats.includes('woff')) { await tick(0.96, 'WOFF 압축 중…'); files.push({ name: base + '.woff', data: await sfntToWoff(ttf) }); }
    const fontFiles = files.map(x => x.name);
    for (const t of f.targets) files.push({ name: GUIDES[t].file, data: GUIDES[t].text({ name: f.name, nameKo: f.nameKo, base, files: fontFiles }), guide: true });
    built = { files, base };
    // 미리보기
    if (prevFace) document.fonts.delete(prevFace);
    prevFace = new FontFace('hwprev' + Date.now(), ttf.buffer.slice(0));
    await prevFace.load(); document.fonts.add(prevFace);
    const pv = $('#preview');
    pv.style.fontFamily = `"${prevFace.family}", sans-serif`;
    if (!pv.value) pv.value = sampleText(glyphs);
    $('#files').innerHTML = '';
    for (const x of files) {
      const d = document.createElement('div'); d.className = 'file';
      const s = document.createElement('span'); s.textContent = `${x.guide ? '📄' : '🔤'} ${x.name} · ${fmtSize(x.data.length)}`;
      const b = document.createElement('button'); b.textContent = '받기'; b.onclick = () => download(x.name.split('/').pop(), x.data);
      d.append(s, b); $('#files').append(d);
    }
    $('#stats').textContent = `글리프 ${stats.total.toLocaleString()}개 (직접 쓴 글자 ${stats.written} + 자동 조합 ${stats.composed.toLocaleString()}) · ${((performance.now() - t0) / 1000).toFixed(1)}초`;
    $('#result').hidden = false; prog.value = 1; msg.textContent = '완성! 오른쪽에서 미리 보고 내려받으세요.';
    $('#result').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (e) { console.error(e); msg.textContent = '❌ ' + e.message; }
  prog.hidden = true;
});
function sampleText(glyphs) {
  const set = new Set(glyphs.map(g => g.unicode)), ok = s => [...s].every(c => set.has(c.codePointAt(0)));
  const lines = ['다람쥐 헌 쳇바퀴에 타고파', '내 손글씨로 만든 폰트입니다.', 'The quick brown fox jumps', '0123456789'].filter(ok);
  if (lines.length) return lines.join('\n');
  return glyphs.filter(g => g.contours.length).slice(0, 40).map(g => String.fromCharCode(g.unicode)).join('');
}
$('#prevSize').oninput = e => ($('#preview').style.fontSize = e.target.value + 'px');
$('#btnZip').onclick = () => {
  if (!built) return;
  download(built.base + '.zip', makeZip(built.files.map(x => ({ name: `${built.base}/${x.name}`, data: x.data }))), 'application/zip');
};

// ───────── 프로젝트 내보내기/불러오기 ─────────
$('#btnExport').onclick = () => download('handwriting-project.json', JSON.stringify(plain()), 'application/json');
$('#fileImport').onchange = async e => {
  try { await adopt(JSON.parse(await e.target.files[0].text())); save(); init2(); toast('작업을 불러왔습니다.'); }
  catch (err) { toast('불러오기 실패: ' + err.message); }
  e.target.value = '';
};
$('#btnReset').onclick = () => {
  if (!confirm('쓴 글자를 모두 지우고 처음부터 시작할까요? (되돌릴 수 없습니다)')) return;
  state.glyphs = {}; state.custom = ''; state.sets = ['jamo', 'digit']; state.cur = 0; issues.clear(); save(); init2();
};

function init2() { renderSets(); computeChars(); renderBuild(); renderAI(); rebuildGrid(); checkBuild(); }
await load();
init2();
if (location.protocol.startsWith('http') && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) cliHealth().then(h => { if (h.claudeCli && !ai.apiKey) { /* 로컬 실행 시 CLI 사용 가능 안내 */ $('#aiStatus').textContent = `이 PC에서 Claude CLI(${h.version})를 사용할 수 있습니다. 제공자에서 "Claude CLI"를 선택하세요.`; } }).catch(() => {});
window.__app = { state, chars: () => chars, ai }; // 디버깅·테스트용
