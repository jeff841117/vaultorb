// 本機網頁伺服器：JSON API＋建置好的網頁（dist/web）。只聽 127.0.0.1，只讀不寫。
// 每個 API 請求都重新掃描筆記庫，重新整理網頁就看得到最新內容。
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Site } from './site.js';

export const WEB_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist', 'web');

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.mp4': 'video/mp4', '.webm': 'video/webm', '.ico': 'image/x-icon', '.woff2': 'font/woff2',
};

export function createServer(root, { webDir = WEB_DIR } = {}) {
  return http.createServer((req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, type, body, extra = {}) => {
      res.writeHead(status, {
        'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...extra,
      });
      res.end(body);
    };
    const json = (status, data) => send(status, 'application/json; charset=utf-8', JSON.stringify(data));
    if (req.method !== 'GET' && req.method !== 'HEAD') return json(405, { error: '只提供讀取' });
    try {
      if (url.pathname.startsWith('/api/')) return api(new Site(root), url, json, res);
      return serveStatic(webDir, url.pathname, send);
    } catch (err) {
      return json(500, { error: err.message });
    }
  });
}

function api(site, url, json, res) {
  const q = url.searchParams;
  switch (url.pathname) {
    case '/api/meta': return json(200, site.meta());
    case '/api/notes': return json(200, site.notes());
    case '/api/note': {
      const n = site.note(q.get('id') ?? '');
      return n ? json(200, n) : json(404, { error: '找不到這篇筆記' });
    }
    case '/api/search': return json(200, site.search(q.get('q') ?? ''));
    case '/api/health': return json(200, site.health());
    case '/api/file': {
      const f = site.file(q.get('path'));
      if (!f) return json(404, { error: '找不到這張圖片' });
      res.writeHead(200, { 'Content-Type': f.type, 'Cache-Control': 'no-cache', 'X-Content-Type-Options': 'nosniff' });
      return fs.createReadStream(f.abs).pipe(res);
    }
    default: return json(404, { error: '沒有這個 API' });
  }
}

function serveStatic(webDir, pathname, send) {
  const index = path.join(webDir, 'index.html');
  if (!fs.existsSync(index)) {
    return send(503, 'text/plain; charset=utf-8', '網頁還沒建置：請在專案資料夾執行 npm run build。');
  }
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    return send(400, 'text/plain; charset=utf-8', 'bad request');
  }
  const abs = path.resolve(webDir, `.${rel}`);
  const inside = abs === webDir || abs.startsWith(webDir + path.sep);
  if (inside && fs.existsSync(abs) && fs.statSync(abs).isFile()) {
    const type = TYPES[path.extname(abs).toLowerCase()] ?? 'application/octet-stream';
    // 打包後的檔名含雜湊，可以長期快取；其他（含影片）每次確認
    const cache = rel.startsWith('/assets/') ? { 'Cache-Control': 'public, max-age=31536000, immutable' } : {};
    return send(200, type, fs.readFileSync(abs), cache);
  }
  // 前端路由（/note/...、/m/... 等）一律回首頁，由瀏覽器端決定畫面。
  // 不能用「有沒有副檔名」判斷：筆記名稱本身可能有點（例如 v1.2 發布）
  if (!/^\/(assets|media)\//.test(rel)) return send(200, 'text/html; charset=utf-8', fs.readFileSync(index));
  return send(404, 'text/plain; charset=utf-8', 'not found');
}
