// 各頁共用的小元件
import {Link, useLocation} from 'wouter';
import {tagHref} from '../api.ts';

export function Empty({text}: {text: string}) {
  return <p className="empty">{text}</p>;
}

/** 標籤：點擊開啟該標籤的筆記列表。文字放在內層 span，截斷時才不會連陰影層一起裁掉 */
export function TagChip({tag}: {tag: string}) {
  return <Link href={tagHref(tag)} className="chip tag" title={`查看所有 #${tag} 的筆記`}><span>#{tag}</span></Link>;
}

// 站內換頁次數：有站內紀錄才回上一頁，否則前往 fallback，不會跳出網站
let inAppNavs = 0;
export const markNavigation = () => { inAppNavs++; };

export function BackButton({fallback}: {fallback: string}) {
  const [, navigate] = useLocation();
  return (
    <button className="back-btn" onClick={() => inAppNavs > 0 ? history.back() : navigate(fallback)}>
      <span aria-hidden>←</span> 返回
    </button>
  );
}
