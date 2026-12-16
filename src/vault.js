// 掃描整個筆記資料夾、解析連結、找斷掉的連結與孤島筆記。
import fs from 'node:fs';
import path from 'node:path';
import { findLinks, parseTags } from './parse.js';

const SKIP_DIRS = new Set(['node_modules']);

/** 遞迴列出資料夾內所有檔案（相對路徑，用 / 分隔）。略過 . 開頭的資料夾（.obsidian、.trash、.git）。 */
export function listFiles(root, unreadable = []) {
  const out = [];
  const walk = (dir, rel) => {
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (err) {
      unreadable.push({ path: rel || '.', reason: err.code ?? err.message });
      return;
    }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const abs = path.join(dir, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(abs, r);
      } else if (e.isFile()) out.push(r);
    }
  };
  walk(root, '');
  return out.sort();
}

const stripMd = (p) => p.replace(/\.md$/i, '');
const baseName = (p) => p.slice(p.lastIndexOf('/') + 1);
const dirName = (p) => (p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '');

/** 處理 ./ 與 ../，回傳正規化的相對路徑；超出根目錄回傳 null。 */
function normalizeRel(p) {
  const parts = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (!parts.length) return null;
      parts.pop();
    } else parts.push(seg);
  }
  return parts.join('/');
}

/** 讀入整個筆記資料夾。 */
export function loadVault(root) {
  root = path.resolve(root);
  if (!fs.existsSync(root) || !fs.statSync(root).isDirectory()) {
    throw new Error(`找不到筆記資料夾：${root}`);
  }
  const unreadable = [];
  const files = listFiles(root, unreadable);
  const notes = new Map(); // 相對路徑 -> { path, name, text, links, tags }
  for (const f of files) {
    if (!/\.md$/i.test(f)) continue;
    const text = fs.readFileSync(path.join(root, f), 'utf8');
    notes.set(f, {
      path: f,
      name: stripMd(baseName(f)),
      text,
      links: findLinks(text),
      tags: parseTags(text),
    });
  }
  const vault = new Vault(root, files, notes);
  vault.unreadable = unreadable; // 讀不到的資料夾：裡面的筆記沒被掃到
  return vault;
}

export class Vault {
  constructor(root, files, notes) {
    this.root = root;
    this.files = files;
    this.notes = notes;
    // 索引（全部小寫，Obsidian 的連結不分大小寫）
    this.byPath = new Map(); // 'sub/note' 或 'img.png' -> 實際路徑
    this.byName = new Map(); // 'note' 或 'img.png' -> [實際路徑...]
    for (const f of files) {
      const isMd = /\.md$/i.test(f);
      const key = (isMd ? stripMd(f) : f).toLowerCase();
      this.byPath.set(key, f);
      const nameKey = baseName(key);
      if (!this.byName.has(nameKey)) this.byName.set(nameKey, []);
      this.byName.get(nameKey).push(f);
    }
  }

  /** 回傳連結目標對應的檔案相對路徑；找不到回傳 null。 */
  resolve(target, fromPath) {
    let t = target.replace(/\\/g, '/').trim();
    if (!t) return fromPath;
    let key = t.toLowerCase();
    if (key.endsWith('.md')) key = key.slice(0, -3);
    // 1) 相對路徑 ./ ../
    if (key.startsWith('./') || key.startsWith('../')) {
      const rel = normalizeRel(`${dirName(fromPath).toLowerCase()}/${key}`);
      return rel !== null ? this.byPath.get(rel) ?? null : null;
    }
    key = key.replace(/^\/+/, '');
    // 2) 從根目錄算起的完整路徑
    if (this.byPath.has(key)) return this.byPath.get(key);
    const name = baseName(key);
    const candidates = this.byName.get(name);
    if (!candidates) return null;
    if (key.includes('/')) {
      // 3) 部分路徑：比對路徑結尾
      const hit = candidates.filter((c) => {
        const ck = (/\.md$/i.test(c) ? stripMd(c) : c).toLowerCase();
        return ck.endsWith(`/${key}`);
      });
      return pickClosest(hit, fromPath);
    }
    // 4) 只有檔名：同名有多個時，取離來源最近的
    return pickClosest(candidates, fromPath);
  }

  /** 完整分析：斷掉的連結、孤島、圖的邊、tags。 */
  analyze() {
    const broken = [];
    const edges = new Map(); // 'a\0b' -> {source, target}
    const outgoing = new Map();
    const incoming = new Map();
    for (const p of this.notes.keys()) {
      outgoing.set(p, new Set());
      incoming.set(p, new Set());
    }
    for (const note of this.notes.values()) {
      for (const link of note.links) {
        const r = this.resolve(link.target, note.path);
        if (r === null) {
          broken.push({ from: note.path, line: link.line, raw: link.raw, target: link.target });
          continue;
        }
        if (!this.notes.has(r) || r === note.path) continue; // 附件或連到自己
        outgoing.get(note.path).add(r);
        incoming.get(r).add(note.path);
        edges.set(`${note.path}\0${r}`, { source: note.path, target: r });
      }
    }
    const orphans = [...this.notes.keys()].filter(
      (p) => outgoing.get(p).size === 0 && incoming.get(p).size === 0,
    );
    const tagIndex = new Map();
    for (const note of this.notes.values()) {
      for (const t of note.tags) {
        if (!tagIndex.has(t)) tagIndex.set(t, []);
        tagIndex.get(t).push(note.path);
      }
    }
    return { broken, orphans, edges: [...edges.values()], outgoing, incoming, tagIndex };
  }
}

function pickClosest(candidates, fromPath) {
  if (!candidates || candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  // 優先 .md，再取與來源共同資料夾最長、路徑最短的
  const fromDir = dirName(fromPath ?? '').split('/');
  const score = (c) => {
    const d = dirName(c).split('/');
    let common = 0;
    while (common < d.length && common < fromDir.length && d[common] === fromDir[common] && d[common] !== '') common++;
    return [/\.md$/i.test(c) ? 0 : 1, -common, c.length, c];
  };
  return [...candidates].sort((a, b) => {
    const sa = score(a);
    const sb = score(b);
    for (let i = 0; i < sa.length; i++) {
      if (sa[i] < sb[i]) return -1;
      if (sa[i] > sb[i]) return 1;
    }
    return 0;
  })[0];
}

export { stripMd, baseName, dirName };
