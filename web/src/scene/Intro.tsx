// 進站動畫：每個瀏覽階段只播一次，可跳過；停用動態效果或無法自動播放時直接略過。
import {useEffect, useRef, useState} from 'react';
import {prefersReducedMotion} from './theme.ts';
import {VideoPainter} from './media.ts';

const SEEN_KEY = 'linklint:intro-seen';

export function shouldPlayIntro(): boolean {
  if (prefersReducedMotion()) return false;
  try { return sessionStorage.getItem(SEEN_KEY) !== '1'; } catch { return true; }
}

export function Intro({onDone}: {onDone: () => void}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [leaving, setLeaving] = useState(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;
  const finishRef = useRef<() => void>(() => {});

  useEffect(() => {
    let done = false;
    let leaveTimer = 0;
    const painter = new VideoPainter('intro', {loop: false, poster: 'intro'});
    const detach = painter.attach(canvas.current!);
    const finish = () => {
      if (done) return;
      done = true;
      try { sessionStorage.setItem(SEEN_KEY, '1'); } catch { /* 無法記錄時下次再播 */ }
      setLeaving(true);
      leaveTimer = window.setTimeout(() => onDoneRef.current(), 700);
    };
    finishRef.current = finish;
    painter.video.addEventListener('ended', finish);
    // 所有來源都無法播放或被瀏覽器擋下自動播放時，play() 會失敗
    painter.play().then(ok => { if (!ok) finish(); });
    // 保險：影片卡住時不讓使用者一直等
    const guard = window.setTimeout(finish, 14000);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') finish(); };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(guard);
      clearTimeout(leaveTimer);
      window.removeEventListener('keydown', onKey);
      detach();
      painter.destroy();
    };
  }, []);

  return (
    <div className={`intro${leaving ? ' leaving' : ''}`} role="dialog" aria-label="開場動畫">
      <canvas ref={canvas} className="intro-video" />
      <button className="intro-skip" onClick={() => finishRef.current()}>跳過 <span aria-hidden>›</span></button>
    </div>
  );
}
