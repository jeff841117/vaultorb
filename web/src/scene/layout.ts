// 三層場景的目標位置。動畫迴圈每格把目前位置往這裡逼近。
//   第 1 層（首頁）：光球置中，模組節點環繞
//   第 2 層（模組）：光球退到左側，選中的節點在旁邊，筆記如傘骨展開在右
//   第 3 層（筆記）：同第 2 層，右側讓出分析欄

export interface Box { x: number; y: number; size: number; o: number }
export interface NodeBox extends Box { label: number }
export interface FanBox { x: number; y: number; w: number; h: number; o: number }

export interface Layout {
  mobile: boolean;
  orb: Box;
  nodes: Record<string, NodeBox>;
  fan: FanBox;
}

export const PANEL_WIDTH = 400;
const TOPBAR_HEIGHT = 56;
/** 第 1 層底部統計＋搜尋面板占用的高度（含與畫面底部的間距） */
const DOCK_RESERVE = 184;
const DOCK_RESERVE_MOBILE = 140;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** 第 2、3 層：筆記清單的最小寬度、光球的最小直徑 */
const FAN_MIN = 220;
const ORB_MIN = 96;
/** 清單左緣 fanX = 光球直徑 × FAN_X_RATIO + FAN_X_BASE（光球中心 0.62、半徑 0.5、選中節點 0.62 倍的 0.7 與 0.5，再加固定間距） */
const FAN_X_RATIO = 0.62 + 0.5 + 0.62 * 0.7 + 0.62 * 0.5;
const FAN_X_BASE = 12 + 90;

export function computeLayout(w: number, h: number, ids: string[], selected: string | null, noteOpen: boolean): Layout {
  const mobile = w < 760;
  const nodes: Record<string, NodeBox> = {};
  const hiddenFan: FanBox = {x: w, y: 0, w: 0, h, o: 0};

  if (!selected) {
    // 上方留給頂列、下方留給統計與搜尋面板（.dock），光球與節點排在中間的空間
    const top = TOPBAR_HEIGHT, bottom = h - (mobile ? DOCK_RESERVE_MOBILE : DOCK_RESERVE);
    const avail = Math.max(240, bottom - top);
    const orbSize = mobile ? clamp(Math.min(w * 0.62, avail * 0.42), 150, 320) : clamp(Math.min(w, avail * 1.25) * 0.5, 240, 540);
    const cx = w / 2, cy = top + avail / 2;
    const size = mobile ? clamp(orbSize * 0.42, 64, 120) : clamp(orbSize * 0.38, 100, 190);
    const rx = mobile ? w * 0.36 : Math.min(w * 0.36, orbSize * 1.35);
    // 上下節點連同下方標籤（約 26px）都要留在可用範圍內
    const ry = Math.max(orbSize * 0.55, Math.min(avail / 2 - size / 2 - 26, mobile ? avail * 0.4 : orbSize * 0.78));
    ids.forEach((id, i) => {
      const a = -Math.PI / 2 + (i / ids.length) * Math.PI * 2 + (ids.length % 2 ? 0 : Math.PI / ids.length);
      nodes[id] = {x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry, size, o: 1, label: 1};
    });
    return {mobile, orb: {x: cx, y: cy, size: orbSize, o: 1}, nodes, fan: hiddenFan};
  }

  if (mobile) {
    const orb = {x: 56, y: 112, size: 96, o: 1};
    const others = ids.filter(id => id !== selected);
    ids.forEach(id => {
      if (id === selected) nodes[id] = {x: 140, y: 112, size: 80, o: 1, label: 0};
      else {
        const i = others.indexOf(id);
        nodes[id] = {x: w - 24 - (others.length - 1 - i) * 36, y: 112, size: 32, o: 0.75, label: 0};
      }
    });
    return {mobile, orb, nodes, fan: {x: 12, y: 168, w: w - 24, h: h - 176, o: 1}};
  }

  const panel = noteOpen ? PANEL_WIDTH + 24 : 0;
  // 視窗不夠寬時先縮小光球，讓清單留在分析欄左邊
  const fit = (w - panel - 24 - FAN_MIN - FAN_X_BASE) / FAN_X_RATIO;
  const orbSize = Math.max(ORB_MIN, Math.min(clamp(h * (noteOpen ? 0.3 : 0.36), 170, 320), fit));
  const orb = {x: orbSize * 0.62 + 12, y: h * 0.5, size: orbSize, o: 1};
  const selSize = orbSize * 0.62;
  const sel = {x: orb.x + orbSize * 0.5 + selSize * 0.7, y: h * 0.5, size: selSize, o: 1, label: 1};
  // 其他模組縮小排在光球周圍的左半圈，點擊可切換
  const others = ids.filter(id => id !== selected);
  others.forEach((id, i) => {
    const a = Math.PI / 2 + ((i + 1) / (others.length + 1)) * Math.PI;
    const r = orbSize * 0.62;
    nodes[id] = {x: orb.x + Math.cos(a) * r * 0.75, y: orb.y + Math.sin(a) * r * 1.15, size: orbSize * 0.24, o: 0.7, label: 0};
  });
  nodes[selected] = sel;
  const fanX = sel.x + selSize * 0.5 + 90;
  const fanW = clamp(w - panel - fanX - 24, FAN_MIN, 380);
  // 超寬畫面：整組（光球、節點、清單）在分析欄以外的空間置中，不要擠在左邊。
  // 光球縮到最小還是放不下時整組往左移（光球部分移出畫面），清單一定完整留在分析欄左邊
  const room = w - panel - (fanX + fanW) - 24;
  const shift = room >= 0 ? room / 2 : room;
  orb.x += shift;
  for (const id of ids) nodes[id].x += shift;
  return {mobile, orb, nodes, fan: {x: fanX + shift, y: 72, w: fanW, h: h - 96, o: 1}};
}
