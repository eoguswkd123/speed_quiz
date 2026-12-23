import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

/** 화면은 이 PC에서만 열리고, /admin 요청은 관리 API(apps/server/src/admin-main.ts)로 넘김 */
export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: Number(process.env['ADMIN_WEB_PORT'] ?? 5174),
    strictPort: true,
    proxy: { '/admin': `http://127.0.0.1:${process.env['ADMIN_PORT'] ?? 8788}` },
  },
});
