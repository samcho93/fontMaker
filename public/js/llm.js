// LLM 연동: Claude(Anthropic) · OpenAI · Gemini · OpenAI 호환(OpenRouter 등) · Claude CLI(로컬 서버)
// 브라우저 전용 BYO-key 앱이므로 SDK 대신 각 사의 REST API를 fetch로 직접 호출한다. 키는 해당 제공사로만 전송된다.

export const PROVIDERS = {
  anthropic: { name: 'Claude (Anthropic API)', key: true, model: 'claude-opus-5-5', hint: 'sk-ant-…', models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'] },
  openai: { name: 'OpenAI API', key: true, model: '', hint: 'sk-…', modelHint: '예: gpt-4o — "모델 목록"으로 불러오세요' },
  gemini: { name: 'Google Gemini API', key: true, model: '', hint: 'AIza…', modelHint: '예: gemini-2.5-flash — "모델 목록"으로 불러오세요' },
  compat: { name: 'OpenAI 호환 (OpenRouter·로컬 LLM 등)', key: true, model: '', hint: 'API 키', baseUrl: 'https://openrouter.ai/api/v1', modelHint: '비전(이미지) 지원 모델 ID' },
  'claude-cli': { name: 'Claude CLI (로컬 실행 전용)', key: false, model: '', modelHint: '비우면 CLI 기본 모델', baseUrl: '' },
};

async function jfetch(url, init) {
  let res;
  try { res = await fetch(url, init); }
  catch (e) { throw new Error('네트워크 오류: ' + e.message + ' (CORS 또는 주소를 확인하세요)'); }
  const text = await res.text();
  let json; try { json = JSON.parse(text); } catch { json = null; }
  if (!res.ok) {
    const msg = json?.error?.message || json?.error || json?.message || text.slice(0, 300);
    throw new Error(`API 오류 ${res.status}: ${typeof msg === 'string' ? msg : JSON.stringify(msg)}`);
  }
  return json;
}

const splitDataUrl = u => { const m = /^data:([^;]+);base64,(.*)$/.exec(u); return { mime: m[1], b64: m[2] }; };
const anthropicHeaders = key => ({
  'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01',
  'anthropic-dangerous-direct-browser-access': 'true', // 사용자가 자신의 키를 브라우저에서 직접 사용
});

/** cfg: {provider, apiKey, model, baseUrl}  req: {prompt, image(dataURL, 선택)} → 응답 텍스트 */
export async function callLLM(cfg, { prompt, image }) {
  const P = PROVIDERS[cfg.provider];
  if (!P) throw new Error('AI 제공자를 선택하세요.');
  if (P.key && !cfg.apiKey) throw new Error('API 키를 입력하세요. (③ AI 설정)');
  const model = (cfg.model || P.model || '').trim();
  if (!model && cfg.provider !== 'claude-cli') throw new Error('모델 ID를 입력하거나 "모델 목록"에서 고르세요.');

  if (cfg.provider === 'anthropic') {
    const content = [];
    if (image) { const { mime, b64 } = splitDataUrl(image); content.push({ type: 'image', source: { type: 'base64', media_type: mime, data: b64 } }); }
    content.push({ type: 'text', text: prompt });
    const j = await jfetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: anthropicHeaders(cfg.apiKey),
      body: JSON.stringify({ model, max_tokens: 16000, messages: [{ role: 'user', content }] }),
    });
    if (j.stop_reason === 'refusal') throw new Error('모델이 요청을 거절했습니다' + (j.stop_details?.explanation ? ': ' + j.stop_details.explanation : '.'));
    return (j.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
  }
  if (cfg.provider === 'openai' || cfg.provider === 'compat') {
    const base = (cfg.provider === 'openai' ? 'https://api.openai.com/v1' : (cfg.baseUrl || P.baseUrl)).replace(/\/+$/, '');
    const content = [{ type: 'text', text: prompt }];
    if (image) content.push({ type: 'image_url', image_url: { url: image } });
    const j = await jfetch(base + '/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + cfg.apiKey },
      body: JSON.stringify({ model, messages: [{ role: 'user', content }] }),
    });
    const c = j.choices?.[0]?.message?.content;
    return Array.isArray(c) ? c.map(x => x.text || '').join('') : (c || '');
  }
  if (cfg.provider === 'gemini') {
    const parts = [];
    if (image) { const { mime, b64 } = splitDataUrl(image); parts.push({ inline_data: { mime_type: mime, data: b64 } }); }
    parts.push({ text: prompt });
    const j = await jfetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': cfg.apiKey },
      body: JSON.stringify({ contents: [{ parts }] }),
    });
    return (j.candidates?.[0]?.content?.parts || []).map(p => p.text || '').join('');
  }
  if (cfg.provider === 'claude-cli') {
    const base = (cfg.baseUrl || '').replace(/\/+$/, '');
    const j = await jfetch(base + '/api/claude-cli', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt, image, model: model || undefined }),
    });
    return j.text || '';
  }
  throw new Error('지원하지 않는 제공자');
}

export async function listModels(cfg) {
  const P = PROVIDERS[cfg.provider];
  if (cfg.provider === 'anthropic') {
    const j = await jfetch('https://api.anthropic.com/v1/models?limit=100', { headers: anthropicHeaders(cfg.apiKey) });
    return j.data.map(m => m.id);
  }
  if (cfg.provider === 'openai' || cfg.provider === 'compat') {
    const base = (cfg.provider === 'openai' ? 'https://api.openai.com/v1' : (cfg.baseUrl || P.baseUrl)).replace(/\/+$/, '');
    const j = await jfetch(base + '/models', { headers: { authorization: 'Bearer ' + cfg.apiKey } });
    return (j.data || []).map(m => m.id).sort();
  }
  if (cfg.provider === 'gemini') {
    const j = await jfetch('https://generativelanguage.googleapis.com/v1beta/models?pageSize=200', { headers: { 'x-goog-api-key': cfg.apiKey } });
    return (j.models || []).filter(m => (m.supportedGenerationMethods || []).includes('generateContent')).map(m => m.name.replace(/^models\//, ''));
  }
  return [];
}

export async function cliHealth(baseUrl = '') {
  return jfetch(baseUrl.replace(/\/+$/, '') + '/api/health', {});
}

/** 응답 텍스트에서 첫 JSON 객체 추출 */
export function extractJSON(text) {
  const s = text.indexOf('{'), e = text.lastIndexOf('}');
  if (s < 0 || e <= s) throw new Error('AI 응답에서 JSON을 찾지 못했습니다: ' + text.slice(0, 120));
  return JSON.parse(text.slice(s, e + 1));
}

export const recognizePrompt = n => `이 이미지는 손글씨 글자 조각 ${n}개를 번호(1~${n})와 함께 격자로 배열한 것입니다.
각 조각은 글자 하나입니다: 한글 음절, 한글 낱자모(ㄱ, ㅏ 등), 영문 대소문자, 숫자, 문장부호 중 하나.
번호 순서대로 각 조각의 글자를 읽어 주세요. 읽을 수 없으면 "?"로 표시합니다.
설명 없이 JSON만 출력: {"chars":["가","나", ...]}  (정확히 ${n}개)`;

export const reviewPrompt = chars => `이 이미지는 사용자가 폰트를 만들기 위해 쓴 손글씨 글자 ${chars.length}개를 번호와 함께 격자로 배열한 것입니다.
각 번호가 의도한 글자는 다음과 같습니다: ${chars.map((c, i) => `${i + 1}=${c}`).join(' ')}
의도한 글자로 읽기 어렵거나, 다른 글자로 보이거나, 획이 빠졌거나, 크기·위치가 크게 어긋난 조각만 골라 주세요. 개성 있는 필체는 문제 삼지 않습니다.
설명 없이 JSON만 출력: {"issues":[{"n":번호,"reason":"짧은 한국어 이유"}]}  (문제 없으면 빈 배열)`;
