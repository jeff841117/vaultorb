// 淡入淡出與切換：
//   show 變 false：保留最後一次的畫面並加上 .leaving（CSS 播淡出），播完才真正移除。
//   id 改變（例如換一篇筆記、換一個模組）：舊內容加上 .leaving 淡出，新內容同時淡入，兩者短暫重疊。
// 淡入由各元件自己的 CSS 進場動畫負責。動畫只動 opacity / transform，不動陰影，交給 GPU 合成、不必每格重繪。
// 子元素必須是單一元素且接受 className。淡出的那份沿用原本的 key，所以元件狀態（例如已載入的資料）會保留；
// 同時存在兩份時 ref 會先後指向兩個元素，用到 ref 物件的地方要用 React 19 的 ref 清理函式，只在仍指向自己時才清掉。
import {cloneElement, Fragment, useLayoutEffect, useRef, useState, type ReactElement} from 'react';
import {prefersReducedMotion} from '../scene/theme.ts';

export const FADE_OUT_MS = 380;

type El = ReactElement<{className?: string}>;
interface Item { id: string; el: El }

export function Fade({show, id = '', children}: {show: boolean; id?: string; children: El}) {
  const key = show ? id : null;
  // 目前已顯示的那份（key 沒變時每次更新成最新內容，淡出時就用它）
  const shown = useRef<Item | null>(show ? {id, el: children} : null);
  const prevKey = useRef(key);
  const [leaving, setLeaving] = useState<Item[]>([]);
  // 淡出計時器不能放在 effect 的清理函式裡（每次重繪都會被取消），另外保存，卸載時才全部清掉
  const timers = useRef(new Set<number>());
  useLayoutEffect(() => () => { timers.current.forEach(clearTimeout); }, []);
  if (show && id === prevKey.current) shown.current = {id, el: children};

  // 畫面更新前就把舊的那份移進淡出清單，不會閃一格空白
  useLayoutEffect(() => {
    if (prevKey.current === key) return;
    const out = shown.current;
    prevKey.current = key;
    shown.current = show ? {id, el: children} : null;
    setLeaving(list => {
      const rest = list.filter(it => it.id !== key); // 同一份又回來了：不要同時有兩個相同 key
      return out && out.id !== key ? [...rest, out] : rest;
    });
    if (!out) return;
    const t = window.setTimeout(() => {
      timers.current.delete(t);
      setLeaving(list => list.filter(it => it !== out));
    }, prefersReducedMotion() ? 0 : FADE_OUT_MS);
    timers.current.add(t);
  });

  // key 剛改變的這一次 render，舊的那份還沒進淡出清單（effect 之後才加），但必須已經在輸出裡，
  // 否則 React 會先卸載它、下一次再重新掛載一份新的（資料、捲動位置都會遺失）
  const out = prevKey.current !== key && shown.current && shown.current.id !== key ? shown.current : null;
  const list = leaving.filter(it => it.id !== key);
  if (out && !list.includes(out)) list.push(out);
  // 淡出中與目前的那份要放在同一個陣列裡，React 才能用 key 認出同一個元件、保留它的狀態
  const items = list.map(it => (
    <Fragment key={`k:${it.id}`}>{cloneElement(it.el, {className: `${it.el.props.className ?? ''} leaving`})}</Fragment>
  ));
  if (show) items.push(<Fragment key={`k:${id}`}>{children}</Fragment>);
  return <>{items}</>;
}
