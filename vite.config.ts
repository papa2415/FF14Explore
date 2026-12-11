import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/**
 * 把根目錄的 LICENSE 與 NOTICE 以 .txt 放進網站（建置輸出與開發伺服器都有），
 * 頁尾連到網站自帶的授權條款。加上 .txt 是為了讓靜態主機直接顯示文字而不是下載。
 */
function licenseFiles(): Plugin {
  const files = new Map([
    ['LICENSE.txt', 'LICENSE'],
    ['NOTICE.txt', 'NOTICE'],
  ]);
  // NOTICE 含中文：加上 BOM，避免主機沒標示編碼時瀏覽器顯示成亂碼
  const read = (name: string) => {
    const text = readFileSync(fileURLToPath(new URL(`./${name}`, import.meta.url)), 'utf8');
    return /[^\x00-\x7f]/.test(text) ? '\uFEFF' + text : text;
  };
  return {
    name: 'license-files',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const source = files.get((req.url ?? '').split('?')[0].replace(/^\//, ''));
        if (!source) return next();
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.end(read(source));
      });
    },
    generateBundle() {
      for (const [fileName, source] of files) {
        this.emitFile({ type: 'asset', fileName, source: read(source) });
      }
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [react(), licenseFiles()],
  worker: { format: 'es' },
  // 主程式含約 410 KB 的繁中服遊戲資料（建置後約 590 KB，gzip 後約 115 KB），屬預期大小
  build: { chunkSizeWarningLimit: 1600 },
  test: {
    include: ['tests/**/*.test.ts'],
    testTimeout: 120000,
  },
});
