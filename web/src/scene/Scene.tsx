// 首頁場景：光球、模組節點、連線、筆記傘狀展開與分析欄。
// 位置由一個 requestAnimationFrame 迴圈直接寫進 DOM（不經 React 重繪），連線才能在轉場中跟著節點移動。
import {Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {Link, useLocation} from 'wouter';
import {moduleHref} from '../api.ts';
import type {Meta, NoteSummary} from '../types.ts';
import {Fade} from '../ui/Fade.tsx';
import {SearchBox} from '../ui/SearchBox.tsx';
import {Analysis} from './Analysis.tsx';
import {computeLayout, type Box, type Layout} from './layout.ts';
import {VideoPainter} from './media.ts';
import {isLightTheme, prefersReducedMotion, styleOf} from './theme.ts';

const ORB_BASE = 540;   // .orb 的 CSS 尺寸，實際大小用 scale 調整
const NODE_BASE = 190;  // .node 的 CSS 尺寸
const FLASH_AT = 6.45;  // orb-birth 影片中閃光的秒數
// 白天模式管道脈衝（像素）：膠囊長度、外圍隆起長度、移動速度、管道兩端外的進出場距離
const PULSE_LEN = 18, BULGE_LEN = 30, PULSE_SPEED = 80, PULSE_PAD = 24;

let birthPlayed = false; // 同一個瀏覽階段只播一次光球誕生

/**
 * el 相對於 ancestor 內容區的位置（不含捲動）。
 * 沿 offsetParent 鏈累加：有 transform 動畫的祖先（例如清單項目的進場動畫）也會成為 offsetParent，不能只看一層。
 */
function offsetWithin(el: HTMLElement, ancestor: HTMLElement) {
  let top = 0, left = 0;
  let cur: HTMLElement | null = el;
  while (cur && cur !== ancestor) {
    top += cur.offsetTop;
    left += cur.offsetLeft;
    cur = cur.offsetParent as HTMLElement | null;
  }
  return {top, left};
}

interface Props {
  meta: Meta;
  notes: NoteSummary[];
  moduleId: string | null;
  noteId: string | null;
  /** 開場動畫結束後才開始光球誕生與節點出現 */
  active: boolean;
}

interface Cur extends Box { reveal: number }

export function Scene({meta, notes, moduleId, noteId, active}: Props) {
  const [, navigate] = useLocation();
  const stage = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({w: 0, h: 0});
  const still = useMemo(prefersReducedMotion, []);

  const modules = meta.modules;
  const ids = useMemo(() => modules.map(m => m.id), [modules]);
  const selected = moduleId && ids.includes(moduleId) ? moduleId : null;
  const noteOpen = !!(selected && noteId);

  // 第 2 層的筆記：依連結數排序，最核心的在上方
  const degree = useMemo(() => new Map(notes.map(n => [n.id, n.degree])), [notes]);
  const fanNotes = useMemo(() => selected
    ? notes.filter(n => n.module === selected).sort((a, b) => (degree.get(b.id) ?? 0) - (degree.get(a.id) ?? 0))
    : [], [notes, selected, degree]);
  const noteTitle = noteId ? notes.find(n => n.id === noteId)?.title : undefined;
  // 網址的模組與筆記實際所屬模組不同（例如搬移到其他資料夾後回到舊紀錄）：換成正確的模組
  const actualModule = noteId ? notes.find(n => n.id === noteId)?.module : undefined;
  // 依網址上的模組判斷，不依 selected：原模組只有這篇時搬走後就不存在，selected 會是 null
  useEffect(() => {
    if (noteId && actualModule && actualModule !== moduleId && ids.includes(actualModule)) {
      navigate(moduleHref(actualModule, noteId), {replace: true});
    }
  }, [noteId, actualModule, moduleId, ids, navigate]);

  // ── 版面 ──
  useLayoutEffect(() => {
    const el = stage.current!;
    const ro = new ResizeObserver(() => setSize({w: el.clientWidth, h: el.clientHeight}));
    ro.observe(el);
    setSize({w: el.clientWidth, h: el.clientHeight});
    return () => ro.disconnect();
  }, []);
  const target = useRef<Layout | null>(null);
  target.current = size.w ? computeLayout(size.w, size.h, ids, selected, noteOpen) : null;

  // ── DOM 參照 ──
  const orbEl = useRef<HTMLDivElement>(null);
  const orbCanvas = useRef<HTMLCanvasElement>(null);
  const nodeEls = useRef(new Map<string, HTMLButtonElement>());
  const nodeCanvases = useRef(new Map<string, HTMLCanvasElement>());
  const labelEls = useRef(new Map<string, HTMLDivElement>());
  const threadEls = useRef(new Map<string, SVGGElement>());
  const fanEl = useRef<HTMLDivElement>(null);
  const dotEls = useRef(new Map<string, HTMLSpanElement>());
  const fanPaths = useRef(new Map<string, SVGPathElement>());
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  // 回到首頁時清單整份淡出：淡出那份沿用舊的 ref 回呼，React 不會再呼叫它，所以在這裡清掉
  useLayoutEffect(() => { if (!selected) fanEl.current = null; }, [selected]);

  // ── 影片 ──
  const reveal = useRef<{start: number; step: number; delay: number} | null>(null);
  useEffect(() => {
    if (!active) return;
    const playBirth = !still && !birthPlayed;
    // 每個模組節點各自一個播放實例：起始時間錯開、速度略有差異（同一檔案瀏覽器只下載一次）
    const NODE_LOOP_SEC = 5.58;
    const nodePainters = ids.map((_, i) => new VideoPainter('node-loop', {
      loop: true, poster: 'node', play: !still, shared: true,
      startAt: (i / Math.max(ids.length, 1)) * NODE_LOOP_SEC, rate: 0.9 + (i % 4) * 0.06
    }));
    const loop = new VideoPainter('orb-loop', {loop: true, poster: 'orb', play: !still});
    const birth = playBirth ? new VideoPainter('orb-birth', {loop: false, poster: 'orb'}) : null;
    const detachNodes = ids.map((id, i) => {
      const c = nodeCanvases.current.get(id);
      return c ? nodePainters[i].attach(c) : () => {};
    });
    nodePainters.forEach(p => p.play());

    let detachOrb = () => {};
    let flashTimer = 0;
    const toLoop = () => {
      detachOrb();
      detachOrb = loop.attach(orbCanvas.current!);
      loop.play();
    };
    if (birth) {
      birthPlayed = true;
      detachOrb = birth.attach(orbCanvas.current!);
      let flashed = false;
      const onTime = () => {
        const t = birth.video.currentTime;
        if (!flashed && t >= FLASH_AT) {
          flashed = true;
          stage.current?.classList.add('flash');
          flashTimer = window.setTimeout(() => stage.current?.classList.remove('flash'), 1100);
        }
        // 提早讓循環影片開始緩衝，切換時不閃黑
        if (t > 5.5 && loop.video.preload !== 'auto') loop.video.preload = 'auto';
      };
      birth.video.addEventListener('timeupdate', onTime);
      birth.video.addEventListener('ended', toLoop, {once: true});
      birth.play().then(ok => { if (!ok) toLoop(); });
      reveal.current = {start: performance.now(), step: 280, delay: 1500};
    } else {
      toLoop();
      reveal.current = {start: performance.now(), step: still ? 0 : 90, delay: still ? 0 : 150};
    }
    return () => {
      clearTimeout(flashTimer);
      detachNodes.forEach(d => d());
      detachOrb();
      nodePainters.forEach(p => p.destroy());
      loop.destroy();
      birth?.destroy();
    };
  }, [active, still, ids]);

  // ── 動畫迴圈 ──
  useEffect(() => {
    const cur = {orb: null as Cur | null, nodes: new Map<string, Cur>()};
    let raf = 0, last = performance.now();
    let fanKey = '';
    // 每條連線上次寫入的路徑：沒變就不重寫（白天模式靜止時省下每格的 DOM 寫入）
    const lastD = new Map<string, string>();
    // 白天模式的脈衝四件組（隆起陰影、隆起、紅色柔光、紅色膠囊）、路徑長度（路徑變了設為 -1 重新量），
    // 以及走到全程的幾成（f）。位置記成比例：調整視窗或切換層級使路徑變長變短時，膠囊跟著連續移動，不會跳位
    const pulses = new Map<string, {parts: SVGPathElement[]; len: number; f: number}>();

    const approach = (c: Cur, t: Box, k: number) => {
      c.x += (t.x - c.x) * k; c.y += (t.y - c.y) * k; c.size += (t.size - c.size) * k; c.o += (t.o - c.o) * k;
    };

    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      try {
        const L = target.current;
        if (!L) return;
        const dt = Math.min(64, Math.max(0, now - last));
        last = now;
        const k = still ? 1 : 1 - Math.exp(-dt / 140);
        const sec = now / 1000;
        const rv = reveal.current;
        // 白天模式：圈外不動（不漂浮），節點在原地從紙面長出，脈衝由這裡逐格驅動
        const paper = isLightTheme();

        // 光球
        if (!cur.orb) cur.orb = {...L.orb, reveal: 1};
        approach(cur.orb, L.orb, k);
        const o = cur.orb;
        if (orbEl.current) {
          // transform-origin 為左上角：先平移到「縮放後」的左上角，再縮放
          orbEl.current.style.transform = `translate(${o.x - o.size / 2}px, ${o.y - o.size / 2}px) scale(${o.size / ORB_BASE})`;
          orbEl.current.style.opacity = rv ? '1' : '0';
        }

        // 節點、標籤、光球→節點連線
        ids.forEach((id, i) => {
          const t = L.nodes[id];
          if (!t) return;
          let c = cur.nodes.get(id);
          if (!c) { c = {...t, x: L.orb.x, y: L.orb.y, size: t.size * 0.4, reveal: 0}; cur.nodes.set(id, c); }
          approach(c, t, k);
          const shown = rv ? Math.min(1, Math.max(0, (now - rv.start - rv.delay - i * rv.step) / 600)) : 0;
          c.reveal = still ? (rv ? 1 : 0) : shown;
          const ease = 1 - Math.pow(1 - c.reveal, 3);
          const home = !selectedRef.current;
          const drift = home && !still && !paper;
          const fx = drift ? Math.cos(sec * 0.5 + i * 1.9) * 5 : 0;
          const fy = drift ? Math.sin(sec * 0.65 + i * 1.3) * 7 : 0;
          // 夜間：尚未出現時從光球中心飛出；白天：在原位從紙面微微長大
          const x = paper ? c.x : L.orb.x + (c.x + fx - L.orb.x) * ease;
          const y = paper ? c.y : L.orb.y + (c.y + fy - L.orb.y) * ease;
          const s = c.size * (paper ? 0.86 + 0.14 * ease : 0.5 + 0.5 * ease);
          const op = c.o * ease;

          const el = nodeEls.current.get(id);
          if (el) {
            el.style.transform = `translate(${x - s / 2}px, ${y - s / 2}px) scale(${s / NODE_BASE})`;
            el.style.opacity = String(op);
            el.style.pointerEvents = op > 0.3 ? 'auto' : 'none';
          }
          const lab = labelEls.current.get(id);
          if (lab) {
            lab.style.transform = `translate(${x}px, ${y + s * 0.5 + 4}px) translateX(-50%)`;
            lab.style.opacity = String(op * t.label);
          }
          const g = threadEls.current.get(id);
          if (g) {
            // 從光球邊緣連到節點邊緣，中段微彎
            const dx = x - o.x, dy = y - o.y, len = Math.hypot(dx, dy) || 1;
            const ux = dx / len, uy = dy / len;
            const x1 = o.x + ux * o.size * 0.34, y1 = o.y + uy * o.size * 0.34;
            const x2 = x - ux * s * 0.36, y2 = y - uy * s * 0.36;
            const mx = (x1 + x2) / 2 - uy * len * 0.08, my = (y1 + y2) / 2 + ux * len * 0.08;
            const d = `M${x1.toFixed(1)},${y1.toFixed(1)} Q${mx.toFixed(1)},${my.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}`;
            if (lastD.get(id) !== d) {
              lastD.set(id, d);
              for (const p of g.children) p.setAttribute('d', d);
              const pu = pulses.get(id);
              if (pu) pu.len = -1;
            }
            const sel = selectedRef.current;
            g.style.opacity = String(ease * (!sel ? 0.9 : sel === id ? 1 : 0.12) * (len > s * 0.6 ? 1 : 0));
            if (paper && !still) {
              // 紅點與隆起用同一個時間算中心位置，永遠對齊；長度與速度都是固定像素，長短管道看起來一致
              let pu = pulses.get(id);
              if (!pu) {
                pu = {parts: ['.bulge-shadow', '.bulge', '.pulse-glow', '.pulse-dot'].map(q => g.querySelector<SVGPathElement>(q)!), len: -1, f: (i * 0.37) % 1};
                pulses.set(id, pu);
              }
              const [bs, bu, gl, dot] = pu.parts;
              if (pu.len < 0) {
                pu.len = dot.getTotalLength();
                // 間隔大於整條路徑，畫面上只會出現一段
                const gap = pu.len + 2 * BULGE_LEN + 2 * PULSE_PAD;
                bs.style.strokeDasharray = bu.style.strokeDasharray = `${BULGE_LEN} ${gap}`;
                gl.style.strokeDasharray = `${PULSE_LEN + 2} ${gap}`;
                dot.style.strokeDasharray = `${PULSE_LEN} ${gap}`;
              }
              // 全程含管道兩端外的進出場距離；依這一格經過的時間往前推進
              const span = pu.len + 2 * PULSE_PAD;
              pu.f = (pu.f + dt * PULSE_SPEED / 1000 / span) % 1;
              const center = pu.f * span - PULSE_PAD;
              bs.style.strokeDashoffset = bu.style.strokeDashoffset = String(BULGE_LEN / 2 - center);
              gl.style.strokeDashoffset = String((PULSE_LEN + 2) / 2 - center);
              dot.style.strokeDashoffset = String(PULSE_LEN / 2 - center);
            }
          }
        });

        // 選中節點 → 筆記的傘狀連線
        const sel = selectedRef.current;
        const fan = fanEl.current;
        // 只有起點、清單捲動、清單位置或項目數改變時才重算；靜止時每格不做任何 DOM 讀寫。
        // 位置用 offsetTop（相對於 .fan），不必對每個項目呼叫 getBoundingClientRect。
        if (sel && fan) {
          const n = cur.nodes.get(sel);
          if (n) {
            const sx = n.x + (L.mobile ? 0 : n.size * 0.42), sy = n.y + (L.mobile ? n.size * 0.42 : 0);
            const fx = fan.offsetLeft, fy = fan.offsetTop, fh = fan.clientHeight, st = fan.scrollTop;
            const key = `${sel}|${sx.toFixed(1)}|${sy.toFixed(1)}|${fx}|${fy}|${fh}|${st}|${fan.scrollHeight}|${fanPaths.current.size}|${L.mobile}`;
            if (key !== fanKey) {
              fanKey = key;
              for (const [id, path] of fanPaths.current) {
                const dot = dotEls.current.get(id);
                // 切換模組時舊清單還在淡出，它的連線維持原樣，只算目前清單裡的項目
                if (!dot || !fan.contains(dot)) continue;
                const off = offsetWithin(dot, fan);
                const top = off.top - st;
                const inView = top >= -2 && top + dot.offsetHeight <= fh + 2;
                if (!inView) {
                  // 看不到的項目只隱藏連線，不重算路徑
                  if (path.style.opacity !== '0') path.style.opacity = '0';
                  continue;
                }
                const ex = fx + off.left + dot.offsetWidth / 2, ey = fy + top + dot.offsetHeight / 2;
                const d = L.mobile
                  ? `M${sx.toFixed(1)},${sy.toFixed(1)} C${sx.toFixed(1)},${((sy + ey) / 2).toFixed(1)} ${ex - 40},${ey} ${ex},${ey}`
                  : `M${sx.toFixed(1)},${sy.toFixed(1)} C${(sx + (ex - sx) * 0.55).toFixed(1)},${sy.toFixed(1)} ${(sx + (ex - sx) * 0.45).toFixed(1)},${ey} ${ex},${ey}`;
                path.setAttribute('d', d);
                if (path.style.opacity) path.style.opacity = '';
              }
            }
          }
        } else {
          fanKey = '';
        }
      } catch (e) {
        // 單格出錯不能讓整個場景停住
        console.error(e);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [ids, still]);

  // ── 鍵盤：Esc 逐層返回 ──
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || (e.target as HTMLElement)?.closest('input, textarea')) return;
      if (noteOpen) navigate(moduleHref(selected!));
      else if (selected) navigate('/');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [noteOpen, selected, navigate]);

  const selModule = modules.find(m => m.id === selected);
  const levelClass = noteOpen ? 'level-3' : selected ? 'level-2' : 'level-1';

  return (
    <div ref={stage} className={`stage ${levelClass}${size.w && size.w < 760 ? ' is-mobile' : ''}`}>
      <svg className="threads" aria-hidden>
        <defs>
          <filter id="thread-blur" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="3" /></filter>
        </defs>
        {ids.map(id => (
          <g key={id} ref={el => { el ? threadEls.current.set(id, el) : threadEls.current.delete(id); }}
            className="thread" style={{'--mc': styleOf(id).css} as React.CSSProperties}>
            <path className="thread-glow" filter="url(#thread-blur)" />
            {/* 白天模式的管道：陰影、管身、高光（夜間隱藏）。動畫迴圈會把同一條路徑寫進 g 底下所有 path */}
            <path className="tube-shadow" />
            <path className="tube-body" />
            <path className="tube-hl" />
            <path className="thread-core" />
            {/* 白天模式的脈衝：紙色隆起（含陰影）包著紅色膠囊，位置由動畫迴圈寫入 */}
            <path className="bulge-shadow" />
            <path className="bulge" />
            <path className="pulse-glow" />
            <path className="pulse-dot" />
            {/* 夜間模式的脈衝（CSS 動畫） */}
            <path className="thread-pulse" pathLength={100} />
          </g>
        ))}
        <Fade show={!!selected} id={selected ?? ''}>
          <g className="fan-threads">
            {fanNotes.map((n, i) => (
              <path key={`${selected}:${n.id}`} className={`fan-thread${n.id === noteId ? ' active' : ''}`}
                style={{'--mc': styleOf(selected).css, animationDelay: `${i * 18}ms`} as React.CSSProperties}
                ref={el => { el ? fanPaths.current.set(n.id, el) : fanPaths.current.delete(n.id); }} />
            ))}
          </g>
        </Fade>
      </svg>

      <div ref={orbEl} className="orb">
        <div className="orb-halo" />
        <canvas ref={orbCanvas} className="orb-video" aria-hidden />
        {/* 白天模式：光球外的白色厚框與紅色弧線（夜間隱藏） */}
        <div className="orb-rim" aria-hidden />
        <div className="orb-arcs" aria-hidden />
        <div className="orb-flash" />
        <div className="orb-title"><b>{meta.vaultName}</b><span>{meta.notes} 篇筆記</span></div>
        {/* 第 2、3 層時光球可回首頁：用真正的按鈕，鍵盤 Tab／Enter／空白鍵都可操作 */}
        {selected && <button className="orb-home" onClick={() => navigate('/')} aria-label="回到首頁" title="回到首頁" />}
      </div>

      {modules.map((m, i) => {
        const st = styleOf(m.id);
        return (
          <Fragment key={m.id}>
            <button ref={el => { el ? nodeEls.current.set(m.id, el) : nodeEls.current.delete(m.id); }}
              className={`node${m.id === selected ? ' selected' : ''}`}
              style={{'--mc': st.css} as React.CSSProperties}
              aria-label={`${m.label}：${m.count} 篇`} title={m.label}
              onClick={() => navigate(m.id === selected ? '/' : moduleHref(m.id))}>
              <canvas ref={el => { el ? nodeCanvases.current.set(m.id, el) : nodeCanvases.current.delete(m.id); }}
                className="node-video" style={{filter: st.filter, '--rot': `${(i * 137) % 360}deg`, '--flip': i % 2 ? -1 : 1} as React.CSSProperties} />
            </button>
            <div ref={el => { el ? labelEls.current.set(m.id, el) : labelEls.current.delete(m.id); }}
              className="node-label" style={{'--mc': st.css} as React.CSSProperties}>
              <b>{m.label}</b><span>{m.count}</span>
            </div>
          </Fragment>
        );
      })}

      <Fade show={!!selected} id={`${selected}/${noteOpen ? noteId : ''}`}>
        <nav className="crumbs" aria-label="目前位置">
          <button onClick={() => navigate('/')}>{meta.vaultName}</button>
          <span aria-hidden>›</span>
          {noteOpen
            ? <button onClick={() => navigate(moduleHref(selected!))} style={{color: styleOf(selected).css}}>{selModule?.label}</button>
            : <b style={{color: styleOf(selected).css}}>{selModule?.label}</b>}
          {noteOpen && <><span aria-hidden>›</span><b className="crumb-note">{noteTitle}</b></>}
        </nav>
      </Fade>

      <Fade show={!!selected} id={selected ?? ''}>
        {/* 切換模組時新舊清單同時存在：ref 只指向不是淡出中的那份 */}
        <div ref={el => {
          if (el && !el.classList.contains('leaving')) fanEl.current = el;
          return () => { if (fanEl.current === el) fanEl.current = null; };
        }} className="fan"
          style={selected && target.current ? {
            left: target.current.fan.x, top: target.current.fan.y, width: target.current.fan.w, height: target.current.fan.h
          } : undefined}>
          {selected && (
            <ul>
              {fanNotes.map((n, i) => (
                <li key={n.id} style={{'--d': `${i * 22}ms`} as React.CSSProperties}>
                  <button className={n.id === noteId ? 'active' : ''} onClick={() => navigate(moduleHref(selected, n.id))}
                    style={{'--mc': styleOf(selected).css} as React.CSSProperties}>
                    <span className="dot" ref={el => { el ? dotEls.current.set(n.id, el) : dotEls.current.delete(n.id); }} />
                    <span className="fan-title">{n.title}</span>
                    {n.broken > 0 && <span className="private-dot" title={`${n.broken} 條斷鏈`} aria-label={`${n.broken} 條斷鏈`} />}
                    {(degree.get(n.id) ?? 0) > 0 && <small>{degree.get(n.id)}</small>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Fade>

      <Fade show={noteOpen} id={noteId ?? ''}>
        <Analysis id={noteId ?? ''} onClose={() => navigate(moduleHref(selected!))}
          onOpen={(id, mod) => navigate(moduleHref(mod, id))} />
      </Fade>

      {/* 首頁版（統計 + 搜尋，置中）與側邊版（只有搜尋，左下角）切換時交叉淡化 */}
      <Fade show id={selected ? 'side' : 'home'}>
        <div className={`dock ${selected ? 'side' : 'home'}`}>
          {!selected && (
            <dl className="dock-stats">
              <div><dt>筆記</dt><dd>{meta.notes}</dd></div>
              <div><dt>連結</dt><dd>{meta.links}</dd></div>
              <div><dt>斷鏈</dt><dd className="warn"><Link href="/health">{meta.broken}</Link></dd></div>
              <div><dt>孤島</dt><dd className="warn"><Link href="/health">{meta.orphans}</Link></dd></div>
            </dl>
          )}
          <SearchBox className="dock-search" />
          {!selected && <p className="dock-hint">點擊節點展開 · Esc 返回上一層</p>}
        </div>
      </Fade>
    </div>
  );
}
