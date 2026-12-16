#!/usr/bin/env node
import path from 'node:path';
import { loadVault } from '../src/vault.js';
import { planRename, formatDiff, applyPlan } from '../src/rename.js';
import { createServer } from '../src/server.js';

const HELP = `linklint — Obsidian 筆記連結工具

用法：
  linklint check  [--vault <資料夾>] [--json]
      找斷掉的連結與孤島筆記（沒連出去、也沒人連進來）。有斷掉的連結時結束碼為 1。

  linklint tags   [--vault <資料夾>] [--json]
      列出每篇筆記 frontmatter 裡的 tags，以及每個 tag 有哪些筆記。

  linklint rename <舊名稱> <新名稱> [--vault <資料夾>] [--write]
      把連到舊名稱的連結全部改成新名稱。預設只預覽 diff，不寫入；
      確定之後加上 --write 才真的寫入。名稱可寫檔名或資料夾內路徑（例：專案/會議紀錄）。

  linklint serve  [--vault <資料夾>] [--port 4567]
      開本機網頁：光球可視化、閱讀、搜尋、健檢（只讀，只聽 127.0.0.1）。

--vault 沒給時用目前的資料夾。程式碼區塊與行內程式碼裡的 [[...]] 不算連結，也不會被改到。`;

function parseArgs(argv) {
  const opts = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--vault' || a === '-v') opts.vault = argv[++i];
    else if (a === '--port' || a === '-p') opts.port = Number(argv[++i]);
    else if (a === '--write') opts.write = true;
    else if (a === '--dry-run') opts.dryRun = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--help' || a === '-h') opts.help = true;
    else if (a.startsWith('--')) throw new Error(`不認得的選項：${a}`);
    else opts._.push(a);
  }
  return opts;
}

const useColor = process.stdout.isTTY && !process.env.NO_COLOR;
const c = (code) => (s) => (useColor ? `\x1b[${code}m${s}\x1b[0m` : s);
const red = c(31);
const yellow = c(33);
const green = c(32);
const dim = c(2);
const bold = c(1);

function cmdCheck(vault, opts) {
  const a = vault.analyze();
  if (opts.json) {
    console.log(JSON.stringify({ notes: vault.notes.size, broken: a.broken, orphans: a.orphans }, null, 2));
    return a.broken.length ? 1 : 0;
  }
  console.log(bold(`掃描 ${vault.notes.size} 篇筆記：${vault.root}`));
  console.log('');
  if (a.broken.length) {
    console.log(red(bold(`斷掉的連結（${a.broken.length}）`)));
    for (const b of a.broken) console.log(`  ${b.from}:${b.line}  ${red(b.raw)}`);
  } else console.log(green('斷掉的連結：沒有'));
  console.log('');
  if (a.orphans.length) {
    console.log(yellow(bold(`孤島筆記（${a.orphans.length}）`)));
    for (const o of a.orphans) console.log(`  ${o}`);
  } else console.log(green('孤島筆記：沒有'));
  return a.broken.length ? 1 : 0;
}

function cmdTags(vault, opts) {
  const a = vault.analyze();
  if (opts.json) {
    const notes = Object.fromEntries([...vault.notes.values()].map((n) => [n.path, n.tags]));
    console.log(JSON.stringify({ notes, tags: Object.fromEntries(a.tagIndex) }, null, 2));
    return 0;
  }
  const tags = [...a.tagIndex.entries()].sort((x, y) => y[1].length - x[1].length || x[0].localeCompare(y[0]));
  console.log(bold(`tags（${tags.length} 個）`));
  for (const [t, notes] of tags) {
    console.log(`  #${t} ${dim(`(${notes.length})`)}`);
    for (const n of notes) console.log(dim(`      ${n}`));
  }
  const untagged = [...vault.notes.values()].filter((n) => !n.tags.length).length;
  console.log('');
  console.log(dim(`沒有 tags 的筆記：${untagged} 篇`));
  return 0;
}

function cmdRename(vault, opts) {
  const [oldName, newName] = opts._;
  if (!oldName || !newName) throw new Error('用法：linklint rename <舊名稱> <新名稱> [--write]');
  if (opts.write && opts.dryRun) throw new Error('--write 與 --dry-run 不能同時使用');
  const plan = planRename(vault, oldName, newName);
  for (const w of plan.warnings) console.log(yellow(`注意：${w}`));
  if (plan.skipped.length) {
    console.log(yellow(`略過 ${plan.skipped.length} 個連結（不是連到舊筆記）：`));
    for (const s of plan.skipped) console.log(yellow(`  ${s.file}:${s.line}  ${s.raw}  ${s.reason}`));
  }
  if (!plan.files.length) {
    console.log('沒有連到「' + plan.oldKey + '」的連結需要修改。');
    return 0;
  }
  console.log('');
  console.log(formatDiff(plan, { color: useColor }));
  const summary = `${plan.files.length} 個檔案、${plan.total} 個連結：「${plan.oldKey}」→「${plan.newKey}」`;
  if (!opts.write) {
    console.log(bold(`預覽：${summary}`));
    console.log(dim('這只是預覽，沒有寫入任何檔案。確定要改請在同一個指令後面加上 --write。'));
    return 0;
  }
  const r = applyPlan(plan);
  if (r.failed.length) {
    console.log(red(bold(r.unrestored.length
      ? '寫入中止：以下檔案無法寫入。'
      : '沒有寫入：以下檔案無法寫入，為了不讓筆記庫改一半，所有檔案都維持原狀。')));
    for (const f of r.failed) console.log(red(`  ${f.path}：${f.reason}`));
    if (r.rolledBack.length) console.log(yellow(`已還原 ${r.rolledBack.length} 個寫到一半的檔案。`));
    if (r.unrestored.length) {
      console.log(red(bold(`有 ${r.unrestored.length} 個檔案還原失敗，目前是改過的內容，請手動確認：`)));
      for (const f of r.unrestored) console.log(red(`  ${f.path}：${f.reason}`));
    }
    console.log(dim('處理好上面的問題後，重新執行同一個指令即可。'));
    return 1;
  }
  console.log(green(bold(`已寫入 ${r.written.length} 個檔案（${summary}）`)));
  return 0;
}

function cmdServe(root, opts) {
  const port = opts.port || 4567;
  loadVault(root); // 先確認資料夾存在
  const server = createServer(root);
  server.on('error', (err) => {
    console.error(red(err.code === 'EADDRINUSE' ? `port ${port} 已被佔用，請用 --port 換一個` : err.message));
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    console.log(`網頁：${bold(`http://127.0.0.1:${port}/`)}`);
    console.log(dim(`筆記資料夾：${path.resolve(root)}（每次重新整理網頁都會重新掃描）。按 Ctrl+C 結束。`));
  });
  return null;
}

function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(red(err.message));
    return 2;
  }
  const cmd = opts._.shift();
  if (!cmd || opts.help || cmd === 'help') {
    console.log(HELP);
    return 0;
  }
  const root = path.resolve(opts.vault ?? '.');
  try {
    if (cmd === 'serve') return cmdServe(root, opts);
    const vault = loadVault(root);
    for (const u of vault.unreadable) {
      console.error(yellow(`注意：讀不到資料夾「${u.path}」（${u.reason}），裡面的筆記沒有被掃描，結果可能不完整。`));
    }
    if (cmd === 'check') return cmdCheck(vault, opts);
    if (cmd === 'tags') return cmdTags(vault, opts);
    if (cmd === 'rename') return cmdRename(vault, opts);
    console.error(red(`不認得的指令：${cmd}`));
    console.log(HELP);
    return 2;
  } catch (err) {
    console.error(red(err.message));
    return 2;
  }
}

const code = main();
if (code !== null) process.exitCode = code;
