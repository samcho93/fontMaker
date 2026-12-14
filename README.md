# 손글씨 폰트 메이커

내 손글씨를 **Word · Windows · 한글(HWP)** 에서 쓸 수 있는 폰트(TTF / OTF / WOFF)로 만들어 주는 웹 앱입니다.
폰트는 전부 브라우저 안에서 만들어지며, 손글씨는 어디에도 업로드되지 않습니다.

**바로 쓰기 → https://samcho93.github.io/handwriting-font-maker/**

## 기능

| | |
|---|---|
| 글자 세트 | 한글 기본 자모 24자, 쌍자음·복합모음·겹받침, 예시 문장, 자주 쓰는 한글 60자, 영문 대·소문자, 숫자, 문장부호 — **여러 개 선택 가능** + 원하는 글자 직접 입력 |
| 입력 방법 | ① 마우스·펜·터치로 직접 쓰기 ② 종이에 쓴 글씨 사진·스캔 올리기(자동 분할 / 격자 분할) |
| 한글 자동 조합 | 자모 24자만 써도 2,350자 또는 11,172자 전체를 조합. 음절을 직접 쓰면 그 글자는 직접 쓴 모양이 우선 |
| 용도 (다중 선택) | Windows 시스템 글꼴 · MS Word · 한글(HWP) · 웹 — 용도별 설치 안내가 ZIP에 포함 |
| 파일 형식 (다중 선택) | TTF · OTF(CFF) · WOFF |
| AI (선택) | 사진 속 손글씨 **글자 인식**, 잘못 쓴 글자 **검수** |
| 기타 | 펜 굵기 조절, 실시간 미리보기, 작업 자동 저장 / 내보내기 / 불러오기 |

### AI 연결

AI 없이도 폰트를 만들 수 있습니다. 사진 글자 인식·검수를 쓰려면 아래 중 하나를 연결하세요.

| 제공자 | 필요한 것 |
|---|---|
| Claude (Anthropic API) | API 키 |
| OpenAI API | API 키 |
| Google Gemini API | API 키 |
| OpenAI 호환 (OpenRouter, Ollama, LM Studio …) | Base URL + 키 |
| **Claude CLI** | 키 불필요 — 이 PC에 로그인된 `claude` 명령 사용 (**로컬 실행 전용**) |

API 키는 브라우저에서 해당 제공자에게만 직접 전송됩니다. "이 브라우저에 키 저장"을 켜지 않으면 탭을 닫을 때 지워집니다.

## 로컬에서 실행

Node.js 18 이상만 있으면 됩니다 (설치할 패키지 없음).

```bash
git clone https://github.com/samcho93/handwriting-font-maker.git
cd handwriting-font-maker
npm start            # → http://localhost:8787
```

Claude CLI 모드를 쓰려면 [Claude Code](https://claude.com/claude-code)를 설치·로그인한 뒤 `npm start`로 실행하고,
③ AI 설정에서 제공자를 **Claude CLI**로 고르세요. 로컬 서버는 `127.0.0.1`에서만 열리고, 다른 사이트에서 온 요청은 거부하며, CLI에는 읽기 도구만 허용합니다.

## 만든 폰트 설치

- **Windows / 한글(HWP)**: `.ttf` 우클릭 → **모든 사용자용으로 설치** → 프로그램 재시작
- **Word**: 설치 후 글꼴 목록에서 선택. 문서를 공유할 때는 *파일 > 옵션 > 저장 > 파일의 글꼴 포함*
- **웹**: ZIP 안의 `webfont.css` 참고

폰트에는 한글 이름(이름 테이블 ko-KR), 완성형 한글 코드페이지(CP949) 표시, 문서 포함 허용(fsType 0)이 들어 있어
한글 Windows의 글꼴 목록에 한글 이름으로 나타납니다.

## 구조

```
public/            정적 웹 앱 (GitHub Pages에 그대로 배포)
  js/trace.js      비트맵 → 윤곽선 (marching squares) → 2차 곡선
  js/hangul.js     자모 → 음절 조합 규칙
  js/render.js     획/사진 글리프 렌더링, 폰트 빌드 파이프라인
  js/ttf.js        의존성 없는 TrueType 작성기
  js/otf.js        OTF(CFF) 출력 (opentype.js)
  js/pack.js       WOFF, ZIP
  js/llm.js        Claude / OpenAI / Gemini / 호환 API / Claude CLI
server.js          로컬 서버 + Claude CLI 브리지
test/              smoke.mjs (엔진), validate.py (fontTools 검증), e2e.mjs (Playwright)
```

## 테스트

```bash
npm test                                   # 폰트 엔진
python3 test/validate.py out               # fontTools로 파일 검증 (pip install fonttools)
node test/e2e.mjs                          # 브라우저 종단 테스트 (Playwright 필요)
```

## 알아 둘 점

- 자동 조합 글자는 자모를 정해진 자리에 맞춰 넣는 방식이라, 자주 쓰는 글자는 직접 써 주면 훨씬 자연스럽습니다.
- 사진 입력은 글자 사이가 충분히 떨어져 있어야 잘 나뉩니다. 잘못 나뉘면 "글자 간격 민감도"를 조절하거나 격자 방식을 쓰세요.
- 힌팅·커닝은 넣지 않습니다. 아주 작은 크기에서는 일반 폰트보다 덜 또렷할 수 있습니다.
- Mac용 한글(HWP)·옛 버전 한글에서의 동작은 확인하지 못했습니다.

MIT License
