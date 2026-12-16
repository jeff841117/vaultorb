// 健檢頁：整個筆記庫的斷掉連結（檔案:行號）與孤島筆記，和 `linklint check` 的結果相同
import {Link} from 'wouter';
import {api, noteHref, useLoad} from '../api.ts';
import {styleOf} from '../scene/theme.ts';
import {BackButton, Empty} from '../ui/bits.tsx';

export function HealthPage() {
  const state = useLoad(s => api.health(s), []);
  if (state.status === 'loading') return <Empty text="掃描中…" />;
  if (state.status === 'error') return <Empty text="無法載入健檢結果。" />;
  const h = state.data;
  return (
    <div className="health-page">
      <BackButton fallback="/" />
      <h1>健檢</h1>
      <p className="muted">和 <code>linklint check</code> 相同的結果。程式碼區塊與行內程式碼裡的 <code>[[...]]</code> 不算連結。</p>
      {h.unreadable.length > 0 && (
        <p className="note-warn" role="note">有 {h.unreadable.length} 個資料夾讀不到，裡面的筆記沒有被掃描：{h.unreadable.map(u => u.path).join('、')}</p>
      )}

      <section className="health-card">
        <h2>斷掉的連結 <b className={h.broken.length ? 'warn' : 'ok'}>{h.broken.length}</b></h2>
        {h.broken.length === 0
          ? <p className="muted">沒有斷掉的連結。</p>
          : (
            <table className="health-table">
              <thead><tr><th>筆記</th><th>行</th><th>連結</th></tr></thead>
              <tbody>
                {h.broken.map((b, i) => (
                  <tr key={i}>
                    <td><Link href={noteHref(b.id)} style={{color: styleOf(b.module).css}}>{b.path}</Link></td>
                    <td className="num">{b.line}</td>
                    <td><code>{b.raw}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
      </section>

      <section className="health-card">
        <h2>孤島筆記 <b className={h.orphans.length ? 'warn' : 'ok'}>{h.orphans.length}</b></h2>
        <p className="muted">沒有連到任何筆記，也沒有任何筆記連進來。</p>
        {h.orphans.length > 0 && (
          <ul className="health-list">
            {h.orphans.map(o => (
              <li key={o.id}><Link href={noteHref(o.id)} style={{color: styleOf(o.module).css}}>{o.title}</Link> <small>{o.id}</small></li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
