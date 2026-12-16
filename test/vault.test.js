import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadVault } from '../src/vault.js';
import { makeVault } from './helpers.js';


test('子資料夾、斷掉的連結、孤島', () => {
  const root = makeVault({
    '首頁.md': '[[專案/計畫]] [[不存在]] [[圖.png]]',
    '專案/計畫.md': '回 [[首頁]]\n```\n[[程式碼裡的]]\n```',
    '專案/深/更深/細節.md': '連到 [[計畫#目標]]',
    '孤單.md': '沒有連結，只有 `[[假的]]`',
    '只有斷連結.md': '[[鬼]]',
    '附件/圖.png': 'x',
    '.obsidian/設定.md': '[[被忽略]]',
  });
  const v = loadVault(root);
  assert.equal(v.notes.size, 5);
  const a = v.analyze();
  assert.deepEqual(
    a.broken.map((b) => [b.from, b.line, b.target]),
    [
      ['只有斷連結.md', 1, '鬼'],
      ['首頁.md', 1, '不存在'],
    ],
  );
  assert.deepEqual(a.orphans.sort(), ['孤單.md', '只有斷連結.md'].sort());
  assert.ok(a.edges.some((e) => e.source === '專案/深/更深/細節.md' && e.target === '專案/計畫.md'));
});

test('連結不分大小寫、可寫 .md、相對路徑、部分路徑', () => {
  const root = makeVault({
    'a/Note.md': 'x',
    'a/b/c.md': '[[../Note]] [[note.md]] [[b/c]] [[./c]]',
  });
  const v = loadVault(root);
  assert.equal(v.resolve('../Note', 'a/b/c.md'), 'a/Note.md');
  assert.equal(v.resolve('note.md', 'a/b/c.md'), 'a/Note.md');
  assert.equal(v.resolve('b/c', 'x.md'), 'a/b/c.md');
  assert.equal(v.resolve('./c', 'a/b/c.md'), 'a/b/c.md');
  assert.equal(v.analyze().broken.length, 0);
});

test('同名筆記取離來源最近的', () => {
  const root = makeVault({ 'x/Index.md': '', 'y/Index.md': '', 'y/z.md': '[[Index]]' });
  const v = loadVault(root);
  assert.equal(v.resolve('Index', 'y/z.md'), 'y/Index.md');
});

test('frontmatter tags 建立索引', () => {
  const root = makeVault({ 'a.md': '---\ntags: [專案]\n---\n', 'b.md': '---\ntags:\n  - 專案\n  - 讀書\n---\n' });
  const a = loadVault(root).analyze();
  assert.deepEqual(a.tagIndex.get('專案'), ['a.md', 'b.md']);
  assert.deepEqual(a.tagIndex.get('讀書'), ['b.md']);
});

test('回報的情境：讀書/原子習慣.md 的 [[深度工作^abc123]] 連到 讀書/子/深度工作.md', () => {
  const root = makeVault({
    '讀書/原子習慣.md': '1\n2\n3\n4\n5\n[[深度工作^abc123]]\n',
    '讀書/子/深度工作.md': '一段話 ^abc123\n',
  });
  const a = loadVault(root).analyze();
  assert.deepEqual(a.broken, []);
  assert.ok(a.edges.some((e) => e.source === '讀書/原子習慣.md' && e.target === '讀書/子/深度工作.md'));
});
