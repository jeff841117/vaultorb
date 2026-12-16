// 路由：/ 首頁場景、/m/<模組> 模組、/m/<模組>/<筆記> 筆記分析、/note/<筆記> 全文、/tag/<標籤>、/list 清單、/health 健檢。
// 筆記 id 是含資料夾的路徑（例如「讀書/原子習慣」），網址裡一律編碼，由 pathSegments() 從原始網址解出。
import {useCallback, useEffect, useLayoutEffect, useRef, useState} from 'react';
import {Link, useLocation} from 'wouter';
import {api, pathSegments, useLoad} from './api.ts';
import {Intro, shouldPlayIntro} from './scene/Intro.tsx';
import {Scene} from './scene/Scene.tsx';
import {HealthPage} from './pages/HealthPage.tsx';
import {ListPage} from './pages/ListPage.tsx';
import {NotePage} from './pages/NotePage.tsx';
import {TagPage} from './pages/TagPage.tsx';
import {Empty, markNavigation} from './ui/bits.tsx';
import {SearchBox} from './ui/SearchBox.tsx';
import {useTheme} from './ui/theme.ts';

export function App() {
  const [location] = useLocation();
  const seg = pathSegments();
  // 站內換頁才算數（第一次載入不算），返回鈕據此決定回上一頁或回首頁
  const first = useRef(true);
  useEffect(() => { if (first.current) first.current = false; else markNavigation(); }, [location]);

  const topbar = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const el = topbar.current;
    if (!el) return;
    const set = () => document.documentElement.style.setProperty('--topbar-h', `${el.offsetHeight}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const inScene = seg.length === 0 || (seg[0] === 'm' && seg.length >= 2);
  const [intro, setIntro] = useState(() => inScene && shouldPlayIntro());
  const endIntro = useCallback(() => setIntro(false), []);

  return (
    <div className={`shell${inScene ? ' scene-mode' : ''}`}>
      <header className="topbar" ref={topbar}>
        <Link href="/" className="brand">LINK<b>LINT</b></Link>
        <Link href="/list" className="nav-link">清單</Link>
        <Link href="/health" className="nav-link">健檢</Link>
        {inScene ? <span className="topbar-spacer" /> : <SearchBox />}
        <ThemeToggle />
      </header>
      {inScene
        ? <SceneRoute moduleId={seg[1] ?? null} noteId={seg[2] ?? null} active={!intro} />
        : <main><Page seg={seg} /></main>}
      {intro && <Intro onDone={endIntro} />}
    </div>
  );
}

function Page({seg}: {seg: string[]}) {
  if (seg[0] === 'list' && seg.length === 1) return <ListPage />;
  if (seg[0] === 'health' && seg.length === 1) return <HealthPage />;
  if (seg[0] === 'note' && seg.length === 2) return <NotePage id={seg[1]} />;
  if (seg[0] === 'tag' && seg.length === 2) return <TagPage tag={seg[1]} />;
  return <Empty text="找不到這個頁面。" />;
}

function SceneRoute({moduleId, noteId, active}: {moduleId: string | null; noteId: string | null; active: boolean}) {
  const state = useLoad(s => Promise.all([api.meta(s), api.notes(s)]), []);
  if (state.status === 'loading') return <div className="stage" />;
  if (state.status === 'error') return <main><Empty text="無法載入筆記庫：請確認 linklint serve 還在執行。" /></main>;
  const [meta, notes] = state.data;
  if (!meta.notes) return <main><Empty text="這個資料夾裡沒有 .md 筆記。請用 --vault 指定 Obsidian 筆記庫的資料夾。" /></main>;
  return <Scene meta={meta} notes={notes} moduleId={moduleId} noteId={noteId} active={active} />;
}

function ThemeToggle() {
  const [theme, toggle] = useTheme();
  return (
    <button className="theme-toggle" onClick={toggle} aria-label={theme === 'light' ? '切換成夜間模式' : '切換成白天模式'}
      title={theme === 'light' ? '夜間模式' : '白天模式'}>
      {theme === 'light' ? '☾' : '☀'}
    </button>
  );
}
