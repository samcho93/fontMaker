#!/usr/bin/env node
// 로컬 실행용 서버 (의존성 없음): 정적 파일 + Claude CLI 브리지
//   npm start  →  http://localhost:8787
// Claude CLI 모드: 이 PC에 로그인된 `claude` 명령을 호출하므로 API 키가 필요 없다.
import http from 'node:http';
import { spawn } from 'node:child_process';
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), 'public');
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || '127.0.0.1'; // 기본은 이 PC에서만 접속 가능
const CLAUDE = process.env.CLAUDE_BIN || 'claude';
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], ...opts });
    let out = '', err = '';
    const timer = setTimeout(() => { p.kill('SIGKILL'); reject(new Error('Claude CLI 응답 시간 초과')); }, opts.timeout || 240000);
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (err += d));
    p.on('error', e => { clearTimeout(timer); reject(e.code === 'ENOENT' ? new Error('claude 명령을 찾을 수 없습니다. Claude Code CLI를 설치하고 로그인하세요.') : e); });
    p.on('close', code => { clearTimeout(timer); code === 0 ? resolve(out) : reject(new Error((err || out).trim().slice(0, 500) || `claude 종료 코드 ${code}`)); });
  });
}

async function claudeCli({ prompt, image, model }) {
  if (typeof prompt !== 'string' || !prompt || prompt.length > 20000) throw new Error('prompt가 올바르지 않습니다.');
  const dir = await mkdtemp(path.join(tmpdir(), 'hwfont-'));
  try {
    let full = prompt;
    const args = ['-p'];
    if (image) {
      const m = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/.exec(image);
      if (!m) throw new Error('image는 PNG/JPEG/WebP data URL이어야 합니다.');
      const file = path.join(dir, 'input.' + (m[1] === 'jpeg' ? 'jpg' : m[1]));
      await writeFile(file, Buffer.from(m[2], 'base64'));
      full = `먼저 Read 도구로 이미지 파일 ${file} 을 읽은 뒤 아래 요청에 답하세요.\n\n${prompt}`;
      args.push('--allowedTools', 'Read'); // 읽기 도구만 허용
    }
    if (model && /^[\w.:-]{1,80}$/.test(model)) args.push('--model', model);
    args.push('--output-format', 'json', full);
    const out = await run(CLAUDE, args, { cwd: dir });
    let j; try { j = JSON.parse(out); } catch { return { text: out.trim() }; }
    if (j.is_error) throw new Error(String(j.result || 'Claude CLI 오류').slice(0, 500));
    return { text: j.result ?? '' };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

function sameOrigin(req) {
  // 다른 웹사이트가 이 로컬 서버를 몰래 호출하지 못하게 한다
  const o = req.headers.origin;
  if (!o) return true;
  try { return new URL(o).host === req.headers.host; } catch { return false; }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
  try {
    if (url.pathname === '/api/health') {
      let version = null;
      try { version = (await run(CLAUDE, ['--version'], { timeout: 10000 })).trim(); } catch { /* 미설치 */ }
      return json(200, { ok: true, claudeCli: !!version, version });
    }
    if (url.pathname === '/api/claude-cli') {
      if (req.method !== 'POST' || !/^application\/json/.test(req.headers['content-type'] || '') || !sameOrigin(req)) return json(403, { error: '허용되지 않은 요청입니다.' });
      const chunks = []; let size = 0;
      for await (const c of req) { size += c.length; if (size > 25e6) return json(413, { error: '요청이 너무 큽니다.' }); chunks.push(c); }
      return json(200, await claudeCli(JSON.parse(Buffer.concat(chunks).toString('utf8'))));
    }
    let p = decodeURIComponent(url.pathname);
    if (p.endsWith('/')) p += 'index.html';
    const file = path.join(ROOT, path.normalize(p));
    if (!file.startsWith(ROOT + path.sep)) return json(403, { error: 'forbidden' });
    const data = await readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  } catch (e) {
    if (e.code === 'ENOENT' || e.code === 'EISDIR') return json(404, { error: 'not found' });
    json(500, { error: e.message });
  }
});

server.listen(PORT, HOST, () => console.log(`손글씨 폰트 메이커 → http://${HOST === '0.0.0.0' ? 'localhost' : HOST}:${PORT}`));
