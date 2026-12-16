import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
import {fileURLToPath} from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

// 開發：npm run dev（網頁 :5175），另開 linklint serve --port 4567 提供 API
export default defineConfig({
  root: here,
  plugins: [react()],
  build: {outDir: '../dist/web', emptyOutDir: true},
  server: {port: 5175, proxy: {'/api': 'http://127.0.0.1:4567'}}
});
