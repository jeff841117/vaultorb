// 可收合的連結卡片（分析欄、全文頁共用）：點標題列展開／收起，內容以高度滑動。
import type {ReactNode} from 'react';

export function RefCard({title, count, open, onToggle, cardRef, children}: {
  title: string; count: number; open: boolean; onToggle: () => void;
  cardRef?: (el: HTMLElement | null) => void; children: ReactNode;
}) {
  return (
    <section ref={cardRef} className={`ref-card${open ? ' open' : ''}`}>
      <button className="ref-head" onClick={onToggle} aria-expanded={open}>
        <span>{title}</span><b>{count}</b><i aria-hidden />
      </button>
      {/* grid 0fr ↔ 1fr 做高度動畫；收起時內容不可聚焦 */}
      <div className="ref-body" inert={!open}>
        <div>{children}</div>
      </div>
    </section>
  );
}
