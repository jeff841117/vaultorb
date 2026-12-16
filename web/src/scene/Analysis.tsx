// 第 3 層：筆記分析欄（桌面在右側滑出，手機為底部抽屜）。
// 由上而下：標題（點擊開全文）、標籤、閱讀全文、摘要、數字、可收合的連結卡片（含斷鏈與行號）、日期。
import {useRef, useState} from 'react';
import {Link} from 'wouter';
import type {LinkRef} from '../types.ts';
import {api, noteHref, NotFound, useLoad} from '../api.ts';
import {TagChip} from '../ui/bits.tsx';
import {RefCard} from '../ui/RefCard.tsx';
import {styleOf} from './theme.ts';

interface Props {
  id: string;
  onClose: () => void;
  onOpen: (id: string, module: string) => void;
  /** 淡出時由 Fade 加上 leaving */
  className?: string;
}

/** 標籤收起時最多顯示幾個，其餘收成「+N」 */
const TAG_LIMIT = 3;

type SectionId = 'mutual' | 'out' | 'back' | 'second' | 'ghost';

export function Analysis({id, onClose, onOpen, className = ''}: Props) {
  const state = useLoad(s => api.note(id, s), [id]);
  // 展開中的卡片；null 表示還沒操作過，預設展開第一張有內容的
  const [open, setOpen] = useState<Set<SectionId> | null>(null);
  const [allTags, setAllTags] = useState(false);
  const cards = useRef(new Map<SectionId, HTMLElement>());

  return (
    <aside className={`analysis ${className}`} aria-label="筆記分析" aria-live="polite">
      <button className="analysis-close" onClick={onClose} aria-label="關閉分析欄">×</button>
      {state.status === 'loading' && <p className="muted">載入中…</p>}
      {state.status === 'error' && <p className="muted">{state.error instanceof NotFound ? '找不到這篇筆記。' : '無法載入筆記。'}</p>}
      {state.status === 'ok' && (() => {
        const n = state.data;
        const st = styleOf(n.module);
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
        // 點上方數字：卡片收著就展開並捲過去，已展開就收回
        const reveal = (sid: SectionId) => {
          if (openSet.has(sid)) { toggle(sid); return; }
          setOpen(new Set(openSet).add(sid));
          cards.current.get(sid)?.scrollIntoView({behavior: 'smooth', block: 'nearest'});
        };
        // 數字對應的卡片（出鏈、反鏈全是雙向時對應到雙向卡片）
        const target = (sid: SectionId, fallback?: SectionId): SectionId | null =>
          has(sid) ? sid : fallback && has(fallback) ? fallback : null;
        const metric = (label: string, value: number, sid: SectionId | null, accent?: boolean) => (
          <Metric label={label} value={value} accent={accent} active={!!sid && openSet.has(sid)}
            onClick={sid ? () => reveal(sid) : undefined} />
        );
        const has = (sid: SectionId) => sid === 'ghost' ? n.brokenLinks.length > 0 : sections.some(s => s.id === sid && s.items.length);
        const tags = allTags ? n.tags : n.tags.slice(0, TAG_LIMIT);
        const cardRef = (sid: SectionId) => (el: HTMLElement | null) => { el ? cards.current.set(sid, el) : cards.current.delete(sid); };

        return (
          <>
            <h2>
              <Link href={noteHref(n.id)} className="analysis-title" style={{color: st.css}} title="閱讀全文">
                {n.title}
              </Link>
            </h2>
            <p className="analysis-meta">{n.path}</p>
            {n.tags.length > 0 && (
              <div className={`tag-row${allTags ? ' all' : ''}`}>
                {tags.map(t => <TagChip key={t} tag={t} />)}
                {n.tags.length > TAG_LIMIT && (
                  <button className="chip more" onClick={() => setAllTags(v => !v)} aria-expanded={allTags}>
                    {allTags ? '收起' : `+${n.tags.length - TAG_LIMIT}`}
                  </button>
                )}
              </div>
            )}
            <div className="analysis-actions">
              <Link href={noteHref(n.id)} className="read-more">閱讀全文 <span aria-hidden>→</span></Link>
            </div>
            {n.summary && <p className="summary">{n.summary}</p>}

            <div className="metrics">
              {metric('出鏈', n.outlinks.length, target('out', 'mutual'))}
              {metric('反鏈', n.backlinks.length, target('back', 'mutual'))}
              {metric('雙向', mutual.length, target('mutual'), true)}
              {metric('斷鏈', n.brokenLinks.length, target('ghost'))}
            </div>

            {sections.filter(s => s.items.length).map(s => (
              <RefCard key={s.id} title={s.title} count={s.items.length} open={openSet.has(s.id)} onToggle={() => toggle(s.id)} cardRef={cardRef(s.id)}>
                <ul>
                  {s.items.map(r => (
                    <li key={r.id}>
                      <button onClick={() => onOpen(r.id, r.module)} style={{'--mc': styleOf(r.module).css} as React.CSSProperties}>
                        <i aria-hidden />{r.title}
                      </button>
                      {s.extra && <small>{s.extra(r)}</small>}
                    </li>
                  ))}
                </ul>
              </RefCard>
            ))}
            {n.brokenLinks.length > 0 && (
              <RefCard title="斷鏈" count={n.brokenLinks.length} open={openSet.has('ghost')} onToggle={() => toggle('ghost')} cardRef={cardRef('ghost')}>
                <ul className="ghost-list">{n.brokenLinks.map((b, i) => <li key={i}>{b.target} <small>第 {b.line} 行</small></li>)}</ul>
              </RefCard>
            )}

            <dl className="dates">
              {n.created && <><dt>建立</dt><dd>{n.created}</dd></>}
              {n.updated && <><dt>更新</dt><dd>{n.updated}</dd></>}
            </dl>
          </>
        );
      })()}
    </aside>
  );
}

function Metric({label, value, accent, active, onClick}: {
  label: string; value: number; accent?: boolean; active?: boolean; onClick?: () => void;
}) {
  return (
    <button className={`metric${accent ? ' accent' : ''}${active ? ' on' : ''}`} onClick={onClick} disabled={!onClick}
      aria-expanded={onClick ? active : undefined}
      aria-label={onClick ? `${label} ${value}，${active ? '收起' : '展開'}清單` : `${label} ${value}`}>
      <b>{value}</b><span>{label}</span>
    </button>
  );
}
