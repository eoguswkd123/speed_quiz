# 스피드 퀴즈

30초마다 모두에게 같은 문제, 맞히면 100점, 순위는 밀리초로.

- 기획: [docs/모바일_퀴즈쇼_기획안.md](docs/모바일_퀴즈쇼_기획안.md)
- 아키텍처: [docs/아키텍처_설계.md](docs/아키텍처_설계.md)
- 앱 구성·실행 방법: [docs/앱_구성.md](docs/앱_구성.md)

## 빠른 시작
```bash
# Node.js 24, pnpm 필요
pnpm install
pnpm mock     # 터미널 1: 개발용 가짜 게임 서버 (:8787). 실제 서버는 apps/server/README.md 참고
pnpm mobile   # 터미널 2: Expo 개발 서버 → 폰 Expo Go로 QR
```

| 폴더 | 내용 |
|---|---|
| `apps/mobile` | Expo 앱 (React Native, TypeScript) |
| `apps/mock-server` | 개발용 가짜 서버 (30초 회차) |
| `packages/protocol` | 서버↔앱 메시지 형식 공용 패키지 |
| `apps/server` | 실제 게임 서버 (개발 중: 로그인·회차·채점·랭킹) |
| `packages/db` | PostgreSQL 스키마와 읽기·쓰기 (Prisma) |
| `apps/admin` | 관리 웹 (문제 등록·검수, 신고, 사용자, 문의, 공지) |
| `apps/site` | 고지 웹 페이지 (이용약관, 개인정보처리방침, 계정 삭제 요청) |
