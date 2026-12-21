// ============================================================
// 地圖實體物件（障礙物）系統
// 樹木 / 巨石 / 山丘 / 城堡城牆 / 營帳 / 柵欄 / 木箱等不再只是裝飾：
// 具有實體足跡（橢圓碰撞體），玩家、敵人、菁英、Boss 都不可穿越、需要繞路。
//
// 設計要點：
// - 確定性散布：以宏觀格（340px）+ hash 決定位置/種類，同一地點永遠同一物件，
//   不需存檔、捲動不閃爍；密度適中維持清爽場景（約每格 50% 有物件，主題種子使各關布局不同）。
// - 出生點（0,0）周圍淨空、避開道路中線，避免開局被擋或物件壓在路上。
// - 碰撞：橢圓足跡（ry 壓扁符合俯視透視），推出解析 = 沿牆滑行（slide）。
// - 敵人避障：前方探測 + 切線轉向（steerAround），配合滑牆不會卡死在物件後。
// - 高度分級：high（城堡/城牆/山丘/巨石/塔/船）擋箭矢與衝鋒；
    //   mid（樹幹/營帳）擋直射箭矢；low（柵欄/木箱/草垛…）只擋移動，技能可越過。
// - 小型地面裝飾（草、花、碎石、水窪）在 engine 繪製，可自由穿越。
// ============================================================

export type ObstacleKind =
  | "tree" | "maple" | "rock" | "hill" | "castle" | "wall" | "tower"
  | "tent" | "hay" | "fence" | "banner" | "flag" | "brazier"
  | "barrel" | "crate" | "sail" | "reed" | "signpost";

export type ObstacleHeight = "high" | "mid" | "low" | "none";
export const HEIGHT_RANK: Record<ObstacleHeight, number> = { none: 0, low: 1, mid: 2, high: 3 };

export interface Collider { cx: number; cy: number; rx: number; ry: number }
export interface Obstacle {
  kind: ObstacleKind;
  /** 世界座標：物件底部中心（排序與繪製錨點） */
  x: number; y: number;
  seed: number; scale: number; variant: number;
  height: ObstacleHeight;
  colliders: Collider[];
  /** 包圍半徑（粗篩用） */
  boundR: number;
  /** 繪製寬高（遮擋判定用） */
  drawW: number; drawH: number;
}

interface KindDef {
  height: ObstacleHeight;
  colliders: [number, number, number, number][]; // cx, cy, rx, ry（未縮放）
  drawW: number; drawH: number;
  scaleMin: number; scaleMax: number;
}

export const OBSTACLE_DEFS: Record<ObstacleKind, KindDef> = {
  // 樹：只有樹幹是實體，樹冠可從下方走過邊緣（角色在後方時樹冠半透明）
  tree:     { height: "mid",  colliders: [[0, 3, 13, 9]], drawW: 104, drawH: 104, scaleMin: 0.92, scaleMax: 1.26 },
  maple:    { height: "mid",  colliders: [[0, 3, 13, 9]], drawW: 104, drawH: 104, scaleMin: 0.92, scaleMax: 1.26 },
  rock:     { height: "high", colliders: [[0, 2, 37, 24]], drawW: 104, drawH: 88, scaleMin: 0.9, scaleMax: 1.3 },
  hill:     { height: "high", colliders: [[0, 6, 74, 43]], drawW: 208, drawH: 142, scaleMin: 0.92, scaleMax: 1.22 },
  castle:   { height: "high", colliders: [[0, 4, 60, 33], [-60, 8, 25, 20], [60, 8, 25, 20]], drawW: 228, drawH: 208, scaleMin: 0.94, scaleMax: 1.12 },
  wall:     { height: "high", colliders: [[-52, 3, 31, 20], [0, 3, 33, 21], [52, 3, 31, 20]], drawW: 188, drawH: 104, scaleMin: 0.94, scaleMax: 1.14 },
  tower:    { height: "high", colliders: [[0, 3, 31, 22]], drawW: 104, drawH: 162, scaleMin: 0.94, scaleMax: 1.16 },
  tent:     { height: "mid",  colliders: [[0, 3, 37, 22]], drawW: 104, drawH: 92, scaleMin: 0.94, scaleMax: 1.18 },
  hay:      { height: "low",  colliders: [[0, 3, 27, 17]], drawW: 72, drawH: 64, scaleMin: 0.92, scaleMax: 1.2 },
  fence:    { height: "low",  colliders: [[-30, 1, 19, 10], [0, 1, 19, 10], [30, 1, 19, 10]], drawW: 100, drawH: 48, scaleMin: 0.95, scaleMax: 1.1 },
  banner:   { height: "low",  colliders: [[0, 5, 8, 6]], drawW: 56, drawH: 84, scaleMin: 0.95, scaleMax: 1.12 },
  flag:     { height: "low",  colliders: [[0, 5, 8, 6]], drawW: 56, drawH: 84, scaleMin: 0.95, scaleMax: 1.12 },
  brazier:  { height: "low",  colliders: [[0, 3, 15, 11]], drawW: 52, drawH: 64, scaleMin: 0.95, scaleMax: 1.14 },
  barrel:   { height: "low",  colliders: [[0, 3, 15, 11]], drawW: 44, drawH: 44, scaleMin: 0.94, scaleMax: 1.18 },
  crate:    { height: "low",  colliders: [[0, 3, 21, 15]], drawW: 56, drawH: 52, scaleMin: 0.94, scaleMax: 1.2 },
  sail:     { height: "high", colliders: [[-27, 5, 25, 14], [10, 5, 29, 15]], drawW: 120, drawH: 116, scaleMin: 0.94, scaleMax: 1.16 },
  reed:     { height: "none", colliders: [], drawW: 64, drawH: 56, scaleMin: 0.92, scaleMax: 1.24 },
  signpost: { height: "low",  colliders: [[0, 5, 7, 6]], drawW: 64, drawH: 64, scaleMin: 0.95, scaleMax: 1.1 },
};

/** 各關卡主題的物件組（權重）：主題鮮明、數量適中不擋視線 */
const THEME_KINDS: Record<string, [ObstacleKind, number][]> = {
  field:    [["tree", 30], ["rock", 14], ["hill", 10], ["tent", 12], ["hay", 10], ["fence", 10], ["banner", 7], ["crate", 7], ["castle", 3]],
  fortress: [["castle", 13], ["wall", 20], ["tower", 12], ["rock", 10], ["hill", 6], ["brazier", 14], ["flag", 10], ["barrel", 8], ["crate", 8]],
  river:    [["sail", 16], ["reed", 20], ["rock", 14], ["tree", 12], ["hill", 6], ["brazier", 10], ["banner", 8], ["crate", 8], ["tent", 6]],
  road:     [["tree", 24], ["rock", 14], ["hill", 12], ["fence", 14], ["hay", 10], ["signpost", 8], ["banner", 8], ["tent", 10]],
  autumn:   [["maple", 30], ["rock", 14], ["hill", 12], ["crate", 10], ["brazier", 10], ["banner", 10], ["tent", 8], ["castle", 6]],
};

export const OBSTACLE_CELL = 340;
const PRESENCE = 0.5; // 每格出現物件機率（清爽密度：手機畫面約 1-2 個、桌機約 5-6 個）
const SPAWN_CLEAR_R = 300; // 出生點淨空半徑

function hash2(x: number, y: number): number {
  // splitmix 風格整數 hash：格座標乘常數後分布均勻（密度/種類權重才準確）
  let h = Math.imul(x | 0, 0x9e3779b1) ^ Math.imul(y | 0, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

// 快取：格 → 物件（或 null）。有上限，避免長局無限累積。
const cache = new Map<string, Obstacle | null>();
const CACHE_CAP = 720;

/** 主題種子：不同關卡物件布局不同（不只是換種類） */
function themeSeed(theme: string): number {
  let s = 0;
  for (let i = 0; i < theme.length; i++) s = (Math.imul(s, 31) + theme.charCodeAt(i)) | 0;
  return s % 997;
}

function buildObstacle(theme: string, gx: number, gy: number): Obstacle | null {
  const ts = themeSeed(theme);
  const hx = gx + ts, hy = gy - ts; // 種子只進 hash，世界座標仍用原格
  const h1 = hash2(hx * 7 + 101, hy * 13 - 57);
  if (h1 >= PRESENCE) return null;
  const kinds = THEME_KINDS[theme] ?? THEME_KINDS["field"]!;
  let total = 0;
  for (const [, w] of kinds) total += w;
  let r = hash2(hx - 31, hy * 3 + 17) * total;
  let kind: ObstacleKind = kinds[0]![0];
  for (const [k, w] of kinds) { r -= w; if (r <= 0) { kind = k; break; } }
  const def = OBSTACLE_DEFS[kind];
  const h2 = hash2(hx * 3 - 7, hy * 11 + 29);
  const h3 = hash2(hx * 17 + 43, hy - 19);
  const h4 = hash2(hx - 53, hy * 7 + 71);
  const scale = def.scaleMin + h4 * (def.scaleMax - def.scaleMin);
  let x = gx * OBSTACLE_CELL + OBSTACLE_CELL / 2 + (h2 - 0.5) * 150;
  let y = gy * OBSTACLE_CELL + OBSTACLE_CELL / 2 + (h3 - 0.5) * 150;
  // 避開道路中線（道路在 648 + k*1296，寬 84）：物件不壓路，道路保持可通行地標
  const roadGap = 1296;
  const roadOff = (v: number) => ((v - 648) % roadGap + roadGap * 1.5) % roadGap - roadGap / 2;
  const ox = roadOff(x), oy = roadOff(y);
  if (Math.abs(ox) < 78) x += (ox >= 0 ? 1 : -1) * (78 - Math.abs(ox) + 14);
  if (Math.abs(oy) < 78) y += (oy >= 0 ? 1 : -1) * (78 - Math.abs(oy) + 14);
  const colliders: Collider[] = def.colliders.map(([cx, cy, rx, ry]) => ({
    cx: x + cx * scale, cy: y + cy * scale, rx: rx * scale, ry: ry * scale,
  }));
  let boundR = 30 * scale;
  for (const c of colliders) {
    boundR = Math.max(boundR, Math.hypot(c.cx - x, c.cy - y) + Math.max(c.rx, c.ry));
  }
  // 出生點淨空：開局周圍不放實體物件
  if (def.height !== "none" && Math.hypot(x, y) < SPAWN_CLEAR_R + boundR) return null;
  return {
    kind, x, y, seed: h1 * 100 + h2 * 10 + h3, scale,
    variant: Math.floor(hash2(hx * 23 - 3, hy * 29 + 5) * 3),
    height: def.height, colliders, boundR,
    drawW: def.drawW * scale, drawH: def.drawH * scale,
  };
}

export function obstacleAtCell(theme: string, gx: number, gy: number): Obstacle | null {
  const key = `${theme}:${gx},${gy}`;
  const hit = cache.get(key);
  if (hit !== undefined) return hit;
  const ob = buildObstacle(theme, gx, gy);
  if (cache.size >= CACHE_CAP) {
    // 淘汰最舊的一批（Map 保持插入序）
    let n = 0;
    for (const k of cache.keys()) { cache.delete(k); if (++n >= 180) break; }
  }
  cache.set(key, ob);
  return ob;
}

/** 矩形範圍內的物件（繪製用；自動向外擴一格涵蓋大型物件） */
export function obstaclesInRect(theme: string, x0: number, y0: number, x1: number, y1: number, out: Obstacle[]): Obstacle[] {
  out.length = 0;
  const pad = 150;
  const gx0 = Math.floor((x0 - pad) / OBSTACLE_CELL), gx1 = Math.floor((x1 + pad) / OBSTACLE_CELL);
  const gy0 = Math.floor((y0 - pad) / OBSTACLE_CELL), gy1 = Math.floor((y1 + pad) / OBSTACLE_CELL);
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gy = gy0; gy <= gy1; gy++) {
      const ob = obstacleAtCell(theme, gx, gy);
      if (ob && ob.x + ob.boundR >= x0 - 60 && ob.x - ob.boundR <= x1 + 60 &&
          ob.y + 40 >= y0 - 60 && ob.y - ob.drawH <= y1 + 60) out.push(ob);
    }
  }
  return out;
}

/** 點附近的實體物件（碰撞/避障用） */
export function obstaclesNear(theme: string, x: number, y: number, r: number, out: Obstacle[]): Obstacle[] {
  out.length = 0;
  const reach = r + 130; // 最大物件包圍半徑約 120
  const gx0 = Math.floor((x - reach) / OBSTACLE_CELL), gx1 = Math.floor((x + reach) / OBSTACLE_CELL);
  const gy0 = Math.floor((y - reach) / OBSTACLE_CELL), gy1 = Math.floor((y + reach) / OBSTACLE_CELL);
  for (let gx = gx0; gx <= gx1; gx++) {
    for (let gy = gy0; gy <= gy1; gy++) {
      const ob = obstacleAtCell(theme, gx, gy);
      if (!ob || ob.colliders.length === 0) continue;
      const dx = ob.x - x, dy = ob.y - y;
      const rr = ob.boundR + r;
      if (dx * dx + dy * dy <= rr * rr) out.push(ob);
    }
  }
  return out;
}

const scratch: Obstacle[] = [];

/** 角色足跡擴張：x 方向近乎全半徑、y 方向壓扁（俯視透視，腳底判定） */
function expanded(c: Collider, radius: number): { rx: number; ry: number } {
  return { rx: c.rx + radius * 0.92, ry: c.ry + radius * 0.66 };
}

export interface ResolveResult { hit: boolean; hitHigh: boolean; nx: number; ny: number; depth: number }

/**
 * 把位置推出所有實體物件（就地修改 pos）。推出方向即滑牆法線，
 * 連續幀呼叫自然形成沿物件邊緣滑行繞路。
 */
export function resolveCollisions(theme: string, pos: { x: number; y: number }, radius: number): ResolveResult {
  const res: ResolveResult = { hit: false, hitHigh: false, nx: 0, ny: -1, depth: 0 };
  for (let iter = 0; iter < 2; iter++) {
    let pushed = false;
    for (const ob of obstaclesNear(theme, pos.x, pos.y, radius + 8, scratch)) {
      for (const c of ob.colliders) {
        const { rx, ry } = expanded(c, radius);
        const dx = pos.x - c.cx, dy = pos.y - c.cy;
        const q = (dx * dx) / (rx * rx) + (dy * dy) / (ry * ry);
        if (q >= 1) continue;
        let nx: number, ny: number, depth: number;
        if (q < 1e-6) {
          // 正中心：向上推出
          pos.y = c.cy - ry;
          nx = 0; ny = -1; depth = ry;
        } else {
          const f = 1 / Math.sqrt(q);
          pos.x = c.cx + dx * f;
          pos.y = c.cy + dy * f;
          const gx = dx / (rx * rx), gy = dy / (ry * ry);
          const gl = Math.hypot(gx, gy) || 1;
          nx = gx / gl; ny = gy / gl;
          depth = (1 - Math.sqrt(q)) * Math.min(rx, ry);
        }
        pushed = true;
        res.hit = true;
        if (ob.height === "high") res.hitHigh = true;
        if (depth >= res.depth) { res.depth = depth; res.nx = nx; res.ny = ny; }
      }
    }
    if (!pushed) break;
  }
  return res;
}

/** 點是否落在實體物件內（生成保護用）；minHeight 可限定高度 */
export function pointBlocked(theme: string, x: number, y: number, radius: number, minHeight: ObstacleHeight = "low"): boolean {
  const minRank = HEIGHT_RANK[minHeight];
  for (const ob of obstaclesNear(theme, x, y, radius + 8, scratch)) {
    if (HEIGHT_RANK[ob.height] < minRank) continue;
    for (const c of ob.colliders) {
      const { rx, ry } = expanded(c, radius);
      const dx = x - c.cx, dy = y - c.cy;
      if ((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry) < 1) return true;
    }
  }
  return false;
}

/** 線段是否被指定高度以上的物件擋住（箭矢/視線判定，解析式線段-橢圓相交） */
export function segmentBlocked(
  theme: string, x1: number, y1: number, x2: number, y2: number,
  minHeight: ObstacleHeight, radius = 0,
): boolean {
  const minRank = HEIGHT_RANK[minHeight];
  const mx = (x1 + x2) / 2, my = (y1 + y2) / 2;
  const halfLen = Math.hypot(x2 - x1, y2 - y1) / 2;
  for (const ob of obstaclesNear(theme, mx, my, halfLen + 8, scratch)) {
    if (HEIGHT_RANK[ob.height] < minRank) continue;
    for (const c of ob.colliders) {
      const rx = c.rx + radius, ry = c.ry + radius * 0.8;
      // 變換到單位圓空間解二次方程
      const ax = (x1 - c.cx) / rx, ay = (y1 - c.cy) / ry;
      const bx = (x2 - c.cx) / rx - ax, by = (y2 - c.cy) / ry - ay;
      const A = bx * bx + by * by;
      if (A < 1e-9) continue;
      const B = 2 * (ax * bx + ay * by);
      const C = ax * ax + ay * ay - 1;
      const disc = B * B - 4 * A * C;
      if (disc < 0) continue;
      const sq = Math.sqrt(disc);
      const t1 = (-B - sq) / (2 * A), t2 = (-B + sq) / (2 * A);
      // 起點在物件內（C<0）不算被擋：避免貼牆射擊被自己擋下
      if (C >= 0 && t1 >= 0 && t1 <= 1) return true;
      if (C < 0 && t2 > 0.92 && t2 <= 1.0001) return true;
    }
  }
  return false;
}

/** 找附近可站立的空點（敵人/寶石/寶箱不生成在物件內） */
export function findClearPoint(theme: string, x: number, y: number, radius: number): { x: number; y: number } {
  if (!pointBlocked(theme, x, y, radius)) return { x, y };
  const baseA = hash2(Math.round(x), Math.round(y)) * Math.PI * 2;
  for (let ring = 1; ring <= 10; ring++) {
    const dist = ring * 26;
    const steps = 10 + ring * 2;
    for (let i = 0; i < steps; i++) {
      const a = baseA + (i / steps) * Math.PI * 2;
      const nx = x + Math.cos(a) * dist, ny = y + Math.sin(a) * dist;
      if (!pointBlocked(theme, nx, ny, radius)) return { x: nx, y: ny };
    }
  }
  const pos = { x, y };
  resolveCollisions(theme, pos, radius);
  return pos;
}

/**
 * 敵人避障轉向：朝目標移動時若前方有實體物件，回傳切線方向的轉向向量
 * （呼叫端加到期望速度上）。配合 resolveCollisions 滑牆，敵人會繞著
 * 物件邊緣走而不是頂著牆卡死；sideSeed 決定正對時往哪邊繞（避免抖動）。
 */
export function steerAround(
  theme: string, x: number, y: number, radius: number,
  dirX: number, dirY: number, sideSeed: number,
): { x: number; y: number } {
  // 只採最強的一個避障向量：多物件夾角（如城堡+塔）時兩邊切線互相抵消會卡死，
  // 以最接近的物件為準繞行，其餘靠滑牆推出處理。
  let ax = 0, ay = 0, bestStrength = 0;
  const probeFar = radius + 86;
  for (const ob of obstaclesNear(theme, x, y, probeFar, scratch)) {
    for (const c of ob.colliders) {
      const { rx, ry } = expanded(c, radius);
      const dx = x - c.cx, dy = y - c.cy;
      const q = Math.sqrt((dx * dx) / (rx * rx) + (dy * dy) / (ry * ry));
      // 表面距離近似：q=1 在表面；只在探測範圍內反應
      const surfDist = (q - 1) * Math.min(rx, ry);
      if (surfDist > probeFar) continue;
      // 法線（由物件指向敵人）
      let nx = dx / (rx * rx), ny = dy / (ry * ry);
      const nl = Math.hypot(nx, ny);
      if (nl < 1e-6) continue;
      nx /= nl; ny /= nl;
      const headingInto = -(dirX * nx + dirY * ny); // >0 表示正朝物件走
      if (headingInto <= 0.08 && surfDist > 6) continue; // 沒朝它走且不在牆邊：不干擾
      // 切線：選與期望方向較一致的一邊；正對（兩邊等距）用 sideSeed 定向
      let tx = -ny, ty = nx;
      const align = tx * dirX + ty * dirY;
      if (align < -0.12 || (Math.abs(align) <= 0.12 && sideSeed < 0)) { tx = -tx; ty = -ty; }
      const proximity = Math.max(0, 1 - Math.max(0, surfDist) / probeFar);
      const strength = (0.55 + proximity * 1.5) * Math.max(0.35, headingInto);
      if (strength > bestStrength) {
        bestStrength = strength;
        ax = tx * strength + nx * proximity * 0.55;
        ay = ty * strength + ny * proximity * 0.55;
      }
    }
  }
  return { x: ax, y: ay };
}
