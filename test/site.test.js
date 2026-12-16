import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { makeVault } from './helpers.js';
import { Site, MAX_MODULES, fmScalar } from '../src/site.js';
import { createServer } from '../src/server.js';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4a80000000049454e44ae426082', 'hex');

function sample() {
  const root = makeVault({
    '首頁.md': '---\ntitle: 歡迎\ntags: [入門]\n---\n去 [[學/甲|甲筆記]] 和 [[學/乙#段落]]。\n\n![[圖.png|說明|200]]\n',
    '學/甲.md': '---\nsummary: 甲的摘要\n---\n連到 [[乙]] 與 [[不存在]]。\n\n```\n[[程式碼裡]]\n```\n行內 `[[也不算]]`\n',
    '學/乙.md': '回到 [[甲]]。\n',
    '寫/丙.md': '連到 [[學/乙]]。\n',
    '孤島.md': '沒有連結。\n',
    '附件/圖.png': PNG,
    '附件/秘密.txt': 'secret',
  });
  return root;
}

test('模組：第一層資料夾，根目錄的筆記歸「其他」', () => {
  const site = new Site(sample());
  const meta = site.meta();
  assert.deepEqual(meta.modules.map((m) => [m.id, m.count]), [['學', 2], ['寫', 1], ['others', 2]]);
  assert.equal(meta.notes, 5);
  assert.equal(meta.broken, 1);
  assert.equal(meta.orphans, 1);
  const notes = new Map(site.notes().map((n) => [n.id, n]));
  assert.equal(notes.get('首頁').title, '歡迎');
  assert.equal(notes.get('首頁').module, 'others');
  assert.equal(notes.get('學/甲').summary, '甲的摘要');
  assert.equal(notes.get('學/甲').broken, 1);
  assert.equal(notes.get('孤島').orphan, true);
  assert.equal(notes.get('學/乙').degree, 3); // 甲、首頁、丙
});

test('資料夾超過上限時，多出來的併進「其他」', () => {
  const files = {};
  for (let i = 0; i < MAX_MODULES + 3; i++) files[`f${String(i).padStart(2, '0')}/n.md`] = 'x';
  const site = new Site(makeVault(files));
  const mods = site.meta().modules;
  assert.equal(mods.length, MAX_MODULES);
  assert.equal(mods.at(-1).id, 'others');
  assert.equal(mods.at(-1).count, 4);
});

test('筆記詳情：出鏈、反鏈、二度關聯、斷鏈與行號', () => {
  const site = new Site(sample());
  const a = site.note('學/甲');
  assert.deepEqual(a.outlinks.map((r) => r.id), ['學/乙']);
  assert.deepEqual(a.backlinks.map((r) => r.id).sort(), ['學/乙', '首頁']);
  assert.deepEqual(a.secondDegree.map((r) => [r.id, r.via]), [['寫/丙', 1]]);
  assert.deepEqual(a.brokenLinks, [{ target: '不存在', line: 4 }]);
  assert.equal(site.note('沒有這篇'), null);
});

test('全文的連結轉換：可點、斷鏈標紅、圖片、程式碼裡原樣保留', () => {
  const site = new Site(sample());
  const home = site.note('首頁').markdown;
  assert.ok(!home.includes('title: 歡迎'), 'frontmatter 不顯示');
  assert.match(home, /<a class="wikilink" href="\/note\/%E5%AD%B8%2F%E7%94%B2">甲筆記<\/a>/);
  assert.match(home, /<a class="wikilink" href="\/note\/%E5%AD%B8%2F%E4%B9%99">學\/乙 › 段落<\/a>/);
  assert.match(home, /<img class="embed" src="\/api\/file\?path=%E9%99%84%E4%BB%B6%2F%E5%9C%96\.png" alt="說明" width="200">/);
  const a = site.note('學/甲').markdown;
  assert.match(a, /<span class="wikilink broken" title="找不到：不存在">不存在<\/span>/);
  assert.ok(a.includes('[[程式碼裡]]'), '程式碼區塊裡的連結原樣保留');
  assert.ok(a.includes('`[[也不算]]`'), '行內程式碼裡的連結原樣保留');
});

test('連結文字裡的 HTML 會被跳脫', () => {
  const site = new Site(makeVault({ 'a.md': '[[b|<img src=x onerror=alert(1)>]] [[<script>]]', 'b.md': '' }));
  const md = site.note('a').markdown;
  assert.ok(!md.includes('<img src=x'));
  assert.ok(!md.includes('<script>'));
  assert.ok(md.includes('&lt;img src=x onerror=alert(1)&gt;'));
});

test('搜尋：標題優先、內文片段跳脫並標記', () => {
  const site = new Site(makeVault({
    '甲.md': '內容提到 <b>乙</b> 這個字',
    '乙.md': '沒有別的',
  }));
  const hits = site.search('乙');
  assert.deepEqual(hits.map((h) => h.id), ['乙', '甲']);
  assert.match(hits[1].snippet, /&lt;b&gt;<mark>乙<\/mark>&lt;\/b&gt;/);
  assert.deepEqual(site.search('   '), []);
});

test('健檢：斷鏈的檔案與行號、孤島', () => {
  const h = new Site(sample()).health();
  assert.deepEqual(h.broken.map((b) => [b.path, b.line, b.raw]), [['學/甲.md', 4, '[[不存在]]']]);
  assert.deepEqual(h.orphans.map((o) => o.id), ['孤島']);
});

test('frontmatter 純量欄位', () => {
  assert.equal(fmScalar('---\ntitle: "引號"\n---\n', 'title'), '引號');
  assert.equal(fmScalar('---\ntitle: a # 註解\n---\n', 'title'), 'a');
  assert.equal(fmScalar('沒有 frontmatter', 'title'), null);
});

// ── HTTP ──

async function withServer(root, fn, opts) {
  const server = createServer(root, opts);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    await new Promise((r) => server.close(r));
  }
}

test('API：圖片只提供筆記庫裡的圖片檔，其他一律 404', async () => {
  await withServer(sample(), async (base) => {
    const ok = await fetch(`${base}/api/file?path=${encodeURIComponent('附件/圖.png')}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.headers.get('content-type'), 'image/png');
    assert.deepEqual(Buffer.from(await ok.arrayBuffer()), PNG);
    for (const p of ['附件/秘密.txt', '學/甲.md', '../outside.png', '附件/../附件/圖.png', '']) {
      const r = await fetch(`${base}/api/file?path=${encodeURIComponent(p)}`);
      assert.equal(r.status, 404, p);
    }
  });
});

test('API：筆記、搜尋、健檢；只接受讀取', async () => {
  await withServer(sample(), async (base) => {
    const note = await (await fetch(`${base}/api/note?id=${encodeURIComponent('學/甲')}`)).json();
    assert.equal(note.path, '學/甲.md');
    assert.equal((await fetch(`${base}/api/note?id=nope`)).status, 404);
    assert.equal((await (await fetch(`${base}/api/search?q=${encodeURIComponent('回到')}`)).json())[0].id, '學/乙');
    assert.equal((await (await fetch(`${base}/api/health`)).json()).orphans.length, 1);
    assert.equal((await fetch(`${base}/api/meta`, { method: 'POST' })).status, 405);
    assert.equal((await fetch(`${base}/api/unknown`)).status, 404);
  });
});

test('網頁：前端路由回首頁、靜態檔不能跳出建置資料夾、沒建置時提示', async () => {
  const web = fs.mkdtempSync(path.join(os.tmpdir(), 'linklint-web-'));
  fs.writeFileSync(path.join(web, 'index.html'), '<!doctype html>INDEX');
  fs.mkdirSync(path.join(web, 'assets'));
  fs.writeFileSync(path.join(web, 'assets', 'a.js'), 'console.log(1)');
  fs.writeFileSync(path.join(path.dirname(web), 'linklint-secret.txt'), 'nope');
  await withServer(sample(), async (base) => {
    assert.equal(await (await fetch(`${base}/note/${encodeURIComponent('v1.2 發布')}`)).text(), '<!doctype html>INDEX');
    const js = await fetch(`${base}/assets/a.js`);
    assert.equal(js.headers.get('content-type'), 'text/javascript; charset=utf-8');
    const esc = await fetch(`${base}/assets/..%2F..%2Flinklint-secret.txt`);
    assert.ok(!(await esc.text()).includes('nope'));
    assert.equal((await fetch(`${base}/assets/missing.js`)).status, 404);
  }, { webDir: web });
  await withServer(sample(), async (base) => {
    const r = await fetch(`${base}/`);
    assert.equal(r.status, 503);
    assert.match(await r.text(), /npm run build/);
  }, { webDir: path.join(web, 'not-built') });
});

test('行尾的區塊 ID 不顯示，程式碼裡的保留', () => {
  const site = new Site(makeVault({ 'a.md': '一段話。 ^abc-1\n\n> 引言\n^quote\n\n```\nx ^keep\n```\n中間的 ^不是 ID 字\n' }));
  const md = site.note('a').markdown;
  assert.ok(!md.includes('^abc-1'));
  assert.ok(!md.includes('^quote'));
  assert.ok(md.includes('x ^keep'));
  assert.ok(md.includes('中間的 ^不是 ID 字'));
});
