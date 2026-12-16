// 文字清單：所有模組排在一個畫面內，每個模組的筆記清單在卡片裡各自捲動（移植自 VizMind）
import {Link} from 'wouter';
import {api, noteHref, useLoad} from '../api.ts';
import type {ModuleInfo, NoteSummary} from '../types.ts';
import {Empty} from '../ui/bits.tsx';
import {styleOf} from '../scene/theme.ts';

export function ListPage() {
  const state = useLoad(s => Promise.all([api.meta(s), api.notes(s)]), []);
  if (state.status === 'loading') return <Empty text="載入中…" />;
  if (state.status === 'error') return <Empty text="無法載入筆記庫。" />;
  const [meta, notes] = state.data;
  if (!meta.notes) return <Empty text="這個資料夾裡沒有 .md 筆記。" />;
  const n = meta.modules.length;
  const cols = n <= 4 ? Math.max(n, 1) : Math.ceil(n / 2);
  return (
    <div className="list-page">
      <p className="stats">{meta.notes} 篇筆記 · {meta.links} 條連結 · {meta.modules.length} 個模組</p>
      <div className="modules" style={{'--cols': cols} as React.CSSProperties}>
        {meta.modules.map(m => <ModuleColumn key={m.id} module={m} notes={notes.filter(x => x.module === m.id)} />)}
      </div>
    </div>
  );
}

function ModuleColumn({module, notes}: {module: ModuleInfo; notes: NoteSummary[]}) {
  return (
    <section className="module" style={{'--mc': styleOf(module.id).css} as React.CSSProperties}>
      <h2>{module.label} <span>{module.count}</span></h2>
      <ul>
        {notes.map(n => (
          <li key={n.id}>
            <Link href={noteHref(n.id)}>{n.title}</Link>
            {n.summary && <p>{n.summary}</p>}
          </li>
        ))}
      </ul>
    </section>
  );
}
