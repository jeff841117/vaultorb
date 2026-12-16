// 網頁用的資料：模組（第一層資料夾）、筆記清單、單篇詳情、搜尋、健檢、圖片。
// 全部從 loadVault 的結果算出來，只讀不寫。
import fs from 'node:fs';
import path from 'node:path';
import { frontmatterRange, maskCode } from './parse.js';
import { loadVault, stripMd } from './vault.js';

/** 首頁最多畫幾個模組；更多的資料夾併進「其他」 */
export const MAX_MODULES = 12;
export const OTHERS = 'others';
const OTHERS_LABEL = '其他';
const IMAGE_TYPES = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp',
};

const extOf = (p) => (/\.([^./]+)$/.exec(p)?.[1] ?? '').toLowerCase();
export const isImage = (p) => Object.hasOwn(IMAGE_TYPES, extOf(p));
const topFolder = (p) => (p.includes('/') ? p.slice(0, p.indexOf('/')) : null);

/** 讀 frontmatter 裡的單行純量（title、summary、created、updated……）；沒有就回傳 null */
export function fmScalar(text, key) {
  const fm = frontmatterRange(text);
  if (!fm) return null;
  const re = new RegExp(`^${key}[ \\t]*:[ \\t]*(.*)$`, 'im');
  const m = re.exec(fm.body);
  if (!m) return null;
  let v = m[1].replace(/[ \t]+#[ \t].*$/, '').trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
  return v === '' || v === '|' || v === '>' ? null : v;
}

const escapeHtml = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

export class Site {
  constructor(root) {
    this.vault = loadVault(root);
    this.analysis = this.vault.analyze();
    const v = this.vault;
    const a = this.analysis;

    // 模組：第一層資料夾，篇數多的在前；超過上限的與根目錄的筆記都歸「其他」
    const counts = new Map();
    for (const p of v.notes.keys()) {
      const f = topFolder(p);
      if (f !== null) counts.set(f, (counts.get(f) ?? 0) + 1);
    }
    const folders = [...counts].sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]));
    const hasRoot = [...v.notes.keys()].some((p) => topFolder(p) === null);
    const keep = folders.slice(0, hasRoot || folders.length > MAX_MODULES ? MAX_MODULES - 1 : MAX_MODULES).map(([f]) => f);
    const kept = new Set(keep);
    // 資料夾剛好叫 others 時改用別的 id，不和「其他」撞名
    this.othersId = kept.has(OTHERS) ? `${OTHERS}~` : OTHERS;
    this.moduleOf = (p) => {
      const f = topFolder(p);
      return f !== null && kept.has(f) ? f : this.othersId;
    };

    this.byId = new Map(); // 筆記 id（路徑去掉 .md）-> 摘要
    for (const n of v.notes.values()) {
      const id = stripMd(n.path);
      const out = a.outgoing.get(n.path);
      const inc = a.incoming.get(n.path);
      const neighbors = new Set([...out, ...inc]);
      this.byId.set(id, {
        id,
        path: n.path,
        title: fmScalar(n.text, 'title') ?? n.name,
        module: this.moduleOf(n.path),
        tags: n.tags,
        summary: fmScalar(n.text, 'summary') ?? fmScalar(n.text, 'description'),
        created: fmScalar(n.text, 'created'),
        updated: fmScalar(n.text, 'updated') ?? mtimeDate(path.join(v.root, n.path)),
        degree: neighbors.size,
        orphan: neighbors.size === 0,
        broken: 0,
      });
    }
    for (const b of a.broken) this.byId.get(stripMd(b.from)).broken++;

    const modules = keep.map((f) => ({ id: f, label: f, count: counts.get(f) }));
    const othersCount = [...this.byId.values()].filter((n) => n.module === this.othersId).length;
    if (othersCount) modules.push({ id: this.othersId, label: OTHERS_LABEL, count: othersCount });
    this.modules = modules;
  }

  meta() {
    const a = this.analysis;
    return {
      vaultName: path.basename(this.vault.root),
      modules: this.modules,
      notes: this.vault.notes.size,
      links: a.edges.length,
      broken: a.broken.length,
      orphans: a.orphans.length,
      unreadable: this.vault.unreadable.length,
    };
  }

  notes() {
    return [...this.byId.values()];
  }

  ref(p) {
    const n = this.byId.get(stripMd(p));
    return { id: n.id, title: n.title, module: n.module };
  }

  /** 單篇詳情；找不到回傳 null */
  note(id) {
    const s = this.byId.get(id);
    if (!s) return null;
    const v = this.vault;
    const a = this.analysis;
    const note = v.notes.get(s.path);
    // 出鏈照內文出現的順序；反鏈照路徑排序
    const outSeen = [];
    for (const l of note.links) {
      const r = v.resolve(l.target, note.path);
      if (r && r !== note.path && v.notes.has(r) && !outSeen.includes(r)) outSeen.push(r);
    }
    const backlinks = [...a.incoming.get(s.path)].sort();
    // 二度關聯：鄰居的鄰居（不含自己與直接相連的），依經過幾篇排序
    const direct = new Set([s.path, ...outSeen, ...backlinks]);
    const via = new Map();
    for (const nb of new Set([...outSeen, ...backlinks])) {
      for (const far of new Set([...a.outgoing.get(nb), ...a.incoming.get(nb)])) {
        if (!direct.has(far)) via.set(far, (via.get(far) ?? 0) + 1);
      }
    }
    const secondDegree = [...via]
      .sort((x, y) => y[1] - x[1] || x[0].localeCompare(y[0]))
      .slice(0, 20)
      .map(([p, n]) => ({ ...this.ref(p), via: n }));
    const broken = a.broken
      .filter((b) => b.from === s.path)
      .map((b) => ({ target: b.target, line: b.line }));
    return {
      ...s,
      outlinks: outSeen.map((p) => this.ref(p)),
      backlinks: backlinks.map((p) => this.ref(p)),
      secondDegree,
      brokenLinks: broken,
      markdown: this.renderLinks(note),
    };
  }

  /**
   * 內文（去掉 frontmatter）中的 [[連結]] 換成 HTML，交給前端的 Markdown 呈現。
   * 位置來自 findLinks，程式碼裡的 [[x]] 本來就不在清單裡，所以原樣保留。
   */
  renderLinks(note) {
    const fm = frontmatterRange(note.text);
    const bodyStart = fm ? fm.end : note.text.charCodeAt(0) === 0xfeff ? 1 : 0;
    // 要替換的範圍：連結換成 HTML；行尾的區塊 ID（^abc）和 Obsidian 一樣不顯示
    const edits = note.links
      .filter((l) => l.start >= bodyStart) // frontmatter 裡的連結不顯示在內文
      .map((l) => ({ start: l.start, end: l.end, html: this.linkHtml(l, note.path) }));
    const { masked } = maskCode(note.text);
    const blockId = /(?:^|[ \t]+)\^[A-Za-z0-9-]+(?=[ \t]*\r?$)/gm;
    let m;
    while ((m = blockId.exec(masked))) {
      if (m.index >= bodyStart) edits.push({ start: m.index, end: m.index + m[0].length, html: '' });
    }
    edits.sort((x, y) => x.start - y.start);
    let out = '';
    let pos = bodyStart;
    for (const e of edits) {
      if (e.start < pos) continue;
      out += note.text.slice(pos, e.start) + e.html;
      pos = e.end;
    }
    return out + note.text.slice(pos);
  }

  linkHtml(l, fromPath) {
    const r = this.vault.resolve(l.target, fromPath);
    const shown = l.alias ?? `${l.target}${l.subpath ? l.subpath.replace(/^#\^?|^\^/, ' › ') : ''}`;
    if (r === null) {
      return `<span class="wikilink broken" title="${escapeHtml(`找不到：${l.target}`)}">${escapeHtml(shown)}</span>`;
    }
    if (this.vault.notes.has(r)) {
      const href = `/note/${encodeURIComponent(stripMd(r))}`;
      return `<a class="wikilink" href="${escapeHtml(href)}">${escapeHtml(shown)}</a>`;
    }
    if (l.embed && isImage(r)) {
      const src = `/api/file?path=${encodeURIComponent(r)}`;
      const parts = (l.alias ?? '').split('|');
      const width = /^\d{1,4}$/.test(parts.at(-1)) ? parts.pop() : null;
      const alt = parts.join('|') || r.slice(r.lastIndexOf('/') + 1);
      return `<img class="embed" src="${escapeHtml(src)}" alt="${escapeHtml(alt)}"${width ? ` width="${width}"` : ''}>`;
    }
    // 其他附件（PDF 等）只顯示檔名
    return `<span class="wikilink file">${escapeHtml(shown)}</span>`;
  }

  /** 標題與內文的關鍵字搜尋（不分大小寫），標題符合的排前面 */
  search(q, limit = 20) {
    const query = q.trim().toLowerCase();
    if (!query) return [];
    const hits = [];
    for (const s of this.byId.values()) {
      const text = this.vault.notes.get(s.path).text;
      const fm = frontmatterRange(text);
      const body = fm ? text.slice(fm.end) : text;
      const inTitle = s.title.toLowerCase().includes(query);
      const at = body.toLowerCase().indexOf(query);
      if (!inTitle && at === -1) continue;
      let snippet = '';
      if (at !== -1) {
        const from = Math.max(0, at - 30);
        const before = body.slice(from, at);
        const match = body.slice(at, at + query.length);
        const after = body.slice(at + query.length, at + query.length + 50);
        snippet = `${from > 0 ? '…' : ''}${escapeHtml(before)}<mark>${escapeHtml(match)}</mark>${escapeHtml(after)}`.replace(/\s+/g, ' ');
      }
      hits.push({ id: s.id, title: s.title, module: s.module, snippet, rank: inTitle ? 0 : 1 });
    }
    return hits
      .sort((x, y) => x.rank - y.rank || x.title.localeCompare(y.title))
      .slice(0, limit)
      .map(({ rank, ...h }) => h);
  }

  /** 健檢：斷掉的連結（檔案:行號）、孤島、讀不到的資料夾 */
  health() {
    const a = this.analysis;
    return {
      broken: a.broken.map((b) => ({ ...this.ref(b.from), path: b.from, line: b.line, raw: b.raw, target: b.target })),
      orphans: a.orphans.map((p) => this.ref(p)),
      unreadable: this.vault.unreadable,
    };
  }

  /** 只提供筆記庫裡掃描到的圖片檔；其他一律 null */
  file(rel) {
    if (typeof rel !== 'string' || !this.vault.files.includes(rel) || !isImage(rel)) return null;
    return { abs: path.join(this.vault.root, rel), type: IMAGE_TYPES[extOf(rel)] };
  }
}

function mtimeDate(abs) {
  try {
    return fs.statSync(abs).mtime.toISOString().slice(0, 10);
  } catch {
    return null;
  }
}
