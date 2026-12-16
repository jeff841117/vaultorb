// 全文頁：左欄（返回、標題目錄）、中間紙面卡片裡的內文、右欄（神經連接：點光球回到該模組；可收合的連結卡片）。
// 移植自 VizMind；內文由伺服器先把 [[連結]] 換成 HTML，這裡用 marked 呈現、DOMPurify 清理。
import {useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent} from 'react';
import {Link, useLocation} from 'wouter';
import {marked} from 'marked';
import DOMPurify from 'dompurify';
import {api, moduleHref, noteHref, NotFound, useLoad} from '../api.ts';
import type {LinkRef, NoteDetail} from '../types.ts';
import {VideoPainter} from '../scene/media.ts';
import {prefersReducedMotion, styleOf} from '../scene/theme.ts';
import {BackButton, Empty, TagChip} from '../ui/bits.tsx';
import {RefCard} from '../ui/RefCard.tsx';

export function NotePage({id}: {id: string}) {
  const state = useLoad(s => Promise.all([api.note(id, s), api.meta(s)]), [id]);
  const [, navigate] = useLocation();
  useEffect(() => { window.scrollTo(0, 0); }, [id]);

  if (state.status === 'loading') return <Empty text="載入中…" />;
  if (state.status === 'error') return <Empty text={state.error instanceof NotFound ? '找不到這篇筆記。' : '無法載入筆記。'} />;
  const [n, meta] = state.data;
  const moduleLabel = meta.modules.find(m => m.id === n.module)?.label ?? n.module;

  // 內文中的雙鏈交給前端路由，不重新整理頁面
  const onClick = (e: MouseEvent<HTMLElement>) => {
    const a = (e.target as HTMLElement).closest('a');
    const href = a?.getAttribute('href');
    if (href?.startsWith('/note/') && !e.metaKey && !e.ctrlKey) { e.preventDefault(); navigate(href); }
  };

  return (
    <div className="note-layout" style={{'--mc': styleOf(n.module).css} as React.CSSProperties}>
      <div className="note-rail">
        <div className="rail-actions">
          <BackButton fallback={moduleHref(n.module, n.id)} />
        </div>
        <Toc key={n.id} />
      </div>
      <article className="note note-card">
        <p className="note-path">{n.path}</p>
        <h1>{n.title}</h1>
        {n.tags.length > 0 && (
          <div className="tag-row all">{n.tags.map(t => <TagChip key={t} tag={t} />)}</div>
        )}
        <RelatedJump note={n} />
        {n.brokenLinks.length > 0 && (
          <p className="note-warn" role="note">
            這篇有 {n.brokenLinks.length} 條斷掉的連結（內文中標成紅色）：
            {n.brokenLinks.map(b => `${b.target}（第 ${b.line} 行）`).join('、')}
          </p>
        )}
        {n.summary && <p className="summary">{n.summary}</p>}
        <Markdown key={n.id} source={n.markdown} onClick={onClick} />
      </article>
      <aside className="note-side">
        <NeuralCard note={n} moduleLabel={moduleLabel} />
        <LinkCards note={n} />
        <dl className="dates">
          {n.created && <><dt>建立</dt><dd>{n.created}</dd></>}
          {n.updated && <><dt>更新</dt><dd>{n.updated}</dd></>}
        </dl>
      </aside>
    </div>
  );
}

// 只允許安全的連結：站內路徑、http(s)、mailto、錨點
DOMPurify.addHook('afterSanitizeAttributes', node => {
  if (node.tagName === 'A') {
    const href = node.getAttribute('href') ?? '';
    if (/^https?:\/\//i.test(href)) { node.setAttribute('target', '_blank'); node.setAttribute('rel', 'noreferrer noopener'); }
  }
});

/** 內文：呈現後替標題補上 id，目錄（Toc）才能跳轉 */
function Markdown({source, onClick}: {source: string; onClick: (e: MouseEvent<HTMLElement>) => void}) {
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(source, {async: false, gfm: true}) as string, {
    ALLOWED_URI_REGEXP: /^(?:(?:https?|mailto):|\/(?!\/)|#)/i
  }), [source]);
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    el.current!.querySelectorAll<HTMLElement>('h1, h2, h3').forEach((h, i) => { if (!h.id) h.id = `sec-${i + 1}`; });
    window.dispatchEvent(new Event('note:headings'));
  }, [html]);
  return <div ref={el} className="markdown" onClick={onClick} dangerouslySetInnerHTML={{__html: html}} />;
}

/** 窄畫面才顯示：連結卡片排在內文之後，標題下方放一顆按鈕直接捲過去 */
function RelatedJump({note}: {note: NoteDetail}) {
  const count = new Set([...note.outlinks, ...note.backlinks].map(r => r.id)).size;
  if (!count) return null;
  return (
    <button type="button" className="related-jump" onClick={() =>
      document.querySelector('.link-cards')?.scrollIntoView({behavior: 'auto', block: 'start'})}>
      相關筆記（{count}）<span aria-hidden>↓</span>
    </button>
  );
}

/** 神經連接：光球圓窗與連結數。點光球回到首頁並選取這篇所屬的模組 */
function NeuralCard({note, moduleLabel}: {note: NoteDetail; moduleLabel: string}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const painter = new VideoPainter('orb-loop', {loop: true, poster: 'orb', play: !prefersReducedMotion()});
    const detach = painter.attach(canvas.current!);
    painter.play();
    return () => { detach(); painter.destroy(); };
  }, []);
  const outIds = new Set(note.outlinks.map(r => r.id));
  const mutual = note.backlinks.filter(r => outIds.has(r.id)).length;

  return (
    <section className="neural-card">
      <h2><span aria-hidden>⌁</span> 神經連接 <small>Neural links</small></h2>
      <Link href={moduleHref(note.module)} className="neural-orb" title={`回到「${moduleLabel}」`} aria-label={`回到首頁的「${moduleLabel}」`}>
        <canvas ref={canvas} aria-hidden />
      </Link>
      <p className="neural-caption">點擊光球回到「{moduleLabel}」</p>
      <ul className="neural-stats">
        <li className="s-out"><i aria-hidden />出鏈 <small>Out</small> <b>{note.outlinks.length}</b></li>
        <li className="s-in"><i aria-hidden />反鏈 <small>In</small> <b>{note.backlinks.length}</b></li>
        <li className="s-mutual"><i aria-hidden />雙向 <small>Mutual</small> <b>{mutual}</b></li>
      </ul>
    </section>
  );
}

/** 標題目錄：點擊捲到該段，捲動時標出目前所在的段落 */
function Toc() {
  const [items, setItems] = useState<{id: string; text: string; level: number}[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let io: IntersectionObserver | null = null;
    const collect = () => {
      io?.disconnect();
      const hs = [...document.querySelectorAll<HTMLElement>('.note .markdown :is(h1, h2, h3)')];
      setItems(hs.map(h => ({id: h.id, text: h.textContent ?? '', level: Number(h.tagName[1])})));
      io = new IntersectionObserver(entries => {
        for (const e of entries) if (e.isIntersecting) setActive((e.target as HTMLElement).id);
      }, {rootMargin: '-72px 0px -66% 0px'});
      hs.forEach(h => io!.observe(h));
    };
    collect();
    window.addEventListener('note:headings', collect);
    return () => { window.removeEventListener('note:headings', collect); io?.disconnect(); };
  }, []);

  if (items.length < 2) return null;
  const minLevel = Math.min(...items.map(it => it.level));
  return (
    <nav className={`toc${open ? ' open' : ''}`} aria-label="文章目錄">
      <button type="button" className="back-btn toc-toggle" aria-expanded={open} onClick={() => setOpen(o => !o)}>目錄（{items.length}）</button>
      <h2>目錄 <small>Contents</small></h2>
      <ol>
        {items.map(it => (
          <li key={it.id} style={{'--indent': it.level - minLevel} as React.CSSProperties}>
            <a href={`#${it.id}`} className={it.id === active ? 'on' : ''} onClick={e => {
              e.preventDefault();
              setOpen(false);
              requestAnimationFrame(() =>
                document.getElementById(it.id)?.scrollIntoView({behavior: prefersReducedMotion() ? 'auto' : 'smooth', block: 'start'}));
              setActive(it.id);
            }}>{it.text}</a>
          </li>
        ))}
      </ol>
    </nav>
  );
}

type SectionId = 'mutual' | 'out' | 'back' | 'second' | 'ghost';

/** 連結卡片：預設只展開第一張有內容的 */
function LinkCards({note: n}: {note: NoteDetail}) {
  const [open, setOpen] = useState<Set<SectionId> | null>(null);
  const outIds = new Set(n.outlinks.map(r => r.id));
  const mutual = n.backlinks.filter(r => outIds.has(r.id));
  const isMutual = (r: LinkRef) => mutual.some(m => m.id === r.id);
  const sections: {id: SectionId; title: string; items: LinkRef[]; extra?: (r: LinkRef) => string}[] = [
    {id: 'mutual', title: '雙向連結', items: mutual},
    {id: 'out', title: '出鏈', items: n.outlinks.filter(r => !isMutual(r))},
    {id: 'back', title: '反鏈', items: n.backlinks.filter(r => !isMutual(r))},
    {id: 'second', title: '二度關聯', items: n.secondDegree, extra: r => `經 ${(r as LinkRef & {via: number}).via} 篇`}
  ];
  const firstId = sections.find(s => s.items.length)?.id ?? (n.brokenLinks.length ? 'ghost' : null);
  const openSet = open ?? new Set(firstId ? [firstId] : []);
  const toggle = (sid: SectionId) => {
    const next = new Set(openSet);
    if (next.has(sid)) next.delete(sid); else next.add(sid);
    setOpen(next);
  };

  return (
    <div className="link-cards">
      {sections.filter(s => s.items.length).map(s => (
        <RefCard key={s.id} title={s.title} count={s.items.length} open={openSet.has(s.id)} onToggle={() => toggle(s.id)}>
          <ul className="ref-list">
            {s.items.map(r => (
              <li key={r.id} style={{'--mc': styleOf(r.module).css} as React.CSSProperties}>
                <Link href={noteHref(r.id)}><i aria-hidden />{r.title}</Link>
                {s.extra && <small>{s.extra(r)}</small>}
              </li>
            ))}
          </ul>
        </RefCard>
      ))}
      {n.brokenLinks.length > 0 && (
        <RefCard title="斷鏈" count={n.brokenLinks.length} open={openSet.has('ghost')} onToggle={() => toggle('ghost')}>
          <ul className="ref-list ghost-list">{n.brokenLinks.map((b, i) => <li key={i}>{b.target} <small>第 {b.line} 行</small></li>)}</ul>
        </RefCard>
      )}
    </div>
  );
}
