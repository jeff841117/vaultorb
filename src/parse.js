// 解析單篇筆記：遮掉程式碼區域、找出 [[連結]]、讀 frontmatter 的 tags。
//
// 核心做法：先產生一份「遮罩後」的文字，把所有程式碼（``` / ~~~ 區塊、
// 縮排程式碼區塊、`行內程式碼`）換成等長的空白（換行保留），再在遮罩後
// 的文字上找連結。因為長度與位置完全相同，找到的位移可以直接對應回原文，
// 而程式碼裡的字永遠不會被找到，也就永遠不會被改到。

const FENCE_OPEN = /^((?:[ \t]*>[ \t]?)*)([ \t]*)(`{3,}|~{3,})(.*)$/;
const LIST_ITEM = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/;

/** 把 text 中 [start, end) 換成空白，但保留換行字元。 */
function blank(chars, start, end) {
  for (let i = start; i < end; i++) {
    if (chars[i] !== '\n' && chars[i] !== '\r') chars[i] = ' ';
  }
}

/** 把文字切成行，回傳每行的 {text, start, end}（end 不含換行字元）。 */
function splitLines(text) {
  const lines = [];
  let start = 0;
  for (let i = 0; i <= text.length; i++) {
    if (i === text.length || text[i] === '\n') {
      let end = i;
      if (end > start && text[end - 1] === '\r') end--;
      lines.push({ text: text.slice(start, end), start, end });
      start = i + 1;
    }
  }
  return lines;
}

function isBlank(s) {
  return /^[ \t]*$/.test(s);
}

function indentWidth(s) {
  let w = 0;
  for (const c of s) {
    if (c === ' ') w++;
    else if (c === '\t') w += 4 - (w % 4);
    else break;
  }
  return w;
}

/**
 * 回傳與 text 等長的字串，程式碼區域都換成空白。
 * 另外回傳 frontmatter 的範圍（frontmatter 不是程式碼，連結照算）。
 */
export function maskCode(text) {
  const chars = text.split('');
  const lines = splitLines(text);
  // 標記每一行是否屬於區塊程式碼，讓行內程式碼的處理可以避開。
  const inBlockCode = new Array(lines.length).fill(false);

  let i = 0;
  // frontmatter：檔案第一行是 ---，到下一個 --- 或 ... 為止。這段不做程式碼判斷。
  const fm = frontmatterRange(text);
  if (fm) {
    while (i < lines.length && lines[i].start < fm.end) i++;
  }

  let prevNonBlank = null; // 上一個非空白、非程式碼行，用來判斷縮排程式碼是不是清單的延續
  while (i < lines.length) {
    const line = lines[i];
    const m = FENCE_OPEN.exec(line.text);
    if (m && !(m[3][0] === '`' && m[4].includes('`'))) {
      const quotePrefix = m[1];
      const fenceChar = m[3][0];
      const fenceLen = m[3].length;
      // 找結尾的 fence：同字元、長度 >= 開頭、後面只有空白。沒有結尾就延伸到檔尾。
      let j = i + 1;
      for (; j < lines.length; j++) {
        let t = lines[j].text;
        if (quotePrefix) t = t.replace(/^(?:[ \t]*>[ \t]?)*/, '');
        const c = /^[ \t]*(`{3,}|~{3,})[ \t]*$/.exec(t);
        if (c && c[1][0] === fenceChar && c[1].length >= fenceLen) break;
      }
      const last = Math.min(j, lines.length - 1);
      for (let k = i; k <= last; k++) {
        inBlockCode[k] = true;
        blank(chars, lines[k].start, lines[k].end);
      }
      i = last + 1;
      prevNonBlank = null;
      continue;
    }

    // 縮排程式碼區塊：縮排 >= 4、前一行是空白行，而且上面不是清單（清單裡的縮排是清單內容）。
    if (
      indentWidth(line.text) >= 4 &&
      !isBlank(line.text) &&
      i > 0 &&
      isBlank(lines[i - 1].text) &&
      (prevNonBlank === null || (!LIST_ITEM.test(prevNonBlank) && indentWidth(prevNonBlank) === 0))
    ) {
      let j = i;
      while (j < lines.length && (isBlank(lines[j].text) || indentWidth(lines[j].text) >= 4)) j++;
      // 尾端的空白行不屬於程式碼區塊
      while (j > i && isBlank(lines[j - 1].text)) j--;
      for (let k = i; k < j; k++) {
        inBlockCode[k] = true;
        blank(chars, lines[k].start, lines[k].end);
      }
      i = j;
      prevNonBlank = null;
      continue;
    }

    if (!isBlank(line.text)) prevNonBlank = line.text;
    i++;
  }

  // 行內程式碼：以「段落」為範圍（不跨空白行、不跨區塊程式碼）。
  let paraStart = null;
  const flush = (endLineIdx) => {
    if (paraStart === null) return;
    const s = lines[paraStart].start;
    const e = lines[endLineIdx].end;
    maskInlineCode(text, chars, s, e);
    paraStart = null;
  };
  const bodyStart = fm ? fm.end : 0;
  for (let k = 0; k < lines.length; k++) {
    if (lines[k].start < bodyStart) continue;
    if (inBlockCode[k] || isBlank(lines[k].text)) {
      if (paraStart !== null) flush(k - 1);
      continue;
    }
    if (paraStart === null) paraStart = k;
  }
  if (paraStart !== null) flush(lines.length - 1);

  return { masked: chars.join(''), frontmatter: fm };
}

/** CommonMark 的 code span：n 個反引號開頭，配對下一個「剛好 n 個」反引號。 */
function maskInlineCode(text, chars, start, end) {
  let i = start;
  while (i < end) {
    const c = text[i];
    if (c === '\\') {
      i += 2; // 跳脫字元：\` 不是程式碼開頭
      continue;
    }
    if (c !== '`') {
      i++;
      continue;
    }
    let n = 0;
    while (i + n < end && text[i + n] === '`') n++;
    // 找配對的結尾
    let j = i + n;
    let close = -1;
    while (j < end) {
      if (text[j] === '`') {
        let m = 0;
        while (j + m < end && text[j + m] === '`') m++;
        if (m === n) {
          close = j;
          break;
        }
        j += m;
      } else j++;
    }
    if (close === -1) {
      i += n; // 沒有配對：這些反引號只是普通字元
      continue;
    }
    blank(chars, i, close + n);
    i = close + n;
  }
}

/** frontmatter 範圍：{start, end, body}，end 指向結尾分隔行之後。沒有就回傳 null。 */
export function frontmatterRange(text) {
  let offset = 0;
  if (text.charCodeAt(0) === 0xfeff) offset = 1;
  const m = /^---[ \t]*\r?\n/.exec(text.slice(offset));
  if (!m) return null;
  const bodyStart = offset + m[0].length;
  const re = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/gm;
  re.lastIndex = bodyStart;
  // 結尾分隔線可能緊接在開頭（空的 frontmatter）
  let close;
  while ((close = re.exec(text))) {
    if (close.index >= bodyStart) break;
  }
  if (!close) return null;
  return { start: offset, end: close.index + close[0].length, body: text.slice(bodyStart, close.index) };
}

/** 讀 frontmatter 裡的 tags（也接受 tag）。回傳去掉 # 的字串陣列。 */
export function parseTags(text) {
  const fm = frontmatterRange(text);
  if (!fm) return [];
  const lines = fm.body.split(/\r?\n/);
  const tags = [];
  for (let i = 0; i < lines.length; i++) {
    const m = /^(tags?)[ \t]*:[ \t]*(.*)$/i.exec(lines[i]);
    if (!m) continue;
    let value = stripYamlComment(m[2]).trim();
    if (value === '' || value === '|' || value === '>') {
      // 區塊清單：下面縮排的 "- xxx"
      for (let j = i + 1; j < lines.length; j++) {
        const item = /^[ \t]*-[ \t]+(.*)$/.exec(lines[j]);
        if (item) {
          tags.push(...splitTagValue(stripYamlComment(item[1])));
          continue;
        }
        if (isBlank(lines[j])) continue;
        break;
      }
    } else if (value.startsWith('[')) {
      value = value.replace(/^\[/, '').replace(/\][ \t]*$/, '');
      for (const part of value.split(',')) tags.push(...splitTagValue(part));
    } else {
      tags.push(...splitTagValue(value));
    }
  }
  return [...new Set(tags)];
}

function stripYamlComment(s) {
  // YAML 的註解要在空白之後才算，避免把 #tag 當成註解
  return s.replace(/(^|[ \t])#(?=[ \t]|$).*$/, '$1').replace(/[ \t]+#[ \t].*$/, '');
}

function splitTagValue(raw) {
  return raw
    .split(/[,\s]+/)
    .map((t) => t.trim().replace(/^["']|["']$/g, '').replace(/^#/, '').trim())
    .filter(Boolean);
}

/**
 * 找出所有 [[連結]] 與 ![[嵌入]]，程式碼裡的不算。
 * 每個連結：
 *   start, end        整個 [[...]]（含前面的 !）在原文的位移
 *   targetStart/End   「目標路徑」那一段在原文的位移（改名時只替換這一段）
 *   target            目標路徑（不含 #標題 與 |別名）
 *   subpath, alias, embed, line（從 1 起算）
 */
export function findLinks(text) {
  const { masked } = maskCode(text);
  const lineOf = lineLocator(text);
  const links = [];
  const re = /(!?)\[\[([^\[\]\n]*?)\]\]/g;
  let m;
  while ((m = re.exec(masked))) {
    // \[[ 是跳脫，不是連結
    if (!m[1] && m.index > 0 && masked[m.index - 1] === '\\') continue;
    const inner = m[2];
    const innerStart = m.index + m[1].length + 2;
    // 別名分隔：| 或表格裡的 \|
    let pipe = -1;
    let pipeLen = 1;
    for (let k = 0; k < inner.length; k++) {
      if (inner[k] === '|') {
        if (k > 0 && inner[k - 1] === '\\') {
          pipe = k - 1;
          pipeLen = 2;
        } else pipe = k;
        break;
      }
    }
    const linkPart = pipe === -1 ? inner : inner.slice(0, pipe);
    const alias = pipe === -1 ? null : inner.slice(pipe + pipeLen);
    // 子路徑從第一個 # 或 ^ 開始：[[筆記#標題]]、[[筆記#^區塊]]、[[筆記^區塊]]
    // （Obsidian 的筆記名稱不能含 # 與 ^，所以這兩個字一定不是名稱的一部分）
    const hash = linkPart.search(/[#^]/);
    const pathPart = hash === -1 ? linkPart : linkPart.slice(0, hash);
    const subpath = hash === -1 ? null : linkPart.slice(hash);
    // 目標路徑去掉前後空白後的範圍
    const lead = pathPart.length - pathPart.trimStart().length;
    const target = pathPart.trim();
    if (target === '') continue; // [[#標題]] 是連到自己，不檢查
    const targetStart = innerStart + lead;
    links.push({
      start: m.index,
      end: m.index + m[0].length,
      targetStart,
      targetEnd: targetStart + target.length,
      raw: text.slice(m.index, m.index + m[0].length),
      target,
      subpath,
      alias,
      embed: m[1] === '!',
      line: lineOf(text, m.index),
    });
  }
  return links;
}

function lineLocator(text) {
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text.charCodeAt(i) === 10) starts.push(i + 1);
  return (_text, index) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= index) lo = mid;
      else hi = mid - 1;
    }
    return lo + 1;
  };
}
