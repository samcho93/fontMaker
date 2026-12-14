// 브라우저 종단 테스트 (Playwright 필요): 프로젝트 불러오기 → 직접 쓰기 → 사진 가져오기 → 폰트 생성 → 파일 저장
// 실행: node test/e2e.mjs   (결과: out/e2e/)
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright'); // 전역 설치도 지원 (NODE_PATH)
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const out = path.join(root, 'out', 'e2e');
rmSync(out, { recursive: true, force: true }); mkdirSync(out, { recursive: true });
const PORT = 8899;
const srv = spawn('node', ['server.js'], { cwd: root, env: { ...process.env, PORT }, stdio: 'inherit' });
await new Promise(r => setTimeout(r, 700));

const circle = (cx, cy, r) => { const a = []; for (let i = 0; i <= 16; i++) a.push(+(cx + r * Math.cos(i * Math.PI / 8)).toFixed(3), +(cy + r * Math.sin(i * Math.PI / 8)).toFixed(3)); return a; };
const J = {
  'ㄱ': [[.25, .25, .75, .25, .72, .8]], 'ㄴ': [[.28, .2, .28, .75, .78, .75]], 'ㄷ': [[.75, .25, .28, .25, .28, .75, .78, .75]],
  'ㄹ': [[.25, .2, .75, .2, .75, .5, .25, .5, .25, .8, .78, .8]], 'ㅁ': [[.25, .25, .25, .78, .75, .78, .75, .25, .25, .25]],
  'ㅂ': [[.25, .2, .25, .8, .75, .8, .75, .2], [.25, .5, .75, .5]], 'ㅅ': [[.5, .2, .22, .8], [.5, .35, .8, .8]], 'ㅇ': [circle(.5, .5, .28)],
  'ㅈ': [[.25, .25, .75, .25, .25, .8], [.52, .5, .8, .8]], 'ㅊ': [[.5, .1, .5, .22], [.25, .3, .75, .3, .25, .82], [.52, .55, .8, .82]],
  'ㅋ': [[.25, .25, .75, .25, .72, .8], [.25, .5, .73, .5]], 'ㅌ': [[.75, .25, .28, .25, .28, .75, .78, .75], [.28, .5, .72, .5]],
  'ㅍ': [[.2, .22, .8, .22], [.38, .22, .38, .78], [.62, .22, .62, .78], [.2, .78, .8, .78]], 'ㅎ': [[.5, .1, .5, .2], [.22, .3, .78, .3], circle(.5, .6, .2)],
  'ㅏ': [[.45, .1, .45, .9], [.45, .5, .75, .5]], 'ㅑ': [[.45, .1, .45, .9], [.45, .38, .75, .38], [.45, .62, .75, .62]],
  'ㅓ': [[.6, .1, .6, .9], [.3, .5, .6, .5]], 'ㅕ': [[.6, .1, .6, .9], [.3, .38, .6, .38], [.3, .62, .6, .62]],
  'ㅗ': [[.5, .3, .5, .65], [.15, .65, .85, .65]], 'ㅛ': [[.38, .3, .38, .65], [.62, .3, .62, .65], [.15, .65, .85, .65]],
  'ㅜ': [[.15, .4, .85, .4], [.5, .4, .5, .8]], 'ㅠ': [[.15, .4, .85, .4], [.38, .4, .38, .8], [.62, .4, .62, .8]],
  'ㅡ': [[.12, .5, .88, .5]], 'ㅣ': [[.5, .1, .5, .9]],
  'A': [[.2, .72, .5, .1, .8, .72], [.32, .5, .68, .5]], 'g': [circle(.45, .55, .17), [.62, .38, .62, .9, .45, .97, .3, .9]],
};
const project = { sets: ['jamo', 'upper'], custom: 'g', glyphs: Object.fromEntries(Object.entries(J).map(([k, s]) => [k, { t: 's', strokes: s }])), font: { name: 'E2E Hand', nameKo: '테스트 손글씨', targets: ['windows', 'word', 'hwp', 'web'], formats: ['ttf', 'otf', 'woff'], hangul: process.env.HANGUL || 'ks2350', penW: 0.06 } };
writeFileSync(path.join(out, 'project.json'), JSON.stringify(project));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
const errors = [];
page.on('pageerror', e => errors.push(String(e)));
page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
const fail = async m => { console.error('FAIL:', m, errors); await page.screenshot({ path: path.join(out, 'fail.png') }); await browser.close(); srv.kill(); process.exit(1); };
try {
  await page.goto(`http://127.0.0.1:${PORT}/`);
  await page.waitForFunction(() => window.__app);
  await page.screenshot({ path: path.join(out, '1-sets.png') });
  await page.setInputFiles('#fileImport', path.join(out, 'project.json'));
  await page.waitForFunction(() => Object.keys(window.__app.state.glyphs).length >= 26);

  // 직접 쓰기: 'B'를 마우스로 쓴다
  await page.click('[data-tab=write]');
  await page.click('.cell[title="B"]');
  const box = await page.locator('#pad').boundingBox();
  const P = (x, y) => [box.x + x * box.width, box.y + y * box.height];
  for (const st of [[.3, .1, .3, .72], [.3, .1, .6, .15, .62, .36, .3, .4], [.3, .4, .68, .46, .68, .68, .3, .72]]) {
    await page.mouse.move(...P(st[0], st[1])); await page.mouse.down();
    for (let i = 2; i < st.length; i += 2) await page.mouse.move(...P(st[i], st[i + 1]), { steps: 6 });
    await page.mouse.up();
  }
  if (!(await page.evaluate(() => window.__app.state.glyphs.B?.strokes.length === 3))) await fail('B 획 3개가 저장되지 않음');
  await page.screenshot({ path: path.join(out, '2-write.png') });

  // 사진 가져오기: 글자를 그린 이미지를 만들어 올린다
  const png = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 900; c.height = 260;
    const x = c.getContext('2d'); x.fillStyle = '#f4f1ea'; x.fillRect(0, 0, 900, 260);
    x.fillStyle = '#223'; x.font = 'bold 120px serif'; x.textBaseline = 'middle';
    [...'CDE7?'].forEach((ch, i) => x.fillText(ch, 60 + i * 170, 130));
    return c.toDataURL('image/png').split(',')[1];
  });
  writeFileSync(path.join(out, 'photo.png'), Buffer.from(png, 'base64'));
  await page.click('[data-sub=photo]');
  await page.setInputFiles('#filePhoto', path.join(out, 'photo.png'));
  await page.waitForFunction(() => document.querySelector('#photoCount').textContent.includes('칸'));
  const cnt = await page.textContent('#photoCount');
  if (!cnt.includes('칸 5개')) await fail('사진 분할 결과: ' + cnt);
  await page.fill('#photoText', 'CDE7?');
  await page.screenshot({ path: path.join(out, '3-photo.png') });
  await page.click('#btnApplyPhoto');
  if (!(await page.evaluate(() => ['C', 'D', 'E', '7'].every(c => window.__app.state.glyphs[c]?.t === 'b')))) await fail('사진 글리프가 적용되지 않음');

  // AI 설정 화면
  await page.click('[data-tab=ai]');
  await page.screenshot({ path: path.join(out, '4-ai.png') });

  // 폰트 생성
  await page.click('[data-tab=build]');
  await page.click('#btnBuild');
  await page.waitForSelector('#result:not([hidden])', { timeout: 180000 });
  console.log(await page.textContent('#stats'));
  await page.fill('#preview', '다람쥐 헌 쳇바퀴에 타고파\n꽃밭 닭 값 없다 괜찮아 뷁\nABCDE g 7');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, '5-build.png'), fullPage: true });
  for (const b of await page.locator('#files .file button').all()) {
    const [d] = await Promise.all([page.waitForEvent('download'), b.click()]);
    await d.saveAs(path.join(out, d.suggestedFilename()));
  }
  const [z] = await Promise.all([page.waitForEvent('download'), page.click('#btnZip')]);
  await z.saveAs(path.join(out, z.suggestedFilename()));
  if (errors.length) await fail('콘솔 오류');
  console.log('E2E 통과 → out/e2e/');
} catch (e) { await fail(e.message); }
await browser.close(); srv.kill();
