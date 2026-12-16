// 影片繪製器：<video> 隱藏在頁面角落負責播放，畫面逐格畫到一或多個 <canvas>。
// 好處：一支影片可同時供多個節點使用；部分內嵌瀏覽器解碼正常卻不合成 <video> 畫面，canvas 不受影響。

const BASE = import.meta.env.BASE_URL + 'media/';
// 只附 mp4（各瀏覽器都能播），安裝包比較小

let host: HTMLDivElement | null = null;
function videoHost() {
  if (!host) {
    host = document.createElement('div');
    host.className = 'video-host';
    host.setAttribute('aria-hidden', 'true');
    document.body.appendChild(host);
  }
  return host;
}

// 多個實例共用同一支影片時（例如每個模組節點），只下載一次，再以 blob URL 分給各個 <video>
const shared = new Map<string, Promise<string>>();
function sharedUrl(name: string): Promise<string> {
  let p = shared.get(name);
  if (!p) {
    const ext = 'mp4';
    p = fetch(`${BASE}${name}.${ext}`)
      .then(r => { if (!r.ok) throw new Error(`${r.status} ${name}.${ext}`); return r.blob(); })
      .then(b => URL.createObjectURL(b));
    // 失敗時清掉快取，下次可再試
    p.catch(() => shared.delete(name));
    shared.set(name, p);
  }
  return p;
}

export interface PainterOptions {
  loop: boolean;
  poster: string;
  /** false 時只顯示封面圖（減少動態效果） */
  play?: boolean;
  /** 從第幾秒開始播（超過片長會取餘數），讓共用同一素材的多個實例錯開 */
  startAt?: number;
  /** 播放速度，略為不同可讓多個實例隨時間自然錯開 */
  rate?: number;
  /** 與其他同名實例共用一次下載 */
  shared?: boolean;
}

export class VideoPainter {
  readonly video: HTMLVideoElement;
  private canvases = new Set<HTMLCanvasElement>();
  private poster = new Image();
  private raf = 0;
  private lastTime = -1;
  private dirty = true;
  private destroyed = false;
  private wantPlay = false;
  private srcReady: Promise<void>;
  private life = new AbortController();
  private failed!: Promise<void>;
  private markFailed: () => void = () => {};
  /** 分頁回到前景時，被瀏覽器暫停的循環影片自動續播 */
  private onVisible = () => {
    if (document.visibilityState === 'visible' && this.wantPlay && this.video.paused && !this.video.ended) this.play();
  };

  constructor(private name: string, private opts: PainterOptions) {
    const v = document.createElement('video');
    v.muted = true;
    v.defaultMuted = true;
    v.playsInline = true;
    v.loop = opts.loop;
    v.preload = opts.play === false ? 'none' : 'auto';
    v.setAttribute('muted', '');
    v.setAttribute('playsinline', '');
    // 所有來源都載入失敗時，Chrome 的 play() 會一直停在等待（不 resolve 也不 reject），
    // 所以另外監聽錯誤：最後一個 <source> 失敗代表全部失敗；blob 來源則看 <video> 的 error
    this.failed = new Promise(resolve => { this.markFailed = resolve; });
    v.addEventListener('error', () => this.markFailed());
    const useSources = () => {
      let last: HTMLSourceElement | null = null;
      for (const [ext, type] of [['mp4', 'video/mp4']]) {
        const s = document.createElement('source');
        s.src = `${BASE}${name}.${ext}`;
        s.type = type;
        v.appendChild(s);
        last = s;
      }
      last?.addEventListener('error', () => this.markFailed());
      v.load();
    };
    if (opts.shared && opts.play !== false) {
      this.srcReady = sharedUrl(name)
        .then(url => { if (!this.destroyed) v.src = url; })
        .catch(() => { if (!this.destroyed) useSources(); });
    } else {
      useSources();
      this.srcReady = Promise.resolve();
    }
    if (opts.rate) v.defaultPlaybackRate = v.playbackRate = opts.rate;
    if (opts.startAt) {
      v.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(v.duration) && v.duration > 0) v.currentTime = opts.startAt! % v.duration;
      }, {once: true});
    }
    videoHost().appendChild(v);
    this.video = v;
    this.poster.onload = () => { this.dirty = true; };
    this.poster.src = `${BASE}${opts.poster}.jpg`;
    document.addEventListener('visibilitychange', this.onVisible);
    this.tick();
  }

  /**
   * 開始播放；自動播放被擋或停用動態時回傳 false。
   * 頁面載入時若短暫處於隱藏狀態，Chrome 會以 AbortError 中斷無聲影片
   * （"video-only background media was paused to save power"），這種情況等頁面可見後重試。
   */
  async play(): Promise<boolean> {
    if (this.opts.play === false) return false;
    await this.srcReady;
    // 每次 await 之後都要確認尚未 destroy，避免對已移除的影片呼叫 play()
    for (let attempt = 0; attempt < 8 && !this.destroyed; attempt++) {
      if (document.visibilityState === 'hidden') await whenVisible(this.life.signal);
      if (this.destroyed) return false;
      try {
        const result = await Promise.race([this.video.play().then(() => 'ok' as const), this.failed.then(() => 'failed' as const)]);
        if (this.destroyed) return false;
        if (result === 'failed') {
          console.warn(`[media] ${this.name} 載入失敗，改顯示封面`);
          return false;
        }
        this.wantPlay = true;
        return true;
      } catch (e) {
        const err = e as Error;
        if (err.name !== 'AbortError') {
          console.warn(`[media] ${this.name} 無法播放：${err.name} ${err.message}`);
          return false;
        }
        await sleep(200 + attempt * 150, this.life.signal);
      }
    }
    return false;
  }

  attach(canvas: HTMLCanvasElement) {
    this.canvases.add(canvas);
    this.dirty = true;
    return () => { this.canvases.delete(canvas); };
  }

  destroy() {
    this.destroyed = true;
    this.life.abort(); // 取消 play() 中等待前景或重試的流程，並移除其監聽
    document.removeEventListener('visibilitychange', this.onVisible);
    cancelAnimationFrame(this.raf);
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.replaceChildren();
    this.video.load();
    this.video.remove();
  }

  private tick = () => {
    if (this.destroyed) return;
    const v = this.video;
    const ready = this.opts.play !== false && v.readyState >= 2 && v.videoWidth > 0;
    if (ready && v.currentTime !== this.lastTime) { this.lastTime = v.currentTime; this.dirty = true; }
    if (this.dirty) {
      const src: CanvasImageSource | null = ready ? v : this.poster.complete && this.poster.naturalWidth ? this.poster : null;
      if (src) {
        const sw = ready ? v.videoWidth : this.poster.naturalWidth;
        const sh = ready ? v.videoHeight : this.poster.naturalHeight;
        for (const c of this.canvases) paintCover(c, src, sw, sh);
        this.dirty = false;
      }
    }
    this.raf = requestAnimationFrame(this.tick);
  };
}

/** 等到頁面可見；signal 中止時立即結束並移除監聽 */
const whenVisible = (signal: AbortSignal) => new Promise<void>(resolve => {
  if (signal.aborted) return resolve();
  const done = () => {
    document.removeEventListener('visibilitychange', on);
    signal.removeEventListener('abort', done);
    resolve();
  };
  const on = () => { if (document.visibilityState !== 'hidden') done(); };
  document.addEventListener('visibilitychange', on);
  signal.addEventListener('abort', done);
});

const sleep = (ms: number, signal: AbortSignal) => new Promise<void>(resolve => {
  if (signal.aborted) return resolve();
  const t = setTimeout(() => { signal.removeEventListener('abort', stop); resolve(); }, ms);
  const stop = () => { clearTimeout(t); resolve(); };
  signal.addEventListener('abort', stop, {once: true});
});

/** 以 cover 方式畫滿 canvas，並依顯示大小調整解析度（上限 2 倍） */
function paintCover(c: HTMLCanvasElement, src: CanvasImageSource, sw: number, sh: number) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = Math.max(1, Math.round(c.clientWidth * dpr));
  const h = Math.max(1, Math.round(c.clientHeight * dpr));
  if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
  const ctx = c.getContext('2d');
  if (!ctx) return;
  const scale = Math.max(w / sw, h / sh);
  const dw = sw * scale, dh = sh * scale;
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(src, (w - dw) / 2, (h - dh) / 2, dw, dh);
}
