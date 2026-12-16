// 標籤頁：列出所有帶有這個標籤的筆記，以及常一起出現的標籤（移植自 VizMind）
import {useEffect, useMemo} from 'react';
import {Link} from 'wouter';
import {api, noteHref, useLoad} from '../api.ts';
import {styleOf} from '../scene/theme.ts';
import {BackButton, Empty, TagChip} from '../ui/bits.tsx';

const RELATED_LIMIT = 16;

export function TagPage({tag}: {tag: string}) {
  const state = useLoad(s => Promise.all([api.notes(s), api.meta(s)]), []);
  useEffect(() => { window.scrollTo(0, 0); }, [tag]);

  const data = useMemo(() => {
    if (state.status !== 'ok') return null;
    const [notes, meta] = state.data;
    const hits = notes.filter(n => n.tags.includes(tag)).sort((a, b) => (b.updated ?? '').localeCompare(a.updated ?? ''));
    const co = new Map<string, number>();
    for (const n of hits) for (const t of n.tags) if (t !== tag) co.set(t, (co.get(t) ?? 0) + 1);
    const related = [...co].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, RELATED_LIMIT).map(([t]) => t);
    const label = (id: string) => meta.modules.find(m => m.id === id)?.label ?? id;
    return {hits, related, label};
  }, [state, tag]);

  if (state.status === 'loading') return <Empty text="載入中…" />;
  if (state.status === 'error' || !data) return <Empty text="無法載入筆記庫。" />;

  return (
    <div className="tag-page">
      <BackButton fallback="/" />
      <header className="tag-head">
        <h1><span aria-hidden>#</span>{tag}</h1>
        <p>{data.hits.length} 篇筆記</p>
        {data.related.length > 0 && (
          <div className="tag-related">
            <small>常一起出現</small>
            <div className="tag-row all">{data.related.map(t => <TagChip key={t} tag={t} />)}</div>
          </div>
        )}
      </header>
      {data.hits.length === 0
        ? <Empty text="沒有帶這個標籤的筆記。" />
        : (
          <ul className="tag-notes">
            {data.hits.map((n, i) => (
              <li key={n.id} className="tag-note" style={{'--mc': styleOf(n.module).css, '--d': `${Math.min(i, 12) * 30}ms`} as React.CSSProperties}>
                <span className="tag-note-module"><i aria-hidden />{data.label(n.module)}</span>
                <h2><Link href={noteHref(n.id)}>{n.title}</Link></h2>
                {n.summary && <p>{n.summary}</p>}
                <div className="tag-row all">{n.tags.filter(t => t !== tag).map(t => <TagChip key={t} tag={t} />)}</div>
              </li>
            ))}
          </ul>
        )}
    </div>
  );
}
