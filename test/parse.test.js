import { test } from 'node:test';
import assert from 'node:assert/strict';
import { findLinks, parseTags, maskCode } from '../src/parse.js';

const targets = (text) => findLinks(text).map((l) => l.target);

test('基本連結、別名、標題、嵌入', () => {
  const links = findLinks('看 [[甲]]、[[乙|別名]]、[[丙#小節]]、![[圖.png]] 和 [[丁#^abc|x]]');
  assert.deepEqual(links.map((l) => l.target), ['甲', '乙', '丙', '圖.png', '丁']);
  assert.equal(links[1].alias, '別名');
  assert.equal(links[2].subpath, '#小節');
  assert.equal(links[3].embed, true);
});

test('[[#標題]] 只連到自己，不算', () => {
  assert.deepEqual(targets('跳到 [[#上面]]'), []);
});

test('``` 區塊裡的 [[x]] 不算', () => {
  const text = ['前 [[真的]]', '```js', 'const a = arr[[x]];', '[[也不是]]', '```', '後 [[也是真的]]'].join('\n');
  assert.deepEqual(targets(text), ['真的', '也是真的']);
});

test('~~~ 區塊與較長的 fence 不會被內層短 fence 提早結束', () => {
  const text = ['~~~', '[[a]]', '~~~', '````md', '```', '[[b]]', '```', '````', '[[c]]'].join('\n');
  assert.deepEqual(targets(text), ['c']);
});

test('沒有結尾的 fence 延伸到檔尾', () => {
  assert.deepEqual(targets('[[a]]\n```\n[[b]]\n[[c]]'), ['a']);
});

test('引用區塊與清單裡縮排的 fence', () => {
  const text = ['> ```', '> [[q]]', '> ```', '- 項目', '  ```', '  [[l]]', '  ```', '[[ok]]'].join('\n');
  assert.deepEqual(targets(text), ['ok']);
});

test('行內程式碼裡的不算，包含雙反引號', () => {
  assert.deepEqual(targets('用 `[[x]]` 寫連結，例如 [[真]]，或 ``a ` [[y]]``'), ['真']);
});

test('沒有配對的反引號是普通字元，後面的連結照算', () => {
  assert.deepEqual(targets('單個 ` 反引號 [[a]]'), ['a']);
});

test('跳脫的反引號不是行內程式碼', () => {
  assert.deepEqual(targets('\\`[[a]]\\`'), ['a']);
});

test('行內程式碼不跨段落', () => {
  assert.deepEqual(targets('a ` b\n\n[[c]] ` d'), ['c']);
});

test('縮排程式碼區塊不算，但清單裡的縮排照算', () => {
  const code = '段落\n\n    [[code]]\n\n[[real]]';
  assert.deepEqual(targets(code), ['real']);
  const list = '- 項目\n\n    [[list-cont]]';
  assert.deepEqual(targets(list), ['list-cont']);
});

test('CRLF 換行也能正確辨識 fence 與行號', () => {
  const text = '[[a]]\r\n```\r\n[[b]]\r\n```\r\n[[c]]\r\n';
  const links = findLinks(text);
  assert.deepEqual(links.map((l) => [l.target, l.line]), [['a', 1], ['c', 5]]);
});

test('遮罩後長度不變', () => {
  const text = '---\ntags: [a]\n---\n```\n[[x]]\n```\n`y` [[z]]';
  assert.equal(maskCode(text).masked.length, text.length);
});

test('表格裡的 \\| 別名', () => {
  const [l] = findLinks('| [[筆記\\|顯示]] | x |');
  assert.equal(l.target, '筆記');
  assert.equal(l.alias, '顯示');
});

test('targetStart/End 剛好框住目標文字', () => {
  const text = '![[ 資料夾/筆記.md #h | a ]]';
  const [l] = findLinks(text);
  assert.equal(text.slice(l.targetStart, l.targetEnd), '資料夾/筆記.md');
});

test('tags：三種寫法', () => {
  assert.deepEqual(parseTags('---\ntags: [a, "b", #c]\n---\n'), ['a', 'b', 'c']);
  assert.deepEqual(parseTags('---\ntitle: x\ntags:\n  - 專案\n  - "讀書/筆記"\nother: 1\n---\n'), ['專案', '讀書/筆記']);
  assert.deepEqual(parseTags('---\ntags: a, b c\n---\n'), ['a', 'b', 'c']);
  assert.deepEqual(parseTags('---\ntag: solo # 註解\n---\n'), ['solo']);
});

test('tags：沒有 frontmatter、或 frontmatter 不在第一行', () => {
  assert.deepEqual(parseTags('# 標題\ntags: [a]'), []);
  assert.deepEqual(parseTags('\n---\ntags: [a]\n---'), []);
});

test('tags：有 BOM 與 CRLF', () => {
  assert.deepEqual(parseTags('﻿---\r\ntags:\r\n  - x\r\n---\r\nbody'), ['x']);
});

test('[[筆記^區塊]]：^ 之後是區塊參照，不是名稱', () => {
  const [l] = findLinks('見 [[深度工作^abc123]] 與 [[深度工作^abc123|這段]]');
  assert.equal(l.target, '深度工作');
  assert.equal(l.subpath, '^abc123');
  assert.equal(findLinks('[[深度工作^abc123|這段]]')[0].alias, '這段');
});
