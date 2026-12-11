import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  // 主程式含約 800 KB 的遊戲資料（gzip 後約 180 KB），屬預期大小
  build: { chunkSizeWarningLimit: 1600 },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 120000,
  },
});
