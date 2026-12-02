import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // 개발 중에는 API를 로컬 서버로 넘긴다. 배포 시에는 서버가 웹 빌드를 같은 출처로 제공한다.
    proxy: { '/api': 'http://localhost:3000' },
  },
  build: {
    chunkSizeWarningLimit: 2000,
  },
});
