// 搜尋框：場景頁放在底部中央的面板（結果往上展開），其他頁放在頂列。
import {useEffect, useRef, useState} from 'react';
import {useLocation} from 'wouter';
import {api, moduleHref, useLoad} from '../api.ts';

export function SearchBox({className = ''}: {className?: string}) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [, navigate] = useLocation();
  const box = useRef<HTMLDivElement>(null);
  const query = q.trim();
  const state = useLoad(s => query ? debounce(250, s).then(() => api.search(query, s)) : Promise.resolve([]), [query]);

  useEffect(() => {
    const close = (e: globalThis.MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const go = (h: {id: string; module: string}) => { setOpen(false); setQ(''); navigate(moduleHref(h.module, h.id)); };
  const hits = state.status === 'ok' ? state.data : [];

  return (
    <div className={`search ${className}`} ref={box}>
      <input
        type="search" value={q} placeholder="搜尋筆記…" aria-label="搜尋筆記"
        onChange={e => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={e => { if (e.key === 'Enter' && hits[0]) go(hits[0]); if (e.key === 'Escape') setOpen(false); }}
      />
      {open && query && (
        <ul className="results">
          {state.status === 'loading' && <li className="muted">搜尋中…</li>}
          {state.status === 'ok' && !hits.length && <li className="muted">沒有符合的筆記</li>}
          {hits.map(h => (
            <li key={h.id}>
              <button onClick={() => go(h)}>
                <b>{h.title}</b>
                {/* snippet 由伺服器先跳脫再加 <mark>，可安全插入 */}
                <span dangerouslySetInnerHTML={{__html: h.snippet}} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const debounce = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('aborted', 'AbortError')); });
});
