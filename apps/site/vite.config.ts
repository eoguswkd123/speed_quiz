import { defineConfig, loadEnv } from 'vite';

const SERVICE = '스피드 퀴즈';
const PAGES = { 'terms.html': '이용약관', 'privacy.html': '개인정보처리방침', 'delete-account.html': '계정 삭제' };

/** 아직 정하지 않은 곳. 본문에도 같은 표시를 씀 */
const undecided = (label: string) => `<mark>[${label}]</mark>`;
const DRAFT = '<p class="draft">아직 초안입니다. 노란색으로 표시된 곳은 출시 전에 정합니다.</p>';

const DELETE_MAIL = [`${SERVICE} 계정을 삭제해 주세요.`, '', '닉네임:', '가입한 때(대략):', '마지막으로 게임한 때(대략):'].join('\r\n');
const DELETE_QUERY = `?subject=${encodeURIComponent(`${SERVICE} 탈퇴 요청`)}&amp;body=${encodeURIComponent(DELETE_MAIL)}`;

/** 고지 웹 페이지 (기획안 5.5). 이름과 이메일은 저장소에 남지 않게 .env에서 읽어 본문의 {{칸}}에 넣음 */
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'SITE_');
  const email = env.SITE_CONTACT_EMAIL;
  const values: Record<string, string> = {
    서비스: SERVICE,
    운영자: env.SITE_OPERATOR || undecided('운영자'),
    책임자: env.SITE_PRIVACY_OFFICER || undecided('개인정보 보호책임자'),
    클라우드: env.SITE_CLOUD_PROVIDER || undecided('클라우드 업체'),
    시행일: env.SITE_EFFECTIVE_DATE || undecided('시행일'),
    이메일: email ? `<a href="mailto:${email}">${email}</a>` : undecided('문의 이메일'),
    탈퇴버튼: email ? `<a class="button" href="mailto:${email}${DELETE_QUERY}">이메일로 탈퇴 요청하기</a>` : undecided('탈퇴 요청 버튼'),
  };

  function fill(html: string, path: string): string {
    const links = Object.entries(PAGES).map(([file, title]) => `<a href="${file}"${path.endsWith(file) ? ' aria-current="page"' : ''}>${title}</a>`);
    const frame: Record<string, string> = {
      위: `<header><a class="home" href="index.html">${SERVICE}</a><nav>${links.join('')}</nav></header>`,
      아래: `<footer>운영자 ${values.운영자} · 문의 ${values.이메일}</footer>`,
    };
    const filled = html.replace(/\{\{(.+?)\}\}/g, (all, name: string) => {
      const value = values[name] ?? frame[name];
      if (value === undefined) throw new Error(`${path}: 모르는 칸 ${all}`);
      return value;
    });
    return filled.includes('<mark>') ? filled.replace('<main>', `<main>${DRAFT}`) : filled;
  }

  return {
    base: './', // 어느 주소 아래에 올려도 열리게
    appType: 'mpa',
    input: ['index.html', ...Object.keys(PAGES)],
    plugins: [{ name: 'fill-pages', transformIndexHtml: { order: 'pre', handler: (html, { path }) => fill(html, path) } }],
    // 폰에서 앱의 링크를 눌러 볼 수 있게 같은 와이파이에 열되, 이 폴더 밖은 보이지 않게 함
    server: { host: '0.0.0.0', port: 5175, strictPort: true, fs: { allow: ['.'] } },
  };
});
