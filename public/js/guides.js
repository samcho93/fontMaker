// 용도별 설치 안내 (ZIP에 함께 담긴다)
const names = o => `폰트 이름: ${o.nameKo ? `${o.nameKo} (${o.name})` : o.name}\n파일: ${o.files.join(', ')}\n`;
const pick = (o, ext) => o.files.find(f => f.endsWith(ext)) || o.files[0];

export const GUIDES = {
  windows: {
    file: '설치안내-Windows.txt',
    text: o => `[Windows에 설치하기]
${names(o)}
1. ${pick(o, '.ttf')} 파일을 마우스 오른쪽 버튼으로 누릅니다.
2. "모든 사용자용으로 설치"를 선택합니다. (없으면 "설치")
   - "모든 사용자용"으로 설치해야 한글(HWP) 등 일부 프로그램에서도 보입니다.
3. 실행 중인 프로그램을 껐다 켜면 글꼴 목록에 나타납니다.

삭제: 설정 > 개인 설정 > 글꼴 에서 폰트 이름을 검색해 제거합니다.
새 버전으로 바꿀 때는 기존 폰트를 먼저 제거한 뒤 다시 설치하세요.
`,
  },
  word: {
    file: '설치안내-Word.txt',
    text: o => `[MS Word에서 쓰기]
${names(o)}
1. 먼저 폰트를 설치합니다.
   - Windows: ${pick(o, '.ttf')} 우클릭 > "모든 사용자용으로 설치"
   - macOS: 파일을 더블클릭 > "서체 설치"
2. Word를 완전히 종료했다가 다시 엽니다.
3. 홈 > 글꼴 상자에 "${o.nameKo || o.name}" (또는 "${o.name}")을 입력해 선택합니다.

[다른 사람에게 문서를 보낼 때]
받는 PC에 이 폰트가 없으면 다른 글꼴로 바뀌어 보입니다. 아래처럼 문서에 글꼴을 포함하세요.
  파일 > 옵션 > 저장 > "파일의 글꼴 포함" 체크
  ("문서에 사용된 문자만 포함"을 함께 체크하면 파일이 작아집니다.)
이 폰트는 문서 포함(임베딩)이 허용되도록 만들어졌습니다. 또는 PDF로 저장해 보내세요.
`,
  },
  hwp: {
    file: '설치안내-한글HWP.txt',
    text: o => `[한글(HWP/HWPX)에서 쓰기]
${names(o)}
한글은 Windows에 설치된 트루타입 글꼴을 그대로 사용합니다.

1. ${pick(o, '.ttf')} 우클릭 > "모든 사용자용으로 설치"
   (그냥 "설치"만 하면 한글 글꼴 목록에 안 보일 수 있습니다.)
2. 한글 프로그램을 완전히 종료했다가 다시 엽니다.
3. 글꼴 목록에서 "${o.nameKo || o.name}"을 찾아 선택합니다.
   - 안 보이면 글꼴 목록의 분류를 "모든 글꼴"로 바꾸거나 이름으로 검색하세요.

[참고]
- 이 폰트에 없는 글자는 한글이 다른 글꼴로 대신 보여 줍니다.
- 폰트가 없는 PC에서 문서를 열면 다른 글꼴로 바뀝니다. PDF로 저장해 전달하는 것이 안전합니다.
- 한글 전용 옛 형식(.hft)이 아닌 표준 트루타입(TTF) 글꼴입니다.
`,
  },
  web: {
    file: 'webfont.css',
    text: o => {
      const fmt = { '.woff': 'woff', '.ttf': 'truetype', '.otf': 'opentype' };
      const order = ['.woff', '.ttf', '.otf'].map(e => o.files.find(f => f.endsWith(e))).filter(Boolean);
      return `/* 웹에서 쓰기: 폰트 파일을 이 CSS와 같은 폴더에 두세요 */
@font-face {
  font-family: "${o.name}";
  src: ${order.map(f => `url("./${f}") format("${fmt[f.slice(f.lastIndexOf('.'))]}")`).join(',\n       ')};
  font-display: swap;
}
.handwriting { font-family: "${o.name}", sans-serif; }
`;
    },
  },
};
