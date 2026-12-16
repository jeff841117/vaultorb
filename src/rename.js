// 改名：把連到舊名字的 [[連結]] 全部改成新名字。
// 預設只產生預覽（每個檔案的 diff），呼叫 applyPlan 才會寫入。
import fs from 'node:fs';
import path from 'node:path';
import { stripMd, baseName, dirName } from './vault.js';

const norm = (s) => stripMd(s.replace(/\\/g, '/').trim().replace(/^\.\//, '').replace(/^\/+/, ''));

function resolveRel(fromPath, key) {
  const parts = [];
  for (const seg of `${dirName(fromPath)}/${key}`.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
}

/** 依名稱或路徑找筆記（.md）。回傳 {file, ambiguous}。 */
function findNote(vault, spec) {
  const key = spec.toLowerCase();
  const exact = vault.byPath.get(key);
  if (exact && /\.md$/i.test(exact)) return { file: exact, ambiguous: [] };
  if (spec.includes('/')) return { file: null, ambiguous: [] };
  const hits = (vault.byName.get(key) ?? []).filter((f) => /\.md$/i.test(f));
  if (hits.length === 1) return { file: hits[0], ambiguous: [] };
  return { file: null, ambiguous: hits };
}

/**
 * 產生改名計畫（不寫入任何檔案）。
 * oldSpec / newSpec 可以是檔名（「舊筆記」）或資料夾內路徑（「專案/舊筆記」），.md 可有可無。
 */
export function planRename(vault, oldSpec, newSpec) {
  const oldKey = norm(oldSpec);
  const newKey = norm(newSpec);
  if (!oldKey || !newKey) throw new Error('舊名稱與新名稱都不能是空的');
  if (/[\[\]|#^]/.test(newKey)) throw new Error(`新名稱不能含有 [ ] | # ^ 這些字元：${newSpec}`);
  if (oldKey === newKey) throw new Error('舊名稱與新名稱相同');

  const warnings = [];
  const oldName = baseName(oldKey).toLowerCase();
  const old = findNote(vault, oldKey);
  const nu = findNote(vault, newKey);
  if (old.ambiguous.length > 1 && !nu.file) {
    throw new Error(
      `有 ${old.ambiguous.length} 篇筆記都叫「${oldKey}」，請寫出完整路徑指定是哪一篇：\n  ` +
        old.ambiguous.map(stripMd).join('\n  '),
    );
  }
  if (nu.ambiguous.length > 1) {
    throw new Error(
      `有 ${nu.ambiguous.length} 篇筆記都叫「${newKey}」，請寫出完整路徑指定是哪一篇：\n  ` +
        nu.ambiguous.map(stripMd).join('\n  '),
    );
  }
  const newFile = nu.file;
  // 舊筆記還在、新筆記不在：視為「還沒改檔名，先改連結」。
  // 兩篇都在：仍存在的那篇是另一篇同名筆記，連到它的連結不能動。
  let oldFile = null;
  if (old.file && !newFile) {
    oldFile = old.file;
    warnings.push(`找不到新名稱的筆記「${newKey}」，舊筆記「${oldFile}」還在：會先改連結，記得也把檔案改名。`);
  } else if (!newFile) {
    warnings.push(`找不到新名稱的筆記「${newKey}」，仍會照你給的名稱改寫連結。`);
  } else if (old.file && old.file !== newFile) {
    warnings.push(`「${old.file}」與「${newFile}」兩篇都存在；連到「${old.file}」的連結視為連到那一篇，不會改。`);
  }

  // 舊筆記的完整路徑（小寫、無 .md）：用來確認帶資料夾的連結是不是指向它
  const oldFull = oldKey.includes('/') ? oldKey.toLowerCase() : oldFile ? stripMd(oldFile).toLowerCase() : null;
  const newFull = newFile ? stripMd(newFile) : newKey;
  const newBaseAmbiguous = (vault.byName.get(baseName(newFull).toLowerCase()) ?? []).filter(
    (f) => /\.md$/i.test(f) && f !== oldFile,
  ).length > 1;

  const files = [];
  const skipped = [];
  for (const note of vault.notes.values()) {
    const edits = [];
    for (const link of note.links) {
      const raw = link.target.replace(/\\/g, '/');
      const hadExt = /\.md$/i.test(raw);
      const linkKey = stripMd(raw);
      const isRelative = /^\.\.?\//.test(linkKey);
      const abs = isRelative ? resolveRel(note.path, linkKey) : linkKey.replace(/^\/+/, '');
      if (abs === null) continue;
      if (baseName(abs).toLowerCase() !== oldName) continue;
      const hasDir = abs.includes('/');
      if (hasDir && oldFull) {
        const a = abs.toLowerCase();
        if (!(oldFull === a || oldFull.endsWith(`/${a}`))) continue;
      }
      // 這個連結現在若指到「別的、還存在的」筆記，就不是連到舊筆記，不能改
      const current = vault.resolve(link.target, note.path);
      if (current !== null && current !== oldFile && current !== newFile) {
        skipped.push({ file: note.path, line: link.line, raw: link.raw, reason: `指向另一篇現存的「${current}」` });
        continue;
      }
      let text;
      if (isRelative) {
        let rel = path.posix.relative(dirName(note.path), newFull);
        if (!rel.startsWith('..')) rel = `./${rel}`;
        text = rel;
      } else if (hasDir || newBaseAmbiguous) {
        text = newFile || newKey.includes('/') ? newFull : `${dirName(abs)}/${newKey}`;
      } else {
        text = baseName(newFull);
      }
      if (hadExt) text += '.md';
      if (text === link.target) continue;
      edits.push({ link, text });
    }
    if (!edits.length) continue;
    let after = note.text;
    for (const e of [...edits].sort((a, b) => b.link.targetStart - a.link.targetStart)) {
      after = after.slice(0, e.link.targetStart) + e.text + after.slice(e.link.targetEnd);
    }
    files.push({ path: note.path, before: note.text, after, count: edits.length });
  }
  return {
    root: vault.root,
    oldKey,
    newKey,
    files,
    skipped,
    warnings,
    total: files.reduce((n, f) => n + f.count, 0),
  };
}

/** 產生 diff 文字（只列改到的行，含行號）。color=true 時加終端機顏色。 */
export function formatDiff(plan, { color = false } = {}) {
  const red = (s) => (color ? `\x1b[31m${s}\x1b[0m` : s);
  const green = (s) => (color ? `\x1b[32m${s}\x1b[0m` : s);
  const cyan = (s) => (color ? `\x1b[36m${s}\x1b[0m` : s);
  const bold = (s) => (color ? `\x1b[1m${s}\x1b[0m` : s);
  const out = [];
  for (const f of plan.files) {
    out.push(bold(`--- a/${f.path}`), bold(`+++ b/${f.path}`));
    const a = f.before.split('\n');
    const b = f.after.split('\n');
    for (let i = 0; i < a.length; i++) {
      if (a[i] === b[i]) continue;
      out.push(cyan(`@@ 第 ${i + 1} 行 @@`));
      out.push(red(`-${a[i].replace(/\r$/, '')}`));
      out.push(green(`+${b[i].replace(/\r$/, '')}`));
    }
    out.push('');
  }
  return out.join('\n');
}

const errText = (err) => (err.code === 'EPERM' || err.code === 'EACCES' ? '檔案是唯讀或沒有寫入權限' : err.message);

/**
 * 寫入計畫裡的改動，全有或全無：只要有一個檔案寫不進去，所有檔案都維持原狀。
 *
 *   1. 檢查：每個檔案再讀一次，內容跟預覽時不同、不是 UTF-8、唯讀或沒有寫入權限，就全部不寫。
 *   2. 暫存：每個檔案旁邊寫一份暫存檔；任何一份失敗就刪掉全部暫存檔、全部不寫。
 *   3. 換上：把暫存檔逐一換成正式檔案；途中失敗就把已經換上的檔案還原成原本的內容。
 *
 * 不論結果如何，都會刪掉自己產生的暫存檔。
 * 回傳 { written, failed, rolledBack, unrestored }：
 *   written     成功寫入的檔案（失敗時一定是空的）
 *   failed      造成中止的檔案與原因
 *   rolledBack  第 3 步失敗時，已還原成原本內容的檔案
 *   unrestored  還原也失敗、仍是新內容的檔案（極少見，需要手動確認）
 */
export function applyPlan(plan, io = {}) {
  const rename = io.renameSync ?? fs.renameSync;
  const failed = [];
  const items = plan.files.map((f) => {
    const abs = path.join(plan.root, f.path);
    return { f, abs, tmp: `${abs}.linklint-${process.pid}.tmp` };
  });

  // 1. 檢查
  for (const { f, abs } of items) {
    try {
      const bytes = fs.readFileSync(abs);
      const current = bytes.toString('utf8');
      if (current !== f.before) failed.push({ path: f.path, reason: '預覽之後檔案被改過了，請重新執行' });
      else if (!Buffer.from(current, 'utf8').equals(bytes)) failed.push({ path: f.path, reason: '檔案不是 UTF-8 編碼，寫入可能弄壞內容' });
      else fs.accessSync(abs, fs.constants.W_OK);
    } catch (err) {
      failed.push({ path: f.path, reason: errText(err) });
    }
  }
  if (failed.length) return { written: [], failed, rolledBack: [], unrestored: [] };

  const removeTmps = () => {
    for (const { tmp } of items) fs.rmSync(tmp, { force: true });
  };

  // 2. 暫存
  try {
    for (const { f, tmp } of items) {
      try {
        fs.writeFileSync(tmp, f.after, 'utf8');
      } catch (err) {
        failed.push({ path: f.path, reason: `寫暫存檔失敗：${errText(err)}` });
        throw err;
      }
    }
  } catch {
    removeTmps();
    return { written: [], failed, rolledBack: [], unrestored: [] };
  }

  // 3. 換上
  const done = [];
  for (const it of items) {
    try {
      rename(it.tmp, it.abs);
      done.push(it);
    } catch (err) {
      failed.push({ path: it.f.path, reason: errText(err) });
      break;
    }
  }
  if (!failed.length) return { written: done.map((d) => d.f.path), failed, rolledBack: [], unrestored: [] };

  // 途中失敗：還原已換上的檔案
  const rolledBack = [];
  const unrestored = [];
  for (const it of done) {
    try {
      fs.writeFileSync(it.tmp, it.f.before, 'utf8');
      rename(it.tmp, it.abs);
      rolledBack.push(it.f.path);
    } catch (err) {
      unrestored.push({ path: it.f.path, reason: errText(err) });
    }
  }
  removeTmps();
  return { written: [], failed, rolledBack, unrestored };
}
