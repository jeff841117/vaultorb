// 模組配色。分支節點影片本身偏橘，用 hue-rotate 轉成各模組的顏色（一支影片供所有節點使用）。
// DOM 一律用 CSS 變數 --m-<id>（白天模式在 styles.css 換成較深的色）。

export interface ModuleStyle {
  /** DOM 使用的 CSS 變數，會跟著主題切換 */
  css: string;
  /** 套在節點影片上的 CSS filter */
  filter: string;
}

const STYLES: Record<string, ModuleStyle> = {
  ai: {css: 'var(--m-ai)', filter: 'hue-rotate(350deg) saturate(1.25)'},
  topics: {css: 'var(--m-topics)', filter: 'hue-rotate(218deg) saturate(1.1)'},
  projects: {css: 'var(--m-projects)', filter: 'hue-rotate(130deg) saturate(1.05)'},
  interview: {css: 'var(--m-interview)', filter: 'hue-rotate(305deg) saturate(.9)'},
  sources: {css: 'var(--m-sources)', filter: 'hue-rotate(165deg) saturate(1.05)'},
  inbox: {css: 'var(--m-inbox)', filter: 'saturate(1)'},
  learning: {css: 'var(--m-learning)', filter: 'hue-rotate(70deg) saturate(.95)'},
  sop: {css: 'var(--m-sop)', filter: 'hue-rotate(185deg) saturate(1.05)'},
  handover: {css: 'var(--m-handover)', filter: 'hue-rotate(345deg) saturate(.95)'},
  updates: {css: 'var(--m-updates)', filter: 'hue-rotate(110deg) saturate(.95)'},
  cases: {css: 'var(--m-cases)', filter: 'hue-rotate(245deg) saturate(1.05)'},
  credentials: {css: 'var(--m-credentials)', filter: 'hue-rotate(320deg) saturate(1.1)'},
  works: {css: 'var(--m-works)', filter: 'hue-rotate(200deg) saturate(1.1)'},
  tools: {css: 'var(--m-tools)', filter: 'hue-rotate(140deg) saturate(1.05)'},
  ideas: {css: 'var(--m-ideas)', filter: 'hue-rotate(290deg) saturate(.95)'},
  others: {css: 'var(--m-others)', filter: 'saturate(.15) brightness(1.1)'}
};

// 模組＝第一層資料夾。依資料夾名稱固定挑一個顏色（同一個名稱每次都同一色）；「其他」固定灰色
const PALETTE = ['topics', 'projects', 'ai', 'learning', 'sources', 'interview', 'works', 'tools', 'ideas', 'sop', 'cases', 'updates']
  .map(k => STYLES[k]);
const hash = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.codePointAt(0)!) >>> 0; return h; };

export const styleOf = (moduleId: string | null | undefined): ModuleStyle => {
  const id = moduleId ?? 'others';
  return STYLES[id] ?? PALETTE[hash(id) % PALETTE.length];
};

export const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** 目前是否為白天模式（由 <html data-theme> 決定，見 ui/theme.ts） */
export const isLightTheme = () => document.documentElement.dataset.theme === 'light';
