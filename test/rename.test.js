import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { loadVault } from '../src/vault.js';
import { planRename, applyPlan, formatDiff } from '../src/rename.js';
import { makeVault } from './helpers.js';

const CLI = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'linklint.js');
const read = (root, rel) => fs.readFileSync(path.join(root, rel), 'utf8');

function snapshot(root) {
  const out = {};
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walk(p);
      else out[path.relative(root, p)] = fs.readFileSync(p).toString('base64');
    }
  };
  walk(root);
  return out;
}

const CODE_NOTE = [
  '連結 [[舊名]] 與 [[舊名|別名]]、[[舊名#小節]]、![[舊名]]、[[舊名.md]]',
  '```',
  'arr[[舊名]] 不能改',
  '```',
  '行內 `[[舊名]]` 也不能改，``[[舊名]]`` 也是',
  '    ',
  '~~~',
  '[[舊名]]',
  '~~~',
  '[[舊名稱很像]] [[不相關]]',
].join('\n');

test('改名（已改檔名）：只改真正的連結，程式碼完全不動', () => {
  const root = makeVault({ '新名.md': 'x', 'a.md': CODE_NOTE, '子/b.md': '[[舊名]]' });
  const plan = planRename(loadVault(root), '舊名', '新名');
  assert.equal(plan.total, 6);
  const a = plan.files.find((f) => f.path === 'a.md');
  assert.equal(
    a.after,
    CODE_NOTE.replace(
      '連結 [[舊名]] 與 [[舊名|別名]]、[[舊名#小節]]、![[舊名]]、[[舊名.md]]',
      '連結 [[新名]] 與 [[新名|別名]]、[[新名#小節]]、![[新名]]、[[新名.md]]',
    ),
  );
  // 確認程式碼區塊裡的舊名字一個都沒被改
  assert.equal((a.after.match(/\[\[舊名\]\]/g) || []).length, 4);
});

test('預覽不寫入任何檔案；--write 才寫入', () => {
  const root = makeVault({ '新名.md': 'x', 'a.md': CODE_NOTE, '子/b.md': '[[舊名]]' });
  const before = snapshot(root);
  const preview = execFileSync(process.execPath, [CLI, 'rename', '舊名', '新名', '--vault', root], { encoding: 'utf8' });
  assert.deepEqual(snapshot(root), before, '預覽不能改到任何檔案');
  assert.match(preview, /--- a\/a\.md/);
  assert.match(preview, /-連結 \[\[舊名\]\]/);
  assert.match(preview, /\+連結 \[\[新名\]\]/);
  assert.match(preview, /@@ 第 1 行 @@/);
  assert.match(preview, /只是預覽/);

  execFileSync(process.execPath, [CLI, 'rename', '舊名', '新名', '--vault', root, '--write'], { encoding: 'utf8' });
  assert.equal(read(root, '子/b.md'), '[[新名]]');
  assert.ok(read(root, 'a.md').includes('arr[[舊名]] 不能改'));
  const broken = loadVault(root).analyze().broken.map((b) => b.target).sort();
  assert.deepEqual(broken, ['不相關', '舊名稱很像']); // 範例裡本來就斷掉的兩個，舊名的都修好了
  // 沒有留下暫存檔
  assert.deepEqual(fs.readdirSync(root).filter((f) => f.endsWith('.tmp')), []);
});

test('保留 CRLF 與 BOM', () => {
  const root = makeVault({ '新.md': '', 'a.md': '﻿第一行\r\n[[舊]]\r\n`[[舊]]`\r\n' });
  const plan = planRename(loadVault(root), '舊', '新');
  applyPlan(plan);
  assert.equal(read(root, 'a.md'), '﻿第一行\r\n[[新]]\r\n`[[舊]]`\r\n');
});

test('帶路徑的連結改成新路徑；相對路徑維持相對', () => {
  const root = makeVault({
    '專案/新.md': '',
    '首頁.md': '[[專案/舊]] [[舊]]',
    '專案/子/c.md': '[[../舊|x]]',
  });
  const plan = planRename(loadVault(root), '專案/舊', '專案/新');
  const by = Object.fromEntries(plan.files.map((f) => [f.path, f.after]));
  assert.equal(by['首頁.md'], '[[專案/新]] [[新]]');
  assert.equal(by['專案/子/c.md'], '[[../新|x]]');
});

test('還沒改檔名時也能先改連結', () => {
  const root = makeVault({ '舊.md': '', 'a.md': '[[舊]]' });
  const plan = planRename(loadVault(root), '舊', '新');
  assert.equal(plan.files[0].after, '[[新]]');
  assert.ok(plan.warnings.some((w) => w.includes('記得也把檔案改名')));
});

test('另一篇同名筆記還在時，連到它的連結不改', () => {
  // 使用者把 A/Index 改成 A/Home，但 B/Index 還在
  const root = makeVault({ 'A/Home.md': '', 'B/Index.md': '', 'B/x.md': '[[Index]]', 'A/y.md': '[[A/Index]]' });
  const plan = planRename(loadVault(root), 'A/Index', 'A/Home');
  const by = Object.fromEntries(plan.files.map((f) => [f.path, f.after]));
  assert.equal(by['A/y.md'], '[[A/Home]]');
  assert.equal(by['B/x.md'], undefined);
  assert.equal(plan.skipped.length, 1);
});

test('帶路徑但資料夾不符的連結不改', () => {
  const root = makeVault({ 'A/新.md': '', 'x.md': '[[B/舊]] [[A/舊]]' });
  const plan = planRename(loadVault(root), 'A/舊', 'A/新');
  assert.equal(plan.files[0].after, '[[B/舊]] [[A/新]]');
});

test('預覽後檔案被改過就不寫入', () => {
  const root = makeVault({ '新.md': '', 'a.md': '[[舊]]' });
  const plan = planRename(loadVault(root), '舊', '新');
  fs.writeFileSync(path.join(root, 'a.md'), '[[舊]] 我剛加的字');
  const r = applyPlan(plan);
  assert.equal(r.written.length, 0);
  assert.equal(r.failed.length, 1);
  assert.equal(read(root, 'a.md'), '[[舊]] 我剛加的字');
});

test('非 UTF-8 檔案不寫入', () => {
  const root = makeVault({ '新.md': '' });
  // Big5 的「中」(A4 A4) 加上連結
  fs.writeFileSync(path.join(root, 'big5.md'), Buffer.concat([Buffer.from([0xa4, 0xa4]), Buffer.from(' [[舊]]')]));
  const bytes = fs.readFileSync(path.join(root, 'big5.md'));
  const r = applyPlan(planRename(loadVault(root), '舊', '新'));
  assert.equal(r.written.length, 0);
  assert.ok(fs.readFileSync(path.join(root, 'big5.md')).equals(bytes));
});

test('新名稱有多篇同名時要求寫完整路徑', () => {
  const root = makeVault({ 'x/新.md': '', 'y/新.md': '', 'a.md': '[[舊]]' });
  assert.throws(() => planRename(loadVault(root), '舊', '新'), /完整路徑/);
});

test('新名稱含非法字元會被拒絕', () => {
  const root = makeVault({ 'a.md': '[[舊]]' });
  assert.throws(() => planRename(loadVault(root), '舊', '新|x'), /不能含有/);
});

test('formatDiff 列出行號與前後內容', () => {
  const root = makeVault({ '新.md': '', 'a.md': '第一行\n有 [[舊]] 的行\n第三行' });
  const diff = formatDiff(planRename(loadVault(root), '舊', '新'));
  assert.equal(diff.trim(), ['--- a/a.md', '+++ b/a.md', '@@ 第 2 行 @@', '-有 [[舊]] 的行', '+有 [[新]] 的行'].join('\n'));
});

test('check 指令：有斷掉的連結時結束碼為 1', () => {
  const root = makeVault({ 'a.md': '[[不存在]]', 'b.md': '`[[也不存在]]`' });
  const r = spawnSync(process.execPath, [CLI, 'check', '--vault', root, '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 1);
  const out = JSON.parse(r.stdout);
  assert.deepEqual(out.broken.map((b) => b.target), ['不存在']);
  assert.deepEqual(out.orphans.sort(), ['a.md', 'b.md']);
});

const tmpFiles = (root) => fs.readdirSync(root, { recursive: true }).filter((f) => String(f).includes('.linklint-'));

test('改名保留 ^區塊參照', () => {
  const root = makeVault({ '新.md': '', 'a.md': '[[舊^abc123]] [[舊#^def|x]]' });
  assert.equal(planRename(loadVault(root), '舊', '新').files[0].after, '[[新^abc123]] [[新#^def|x]]');
});

test('回報的情境：其中一篇唯讀時，所有檔案都不改、不留暫存檔', () => {
  const root = makeVault({
    '新.md': '',
    'a.md': '[[舊]]',
    'b.md': '[[舊]]',
    'c.md': '[[舊]]',
    '日記/2026-12-10.md': '[[舊]]',
  });
  const ro = path.join(root, '日記', '2026-12-10.md');
  fs.chmodSync(ro, 0o444);
  try {
    const before = snapshot(root);
    const r = spawnSync(process.execPath, [CLI, 'rename', '舊', '新', '--vault', root, '--write'], { encoding: 'utf8' });
    assert.equal(r.status, 1);
    assert.match(r.stdout, /日記\/2026-12-10\.md：檔案是唯讀/);
    assert.match(r.stdout, /所有檔案都維持原狀/);
    assert.deepEqual(snapshot(root), before, '一個檔案都不能被改');
    assert.deepEqual(tmpFiles(root), []);
  } finally {
    fs.chmodSync(ro, 0o666);
  }
});

test('換上途中失敗：已換上的檔案還原，不留暫存檔', () => {
  const root = makeVault({ '新.md': '', 'a.md': '[[舊]] a', 'b.md': '[[舊]] b', 'c.md': '[[舊]] c' });
  const before = snapshot(root);
  const plan = planRename(loadVault(root), '舊', '新');
  let calls = 0;
  const r = applyPlan(plan, {
    renameSync: (from, to) => {
      calls++;
      if (calls === 3) throw Object.assign(new Error('模擬失敗'), { code: 'EBUSY' });
      fs.renameSync(from, to);
    },
  });
  assert.deepEqual(r.written, []);
  assert.equal(r.failed.length, 1);
  assert.equal(r.rolledBack.length, 2);
  assert.deepEqual(r.unrestored, []);
  assert.deepEqual(snapshot(root), before);
  assert.deepEqual(tmpFiles(root), []);
});

test('有一個檔案預覽後被改過：其他檔案也不寫', () => {
  const root = makeVault({ '新.md': '', 'a.md': '[[舊]]', 'b.md': '[[舊]]' });
  const plan = planRename(loadVault(root), '舊', '新');
  fs.writeFileSync(path.join(root, 'b.md'), '[[舊]] 新增');
  const r = applyPlan(plan);
  assert.deepEqual(r.written, []);
  assert.equal(read(root, 'a.md'), '[[舊]]');
});
