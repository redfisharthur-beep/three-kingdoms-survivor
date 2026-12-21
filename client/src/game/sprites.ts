// ============================================================
// 角色精靈（Canvas 程式繪圖，水墨工筆 × 寫意：墨線描邊、皴法衣紋、魚鱗甲、飛白筆觸、勢力彩色點綴）
// 美術同樣資料驅動：
// - 武將以 data.ts 的 colors / style / visual（motif、cape、glow、bulk）定義
// - 敵人以 content.ts 的 color / trim / behavior / visual.motif 定義
// - Boss 以 content.ts 的 visual.motif 定義專屬造型
// 新增角色沿用既有 style / motif 即可上線；全新造型在此加一個分支。
// 一般敵人使用預渲染精靈快取（依朝向、步態幀、攻擊/受傷狀態），
// 同屏大量敵人時避免每幀重跑向量繪圖；武將、精英與 Boss 即時繪製以保留細節。
// ============================================================
import type { HeroDef } from "./data";
import type { EnemyDef, BossDef } from "./content";

type Ctx = CanvasRenderingContext2D;
// 舊版 Android WebView 無 ctx.roundRect：補 polyfill，避免每幀拋錯導致畫面卡死
if (typeof CanvasRenderingContext2D !== "undefined" && !CanvasRenderingContext2D.prototype.roundRect) {
  CanvasRenderingContext2D.prototype.roundRect = function (this: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r?: number | DOMPointInit | Iterable<number | DOMPointInit>) {
    const rad = Math.min(typeof r === "number" ? r : 0, Math.abs(w) / 2, Math.abs(h) / 2);
    this.moveTo(x + rad, y);
    this.arcTo(x + w, y, x + w, y + h, rad);
    this.arcTo(x + w, y + h, x, y + h, rad);
    this.arcTo(x, y + h, x, y, rad);
    this.arcTo(x, y, x + w, y, rad);
    this.closePath();
    return this;
  } as typeof CanvasRenderingContext2D.prototype.roundRect;
}
// 畫質等級（引擎依裝置/幀耗時設定）：影響精靈快取大小、超取樣與陰影成本
let spriteQuality: 0 | 1 | 2 = 0;
export function setSpriteQuality(q: 0 | 1 | 2) {
  if (q === spriteQuality && spriteCache.size > 0) return;
  spriteQuality = q;
  for (const cv of spriteCache.values()) { cv.width = 0; cv.height = 0; }
  spriteCache.clear();
}
const TAU = Math.PI * 2;
const OUTLINE = "rgba(35,29,24,0.62)"; // 濃墨描邊
const OUTLINE_SOFT = "rgba(35,29,24,0.34)"; // 淡墨描邊

export interface SpriteMotion {
  /** 連續時間（秒），用於披風、絲帶、光暈等次級動畫 */
  time?: number;
  /** 攻擊脈衝 0..1（1 為剛出手，衰減至 0） */
  attack?: number;
  /** 受傷脈衝 0..1（擠壓與抖動） */
  hurt?: number;
  moving?: boolean;
  portrait?: boolean;
  enraged?: boolean;
}

// ---------- 色彩工具 ----------
function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const v = h.length === 3 ? h.split("").map((ch) => ch + ch).join("") : h.padEnd(6, "0");
  return [parseInt(v.slice(0, 2), 16) || 0, parseInt(v.slice(2, 4), 16) || 0, parseInt(v.slice(4, 6), 16) || 0];
}
function shade(hex: string, amt: number): string {
  const [r, g, b] = hexRgb(hex);
  const t = amt < 0 ? 0 : 255;
  const p = Math.abs(amt);
  const f = (v: number) => Math.round(v + (t - v) * p);
  return `rgb(${f(r)},${f(g)},${f(b)})`;
}
function alpha(hex: string, a: number): string {
  if (hex.startsWith("rgba")) return hex;
  const [r, g, b] = hexRgb(hex);
  return `rgba(${r},${g},${b},${a})`;
}
function vgrad(c: Ctx, y0: number, y1: number, top: string, bottom: string): CanvasGradient {
  const g = c.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  return g;
}

// ---------- 基礎形狀 ----------
function circle(c: Ctx, x: number, y: number, r: number, fill: string | CanvasGradient, stroke = false) {
  c.fillStyle = fill;
  c.beginPath(); c.arc(x, y, r, 0, TAU); c.fill();
  if (stroke) { c.strokeStyle = OUTLINE; c.lineWidth = 1.4; c.stroke(); }
}
function ellipse(c: Ctx, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, rot = 0) {
  c.fillStyle = fill;
  c.beginPath(); c.ellipse(x, y, rx, ry, rot, 0, TAU); c.fill();
}
function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string | CanvasGradient, stroke = false) {
  c.fillStyle = fill;
  c.beginPath(); c.roundRect(x, y, w, h, r); c.fill();
  if (stroke) { c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke(); }
}
function line(c: Ctx, x1: number, y1: number, x2: number, y2: number, color: string, width: number) {
  c.strokeStyle = color; c.lineWidth = width; c.lineCap = "round";
  c.beginPath(); c.moveTo(x1, y1); c.lineTo(x2, y2); c.stroke();
}
function curve(c: Ctx, x1: number, y1: number, cx: number, cy: number, x2: number, y2: number, color: string, width: number) {
  c.strokeStyle = color; c.lineWidth = width; c.lineCap = "round";
  c.beginPath(); c.moveTo(x1, y1); c.quadraticCurveTo(cx, cy, x2, y2); c.stroke();
}
/** 飛白筆觸：兩端尖、中段濃的毛筆線，尾段留白斷續（水墨寫意） */
function brushStroke(c: Ctx, x1: number, y1: number, cx: number, cy: number, x2: number, y2: number, color: string, width: number) {
  const segs = 9;
  c.lineCap = "round";
  let px = x1, py = y1;
  for (let i = 1; i <= segs; i++) {
    const t = i / segs, u = 1 - t;
    const x = u * u * x1 + 2 * u * t * cx + t * t * x2;
    const y = u * u * y1 + 2 * u * t * cy + t * t * y2;
    const taper = Math.sin(Math.min(1, t * 1.15) * Math.PI * 0.82);
    c.strokeStyle = color;
    c.globalAlpha = (t > 0.72 && i % 2 === 0 ? 0.45 : 1) * (0.35 + taper * 0.65);
    c.lineWidth = Math.max(0.5, width * taper);
    c.beginPath(); c.moveTo(px, py); c.lineTo(x, y); c.stroke();
    px = x; py = y;
  }
  c.globalAlpha = 1;
}
/** 墨色暈染：由上而下漸濃的淡墨罩染（衣紋/披風下襬） */
function inkWash(c: Ctx, y0: number, y1: number, strength = 0.20) {
  const g = c.createLinearGradient(0, y0, 0, y1);
  g.addColorStop(0, "rgba(35,29,24,0)");
  g.addColorStop(0.55, `rgba(35,29,24,${strength * 0.45})`);
  g.addColorStop(1, `rgba(35,29,24,${strength})`);
  c.fillStyle = g;
  c.fillRect(-34, y0, 68, y1 - y0);
}
function poly(c: Ctx, pts: [number, number][], fill: string | CanvasGradient, stroke = false) {
  c.fillStyle = fill;
  c.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? c.moveTo(x, y) : c.lineTo(x, y)));
  c.closePath(); c.fill();
  if (stroke) { c.strokeStyle = OUTLINE; c.lineWidth = 1.4; c.lineJoin = "round"; c.stroke(); }
}
function sparkle(c: Ctx, x: number, y: number, r: number, color: string, rot = 0) {
  c.save(); c.translate(x, y); c.rotate(rot);
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(0, -r); c.quadraticCurveTo(r * 0.18, -r * 0.18, r, 0);
  c.quadraticCurveTo(r * 0.18, r * 0.18, 0, r);
  c.quadraticCurveTo(-r * 0.18, r * 0.18, -r, 0);
  c.quadraticCurveTo(-r * 0.18, -r * 0.18, 0, -r);
  c.fill(); c.restore();
}
function heartShape(c: Ctx, x: number, y: number, r: number, fill: string) {
  c.fillStyle = fill;
  c.beginPath();
  c.moveTo(x, y + r * 0.85);
  c.bezierCurveTo(x - r * 1.25, y + r * 0.1, x - r * 0.72, y - r * 0.95, x, y - r * 0.28);
  c.bezierCurveTo(x + r * 0.72, y - r * 0.95, x + r * 1.25, y + r * 0.1, x, y + r * 0.85);
  c.fill();
}
function groundShadow(c: Ctx, x: number, y: number, rx: number, strength = 0.24) {
  if (spriteQuality === 2) { // 低畫質：平面橢圓陰影，免每隻敵人建漸層
    c.fillStyle = `rgba(43,38,32,${strength * 0.72})`;
    c.beginPath(); c.ellipse(x, y, rx * 0.92, rx * 0.31, 0, 0, TAU); c.fill();
    return;
  }
  const g = c.createRadialGradient(x, y, 1, x, y, rx);
  g.addColorStop(0, `rgba(43,38,32,${strength})`);
  g.addColorStop(0.65, `rgba(43,38,32,${strength * 0.45})`);
  g.addColorStop(1, "rgba(43,38,32,0)");
  c.save(); c.translate(x, y); c.scale(1, 0.34); c.translate(-x, -y);
  c.fillStyle = g; c.beginPath(); c.arc(x, y, rx, 0, TAU); c.fill();
  c.restore();
}

// ---------- 臉（無鼻、無嘴；眼睛為水墨銳利三角眼） ----------
type Mood = "calm" | "angry" | "cute" | "fierce" | "sly";

/** 扁長三角眼三頂點：寬度拉長約 1.35 倍、高度壓低約 0.55 倍，仍明確為三角形（dir = 眼睛在臉的左右側） */
function triangleEyePoints(ex: number, eyeY: number, dir: number, mood: Mood, s = 1): [number, number][] {
  switch (mood) {
    case "cute": // 扁寬正三角，貂蟬/孫尚香的圓潤大眼（扁而不失可愛）
      return [[ex, eyeY - 2.0 * s], [ex + dir * 4.4 * s, eyeY + 1.45 * s], [ex - dir * 4.4 * s, eyeY + 1.45 * s]];
    case "angry": case "fierce": // 內眼角下壓的扁銳角三角，怒目而視
      return [[ex - dir * 4.5 * s, eyeY + 1.05 * s], [ex + dir * 4.3 * s, eyeY - 1.65 * s], [ex + dir * 3.1 * s, eyeY + 1.4 * s]];
    case "sly": // 最扁的斜長三角，眼尾上挑（諸葛亮/周瑜/道士的精明感）
      return [[ex - dir * 4.4 * s, eyeY + 0.7 * s], [ex + dir * 4.0 * s, eyeY - 1.4 * s], [ex + dir * 3.3 * s, eyeY + 1.25 * s]];
    default: // calm：扁端正三角，頂點微偏外側
      return [[ex + dir * 0.7 * s, eyeY - 1.75 * s], [ex + dir * 4.25 * s, eyeY + 1.35 * s], [ex - dir * 4.05 * s, eyeY + 1.35 * s]];
  }
}

function drawTriangleEye(
  c: Ctx, ex: number, eyeY: number, dir: number, mood: Mood,
  opts: { scale?: number; pupil?: string; sclera?: string } = {},
) {
  const s = opts.scale ?? 1;
  const pts = triangleEyePoints(ex, eyeY, dir, mood, s);
  // 眼白：宣紙白三角 + 濃墨描邊（尖角保留，不圓角）
  c.fillStyle = opts.sclera ?? "#FFFDF8";
  c.beginPath();
  pts.forEach(([px, py], i) => (i === 0 ? c.moveTo(px, py) : c.lineTo(px, py)));
  c.closePath(); c.fill();
  c.strokeStyle = "#2E2620"; c.lineWidth = 1.5 * s; c.lineJoin = "miter"; c.miterLimit = 4;
  c.stroke();
  // 瞳孔：同形縮小的墨三角（朝重心收縮、略下移，讀起來有神）
  const cx = (pts[0]![0] + pts[1]![0] + pts[2]![0]) / 3;
  const cy = (pts[0]![1] + pts[1]![1] + pts[2]![1]) / 3 + 0.22 * s;
  const pupilPts = pts.map(([px, py]): [number, number] => [cx + (px - cx) * 0.52, cy + (py - cy) * 0.58]);
  poly(c, pupilPts, opts.pupil ?? (mood === "fierce" ? "#5A2E28" : "#2B211A"));
  // 高光小點（落在瞳孔內）
  circle(c, cx - 0.7 * s, cy - 0.1 * s, 0.5 * s, "rgba(255,255,255,0.92)");
  // 眼尾墨筆飛白一撇（水墨筆觸，強化三角的銳利感）
  const outer = pts[1]!; // 外眼角頂點
  line(c, outer[0], outer[1] + (mood === "cute" || mood === "calm" ? -0.6 * s : 0.25 * s),
    outer[0] + dir * 2.3 * s, outer[1] - (mood === "cute" || mood === "calm" ? 1.5 * s : 0.55 * s), "#2E2620", 1.25 * s);
}

function drawFace(c: Ctx, x: number, y: number, mood: Mood, skin: string, blush = "rgba(226,140,130,0.42)") {
  // 耳朵
  circle(c, x - 11.2, y + 0.5, 3.1, shade(skin, -0.06));
  circle(c, x + 11.2, y + 0.5, 3.1, shade(skin, -0.06));
  // 腮紅（先畫，三角眼壓在其上；無鼻無嘴，下半臉靠腮紅與鬍鬚辨識）
  ellipse(c, x - 8.4, y + 3.6, 3.0, 1.75, blush);
  ellipse(c, x + 8.4, y + 3.6, 3.0, 1.75, blush);
  const eyeY = y - 0.5;
  for (const dir of [-1, 1]) {
    const ex = x + dir * 5.15;
    drawTriangleEye(c, ex, eyeY, dir, mood);
    if (mood === "cute") { // 睫毛（沿三角外側邊）
      line(c, ex + dir * 3.4, eyeY + 0.55, ex + dir * 5.3, eyeY - 0.35, "#3A2E26", 1.1);
      line(c, ex + dir * 2.3, eyeY - 0.35, ex + dir * 4.0, eyeY - 1.5, "#3A2E26", 0.95);
    }
    // 眉毛（保留，配合三角眼角度）
    c.strokeStyle = "rgba(35,29,24,0.92)"; c.lineWidth = mood === "angry" || mood === "fierce" ? 2.3 : 1.6;
    c.lineCap = "round";
    c.beginPath();
    if (mood === "angry" || mood === "fierce") {
      // 內低外高：怒眉壓向鼻心（與三角眼內眼角下壓呼應）
      c.moveTo(ex - dir * 4.6, eyeY - 2.7); c.lineTo(ex + dir * 3.9, eyeY - 4.2);
    } else if (mood === "sly") {
      c.moveTo(ex - 4.3, eyeY - 3.5 + (dir > 0 ? -0.6 : 0.3));
      c.quadraticCurveTo(ex, eyeY - 4.5, ex + 4.3, eyeY - 3.3 + (dir > 0 ? -0.6 : 0.3));
    } else {
      c.moveTo(ex - 4.2, eyeY - 3.7);
      c.quadraticCurveTo(ex, eyeY - 4.8, ex + 4.2, eyeY - 3.7);
    }
    c.stroke();
  }
}

// ---------- 母題徽記 ----------
function drawMotif(c: Ctx, motif: string, x: number, y: number, color: string, scale = 1) {
  c.save(); c.translate(x, y); c.scale(scale, scale);
  c.strokeStyle = color; c.fillStyle = color; c.lineCap = "round"; c.lineJoin = "round";
  switch (motif) {
    case "dragon":
      c.lineWidth = 1.7;
      c.beginPath(); c.arc(0, 0, 4.6, Math.PI * 0.25, Math.PI * 1.72); c.stroke();
      c.beginPath(); c.arc(0.8, 0.4, 2.5, Math.PI * 1.05, Math.PI * 2.45); c.stroke();
      poly(c, [[4.2, -3.6], [7.0, -5.4], [5.6, -1.8]], color);
      circle(c, 4.0, -3.9, 0.8, color);
      break;
    case "moon":
      c.beginPath(); c.arc(0, 0, 5.2, Math.PI * 0.42, Math.PI * 1.58); c.lineWidth = 2.2; c.stroke();
      sparkle(c, 3.8, -3.4, 2.2, color);
      break;
    case "tiger":
      c.lineWidth = 1.8;
      for (let i = -1; i <= 1; i++) {
        c.beginPath(); c.moveTo(i * 3.4 - 1.6, -4.6); c.quadraticCurveTo(i * 3.4 + 1.2, 0, i * 3.4 - 1.2, 4.6); c.stroke();
      }
      break;
    case "crane":
      c.lineWidth = 1.65;
      c.beginPath(); c.moveTo(-5.6, 3.4); c.quadraticCurveTo(-1.5, -4.8, 4.8, -4.2); c.stroke();
      c.beginPath(); c.moveTo(-3.4, 4.2); c.quadraticCurveTo(0.4, -1.8, 5.8, -0.8); c.stroke();
      circle(c, 5.4, -4.4, 1.15, color);
      break;
    case "flower":
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU - Math.PI / 2;
        ellipse(c, Math.cos(a) * 3.2, Math.sin(a) * 3.2, 2.5, 1.65, color, a);
      }
      circle(c, 0, 0, 1.55, "#FFF3D6");
      break;
    case "demon":
      poly(c, [[-5.4, 2.8], [-3.4, -4.8], [-1.2, 1.4]], color);
      poly(c, [[5.4, 2.8], [3.4, -4.8], [1.2, 1.4]], color);
      circle(c, -2.4, 2.8, 1.0, color); circle(c, 2.4, 2.8, 1.0, color);
      break;
    case "talisman":
      rr(c, -3.2, -5.4, 6.4, 10.8, 1.2, color);
      c.strokeStyle = "rgba(90,60,20,0.75)"; c.lineWidth = 1.2;
      c.beginPath(); c.moveTo(-1.7, -3.2); c.lineTo(1.7, -3.2); c.moveTo(0, -4.4); c.lineTo(0, 3.8); c.stroke();
      break;
    case "flame":
      c.beginPath();
      c.moveTo(0, -6.2);
      c.quadraticCurveTo(4.8, -1.5, 3.6, 2.8);
      c.quadraticCurveTo(2.6, 6.0, 0, 6.2);
      c.quadraticCurveTo(-2.6, 6.0, -3.6, 2.8);
      c.quadraticCurveTo(-4.8, -1.5, 0, -6.2);
      c.fill();
      circle(c, 0, 2.6, 1.7, "rgba(255,243,214,0.9)");
      break;
    case "eye":
      c.lineWidth = 1.8;
      c.beginPath();
      c.moveTo(-6.2, 0); c.quadraticCurveTo(0, -5.4, 6.2, 0);
      c.quadraticCurveTo(0, 5.4, -6.2, 0);
      c.stroke();
      circle(c, 0, 0, 2.3, color);
      circle(c, -0.7, -0.8, 0.7, "rgba(255,255,255,0.92)");
      break;
    case "lion":
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU;
        line(c, Math.cos(a) * 3.4, Math.sin(a) * 3.4, Math.cos(a) * 6.0, Math.sin(a) * 6.0, color, 1.7);
      }
      circle(c, 0, 0, 3.3, color);
      circle(c, -1.1, -0.7, 0.65, "rgba(255,255,255,0.92)");
      circle(c, 1.1, -0.7, 0.65, "rgba(255,255,255,0.92)");
      break;
    case "target":
      c.lineWidth = 1.7;
      c.beginPath(); c.arc(0, 0, 5.4, 0, TAU); c.stroke();
      c.beginPath(); c.arc(0, 0, 3.1, 0, TAU); c.stroke();
      circle(c, 0, 0, 1.35, color);
      line(c, 3.4, -3.4, 6.4, -6.4, color, 1.5);
      poly(c, [[6.4, -6.4], [3.9, -6.1], [6.1, -3.9]], color);
      break;
    case "sun":
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * TAU + 0.4;
        line(c, Math.cos(a) * 3.9, Math.sin(a) * 3.9, Math.cos(a) * 6.2, Math.sin(a) * 6.2, color, 1.7);
      }
      circle(c, 0, 0, 3.2, color);
      circle(c, -1, -1.1, 1.0, "rgba(255,255,255,0.75)");
      break;
    case "peach":
      c.beginPath();
      c.moveTo(0, -4.6);
      c.quadraticCurveTo(5.6, -4.2, 5.2, 0.6);
      c.quadraticCurveTo(4.8, 5.2, 0, 6.0);
      c.quadraticCurveTo(-4.8, 5.2, -5.2, 0.6);
      c.quadraticCurveTo(-5.6, -4.2, 0, -4.6);
      c.fill();
      c.strokeStyle = "rgba(122,58,72,0.55)"; c.lineWidth = 1.15;
      c.beginPath(); c.moveTo(0, -4.4); c.quadraticCurveTo(1.6, 0, 0, 5.6); c.stroke();
      c.fillStyle = color;
      c.beginPath();
      c.moveTo(0.6, -4.8); c.quadraticCurveTo(4.6, -7.4, 6.6, -5.2);
      c.quadraticCurveTo(3.8, -3.4, 0.6, -4.8);
      c.fill();
      break;
    default:
      sparkle(c, 0, 0, 5.2, color);
  }
  c.restore();
}

// ============================================================
// 武將
// ============================================================
interface Palette { robe: string; trim: string; skin: string; hair: string; accent: string; cape: string; glow: string }
function heroPalette(hero: HeroDef, flash: boolean): Palette {
  if (flash) return { robe: "#FFFFFF", trim: "#F4F7F7", skin: "#FFFFFF", hair: "#EEF2F2", accent: "#FFFFFF", cape: "#F7FAFA", glow: "#FFFFFF" };
  return {
    ...hero.colors,
    cape: hero.visual?.cape ?? shade(hero.colors.robe, -0.18),
    glow: hero.visual?.glow ?? hero.colors.accent,
  };
}

function drawCape(c: Ctx, color: string, phase: number, bulk: number, long = 30) {
  const wave = Math.sin(phase * 1.35) * 3.2;
  const wave2 = Math.cos(phase * 1.1) * 2.4;
  const g = vgrad(c, -8, long + 8, shade(color, 0.10), shade(color, -0.24));
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(-8 * bulk, -7);
  c.quadraticCurveTo(-17 * bulk, 4 + wave2, -15 * bulk + wave, long);
  c.quadraticCurveTo(-7 * bulk, long - 5 + wave2, -1, long + 3 + wave);
  c.quadraticCurveTo(5 * bulk, long - 4, 9 * bulk, 8);
  c.quadraticCurveTo(4 * bulk, -4, -8 * bulk, -7);
  c.closePath(); c.fill();
  c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
  c.save(); c.clip(); inkWash(c, 2, long + 6, 0.26); c.restore();
  brushStroke(c, -14 * bulk + wave, long - 1, -7 * bulk, long + 3.5 + wave2, 2, long + 2 + wave, alpha(shade(color, -0.34), 0.75), 2.6);
  curve(c, -8 * bulk, 0, -12 * bulk, 12 + wave2, -10 * bulk + wave, long - 4, alpha(shade(color, -0.3), 0.45), 1.4);
  curve(c, -2, 1, -5 * bulk, 13, -3 + wave * 0.6, long - 2, alpha(shade(color, -0.22), 0.35), 1.2);
}

function drawBoots(c: Ctx, phase: number, bulk: number, color: string, trim: string, dress = false) {
  const step = Math.sin(phase) * 5.2;
  const liftL = Math.max(0, Math.sin(phase)) * 2.2;
  const liftR = Math.max(0, -Math.sin(phase)) * 2.2;
  for (const [dir, off, lift] of [[-1, step, liftL], [1, -step, liftR]] as const) {
    const x = dir * 6.2 * bulk + off * 0.72;
    const y = 15.5 - lift;
    if (!dress) rr(c, x - 3.4, y - 6.5, 6.8, 7.5, 2.4, shade(color, -0.18), true);
    // 鞋面 + 翹頭 + 鞋底高光
    c.fillStyle = vgrad(c, y - 2, y + 4, shade(color, 0.08), shade(color, -0.28));
    c.beginPath();
    c.moveTo(x - 4.6, y + 2.8);
    c.quadraticCurveTo(x - 4.8, y - 1.6, x - 1.2, y - 2.2);
    c.lineTo(x + 3.2, y - 1.6);
    c.quadraticCurveTo(x + 6.2, y - 2.8, x + 6.0, y + 0.6);
    c.quadraticCurveTo(x + 6.0, y + 3.2, x + 3.4, y + 3.4);
    c.lineTo(x - 3.2, y + 3.4);
    c.closePath(); c.fill();
    c.strokeStyle = OUTLINE; c.lineWidth = 1; c.stroke();
    line(c, x - 3.6, y + 1.1, x + 4.8, y + 1.0, alpha(trim, 0.85), 1.15);
  }
}

function drawTorso(
  c: Ctx, pal: Palette, bulk: number, phase: number,
  opts: { armor?: boolean; dress?: boolean; motif?: string; sash?: string } = {},
) {
  const sway = Math.sin(phase) * 1.1;
  const hemY = opts.dress ? 19 : 15.5;
  const topW = 8.2 * bulk;
  const hemW = (opts.dress ? 15.5 : 12.2) * bulk;
  // 袍身主體（漸層 + 描邊）
  const g = vgrad(c, -8, hemY + 3, shade(pal.robe, 0.16), shade(pal.robe, -0.20));
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(-topW, -7.5);
  c.quadraticCurveTo(-hemW - 1.2, 2, -hemW + sway, hemY);
  c.quadraticCurveTo(-hemW * 0.45, hemY + 3.4, 0, hemY + 2.2);
  c.quadraticCurveTo(hemW * 0.5, hemY + 3.6, hemW - sway, hemY);
  c.quadraticCurveTo(hemW + 1.2, 2, topW, -7.5);
  c.quadraticCurveTo(0, -10.6, -topW, -7.5);
  c.closePath(); c.fill();
  c.save(); c.clip(); inkWash(c, -2, hemY + 4, 0.20); c.restore();
  c.strokeStyle = OUTLINE; c.lineWidth = 1.45; c.stroke();
  // 皴法衣紋：短促側鋒筆觸（兩側衣褶陰影）
  for (let i = 0; i < 4; i++) {
    const yy = 0.5 + i * 3.6;
    brushStroke(c, -hemW * 0.86, yy, -hemW * 0.62, yy + 2.2, -hemW * 0.44, yy + 3.4, alpha(shade(pal.robe, -0.42), 0.5), 1.7);
    brushStroke(c, hemW * 0.86, yy, hemW * 0.62, yy + 2.2, hemW * 0.44, yy + 3.4, alpha(shade(pal.robe, -0.42), 0.42), 1.7);
  }
  // 衣紋摺線
  curve(c, -topW * 0.72, -2, -hemW * 0.72, 7, -hemW * 0.62 + sway, hemY - 1.5, alpha(shade(pal.robe, -0.34), 0.42), 1.25);
  curve(c, topW * 0.72, -2, hemW * 0.7, 7, hemW * 0.6 - sway, hemY - 1.5, alpha(shade(pal.robe, -0.30), 0.36), 1.25);
  curve(c, -2.5, 8, -3.4, 12, -2.8 + sway * 0.5, hemY - 0.5, alpha(shade(pal.robe, -0.26), 0.30), 1.1);
  // 下襬飾邊
  c.strokeStyle = alpha(pal.trim, 0.92); c.lineWidth = 2.1; c.lineCap = "round";
  c.beginPath();
  c.moveTo(-hemW + 1.4 + sway, hemY - 1.2);
  c.quadraticCurveTo(0, hemY + 2.6, hemW - 1.4 - sway, hemY - 1.2);
  c.stroke();
  if (opts.armor) {
    // 胸甲：兩片甲葉 + 中央脊線 + 鉚釘
    for (const dir of [-1, 1]) {
      const ag = vgrad(c, -8, 7, shade(pal.robe, 0.30), shade(pal.robe, -0.10));
      c.fillStyle = ag;
      c.beginPath();
      c.moveTo(dir * 0.8, -8.2);
      c.quadraticCurveTo(dir * topW * 1.02, -7.4, dir * topW * 0.96, -1.5);
      c.quadraticCurveTo(dir * topW * 0.9, 4.6, dir * 1.2, 6.2);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
      curve(c, dir * 2.2, -5.6, dir * topW * 0.62, -4.8, dir * topW * 0.78, -0.8, alpha("#FFFFFF", 0.38), 1.5);
      circle(c, dir * topW * 0.58, 2.8, 1.05, shade(pal.trim, -0.08));
      circle(c, dir * topW * 0.34, -4.4, 0.9, shade(pal.trim, -0.08));
    }
    // 魚鱗甲：三列鱗片弧紋
    c.strokeStyle = alpha(shade(pal.robe, -0.40), 0.55); c.lineWidth = 1.05;
    for (let row = 0; row < 3; row++) {
      const yy = -3.4 + row * 3.4;
      for (let i = -2; i <= 2; i++) {
        c.beginPath(); c.arc(i * 3.6 + (row % 2) * 1.8, yy, 2.5, Math.PI * 0.12, Math.PI * 0.88); c.stroke();
      }
    }
    line(c, 0, -8.4, 0, 6.4, alpha(shade(pal.robe, -0.38), 0.55), 1.5);
  } else {
    // 交領衣襟（雙層）
    c.strokeStyle = pal.trim; c.lineWidth = 3.0; c.lineCap = "round";
    c.beginPath(); c.moveTo(-5.6, -8.2); c.lineTo(0.4, 2.6); c.lineTo(5.6, -8.2); c.stroke();
    c.strokeStyle = alpha(pal.accent, 0.9); c.lineWidth = 1.35;
    c.beginPath(); c.moveTo(-5.6, -6.4); c.lineTo(0.4, 3.8); c.lineTo(5.6, -6.4); c.stroke();
    // 內衫小三角
    poly(c, [[-3.4, -8.4], [3.4, -8.4], [0.3, -2.6]], shade(pal.trim, 0.05));
  }
  if (opts.motif) drawMotif(c, opts.motif, 0, opts.armor ? -0.6 : 5.8, alpha(pal.trim, 0.95), 0.92);
  // 腰帶 + 帶扣 + 垂穗
  const beltY = opts.dress ? 3.4 : 6.4;
  rr(c, -hemW * 0.82, beltY, hemW * 1.64, 4.1, 2.0, vgrad(c, beltY, beltY + 4.1, shade(pal.accent, 0.14), shade(pal.accent, -0.22)), true);
  rr(c, -3.1, beltY - 0.5, 6.2, 5.1, 1.6, vgrad(c, beltY - 0.5, beltY + 4.6, "#F6D98C", "#C9973F"), true);
  circle(c, 0, beltY + 2.05, 1.45, shade(pal.accent, -0.12));
  curve(c, 4.8, beltY + 3.6, 6.4, beltY + 7.5 + Math.sin(phase * 1.4) * 1.2, 5.2, beltY + 11.5, pal.accent, 1.7);
  circle(c, 5.2, beltY + 12.1, 1.7, pal.trim);
  if (opts.sash) {
    curve(c, -hemW * 0.8, beltY + 1.5, -hemW - 3.5, beltY + 7 + Math.sin(phase * 1.6) * 2, -hemW + 0.5, beltY + 13.5, opts.sash, 3.2);
  }
}

function drawArm(
  c: Ctx, pal: Palette, side: -1 | 1, phase: number, attack: number,
  opts: { armor?: boolean; wideSleeve?: boolean; reach?: number } = {},
) {
  const swing = Math.sin(phase) * (side < 0 ? 3.0 : -3.0);
  const atk = side > 0 ? Math.sin(Math.min(1, Math.max(0, 1 - attack)) * Math.PI) : 0;
  const sx = side * 9.4;
  const sy = -4.6;
  const hx = side * (13.4 + (opts.reach ?? 0)) + atk * 3.4;
  const hy = 4.6 + swing - atk * 7.5;
  // 肩甲 / 肩頭
  if (opts.armor) {
    for (let i = 0; i < 3; i++) {
      ellipse(c, sx + side * i * 1.7, sy + i * 2.5, 5.6 - i * 0.7, 3.6, vgrad(c, sy - 4, sy + 7, shade(pal.robe, 0.26 - i * 0.08), shade(pal.robe, -0.16 - i * 0.05)));
    }
    c.strokeStyle = alpha(pal.trim, 0.9); c.lineWidth = 1.3;
    c.beginPath(); c.arc(sx, sy + 1.2, 5.8, side > 0 ? -0.5 : Math.PI - 1.1, side > 0 ? 1.15 : Math.PI + 0.55); c.stroke();
  }
  // 袖子
  const sleeveW = opts.wideSleeve ? 7.4 : 5.4;
  c.fillStyle = vgrad(c, sy, hy + 6, shade(pal.robe, 0.10), shade(pal.robe, -0.22));
  c.beginPath();
  c.moveTo(sx - side * 2.2, sy - 2.6);
  c.quadraticCurveTo(hx + side * sleeveW * 0.55, (sy + hy) / 2, hx + side * 2.8, hy + (opts.wideSleeve ? 5.2 : 2.6));
  c.quadraticCurveTo(hx - side * 1.2, hy + (opts.wideSleeve ? 7.4 : 4.2), hx - side * 3.6, hy + 1.2);
  c.quadraticCurveTo(sx - side * 4.4, sy + 3.4, sx - side * 2.2, sy - 2.6);
  c.closePath(); c.fill();
  c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
  // 袖口飾邊
  curve(c, hx + side * 2.9, hy + (opts.wideSleeve ? 4.6 : 2.2), hx - side * 0.4, hy + (opts.wideSleeve ? 6.8 : 3.8), hx - side * 3.5, hy + 1.0, pal.trim, 1.7);
  // 手
  circle(c, hx, hy + 1.4, 3.15, vgrad(c, hy - 2, hy + 5, shade(pal.skin, 0.08), shade(pal.skin, -0.12)), true);
  return { hx, hy: hy + 1.4 };
}

// ---------- 武將武器 ----------
function weaponSwing(attack: number): number {
  if (attack <= 0) return 0;
  const p = 1 - Math.min(1, attack);
  return Math.sin(p * Math.PI);
}
function drawSpearWeapon(c: Ctx, x: number, y: number, phase: number, attack: number, flash: boolean, snake = false) {
  const sw = weaponSwing(attack);
  c.save(); c.translate(x, y); c.rotate(-0.42 - sw * 0.95 + Math.sin(phase) * 0.045);
  if (sw > 0.08) { // 揮砍弧光
    c.strokeStyle = `rgba(43,38,32,${0.34 * sw})`; c.lineWidth = 8.5; c.lineCap = "round";
    c.beginPath(); c.arc(0, 0, 36, -1.3, -0.2); c.stroke();
    c.strokeStyle = `rgba(190,228,248,${0.5 * sw})`; c.lineWidth = 5.5; c.lineCap = "round";
    c.beginPath(); c.arc(0, 0, 37, -1.25, -0.25); c.stroke();
    c.strokeStyle = `rgba(255,255,255,${0.65 * sw})`; c.lineWidth = 2.2;
    c.beginPath(); c.arc(0, 0, 39, -1.15, -0.35); c.stroke();
  }
  const shaft = flash ? "#FFF" : snake ? "#7A5A3E" : "#7E97AC";
  line(c, 0, 19, 0, -27, shade(shaft, -0.22), 4.4);
  line(c, -0.9, 18, -0.9, -26, shade(shaft, 0.28), 1.5);
  // 纏繩
  for (let i = 0; i < 4; i++) line(c, -2.1, 8 - i * 3.4, 2.1, 5.8 - i * 3.4, flash ? "#FFF" : "#A84A3E", 1.25);
  // 槍纓
  const tassel = flash ? "#FFF" : "#C65D4E";
  for (let i = -2; i <= 2; i++) {
    curve(c, 0, -24, i * 2.4, -19 + Math.sin(phase * 2 + i) * 1.2, i * 3.1, -13.5, tassel, 1.9);
  }
  circle(c, 0, -24.5, 3.0, flash ? "#FFF" : "#D9A441", true);
  // 槍頭
  const tipG = vgrad(c, -44, -25, flash ? "#FFF" : "#F4FAFF", flash ? "#FFF" : "#9FB8C9");
  if (snake) {
    c.strokeStyle = flash ? "#FFF" : "#E4D6B2"; c.lineWidth = 3.6; c.lineCap = "round";
    c.beginPath(); c.moveTo(0, -25);
    c.bezierCurveTo(5.5, -31, -5.5, -36, 1.5, -44); c.stroke();
    c.strokeStyle = "rgba(255,255,255,0.75)"; c.lineWidth = 1.3;
    c.beginPath(); c.moveTo(-1, -27); c.bezierCurveTo(3.6, -32, -3.8, -36.5, 0.4, -42.5); c.stroke();
  } else {
    poly(c, [[0, -45], [4.3, -31], [1.7, -25.5], [-1.7, -25.5], [-4.3, -31]], tipG, true);
    line(c, 0, -43.5, 0, -26.5, "rgba(120,150,170,0.65)", 1.25);
    curve(c, -3.6, -31, -1.8, -34, -0.7, -40, "rgba(255,255,255,0.9)", 1.35);
  }
  c.restore();
}
function drawDaoWeapon(c: Ctx, x: number, y: number, phase: number, attack: number, flash: boolean, big = false) {
  const sw = weaponSwing(attack);
  const L = big ? 1.14 : 1;
  c.save(); c.translate(x, y); c.rotate(-0.34 - sw * 1.25 + Math.sin(phase) * 0.04); c.scale(L, L);
  if (sw > 0.08) {
    c.strokeStyle = `rgba(43,38,32,${0.32 * sw})`; c.lineWidth = 10; c.lineCap = "round";
    c.beginPath(); c.arc(0, 0, 41, -1.4, -0.1); c.stroke();
    c.strokeStyle = `rgba(154,216,174,${0.48 * sw})`; c.lineWidth = 7; c.lineCap = "round";
    c.beginPath(); c.arc(0, 0, 42, -1.35, -0.15); c.stroke();
    c.strokeStyle = `rgba(255,255,255,${0.6 * sw})`; c.lineWidth = 2.4;
    c.beginPath(); c.arc(0, 0, 45, -1.25, -0.28); c.stroke();
  }
  line(c, 0, 20, 0, -18, flash ? "#FFF" : "#6E5640", 4.6);
  line(c, -1, 19, -1, -17, flash ? "#FFF" : "#9A7A58", 1.5);
  for (let i = 0; i < 3; i++) line(c, -2.2, 12 - i * 4, 2.2, 9.8 - i * 4, flash ? "#FFF" : "#3E6B4F", 1.4);
  circle(c, 0, -18.5, 3.2, flash ? "#FFF" : "#D9A441", true);
  // 青龍刀頭
  const blade = vgrad(c, -46, -18, flash ? "#FFF" : "#EAF4F2", flash ? "#FFF" : "#8FB4AC");
  c.fillStyle = blade;
  c.beginPath();
  c.moveTo(-1.8, -18);
  c.quadraticCurveTo(13.5, -24, 12.5, -42);
  c.quadraticCurveTo(12.2, -47.5, 8.2, -46.5);
  c.quadraticCurveTo(2.5, -38, -1.2, -27);
  c.closePath(); c.fill();
  c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
  curve(c, 10.8, -41, 10.5, -30, 2.8, -22.5, "rgba(255,255,255,0.92)", 1.7);
  curve(c, 3.2, -27, 6.8, -31, 7.6, -38, flash ? "#FFF" : "#5B8C6E", 1.7); // 龍紋
  circle(c, 7.8, -39.5, 1.25, flash ? "#FFF" : "#3E6B4F");
  // 刀穗
  curve(c, 0, -16, 5.5, -10 + Math.sin(phase * 2.2) * 1.4, 4.2, -3.5, flash ? "#FFF" : "#C65D4E", 2.0);
  c.restore();
}
function drawTwinSwordsWeapon(c: Ctx, x: number, y: number, phase: number, attack: number, flash: boolean) {
  const sw = weaponSwing(attack);
  for (const dir of [-1, 1]) {
    c.save(); c.translate(x + dir * 2.2, y); c.rotate(dir * (0.30 + sw * 0.85) + Math.sin(phase + dir) * 0.05);
    if (sw > 0.08) {
      c.strokeStyle = `rgba(168,216,176,${0.5 * sw})`; c.lineWidth = 5.5; c.lineCap = "round";
      c.beginPath(); c.arc(0, 0, 34, dir > 0 ? -1.5 : Math.PI - 0.2, dir > 0 ? -0.3 : Math.PI + 1.0); c.stroke();
    }
    line(c, 0, 9, 0, 1, flash ? "#FFF" : "#6E5640", 3.6);
    circle(c, 0, 10, 2.4, flash ? "#FFF" : "#D9A441", true);
    rr(c, -4.6, -1.6, 9.2, 3.2, 1.6, flash ? "#FFF" : "#C9973F", true);
    const blade = vgrad(c, -36, 0, flash ? "#FFF" : "#F4FAF6", flash ? "#FFF" : "#9FC4AE");
    c.fillStyle = blade;
    c.beginPath();
    c.moveTo(-2.3, -1); c.lineTo(0, -37); c.lineTo(2.3, -1); c.closePath(); c.fill();
    c.strokeStyle = OUTLINE; c.lineWidth = 1.05; c.stroke();
    line(c, 0, -34, 0, -3, flash ? "#FFF" : "rgba(110,154,126,0.8)", 1.2);
    curve(c, 0, 8, dir * 5.5, 13 + Math.sin(phase * 2.2 + dir) * 1.4, dir * 4.2, 18, flash ? "#FFF" : "#C65D4E", 1.8);
    c.restore();
  }
}
function drawFanWeapon(c: Ctx, x: number, y: number, phase: number, attack: number, flash: boolean) {
  const sw = weaponSwing(attack);
  c.save(); c.translate(x, y); c.rotate(-0.18 - sw * 0.75 + Math.sin(phase * 1.3) * 0.07);
  if (sw > 0.08) {
    c.strokeStyle = `rgba(191,227,216,${0.55 * sw})`; c.lineWidth = 5; c.lineCap = "round";
    c.beginPath(); c.arc(0, 0, 27, -1.5, -0.35); c.stroke();
  }
  // 羽毛扇面（逐片羽毛）
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI * (0.88 - i * 0.125);
    const len = 19.5 - Math.abs(i - 3) * 1.15;
    const tx = Math.cos(a) * len, ty = Math.sin(a) * len;
    c.save(); c.translate(tx * 0.52, ty * 0.52); c.rotate(a + Math.PI / 2);
    ellipse(c, 0, 0, 3.15, len * 0.54, vgrad(c, -len * 0.54, len * 0.54, flash ? "#FFF" : "#FFFDF4", flash ? "#FFF" : "#DCD2B8"));
    line(c, 0, -len * 0.48, 0, len * 0.5, flash ? "#FFF" : "#B8A888", 0.95);
    c.restore();
  }
  for (let i = 0; i < 7; i++) {
    const a = -Math.PI * (0.88 - i * 0.125);
    line(c, 0, 1.5, Math.cos(a) * 10, Math.sin(a) * 10, flash ? "#FFF" : "#8A6D4A", 1.35);
  }
  circle(c, 0, 1.5, 2.7, flash ? "#FFF" : "#5B8C6E", true);
  curve(c, 0, 3.5, 3.5, 8.5, 2.2, 13.5, flash ? "#FFF" : "#8FA998", 1.8);
  circle(c, 2.2, 14.2, 1.8, flash ? "#FFF" : "#BFE3D8");
  c.restore();
}
function drawHalberdWeapon(c: Ctx, x: number, y: number, phase: number, attack: number, flash: boolean) {
  const sw = weaponSwing(attack);
  c.save(); c.translate(x, y); c.rotate(-0.36 - sw * 1.35 + Math.sin(phase) * 0.04);
  if (sw > 0.08) {
    c.strokeStyle = `rgba(43,38,32,${0.34 * sw})`; c.lineWidth = 10.5; c.lineCap = "round";
    c.beginPath(); c.arc(0, 0, 44, -1.45, -0.05); c.stroke();
    c.strokeStyle = `rgba(232,140,122,${0.5 * sw})`; c.lineWidth = 7.5; c.lineCap = "round";
    c.beginPath(); c.arc(0, 0, 45, -1.4, -0.1); c.stroke();
    c.strokeStyle = `rgba(255,220,190,${0.65 * sw})`; c.lineWidth = 2.5;
    c.beginPath(); c.arc(0, 0, 48, -1.3, -0.22); c.stroke();
  }
  line(c, 0, 21, 0, -25, flash ? "#FFF" : "#4A3436", 4.8);
  line(c, -1.05, 20, -1.05, -24, flash ? "#FFF" : "#8A5A52", 1.55);
  for (let i = 0; i < 4; i++) line(c, -2.3, 13 - i * 4.2, 2.3, 10.8 - i * 4.2, flash ? "#FFF" : "#D9A441", 1.35);
  const steel = vgrad(c, -50, -24, flash ? "#FFF" : "#F2F5F8", flash ? "#FFF" : "#9AA8B4");
  poly(c, [[0, -51], [4.6, -34], [1.8, -26], [-1.8, -26], [-4.6, -34]], steel, true);
  line(c, 0, -49, 0, -27.5, "rgba(110,130,145,0.65)", 1.3);
  // 雙月牙刃
  for (const dir of [-1, 1]) {
    c.fillStyle = steel;
    c.beginPath();
    c.moveTo(dir * 1.5, -36);
    c.quadraticCurveTo(dir * 13.5, -40, dir * 13, -27);
    c.quadraticCurveTo(dir * 8.5, -31.5, dir * 2.2, -30.5);
    c.closePath(); c.fill();
    c.strokeStyle = OUTLINE; c.lineWidth = 1.1; c.stroke();
    curve(c, dir * 11.8, -37.5, dir * 11.5, -31, dir * 6, -29.5, "rgba(255,255,255,0.9)", 1.5);
  }
  circle(c, 0, -29.5, 3.4, flash ? "#FFF" : "#C65D4E", true);
  circle(c, -1, -30.5, 1.1, "rgba(255,255,255,0.8)");
  curve(c, 0, -25, 6, -18 + Math.sin(phase * 2.1) * 1.5, 4.5, -10.5, flash ? "#FFF" : "#C65D4E", 2.1);
  c.restore();
}

function drawQinWeapon(c: Ctx, x: number, y: number, phase: number, attack: number, flash: boolean) {
  const sw = weaponSwing(attack);
  c.save(); c.translate(x - 4, y + 2); c.rotate(-0.32 - sw * 0.5 + Math.sin(phase) * 0.05);
  if (sw > 0.08) {
    c.strokeStyle = `rgba(242,140,75,${0.55 * sw})`; c.lineWidth = 5; c.lineCap = "round";
    c.beginPath(); c.arc(6, -4, 30, -1.6, -0.2); c.stroke();
    c.strokeStyle = `rgba(255,220,170,${0.6 * sw})`; c.lineWidth = 2.2;
    c.beginPath(); c.arc(6, -4, 35, -1.45, -0.35); c.stroke();
  }
  // 琴身（焦尾：尾端焦黑）
  const body = vgrad(c, -9, 9, flash ? "#FFF" : "#8A5A3E", flash ? "#FFF" : "#5C3A26");
  c.fillStyle = body;
  c.beginPath();
  c.moveTo(-19, -4.5); c.quadraticCurveTo(-4, -9.5, 12, -7.5);
  c.quadraticCurveTo(21, -6, 20, 0); c.quadraticCurveTo(21, 6.5, 10, 8);
  c.quadraticCurveTo(-6, 9.5, -19, 4.5); c.quadraticCurveTo(-22, 0, -19, -4.5);
  c.closePath(); c.fill();
  c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
  c.fillStyle = flash ? "#FFF" : "#33261E";
  c.beginPath(); c.ellipse(17.5, 0, 4.4, 6.4, 0, 0, TAU); c.fill(); // 焦尾
  // 琴絃與徽位
  for (let i = 0; i < 4; i++) {
    line(c, -17, -3.6 + i * 2.4, 18.5, -3.2 + i * 2.2, flash ? "#FFF" : "rgba(248,227,200,0.9)", 0.95);
  }
  for (let i = 0; i < 5; i++) circle(c, -12 + i * 6.5, 5.6, 1.05, flash ? "#FFF" : "#F2E3C8");
  circle(c, -14.5, 0, 2.2, flash ? "#FFF" : "#3E2A1E", true); // 岳山
  // 火焰音符
  if (!flash) drawMotif(c, "flame", 2, -13 - sw * 4, "#F28C4B", 0.72);
  c.restore();
}
function drawBowWeapon(c: Ctx, x: number, y: number, phase: number, attack: number, flash: boolean, accent = "#E8C84A") {
  const sw = weaponSwing(attack);
  c.save(); c.translate(x + 3, y - 2); c.rotate(-0.12 - sw * 0.3 + Math.sin(phase) * 0.03);
  if (sw > 0.08) {
    c.strokeStyle = `rgba(248,217,140,${0.55 * sw})`; c.lineWidth = 3.4; c.lineCap = "round";
    c.beginPath(); c.moveTo(14, 0); c.lineTo(30 + sw * 10, 0); c.stroke();
  }
  c.strokeStyle = flash ? "#FFF" : "#7A5A3E"; c.lineWidth = 3.6; c.lineCap = "round";
  c.beginPath(); c.arc(-8, 0, 20, -Math.PI / 2.3, Math.PI / 2.3); c.stroke();
  c.strokeStyle = flash ? "#FFF" : accent; c.lineWidth = 1.5;
  c.beginPath(); c.arc(-8, 0, 21.5, -Math.PI / 2.45, Math.PI / 2.45); c.stroke();
  const topY = Math.sin(-Math.PI / 2.3) * 20, botY = Math.sin(Math.PI / 2.3) * 20;
  const edgeX = -8 + Math.cos(Math.PI / 2.3) * 20;
  c.strokeStyle = flash ? "#FFF" : "rgba(250,246,230,0.95)"; c.lineWidth = 1.25;
  c.beginPath(); c.moveTo(edgeX, topY); c.lineTo(-8 - sw * 5, 0); c.lineTo(edgeX, botY); c.stroke();
  line(c, -10 - sw * 5, 0, 17, 0, flash ? "#FFF" : "#A88A62", 2.4);
  poly(c, [[23, 0], [14.5, -3.8], [14.5, 3.8]], flash ? "#FFF" : "#E8EDF2", true);
  poly(c, [[-10 - sw * 5, 0], [-17 - sw * 5, -4.6], [-15 - sw * 5, 0], [-17 - sw * 5, 4.6]], flash ? "#FFF" : "#C65D4E");
  c.restore();
}
function drawRingsWeapon(c: Ctx, x: number, y: number, phase: number, attack: number, flash: boolean) {
  const sw = weaponSwing(attack);
  for (const [ox, oy, col] of [[2, -3, "#F2C84B"], [10, 5, "#E8E2D4"]] as const) {
    const bob = Math.sin(phase * 2.2 + ox) * 1.6;
    c.save(); c.translate(x + ox + sw * 4, y + oy + bob); c.rotate(phase * 1.6 + ox);
    if (sw > 0.08) {
      c.strokeStyle = `rgba(248,184,106,${0.5 * sw})`; c.lineWidth = 4.5; c.lineCap = "round";
      c.beginPath(); c.arc(0, 0, 13.5, -1.2, 0.7); c.stroke();
    }
    c.strokeStyle = flash ? "#FFF" : col; c.lineWidth = 3.6;
    c.beginPath(); c.arc(0, 0, 8.6, 0, TAU); c.stroke();
    c.strokeStyle = flash ? "#FFF" : "rgba(122,90,58,0.75)"; c.lineWidth = 1.2;
    c.beginPath(); c.arc(0, 0, 10.5, 0, TAU); c.stroke();
    c.beginPath(); c.arc(0, 0, 6.8, 0, TAU); c.stroke();
    circle(c, 8.6, 0, 1.9, flash ? "#FFF" : "#C65D4E", true);
    circle(c, -8.6, 0, 1.5, flash ? "#FFF" : "#F8B86A", true);
    c.restore();
  }
}

function drawHeroHead(c: Ctx, hero: HeroDef, pal: Palette, phase: number, flash: boolean) {
  const hy = -16.5; // 頭心
  // 後髮（貂蟬長髮、諸葛亮垂髮先畫）
  if (hero.style === "dancer") {
    for (const dir of [-1, 1]) {
      const sway = Math.sin(phase * 1.5 + dir) * 1.6;
      c.fillStyle = vgrad(c, hy - 10, hy + 24, shade(pal.hair, 0.14), shade(pal.hair, -0.18));
      c.beginPath();
      c.moveTo(dir * 8.5, hy - 8);
      c.quadraticCurveTo(dir * 14.5, hy + 4, dir * 12.5 + sway, hy + 23);
      c.quadraticCurveTo(dir * 8.5, hy + 19, dir * 8.2, hy + 8);
      c.closePath(); c.fill();
      curve(c, dir * 11.5, hy - 3, dir * 13, hy + 8, dir * 11.5 + sway, hy + 19, alpha(shade(pal.hair, 0.4), 0.5), 1.3);
    }
  }
  // 頭（漸層膚色 + 描邊）
  circle(c, 0, hy, 11.8, vgrad(c, hy - 12, hy + 12, shade(pal.skin, 0.10), shade(pal.skin, -0.10)), true);
  ellipse(c, -4.2, hy - 6.5, 5.2, 3.4, "rgba(255,255,255,0.30)", -0.5);
  const mood: Mood = hero.style === "dancer" || hero.style === "rings" ? "cute" : hero.style === "snake" ? "angry" : hero.style === "halberd" || hero.style === "eyepatch" || hero.style === "lancer" ? "fierce" : hero.style === "fan" || hero.style === "qin" ? "sly" : "calm";
  drawFace(c, 0, hy + 1.2, mood, pal.skin, hero.style === "dancer" || hero.style === "rings" ? "rgba(244,150,175,0.72)" : "rgba(242,160,150,0.48)");

  switch (hero.style) {
    case "spear": { // 趙雲：銀盔、盔翼、紅纓、護頰
      const steel = vgrad(c, hy - 15, hy - 2, flash ? "#FFF" : "#EAF2F8", flash ? "#FFF" : "#9FB8C9");
      for (const dir of [-1, 1]) { // 盔翼
        c.fillStyle = steel;
        c.beginPath();
        c.moveTo(dir * 9.5, hy - 7);
        c.quadraticCurveTo(dir * 17.5, hy - 13, dir * 18.5, hy - 5.5);
        c.quadraticCurveTo(dir * 13.5, hy - 4.2, dir * 10.5, hy - 2.2);
        c.closePath(); c.fill();
        c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
        curve(c, dir * 11, hy - 7.5, dir * 15, hy - 10, dir * 17, hy - 6.8, "rgba(255,255,255,0.75)", 1.3);
        // 護頰
        rr(c, dir > 0 ? 8.6 : -12.4, hy - 3.5, 3.8, 8.5, 1.8, steel, true);
      }
      c.fillStyle = steel;
      c.beginPath(); c.arc(0, hy - 3.2, 12.3, Math.PI * 1.02, Math.PI * 1.98);
      c.quadraticCurveTo(0, hy - 9.5, -12.3, hy - 3.2); c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
      rr(c, -12.6, hy - 6.4, 25.2, 3.6, 1.8, vgrad(c, hy - 6.4, hy - 2.8, flash ? "#FFF" : "#C9D8E4", flash ? "#FFF" : "#8FA8BC"), true);
      drawMotif(c, "dragon", 0, hy - 10.6, flash ? "#FFF" : "#5B7FA6", 0.72);
      // 紅纓（隨步態搖）
      const sway = Math.sin(phase * 1.7) * 2.2;
      for (let i = -2; i <= 2; i++) {
        curve(c, 0, hy - 15.2, i * 2.1 + sway * 0.5, hy - 20.5, i * 2.9 + sway, hy - 16.8 - Math.abs(i) * 0.7, flash ? "#FFF" : "#C65D4E", 2.15);
      }
      circle(c, 0, hy - 15.4, 2.9, flash ? "#FFF" : "#D9A441", true);
      break;
    }
    case "dao": { // 關羽：綠巾、臥蠶眉下長髯分層
      // 長髯（覆蓋下半臉，保留辨識度）
      const beardG = vgrad(c, hy + 3, hy + 27, shade(pal.hair, 0.16), shade(pal.hair, -0.12));
      c.fillStyle = beardG;
      c.beginPath();
      c.moveTo(-8.6, hy + 2.5);
      c.quadraticCurveTo(-8.8, hy + 16, -3.6, hy + 24.5 + Math.sin(phase * 1.3) * 1.1);
      c.quadraticCurveTo(0, hy + 27.5, 3.6, hy + 24.5 + Math.cos(phase * 1.3) * 1.1);
      c.quadraticCurveTo(8.8, hy + 16, 8.6, hy + 2.5);
      c.quadraticCurveTo(4.5, hy + 6.8, 0, hy + 6.2);
      c.quadraticCurveTo(-4.5, hy + 6.8, -8.6, hy + 2.5);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
      for (let i = -2; i <= 2; i++) {
        curve(c, i * 3.1, hy + 7.5, i * 3.5, hy + 15, i * 2.2, hy + 23.5 - Math.abs(i) * 1.6, alpha(shade(pal.hair, 0.45), 0.55), 1.25);
      }
      ellipse(c, 0, hy + 6.4, 3.6, 1.7, shade(pal.hair, -0.05)); // 鬍髭
      // 綠巾
      const cloth = vgrad(c, hy - 15, hy - 5, flash ? "#FFF" : "#5B8C6E", flash ? "#FFF" : "#33523F");
      c.fillStyle = cloth;
      c.beginPath(); c.arc(0, hy - 3.4, 12.2, Math.PI * 1.03, Math.PI * 1.97);
      c.quadraticCurveTo(0, hy - 10.5, -12.2, hy - 3.4); c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
      rr(c, -12.4, hy - 8.2, 24.8, 4.6, 2.3, cloth, true);
      curve(c, -10, hy - 10.5, 0, hy - 13.5, 10, hy - 10.5, alpha("#D9A441", 0.95), 1.6);
      circle(c, 0, hy - 13.2, 3.0, flash ? "#FFF" : "#D9A441", true);
      drawMotif(c, "moon", 0, hy - 13.2, flash ? "#FFF" : "#7A5A14", 0.55);
      for (const dir of [-1, 1]) curve(c, dir * 11.8, hy - 6, dir * 15.5, hy - 1 + Math.sin(phase * 1.6 + dir) * 1.4, dir * 13.8, hy + 4.5, flash ? "#FFF" : "#3E6B4F", 2.6);
      break;
    }
    case "snake": { // 張飛：蓬髮、豹眼環鬚
      const hairG = vgrad(c, hy - 17, hy + 8, shade(pal.hair, 0.22), shade(pal.hair, -0.10));
      for (let i = -3; i <= 3; i++) {
        const r = 5.4 - Math.abs(i) * 0.45;
        circle(c, i * 4.15, hy - 11.8 - (3 - Math.abs(i)) * 1.15 + Math.sin(phase * 2 + i) * 0.5, r, hairG);
      }
      for (const dir of [-1, 1]) {
        circle(c, dir * 11.6, hy - 5.5, 4.7, hairG);
        circle(c, dir * 12.3, hy + 0.5, 4.1, hairG);
      }
      c.fillStyle = hairG;
      c.beginPath(); c.arc(0, hy - 4.2, 12.1, Math.PI * 1.08, Math.PI * 1.92);
      c.quadraticCurveTo(0, hy - 11.5, -12.1, hy - 4.2); c.closePath(); c.fill();
      // 環鬚
      c.fillStyle = hairG;
      c.beginPath();
      c.moveTo(-10.6, hy + 0.5);
      c.quadraticCurveTo(-11.5, hy + 11.5, -4.5, hy + 15.5);
      c.quadraticCurveTo(0, hy + 17, 4.5, hy + 15.5);
      c.quadraticCurveTo(11.5, hy + 11.5, 10.6, hy + 0.5);
      c.quadraticCurveTo(6, hy + 5.8, 0, hy + 5.4);
      c.quadraticCurveTo(-6, hy + 5.8, -10.6, hy + 0.5);
      c.closePath(); c.fill();
      for (let i = -3; i <= 3; i++) {
        curve(c, i * 2.8, hy + 7, i * 3.2, hy + 11.5, i * 2.1, hy + 15 - Math.abs(i), alpha(shade(pal.hair, 0.5), 0.5), 1.2);
      }
      ellipse(c, 0, hy + 5.8, 4.4, 1.9, shade(pal.hair, -0.04));
      rr(c, -11.8, hy - 9.6, 23.6, 3.4, 1.7, flash ? "#FFF" : "#C65D4E", true);
      circle(c, 0, hy - 7.9, 2.2, flash ? "#FFF" : "#D9A441", true);
      break;
    }
    case "fan": { // 諸葛亮：綸巾、垂帶、淡定神情
      for (const dir of [-1, 1]) {
        curve(c, dir * 10.8, hy - 5, dir * 13.6, hy + 4 + Math.sin(phase * 1.4 + dir) * 1.3, dir * 11.8, hy + 11.5, flash ? "#FFF" : "#4A5A52", 3.1);
        curve(c, dir * 10.8, hy - 5, dir * 12.6, hy + 3, dir * 11.2, hy + 10, alpha("#BFE3D8", 0.8), 1.2);
      }
      const cloth = vgrad(c, hy - 18, hy - 5, flash ? "#FFF" : "#66786C", flash ? "#FFF" : "#3E4A42");
      c.fillStyle = cloth;
      c.beginPath();
      c.moveTo(-11.8, hy - 5.5);
      c.quadraticCurveTo(-12.4, hy - 15.5, -5.5, hy - 16.8);
      c.lineTo(5.5, hy - 16.8);
      c.quadraticCurveTo(12.4, hy - 15.5, 11.8, hy - 5.5);
      c.quadraticCurveTo(0, hy - 9.2, -11.8, hy - 5.5);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
      rr(c, -5.2, hy - 20.6, 10.4, 5.2, 2.4, cloth, true);
      rr(c, -12.2, hy - 8.4, 24.4, 3.8, 1.9, vgrad(c, hy - 8.4, hy - 4.6, flash ? "#FFF" : "#8FA998", flash ? "#FFF" : "#5B7263"), true);
      drawMotif(c, "crane", 0, hy - 12.6, flash ? "#FFF" : "#EAF2E4", 0.78);
      // 鬢髮
      for (const dir of [-1, 1]) curve(c, dir * 10.6, hy - 4.5, dir * 11.8, hy + 1.5, dir * 10.4, hy + 6.5, pal.hair, 2.3);
      break;
    }
    case "dancer": { // 貂蟬：雙髻、花簪、額飾、耳墜
      const hairG = vgrad(c, hy - 16, hy - 2, shade(pal.hair, 0.20), shade(pal.hair, -0.08));
      c.fillStyle = hairG;
      c.beginPath(); c.arc(0, hy - 3.6, 12.1, Math.PI * 1.04, Math.PI * 1.96);
      c.quadraticCurveTo(0, hy - 10.8, -12.1, hy - 3.6); c.closePath(); c.fill();
      // 瀏海弧線
      curve(c, -10.5, hy - 6.2, -4, hy - 10.6, 0, hy - 7.4, alpha(shade(pal.hair, 0.45), 0.65), 1.5);
      curve(c, 10.5, hy - 6.2, 4, hy - 10.6, 0, hy - 7.4, alpha(shade(pal.hair, 0.45), 0.65), 1.5);
      for (const dir of [-1, 1]) {
        const bx = dir * 10.6, by = hy - 12.6 + Math.sin(phase * 1.8 + dir) * 0.55;
        circle(c, bx, by, 5.6, hairG, true);
        c.strokeStyle = alpha(shade(pal.hair, 0.5), 0.65); c.lineWidth = 1.3;
        c.beginPath(); c.arc(bx, by, 3.6, Math.PI * 0.15, Math.PI * 1.25); c.stroke();
        drawMotif(c, "flower", bx + dir * 1.6, by - 3.4, flash ? "#FFF" : "#E86A92", 0.72);
        line(c, bx - dir * 1.5, by - 4.5, bx + dir * 4.8, by - 8.2, flash ? "#FFF" : "#D9A441", 1.5);
        circle(c, bx + dir * 5.2, by - 8.5, 1.55, flash ? "#FFF" : "#F2C84B", true);
        // 耳墜
        line(c, dir * 11.4, hy + 2.6, dir * 11.8, hy + 6.4, flash ? "#FFF" : "#D9A441", 1.15);
        circle(c, dir * 11.9, hy + 7.6, 1.75, flash ? "#FFF" : "#F2A0C0", true);
      }
      // 額飾
      curve(c, -7.5, hy - 8.6, 0, hy - 11.2, 7.5, hy - 8.6, flash ? "#FFF" : "#D9A441", 1.55);
      poly(c, [[0, hy - 10.6], [2.5, hy - 7.8], [0, hy - 5.2], [-2.5, hy - 7.8]], flash ? "#FFF" : "#E86A92", true);
      circle(c, -0.7, hy - 8.7, 0.65, "rgba(255,255,255,0.9)");
      break;
    }
    case "halberd": { // 呂布：束髮金冠、雉雞翎、劍眉
      const sway = Math.sin(phase * 1.45) * 2.6;
      for (const dir of [-1, 1]) {
        // 雉雞翎（雙層曲線 + 眼斑）
        curve(c, dir * 4.2, hy - 14.5, dir * 17, hy - 31, dir * 24.5 + sway, hy - 21.5, flash ? "#FFF" : "#8A5A3A", 3.4);
        curve(c, dir * 4.2, hy - 14.5, dir * 16, hy - 29, dir * 23.2 + sway, hy - 20.8, flash ? "#FFF" : "#D9A441", 1.75);
        ellipse(c, dir * 23.8 + sway, hy - 21.8, 3.4, 2.3, flash ? "#FFF" : "#3E6B8C", dir * 0.55);
        ellipse(c, dir * 23.8 + sway, hy - 21.8, 1.8, 1.15, flash ? "#FFF" : "#E86A92", dir * 0.55);
        circle(c, dir * 23.8 + sway, hy - 21.8, 0.72, flash ? "#FFF" : "#FFF3D6");
      }
      const hairG = vgrad(c, hy - 16, hy - 3, shade(pal.hair, 0.24), shade(pal.hair, -0.06));
      c.fillStyle = hairG;
      c.beginPath(); c.arc(0, hy - 3.8, 12.2, Math.PI * 1.03, Math.PI * 1.97);
      c.quadraticCurveTo(0, hy - 11, -12.2, hy - 3.8); c.closePath(); c.fill();
      for (const dir of [-1, 1]) curve(c, dir * 10.8, hy - 5, dir * 12, hy + 1, dir * 10.8, hy + 6.8, pal.hair, 2.5);
      rr(c, -12.4, hy - 9.2, 24.8, 4.4, 2.2, vgrad(c, hy - 9.2, hy - 4.8, flash ? "#FFF" : "#5A4A52", flash ? "#FFF" : "#2E262C"), true);
      line(c, -11.5, hy - 7.1, 11.5, hy - 7.1, flash ? "#FFF" : "#D9A441", 1.35);
      circle(c, 0, hy - 13.8, 4.15, hairG, true);
      rr(c, -4.6, hy - 15.6, 9.2, 3.8, 1.9, vgrad(c, hy - 15.6, hy - 11.8, flash ? "#FFF" : "#F2C84B", flash ? "#FFF" : "#B8842E"), true);
      circle(c, 0, hy - 7.1, 2.75, flash ? "#FFF" : "#C65D4E", true);
      circle(c, -0.85, hy - 8.0, 0.85, "rgba(255,255,255,0.9)");
      break;
    }
    case "qin": { // 周瑜：束髮金冠、紅絲帶、鬢髮
      const hairG = vgrad(c, hy - 16, hy - 3, shade(pal.hair, 0.24), shade(pal.hair, -0.06));
      c.fillStyle = hairG;
      c.beginPath(); c.arc(0, hy - 3.8, 12.2, Math.PI * 1.03, Math.PI * 1.97);
      c.quadraticCurveTo(0, hy - 11, -12.2, hy - 3.8); c.closePath(); c.fill();
      for (const dir of [-1, 1]) {
        curve(c, dir * 10.8, hy - 5, dir * 12.2, hy + 2, dir * 10.6, hy + 8.5, pal.hair, 2.5);
        curve(c, dir * 11.6, hy - 7.5, dir * 16, hy - 1 + Math.sin(phase * 1.7 + dir) * 1.6, dir * 14.2, hy + 6, flash ? "#FFF" : "#C65D4E", 2.6);
      }
      rr(c, -12.4, hy - 9.2, 24.8, 4.4, 2.2, vgrad(c, hy - 9.2, hy - 4.8, flash ? "#FFF" : "#8C3A2E", flash ? "#FFF" : "#5E2820"), true);
      line(c, -11.5, hy - 7.1, 11.5, hy - 7.1, flash ? "#FFF" : "#F2C84B", 1.35);
      circle(c, 0, hy - 14.2, 4.4, hairG, true);
      rr(c, -5.2, hy - 16.2, 10.4, 4.2, 2.1, vgrad(c, hy - 16.2, hy - 12, flash ? "#FFF" : "#F2C84B", flash ? "#FFF" : "#B8842E"), true);
      drawMotif(c, "flame", 0, hy - 7.1, flash ? "#FFF" : "#F8D98C", 0.62);
      break;
    }
    case "eyepatch": { // 夏侯惇：深藍兜鍪、左眼眼罩、短髯（右眼仍為三角眼）
      const steel = vgrad(c, hy - 15, hy - 2, flash ? "#FFF" : "#8FA8BC", flash ? "#FFF" : "#4E5E74");
      for (const dir of [-1, 1]) rr(c, dir > 0 ? 8.6 : -12.4, hy - 3.5, 3.8, 8.5, 1.8, steel, true);
      c.fillStyle = steel;
      c.beginPath(); c.arc(0, hy - 3.2, 12.3, Math.PI * 1.02, Math.PI * 1.98);
      c.quadraticCurveTo(0, hy - 9.5, -12.3, hy - 3.2); c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
      rr(c, -12.6, hy - 6.4, 25.2, 3.6, 1.8, vgrad(c, hy - 6.4, hy - 2.8, flash ? "#FFF" : "#5E6E8C", flash ? "#FFF" : "#33465E"), true);
      const sway = Math.sin(phase * 1.7) * 1.8;
      for (let i = -2; i <= 2; i++) curve(c, 0, hy - 15.2, i * 2 + sway * 0.5, hy - 20, i * 2.8 + sway, hy - 16.5 - Math.abs(i) * 0.7, flash ? "#FFF" : "#33465E", 2.1);
      circle(c, 0, hy - 15.4, 2.9, flash ? "#FFF" : "#D9A441", true);
      drawMotif(c, "eye", 0, hy - 10.6, flash ? "#FFF" : "#33465E", 0.7);
      // 眼罩（覆左眼）+ 斜帶
      line(c, -11.5, hy - 6.5, 10.5, hy + 3.5, flash ? "#FFF" : "#2E2622", 2.0);
      ellipse(c, -4.9, hy + 0.7, 4.6, 3.9, vgrad(c, hy - 3, hy + 4.5, flash ? "#FFF" : "#4A4038", flash ? "#FFF" : "#26221F"), -0.25);
      c.strokeStyle = flash ? "#FFF" : "#D9A441"; c.lineWidth = 1.15;
      c.beginPath(); c.ellipse(-4.9, hy + 0.7, 4.6, 3.9, -0.25, 0, TAU); c.stroke();
      // 短髯
      const beardG = vgrad(c, hy + 4, hy + 16, shade(pal.hair, 0.18), shade(pal.hair, -0.06));
      c.fillStyle = beardG;
      c.beginPath();
      c.moveTo(-9.4, hy + 2.5);
      c.quadraticCurveTo(-9.8, hy + 11.5, -4, hy + 15.5);
      c.quadraticCurveTo(0, hy + 17, 4, hy + 15.5);
      c.quadraticCurveTo(9.8, hy + 11.5, 9.4, hy + 2.5);
      c.quadraticCurveTo(5, hy + 6.6, 0, hy + 6.2);
      c.quadraticCurveTo(-5, hy + 6.6, -9.4, hy + 2.5);
      c.closePath(); c.fill();
      ellipse(c, 0, hy + 6.5, 4.2, 1.85, shade(pal.hair, -0.03));
      break;
    }
    case "lancer": { // 馬超：銀盔白纓、獅紋、錦袍領
      const steel = vgrad(c, hy - 15, hy - 2, flash ? "#FFF" : "#F4F7F8", flash ? "#FFF" : "#A8B8C4");
      for (const dir of [-1, 1]) {
        c.fillStyle = steel;
        c.beginPath();
        c.moveTo(dir * 9.5, hy - 7);
        c.quadraticCurveTo(dir * 17.5, hy - 13, dir * 18.5, hy - 5.5);
        c.quadraticCurveTo(dir * 13.5, hy - 4.2, dir * 10.5, hy - 2.2);
        c.closePath(); c.fill();
        c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
        rr(c, dir > 0 ? 8.6 : -12.4, hy - 3.5, 3.8, 8.5, 1.8, steel, true);
      }
      c.fillStyle = steel;
      c.beginPath(); c.arc(0, hy - 3.2, 12.3, Math.PI * 1.02, Math.PI * 1.98);
      c.quadraticCurveTo(0, hy - 9.5, -12.3, hy - 3.2); c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
      rr(c, -12.6, hy - 6.4, 25.2, 3.6, 1.8, vgrad(c, hy - 6.4, hy - 2.8, flash ? "#FFF" : "#E8EDF2", flash ? "#FFF" : "#9FB0BE"), true);
      drawMotif(c, "lion", 0, hy - 10.6, flash ? "#FFF" : "#A84A3C", 0.72);
      const sway = Math.sin(phase * 1.8) * 2.6;
      for (let i = -3; i <= 3; i++) {
        curve(c, 0, hy - 15.2, i * 2.3 + sway * 0.5, hy - 23, i * 3.4 + sway, hy - 17.5 - Math.abs(i) * 0.8, flash ? "#FFF" : "#FFFDF4", 2.5);
      }
      circle(c, 0, hy - 15.4, 3.0, flash ? "#FFF" : "#D9A441", true);
      break;
    }
    case "archer": { // 黃忠：老將白髯、銅盔、靶心徽
      const beardG = vgrad(c, hy + 3, hy + 25, flash ? "#FFF" : "#F4EFE2", flash ? "#FFF" : "#CFC4AC");
      c.fillStyle = beardG;
      c.beginPath();
      c.moveTo(-8.4, hy + 2.5);
      c.quadraticCurveTo(-8.6, hy + 15, -3.4, hy + 23 + Math.sin(phase * 1.3) * 1.0);
      c.quadraticCurveTo(0, hy + 25.5, 3.4, hy + 23 + Math.cos(phase * 1.3) * 1.0);
      c.quadraticCurveTo(8.6, hy + 15, 8.4, hy + 2.5);
      c.quadraticCurveTo(4.4, hy + 6.6, 0, hy + 6.0);
      c.quadraticCurveTo(-4.4, hy + 6.6, -8.4, hy + 2.5);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
      for (let i = -2; i <= 2; i++) curve(c, i * 3.0, hy + 7.5, i * 3.3, hy + 14.5, i * 2.1, hy + 22 - Math.abs(i) * 1.5, alpha("#A89A7E", 0.6), 1.2);
      ellipse(c, 0, hy + 6.2, 3.8, 1.7, flash ? "#FFF" : "#E8E2D4");
      const steel = vgrad(c, hy - 15, hy - 2, flash ? "#FFF" : "#E4D8B8", flash ? "#FFF" : "#9A8460");
      for (const dir of [-1, 1]) rr(c, dir > 0 ? 8.6 : -12.4, hy - 3.5, 3.8, 8, 1.8, steel, true);
      c.fillStyle = steel;
      c.beginPath(); c.arc(0, hy - 3.2, 12.3, Math.PI * 1.02, Math.PI * 1.98);
      c.quadraticCurveTo(0, hy - 9.5, -12.3, hy - 3.2); c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
      rr(c, -12.6, hy - 6.4, 25.2, 3.6, 1.8, vgrad(c, hy - 6.4, hy - 2.8, flash ? "#FFF" : "#C9B184", flash ? "#FFF" : "#8A7350"), true);
      drawMotif(c, "target", 0, hy - 10.6, flash ? "#FFF" : "#8C3A2E", 0.7);
      const sway = Math.sin(phase * 1.6) * 1.6;
      for (let i = -2; i <= 2; i++) curve(c, 0, hy - 15.2, i * 1.9 + sway * 0.5, hy - 19.5, i * 2.6 + sway, hy - 16.2 - Math.abs(i) * 0.6, flash ? "#FFF" : "#F2E6C8", 2.0);
      circle(c, 0, hy - 15.4, 2.8, flash ? "#FFF" : "#D9A441", true);
      break;
    }
    case "rings": { // 孫尚香：高馬尾、紅頭巾、太陽徽、耳墜
      const hairG = vgrad(c, hy - 16, hy - 2, shade(pal.hair, 0.20), shade(pal.hair, -0.08));
      const sway = Math.sin(phase * 1.9) * 2.4;
      curve(c, 3.5, hy - 14.5, 13, hy - 10 + sway * 0.5, 15.5 + sway, hy + 6, pal.hair, 5.2);
      curve(c, 3.5, hy - 14.5, 11.5, hy - 9 + sway * 0.5, 13.8 + sway, hy + 5, alpha(shade(pal.hair, 0.45), 0.65), 1.8);
      c.fillStyle = hairG;
      c.beginPath(); c.arc(0, hy - 3.6, 12.1, Math.PI * 1.04, Math.PI * 1.96);
      c.quadraticCurveTo(0, hy - 10.8, -12.1, hy - 3.6); c.closePath(); c.fill();
      curve(c, -10.5, hy - 6.2, -4, hy - 10.6, 0, hy - 7.4, alpha(shade(pal.hair, 0.45), 0.65), 1.5);
      curve(c, 10.5, hy - 6.2, 4, hy - 10.6, 0, hy - 7.4, alpha(shade(pal.hair, 0.45), 0.65), 1.5);
      rr(c, -12.4, hy - 9.6, 24.8, 4.6, 2.3, vgrad(c, hy - 9.6, hy - 5, flash ? "#FFF" : "#D97A5C", flash ? "#FFF" : "#A84A3C"), true);
      drawMotif(c, "sun", 0, hy - 7.3, flash ? "#FFF" : "#FFF3D6", 0.6);
      circle(c, 3.5, hy - 14.8, 3.1, hairG, true);
      circle(c, 3.5, hy - 14.8, 1.7, flash ? "#FFF" : "#F2C84B", true);
      for (const dir of [-1, 1]) {
        line(c, dir * 11.4, hy + 2.6, dir * 11.8, hy + 6.2, flash ? "#FFF" : "#D9A441", 1.15);
        circle(c, dir * 11.9, hy + 7.4, 1.7, flash ? "#FFF" : "#F8B86A", true);
      }
      break;
    }
    case "lord": { // 劉備：進賢冠、冠翼、短鬚、桃紋徽
      // 短鬚（下頷一圈，不遮臉）
      const beardG = vgrad(c, hy + 5, hy + 16, shade(pal.hair, 0.16), shade(pal.hair, -0.10));
      c.fillStyle = beardG;
      c.beginPath();
      c.moveTo(-9.2, hy + 1.5);
      c.quadraticCurveTo(-9.6, hy + 11, -4.2, hy + 14.6);
      c.quadraticCurveTo(0, hy + 16.2, 4.2, hy + 14.6);
      c.quadraticCurveTo(9.6, hy + 11, 9.2, hy + 1.5);
      c.quadraticCurveTo(5.2, hy + 7.6, 0, hy + 7.0);
      c.quadraticCurveTo(-5.2, hy + 7.6, -9.2, hy + 1.5);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
      for (let i = -2; i <= 2; i++) {
        curve(c, i * 3.0, hy + 8.2, i * 3.3, hy + 11.5, i * 2.2, hy + 14.2 - Math.abs(i) * 0.9, alpha(shade(pal.hair, 0.45), 0.5), 1.15);
      }
      ellipse(c, 0, hy + 6.9, 3.4, 1.55, shade(pal.hair, -0.05));
      // 進賢冠（深青冠身 + 冠翼 + 金飾）
      const cap = vgrad(c, hy - 17, hy - 5, flash ? "#FFF" : "#3E5E4A", flash ? "#FFF" : "#24382C");
      for (const dir of [-1, 1]) {
        c.fillStyle = cap;
        c.beginPath();
        c.moveTo(dir * 9.8, hy - 8.5);
        c.quadraticCurveTo(dir * 17.5, hy - 12.5, dir * 18.2, hy - 6.5);
        c.quadraticCurveTo(dir * 13.5, hy - 4.6, dir * 10.6, hy - 3.4);
        c.closePath(); c.fill();
        c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
        curve(c, dir * 11.5, hy - 8.2, dir * 15, hy - 10.4, dir * 17.2, hy - 7, alpha("#D9A441", 0.9), 1.4);
      }
      c.fillStyle = cap;
      c.beginPath(); c.arc(0, hy - 3.6, 12.3, Math.PI * 1.02, Math.PI * 1.98);
      c.quadraticCurveTo(0, hy - 12.5, -12.3, hy - 3.6); c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
      rr(c, -12.5, hy - 8.6, 25, 4.8, 2.4, vgrad(c, hy - 8.6, hy - 3.8, flash ? "#FFF" : "#4E7A5E", flash ? "#FFF" : "#2E4A38"), true);
      curve(c, -10, hy - 11.2, 0, hy - 14.6, 10, hy - 11.2, alpha("#D9A441", 0.95), 1.6);
      drawMotif(c, "peach", 0, hy - 13.4, flash ? "#FFF" : "#F2A0B4", 0.62);
      for (const dir of [-1, 1]) curve(c, dir * 11.9, hy - 5.5, dir * 14.6, hy + 0.5 + Math.sin(phase * 1.6 + dir) * 1.3, dir * 13.2, hy + 5.5, flash ? "#FFF" : "#C65D4E", 2.2);
      break;
    }
  }
}

export function drawHero(
  c: Ctx, hero: HeroDef, x: number, y: number, facing: number,
  walkPhase: number, flash: boolean, scale = 1, motion: SpriteMotion = {},
) {
  // 體型差異化：scale 整體大小、height 垂直拉伸（諸葛亮修長/黃忠佝僂）、lean 前傾
  const s = scale * (hero.visual?.scale ?? 1);
  const heightMul = hero.visual?.height ?? 1;
  const lean = hero.visual?.lean ?? 0;
  const pal = heroPalette(hero, flash);
  const bulk = hero.visual?.bulk ?? 1;
  const attack = motion.attack ?? 0;
  const hurt = motion.hurt ?? 0;
  const time = motion.time ?? walkPhase * 0.16;
  const bob = Math.abs(Math.sin(walkPhase)) * 2.3 + (motion.portrait ? Math.sin(time * 2.1) * 0.9 : 0);
  groundShadow(c, x, y + 19.5 * s, 16.5 * s * bulk, 0.26);
  // 腳下光暈（辨識玩家位置）
  if (!motion.portrait) {
    const g = c.createRadialGradient(x, y + 15 * s, 2, x, y + 15 * s, 27 * s);
    g.addColorStop(0, alpha(pal.glow, 0.20));
    g.addColorStop(1, alpha(pal.glow, 0));
    c.fillStyle = g;
    c.beginPath(); c.ellipse(x, y + 15 * s, 27 * s, 10.5 * s, 0, 0, TAU); c.fill();
    // 圓相（ensō）墨環：筆壓漸變的未閉合圓 + 墨滴
    c.lineCap = "round";
    for (let i = 0; i < 22; i++) {
      const a0 = time * 0.7 + (i / 22) * TAU * 0.86;
      const a1 = time * 0.7 + ((i + 1) / 22) * TAU * 0.86;
      const press = Math.sin((i / 22) * Math.PI);
      c.strokeStyle = alpha(pal.glow, 0.16 + press * 0.34);
      c.lineWidth = (0.8 + press * 2.6) * s;
      c.beginPath();
      c.ellipse(x, y + 17.5 * s, 18.5 * s, 6.6 * s, 0, a0, a1);
      c.stroke();
    }
    for (let i = 0; i < 3; i++) {
      const a = time * 0.7 + TAU * 0.86 + i * 0.16;
      c.fillStyle = alpha(pal.glow, 0.5 - i * 0.14);
      c.beginPath();
      c.arc(x + Math.cos(a) * 19.5 * s, y + 17.5 * s + Math.sin(a) * 7 * s, (1.9 - i * 0.5) * s, 0, TAU);
      c.fill();
    }
  }
  c.save();
  c.translate(x + (hurt > 0 ? Math.sin(time * 72) * 2.1 * hurt * s : 0), y - bob * s);
  c.scale((facing < 0 ? -1 : 1) * s * (1 + hurt * 0.10), s * heightMul * (1 - hurt * 0.13));
  c.rotate(weaponSwing(attack) * 0.07 - hurt * 0.05 + lean);
  const armor = hero.style === "spear" || hero.style === "dao" || hero.style === "halberd" || hero.style === "eyepatch" || hero.style === "lancer" || hero.style === "archer" || hero.style === "rings" || hero.style === "lord";
  const dress = hero.style === "dancer";
  // 披風 / 絲帶（身後）
  if (hero.style !== "dancer") drawCape(c, pal.cape, walkPhase, bulk, hero.style === "halberd" ? 34 : hero.style === "rings" ? 24 : 30);
  if (dress) {
    for (const dir of [-1, 1]) {
      const wave = Math.sin(walkPhase * 1.45 + dir * 1.7) * 4.2;
      curve(c, dir * 10, 0, dir * 21, 5 + wave, dir * 18.5, 15 + wave, flash ? "#FFF" : "#F2B8CC", 3.6);
      curve(c, dir * 10, 1.5, dir * 19, 7 + wave, dir * 16.8, 16 + wave, flash ? "#FFF" : "#E86A92", 1.55);
    }
  }
  drawBoots(c, walkPhase, bulk, armor ? "#4A4038" : pal.accent, pal.trim, dress);
  // 後手（武器在前手，後手先畫）
  drawArm(c, pal, -1, walkPhase, 0, { armor, wideSleeve: dress || hero.style === "fan" || hero.style === "qin" });
  drawTorso(c, pal, bulk, walkPhase, {
    armor,
    dress,
    motif: hero.visual?.motif ?? "star",
    sash: dress ? (flash ? "#FFF" : "#E86A92") : undefined,
  });
  // 玉佩 / 香囊
  if (hero.style === "fan") {
    curve(c, 5.2, 8.5, 7.2, 12.5, 6.4, 16.2, flash ? "#FFF" : "#8FA998", 1.35);
    circle(c, 6.4, 17.4, 2.5, flash ? "#FFF" : "#BFE3D8", true);
    drawMotif(c, "crane", 6.4, 17.4, flash ? "#FFF" : "#5B8C6E", 0.42);
  }
  const hand = drawArm(c, pal, 1, walkPhase, attack, { armor, wideSleeve: dress || hero.style === "fan" || hero.style === "qin", reach: dress ? 1.5 : 0 });
  // 武器（握在前手）
  switch (hero.style) {
    case "spear": drawSpearWeapon(c, hand.hx + 1.5, hand.hy, walkPhase, attack, flash); break;
    case "dao": drawDaoWeapon(c, hand.hx + 1.5, hand.hy, walkPhase, attack, flash, true); break;
    case "snake": drawSpearWeapon(c, hand.hx + 1.5, hand.hy, walkPhase, attack, flash, true); break;
    case "fan": drawFanWeapon(c, hand.hx + 2, hand.hy - 1, walkPhase, attack, flash); break;
    case "halberd": drawHalberdWeapon(c, hand.hx + 1.5, hand.hy, walkPhase, attack, flash); break;
    case "qin": drawQinWeapon(c, hand.hx + 1, hand.hy, walkPhase, attack, flash); break;
    case "eyepatch": drawDaoWeapon(c, hand.hx + 1.5, hand.hy, walkPhase, attack, flash, true); break;
    case "lancer": drawSpearWeapon(c, hand.hx + 1.5, hand.hy, walkPhase, attack, flash); break;
    case "archer": drawBowWeapon(c, hand.hx + 1, hand.hy, walkPhase, attack, flash); break;
    case "rings": drawRingsWeapon(c, hand.hx + 1, hand.hy, walkPhase, attack, flash); break;
    case "lord": drawTwinSwordsWeapon(c, hand.hx + 1, hand.hy, walkPhase, attack, flash); break;
    case "dancer": {
      // 舞袖絲帶 + 花枝
      const wave = Math.sin(walkPhase * 1.7) * 3.6;
      curve(c, hand.hx, hand.hy, hand.hx + 12, hand.hy - 5 + wave, hand.hx + 15, hand.hy + 6 + wave, flash ? "#FFF" : "#F7C8D8", 3.4);
      curve(c, hand.hx, hand.hy + 1.5, hand.hx + 10.5, hand.hy - 1 + wave, hand.hx + 13, hand.hy + 9 + wave, flash ? "#FFF" : "#E86A92", 1.5);
      line(c, hand.hx, hand.hy, hand.hx + 7.5, hand.hy - 11, flash ? "#FFF" : "#7A5A42", 1.7);
      drawMotif(c, "flower", hand.hx + 9, hand.hy - 13, flash ? "#FFF" : "#F2A0C0", 0.85);
      drawMotif(c, "flower", hand.hx + 5.8, hand.hy - 9.2, flash ? "#FFF" : "#F7C8D8", 0.58);
      break;
    }
  }
  // 握柄手指覆蓋（讓武器看起來真的被握住）
  if (hero.style !== "dancer") {
    ellipse(c, hand.hx + 1.2, hand.hy + 0.4, 3.0, 2.55, vgrad(c, hand.hy - 3, hand.hy + 3.5, shade(pal.skin, 0.08), shade(pal.skin, -0.14)));
    curve(c, hand.hx - 0.8, hand.hy - 1.2, hand.hx + 1.2, hand.hy - 0.4, hand.hx + 3.2, hand.hy - 1.1, alpha(shade(pal.skin, -0.3), 0.55), 1.0);
  }
  drawHeroHead(c, hero, pal, walkPhase, flash);
  // 肖像模式小閃光
  if (motion.portrait && !flash) {
    const tw = 0.55 + Math.sin(time * 2.6) * 0.3;
    sparkle(c, -19, -24 + Math.sin(time * 1.8) * 2, 3.6, alpha(pal.glow, tw), time * 0.7);
    circle(c, 20, -8 + Math.cos(time * 2.2) * 2, 2.1, alpha("#B03A2E", 0.75));
    circle(c, 23.5, -3.5 + Math.cos(time * 2.2) * 2, 1.2, alpha("#B03A2E", 0.5));
    circle(c, -22, -16 + Math.sin(time * 1.8) * 2, 1.4, alpha("#2B2620", 0.45));
  }
  c.restore();
}

// ============================================================
// 敵人
// ============================================================
function enemyMotif(def: EnemyDef): string {
  if (def.visual?.motif) return def.visual.motif;
  switch (def.behavior) {
    case "shooter": return "bow";
    case "dasher": return "horse";
    case "tank": return "shield";
    case "lobber": return "rock";
    case "zigzag": return "hood";
    case "summoner": return "talisman";
    case "brute": return "club";
    default: return "spear";
  }
}

function drawEnemyWeapon(c: Ctx, motif: string, hand: { hx: number; hy: number }, phase: number, attack: number, flash: boolean, accent: string) {
  const sw = weaponSwing(attack);
  switch (motif) {
    case "spear": case "turban": case "shield":
      drawSpearWeapon(c, hand.hx + 1, hand.hy, phase, attack, flash);
      break;
    case "bow": {
      c.save(); c.translate(hand.hx + 3, hand.hy - 2); c.rotate(-0.12 - sw * 0.35);
      c.strokeStyle = flash ? "#FFF" : "#7A5A3E"; c.lineWidth = 3.1; c.lineCap = "round";
      c.beginPath(); c.arc(-7, 0, 17, -Math.PI / 2.35, Math.PI / 2.35); c.stroke();
      c.strokeStyle = flash ? "#FFF" : "rgba(250,246,230,0.92)"; c.lineWidth = 1.15;
      const topY = Math.sin(-Math.PI / 2.35) * 17, botY = Math.sin(Math.PI / 2.35) * 17;
      const edgeX = -7 + Math.cos(Math.PI / 2.35) * 17;
      c.beginPath(); c.moveTo(edgeX, topY); c.lineTo(-7 - sw * 4, 0); c.lineTo(edgeX, botY); c.stroke();
      line(c, -9 - sw * 4, 0, 15, 0, flash ? "#FFF" : "#A88A62", 2.2);
      poly(c, [[20, 0], [12.5, -3.4], [12.5, 3.4]], flash ? "#FFF" : "#D8DEE4", true);
      poly(c, [[-9 - sw * 4, 0], [-15 - sw * 4, -4.2], [-13.5 - sw * 4, 0], [-15 - sw * 4, 4.2]], flash ? "#FFF" : accent);
      c.restore();
      break;
    }
    case "hood": {
      c.save(); c.translate(hand.hx + 1, hand.hy); c.rotate(-0.7 - sw * 1.5);
      if (sw > 0.08) {
        c.strokeStyle = `rgba(216,222,228,${0.55 * sw})`; c.lineWidth = 4.5; c.lineCap = "round";
        c.beginPath(); c.arc(0, 0, 24, -1.3, -0.2); c.stroke();
      }
      line(c, 0, 7, 0, -3, flash ? "#FFF" : "#3A3542", 3.6);
      rr(c, -4.2, -4.6, 8.4, 2.6, 1.3, flash ? "#FFF" : "#D9A441");
      poly(c, [[0, -21], [3.5, -8], [1.4, -4.5], [-1.4, -4.5], [-3.5, -8]], vgrad(c, -21, -4, flash ? "#FFF" : "#F2F5F8", flash ? "#FFF" : "#9AA8B4"), true);
      c.restore();
      break;
    }
    case "rock": {
      const lift = sw * 5;
      const rx = hand.hx + 3.5, ry = hand.hy - 8 - lift;
      c.fillStyle = vgrad(c, ry - 8, ry + 8, flash ? "#FFF" : "#B8B2A4", flash ? "#FFF" : "#7E786C");
      c.beginPath();
      c.moveTo(rx - 7.5, ry + 3); c.lineTo(rx - 4.5, ry - 5.5); c.lineTo(rx + 2.5, ry - 8);
      c.lineTo(rx + 8, ry - 2.5); c.lineTo(rx + 6.5, ry + 5.5); c.lineTo(rx - 1, ry + 7.5);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.1; c.stroke();
      curve(c, rx - 4, ry - 4, rx, ry - 6.5, rx + 4.5, ry - 3.5, "rgba(255,255,255,0.65)", 1.5);
      line(c, rx - 2, ry + 1, rx + 3, ry + 4, "rgba(90,84,74,0.55)", 1.2);
      break;
    }
    case "talisman": {
      c.save(); c.translate(hand.hx + 1.5, hand.hy); c.rotate(-0.22 - sw * 0.8);
      line(c, 0, 19, 0, -29, flash ? "#FFF" : "#6E5640", 3.8);
      line(c, -0.85, 18, -0.85, -28, flash ? "#FFF" : "#9A7A58", 1.3);
      circle(c, 0, -31.5, 4.6, flash ? "#FFF" : "#B8A2E8", true);
      circle(c, -1.4, -33.2, 1.5, "rgba(255,255,255,0.9)");
      sparkle(c, 0, -31.5, 7.5, alpha(flash ? "#FFF" : "#D8C8F2", 0.55 + sw * 0.4), phase);
      // 符紙
      c.save(); c.translate(4.8, -22); c.rotate(0.18 + Math.sin(phase * 2.2) * 0.12);
      rr(c, -3.4, -7.5, 6.8, 15, 1.1, flash ? "#FFF" : "#F6E3A8", true);
      c.strokeStyle = flash ? "#FFF" : "#C65D4E"; c.lineWidth = 1.25; c.lineCap = "round";
      c.beginPath(); c.moveTo(-1.8, -4.8); c.lineTo(1.8, -4.8); c.moveTo(0, -6.2); c.lineTo(0, 2.5);
      c.moveTo(-1.7, 0.2); c.lineTo(1.7, 0.2); c.moveTo(-1.2, 4.8); c.lineTo(1.2, 4.8); c.stroke();
      c.restore();
      c.restore();
      break;
    }
    case "club": {
      c.save(); c.translate(hand.hx + 1, hand.hy); c.rotate(-0.5 - sw * 1.45);
      if (sw > 0.08) {
        c.strokeStyle = `rgba(242,184,75,${0.45 * sw})`; c.lineWidth = 7; c.lineCap = "round";
        c.beginPath(); c.arc(0, 0, 34, -1.35, -0.15); c.stroke();
      }
      const clubG = vgrad(c, -34, 12, flash ? "#FFF" : "#9A7350", flash ? "#FFF" : "#5C4230");
      c.fillStyle = clubG;
      c.beginPath();
      c.moveTo(-2.6, 12); c.quadraticCurveTo(-6.8, -8, -5.2, -27);
      c.quadraticCurveTo(-4.4, -35, 0, -35.5);
      c.quadraticCurveTo(4.8, -35, 5.6, -26);
      c.quadraticCurveTo(6.8, -7, 2.6, 12);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
      for (const [sx2, sy2] of [[-3.8, -24], [3.9, -19], [-4.2, -11], [4.3, -5]] as const) {
        poly(c, [[sx2, sy2 - 3.4], [sx2 + Math.sign(sx2) * 4.6, sy2], [sx2, sy2 + 3.4]], flash ? "#FFF" : "#D8DEE4", true);
      }
      curve(c, -2.8, -30, -3.8, -14, -2.4, 7, "rgba(255,255,255,0.35)", 1.6);
      c.restore();
      break;
    }
    default:
      drawDaoWeapon(c, hand.hx + 1, hand.hy, phase, attack, flash);
  }
}

function drawEnemyHead(c: Ctx, _def: EnemyDef, pal: Palette, motif: string, phase: number, flash: boolean) {
  const hy = -15.2;
  if (motif === "hood") {
    // 兜帽 + 面罩，只露眼睛
    const hoodG = vgrad(c, hy - 15, hy + 13, shade(pal.robe, 0.18), shade(pal.robe, -0.22));
    c.fillStyle = hoodG;
    c.beginPath();
    c.moveTo(-12.6, hy + 10);
    c.quadraticCurveTo(-14.5, hy - 8, -5, hy - 13.5);
    c.quadraticCurveTo(2.5, hy - 16.5, 8.5, hy - 11);
    c.quadraticCurveTo(14.5, hy - 5, 12.4, hy + 10);
    c.quadraticCurveTo(0, hy + 14.5, -12.6, hy + 10);
    c.closePath(); c.fill();
    c.strokeStyle = OUTLINE; c.lineWidth = 1.2; c.stroke();
    ellipse(c, 0, hy + 0.8, 9.6, 10.4, vgrad(c, hy - 10, hy + 11, shade(pal.skin, 0.08), shade(pal.skin, -0.10)));
    rr(c, -9.8, hy + 2.2, 19.6, 8.6, 4.2, vgrad(c, hy + 2, hy + 11, shade(pal.robe, 0.05), shade(pal.robe, -0.25)), true);
    for (const dir of [-1, 1]) {
      // 面罩上只露三角眼（無鼻無嘴，與全體人物一致）
      drawTriangleEye(c, dir * 4.95, hy - 1.1, dir, "angry", { scale: 1.02 });
      line(c, dir * 8.6, hy - 5.4, dir * 1.6, hy - 3.9, "#2B2622", 1.9);
    }
    curve(c, -10.5, hy - 8.5, 0, hy - 13.5, 10.5, hy - 8.5, alpha(pal.accent, 0.95), 2.0);
    // 圍巾尾
    curve(c, -10, hy + 8, -17, hy + 12 + Math.sin(phase * 2.1) * 2.2, -15.5, hy + 19, flash ? "#FFF" : pal.accent, 3.4);
    return;
  }
  circle(c, 0, hy, 11.1, vgrad(c, hy - 11, hy + 11, shade(pal.skin, 0.10), shade(pal.skin, -0.10)), true);
  ellipse(c, -4, hy - 6, 4.8, 3.1, "rgba(255,255,255,0.28)", -0.5);
  drawFace(c, 0, hy + 1.1, motif === "talisman" ? "sly" : "angry", pal.skin, "rgba(242,160,150,0.34)");
  switch (motif) {
    case "turban": {
      const cloth = vgrad(c, hy - 14, hy - 4, flash ? "#FFF" : "#F2D96B", flash ? "#FFF" : "#C9A832");
      c.fillStyle = cloth;
      c.beginPath(); c.arc(0, hy - 3.2, 11.7, Math.PI * 1.02, Math.PI * 1.98);
      c.quadraticCurveTo(0, hy - 10, -11.7, hy - 3.2); c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.1; c.stroke();
      rr(c, -12, hy - 7.8, 24, 4.4, 2.2, cloth, true);
      curve(c, -10.5, hy - 9.8, 0, hy - 12.8, 10.5, hy - 9.8, alpha("#FFF3C4", 0.85), 1.5);
      circle(c, 9.8, hy - 6.2, 3.1, cloth, true);
      curve(c, 10.5, hy - 4, 15.5, hy + 2 + Math.sin(phase * 1.9) * 1.6, 13.8, hy + 8.5, flash ? "#FFF" : "#E8C84A", 2.7);
      curve(c, -11.5, hy - 5.5, -15.5, hy + 0.5, -13.8, hy + 6.5, flash ? "#FFF" : "#D9B84A", 2.4);
      break;
    }
    case "spear": case "shield": case "horse": {
      const steel = vgrad(c, hy - 14, hy - 2, flash ? "#FFF" : "#D8E2EA", flash ? "#FFF" : "#8496A6");
      for (const dir of [-1, 1]) rr(c, dir > 0 ? 8.2 : -11.8, hy - 3.2, 3.6, 8, 1.7, steel, true);
      c.fillStyle = steel;
      c.beginPath(); c.arc(0, hy - 3, 11.8, Math.PI * 1.02, Math.PI * 1.98);
      c.quadraticCurveTo(0, hy - 9.2, -11.8, hy - 3); c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.1; c.stroke();
      rr(c, -12.1, hy - 6.1, 24.2, 3.4, 1.7, vgrad(c, hy - 6.1, hy - 2.7, shade(pal.trim, 0.18), shade(pal.trim, -0.18)), true);
      const plume = motif === "horse" ? "#C65D4E" : pal.accent;
      for (let i = -2; i <= 2; i++) {
        curve(c, 0, hy - 13.6, i * 2.0, hy - 18.6, i * 2.8 + Math.sin(phase * 1.8 + i) * 0.8, hy - 15.2 - Math.abs(i) * 0.6, flash ? "#FFF" : plume, 2.0);
      }
      circle(c, 0, hy - 13.8, 2.5, flash ? "#FFF" : "#D9A441", true);
      break;
    }
    case "bow": case "rock": {
      const cloth = vgrad(c, hy - 13, hy - 4, shade(pal.robe, 0.16), shade(pal.robe, -0.18));
      c.fillStyle = cloth;
      c.beginPath(); c.arc(0, hy - 3.4, 11.6, Math.PI * 1.04, Math.PI * 1.96);
      c.quadraticCurveTo(0, hy - 9.8, -11.6, hy - 3.4); c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.1; c.stroke();
      rr(c, -11.9, hy - 7.4, 23.8, 3.9, 1.95, vgrad(c, hy - 7.4, hy - 3.5, shade(pal.trim, 0.14), shade(pal.trim, -0.16)), true);
      circle(c, 0, hy - 11.6, 2.7, cloth, true);
      curve(c, 9.5, hy - 6, 14.5, hy - 1 + Math.sin(phase * 1.8) * 1.4, 12.8, hy + 5.5, pal.accent, 2.4);
      if (motif === "bow") { // 箭袋（肩後）
        c.save(); c.translate(-11.5, hy + 13); c.rotate(0.42);
        rr(c, -3.6, -8, 7.2, 16, 2.6, flash ? "#FFF" : "#7A5A3E", true);
        for (let i = -1; i <= 1; i++) {
          line(c, i * 2.2, -7, i * 2.7, -14.5, flash ? "#FFF" : "#A88A62", 1.7);
          poly(c, [[i * 2.7, -14.5], [i * 2.7 - 2.4, -10.5], [i * 2.7 + 2.4, -10.5]], flash ? "#FFF" : "#E8E0C8");
        }
        c.restore();
      }
      break;
    }
    case "talisman": {
      const hat = vgrad(c, hy - 27, hy - 5, flash ? "#FFF" : "#6B5A9E", flash ? "#FFF" : "#3E3263");
      c.fillStyle = hat;
      c.beginPath();
      c.moveTo(-11.5, hy - 5.5); c.lineTo(0, hy - 28.5); c.lineTo(11.5, hy - 5.5);
      c.quadraticCurveTo(0, hy - 9.5, -11.5, hy - 5.5);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.15; c.stroke();
      curve(c, -6.5, hy - 13.5, 0, hy - 16.5, 6.5, hy - 13.5, alpha("#D8C8F2", 0.85), 1.6);
      sparkle(c, 0, hy - 20.5, 3.4, flash ? "#FFF" : "#E8DFF8", phase * 0.8);
      rr(c, -12.2, hy - 8.2, 24.4, 4.1, 2.05, vgrad(c, hy - 8.2, hy - 4.1, shade(pal.trim, 0.16), shade(pal.trim, -0.16)), true);
      // 山羊鬍
      c.fillStyle = vgrad(c, hy + 5, hy + 17, shade(pal.hair, 0.3), shade(pal.hair, -0.05));
      c.beginPath();
      c.moveTo(-4.6, hy + 5.5); c.quadraticCurveTo(-3.4, hy + 13.5, 0, hy + 17.5);
      c.quadraticCurveTo(3.4, hy + 13.5, 4.6, hy + 5.5);
      c.quadraticCurveTo(0, hy + 8.2, -4.6, hy + 5.5);
      c.closePath(); c.fill();
      break;
    }
    case "club": {
      const hairG = vgrad(c, hy - 16, hy + 8, shade(pal.hair, 0.24), shade(pal.hair, -0.08));
      for (let i = -3; i <= 3; i++) circle(c, i * 4.0, hy - 11.2 - (3 - Math.abs(i)) * 1.05, 5.1 - Math.abs(i) * 0.4, hairG);
      for (const dir of [-1, 1]) { circle(c, dir * 11.2, hy - 5, 4.5, hairG); circle(c, dir * 11.8, hy + 0.8, 3.9, hairG); }
      c.fillStyle = hairG;
      c.beginPath();
      c.moveTo(-10.2, hy + 0.8);
      c.quadraticCurveTo(-11, hy + 11, -4.2, hy + 14.8);
      c.quadraticCurveTo(0, hy + 16.2, 4.2, hy + 14.8);
      c.quadraticCurveTo(11, hy + 11, 10.2, hy + 0.8);
      c.quadraticCurveTo(5.6, hy + 5.6, 0, hy + 5.2);
      c.quadraticCurveTo(-5.6, hy + 5.6, -10.2, hy + 0.8);
      c.closePath(); c.fill();
      ellipse(c, 0, hy + 5.6, 4.1, 1.8, shade(pal.hair, -0.04));
      // 骨頭髮飾
      c.save(); c.translate(8.6, hy - 13.2); c.rotate(0.65);
      rr(c, -1.5, -5.5, 3, 11, 1.5, flash ? "#FFF" : "#F2EAD8", true);
      circle(c, -2.1, -5.6, 2.15, flash ? "#FFF" : "#F2EAD8"); circle(c, 2.1, -5.6, 2.15, flash ? "#FFF" : "#F2EAD8");
      circle(c, -2.1, 5.6, 2.15, flash ? "#FFF" : "#F2EAD8"); circle(c, 2.1, 5.6, 2.15, flash ? "#FFF" : "#F2EAD8");
      c.restore();
      break;
    }
    default: {
      c.fillStyle = vgrad(c, hy - 13, hy - 3, shade(pal.hair, 0.18), shade(pal.hair, -0.10));
      c.beginPath(); c.arc(0, hy - 3.6, 11.5, Math.PI * 1.03, Math.PI * 1.97);
      c.quadraticCurveTo(0, hy - 9.6, -11.5, hy - 3.6); c.closePath(); c.fill();
      rr(c, -11.8, hy - 7.2, 23.6, 3.6, 1.8, pal.trim, true);
    }
  }
}

function drawHorseEnemy(c: Ctx, def: EnemyDef, pal: Palette, phase: number, flash: boolean, attack: number) {
  const gallop = Math.sin(phase * 1.55);
  const bodyY = 7 + Math.abs(Math.cos(phase * 1.55)) * -1.6;
  const horse = flash ? "#FFFFFF" : "#9A7350";
  const horseDark = flash ? "#FFF" : "#75573F";
  // 馬尾
  curve(c, -21, bodyY - 3, -30, bodyY + 2 + gallop * 2.5, -27.5, bodyY + 13 + gallop * 2, horseDark, 4.6);
  curve(c, -21, bodyY - 2, -27, bodyY + 4, -24.5, bodyY + 13, flash ? "#FFF" : "#5C4230", 2.4);
  // 馬腿（奔跑）
  for (const [lx, ph] of [[-14, 0], [-8.5, Math.PI], [12, Math.PI], [17.5, 0]] as const) {
    const swing = Math.sin(phase * 1.55 + ph) * 6.5;
    const lift = Math.max(0, Math.cos(phase * 1.55 + ph)) * 3.4;
    line(c, lx, bodyY + 5, lx + swing * 0.55, bodyY + 12.5 - lift * 0.4, horseDark, 4.4);
    line(c, lx + swing * 0.55, bodyY + 12.5 - lift * 0.4, lx + swing, bodyY + 18.5 - lift, horse, 3.7);
    ellipse(c, lx + swing + 1.6, bodyY + 19.2 - lift, 3.4, 2.1, flash ? "#FFF" : "#4A4038");
  }
  // 馬身
  ellipse(c, 0, bodyY, 23.5, 10.8, vgrad(c, bodyY - 11, bodyY + 11, shade(horse, 0.16), shade(horse, -0.20)));
  c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1.1;
  c.beginPath(); c.ellipse(0, bodyY, 23.5, 10.8, 0, 0, TAU); c.stroke();
  ellipse(c, -7, bodyY - 4.5, 11, 4.6, "rgba(255,255,255,0.20)", -0.12);
  // 馬頸與頭
  c.fillStyle = vgrad(c, bodyY - 18, bodyY + 6, shade(horse, 0.14), shade(horse, -0.16));
  c.beginPath();
  c.moveTo(13, bodyY - 6);
  c.quadraticCurveTo(20, bodyY - 17, 27.5, bodyY - 18.5);
  c.quadraticCurveTo(34, bodyY - 17.5, 35.5, bodyY - 11.5);
  c.quadraticCurveTo(36, bodyY - 6.5, 30.5, bodyY - 5.2);
  c.quadraticCurveTo(23, bodyY - 3.5, 19, bodyY + 3.5);
  c.quadraticCurveTo(14.5, bodyY + 2, 13, bodyY - 6);
  c.closePath(); c.fill();
  c.strokeStyle = OUTLINE_SOFT; c.stroke();
  // 鬃毛
  for (let i = 0; i < 5; i++) {
    const t = i / 4;
    curve(c, 15 + t * 11, bodyY - 8 - t * 9.5, 11 + t * 10, bodyY - 5 - t * 8 + gallop * 1.4, 13.5 + t * 10.5, bodyY - 0.5 - t * 7.5, horseDark, 3.1);
  }
  poly(c, [[24.5, bodyY - 18.5], [26.8, bodyY - 24.5], [29.2, bodyY - 18.8]], horse, true); // 馬耳
  circle(c, 29.8, bodyY - 13.8, 1.75, "#2B2622");
  circle(c, 29.2, bodyY - 14.5, 0.62, "#FFF");
  ellipse(c, 34.2, bodyY - 8.2, 1.25, 0.9, flash ? "#FFF" : "#5C4230");
  curve(c, 30, bodyY - 5.6, 33, bodyY - 4.8, 35.2, bodyY - 6.4, alpha(horseDark, 0.8), 1.3);
  // 馬具：鞍、鞍墊、胸帶、韁繩
  rr(c, -11.5, bodyY - 8.5, 21, 10.5, 3.4, vgrad(c, bodyY - 9, bodyY + 2, flash ? "#FFF" : "#C65D4E", flash ? "#FFF" : "#96453A"), true);
  curve(c, -10.5, bodyY + 0.8, 0, bodyY + 3.4, 8.5, bodyY + 0.8, flash ? "#FFF" : "#F2C84B", 1.6);
  rr(c, -7.5, bodyY - 12.5, 15, 6.2, 2.8, vgrad(c, bodyY - 13, bodyY - 6, flash ? "#FFF" : "#8A6B52", flash ? "#FFF" : "#5C4633"), true);
  curve(c, 17, bodyY - 3, 13, bodyY + 5, 15.5, bodyY + 10.5, flash ? "#FFF" : "#D9A441", 2.5);
  circle(c, 15.8, bodyY + 3.2, 2.3, flash ? "#FFF" : "#F2C84B", true);
  // 騎手（上半身）
  c.save(); c.translate(-1, bodyY - 13.5);
  drawArm(c, pal, -1, phase, 0, { armor: true });
  drawTorso(c, pal, 0.96, phase, { armor: true, motif: "star" });
  const hand = drawArm(c, pal, 1, phase, attack, { armor: true, reach: 1.5 });
  drawSpearWeapon(c, hand.hx + 1.5, hand.hy, phase, attack, flash);
  ellipse(c, hand.hx + 1.2, hand.hy + 0.4, 2.9, 2.45, pal.skin);
  drawEnemyHead(c, def, pal, "horse", phase, flash);
  c.restore();
  curve(c, 12, bodyY - 16, 21, bodyY - 12, 30, bodyY - 9.5, flash ? "#FFF" : "#6E5640", 1.6); // 韁繩
}

function drawEnemyInternal(
  c: Ctx, def: EnemyDef, facing: number, phase: number, flash: boolean,
  elite: boolean, s: number, motion: SpriteMotion,
) {
  const motif = enemyMotif(def);
  const accent = def.visual?.accent ?? def.trim;
  const pal: Palette = flash
    ? { robe: "#FFF", trim: "#F4F7F7", skin: "#FFF", hair: "#EEF2F2", accent: "#FFF", cape: "#F7FAFA", glow: "#FFF" }
    : { robe: def.color, trim: def.trim, skin: "#F2C49B", hair: "#3A2E28", accent, cape: shade(def.color, -0.22), glow: accent };
  const bulk = (def.visual?.bulk ?? 1) * (elite ? 1.06 : 1);
  const attack = motion.attack ?? 0;
  const hurt = motion.hurt ?? (flash ? 1 : 0);
  const bob = Math.abs(Math.sin(phase)) * 1.9;
  c.save();
  c.translate(hurt > 0 ? Math.sin(phase * 9) * 1.5 * hurt * s : 0, -bob * s);
  c.scale((facing < 0 ? -1 : 1) * s * (1 + hurt * 0.16), s * (1 - hurt * 0.18));
  c.rotate(weaponSwing(attack) * 0.06 - hurt * 0.045);
  if (motif === "horse") {
    drawHorseEnemy(c, def, pal, phase, flash, attack);
  } else {
    const armor = motif === "spear" || motif === "shield" || motif === "club";
    if (motif === "talisman" || motif === "club") drawCape(c, pal.cape, phase, bulk, 27);
    drawBoots(c, phase, bulk, "#4A4038", pal.trim);
    drawArm(c, pal, -1, phase, 0, { armor, wideSleeve: motif === "talisman" });
    drawTorso(c, pal, bulk, phase, {
      armor,
      motif: motif === "turban" ? "talisman" : motif === "talisman" ? "star" : undefined,
      sash: motif === "hood" ? (flash ? "#FFF" : pal.accent) : undefined,
    });
    if (motif === "club") { // 鐵鍊腰帶 + 肌肉手臂強調
      for (let i = -3; i <= 3; i++) {
        c.strokeStyle = flash ? "#FFF" : "#9AA8B4"; c.lineWidth = 1.5;
        c.beginPath(); c.ellipse(i * 3.4, 8.6 + Math.abs(i) * 0.35, 2.1, 1.45, i * 0.18, 0, TAU); c.stroke();
      }
      circle(c, -13.8, 1.5 + Math.sin(phase) * 2.4, 5.4, vgrad(c, -4, 7, shade(pal.skin, 0.06), shade(pal.skin, -0.16)), true);
    }
    if (motif === "rock") { // 石彈袋
      ellipse(c, -12.5, 8.5, 5.6, 6.4, vgrad(c, 2, 15, flash ? "#FFF" : "#A67C8C", flash ? "#FFF" : "#6E4F5E"));
      circle(c, -14, 3.8, 3.1, flash ? "#FFF" : "#B8B2A4", true);
      circle(c, -10.8, 3.2, 2.6, flash ? "#FFF" : "#9A9486", true);
      curve(c, -16.5, 7, -12.5, 10.5, -8.5, 7, alpha(pal.trim, 0.9), 1.5);
    }
    const hand = drawArm(c, pal, 1, phase, attack, { armor, wideSleeve: motif === "talisman", reach: motif === "club" ? 1.5 : 0 });
    if (motif === "shield") {
      // 大盾（前置，遮住半身）+ 盾面紋章
      const shX = 13.5 + weaponSwing(attack) * 2.2;
      const shieldG = vgrad(c, -15, 19, flash ? "#FFF" : "#C9B18A", flash ? "#FFF" : "#8A7350");
      c.fillStyle = shieldG;
      c.beginPath();
      c.moveTo(shX - 8.5, -14.5);
      c.quadraticCurveTo(shX, -17.5, shX + 8.5, -14.5);
      c.lineTo(shX + 8.5, 6);
      c.quadraticCurveTo(shX + 8, 15.5, shX, 19.5);
      c.quadraticCurveTo(shX - 8, 15.5, shX - 8.5, 6);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE; c.lineWidth = 1.35; c.stroke();
      c.strokeStyle = flash ? "#FFF" : "#6E5A3E"; c.lineWidth = 2.0;
      c.beginPath();
      c.moveTo(shX - 6.2, -12.2); c.quadraticCurveTo(shX, -14.6, shX + 6.2, -12.2);
      c.lineTo(shX + 6.2, 5.5); c.quadraticCurveTo(shX + 5.8, 13, shX, 16.4);
      c.quadraticCurveTo(shX - 5.8, 13, shX - 6.2, 5.5); c.closePath(); c.stroke();
      line(c, shX, -13.8, shX, 16.8, alpha(flash ? "#FFF" : "#6E5A3E", 0.65), 1.6);
      circle(c, shX, 0.5, 4.6, vgrad(c, -4, 5, flash ? "#FFF" : "#F2C84B", flash ? "#FFF" : "#B8842E"), true);
      drawMotif(c, "star", shX, 0.5, flash ? "#FFF" : "#7A5A14", 0.72);
      for (const [rx, ry] of [[-5.6, -10.5], [5.6, -10.5], [-5.6, 9.5], [5.6, 9.5]] as const) {
        circle(c, shX + rx, ry, 1.25, flash ? "#FFF" : "#D9A441");
      }
      curve(c, shX - 6.8, -11, shX - 3.5, -13.2, shX - 0.5, -13.8, "rgba(255,255,255,0.55)", 1.8);
      drawEnemyWeapon(c, motif, { hx: hand.hx - 3, hy: hand.hy }, phase, attack, flash, accent);
    } else {
      drawEnemyWeapon(c, motif, hand, phase, attack, flash, accent);
      if (motif !== "rock") ellipse(c, hand.hx + 1.1, hand.hy + 0.4, 2.85, 2.4, vgrad(c, hand.hy - 3, hand.hy + 3.4, shade(pal.skin, 0.08), shade(pal.skin, -0.14)));
    }
    drawEnemyHead(c, def, pal, motif, phase, flash);
  }
  if (elite) { // 金冠 + 肩部金飾
    const cy = motif === "horse" ? -42 : -29.5;
    const crownG = vgrad(c, cy - 9, cy + 2, flash ? "#FFF" : "#F8E08C", flash ? "#FFF" : "#C9973F");
    poly(c, [[-8.5, cy], [-8.5, cy - 7], [-4, cy - 2.6], [0, cy - 9.5], [4, cy - 2.6], [8.5, cy - 7], [8.5, cy]], crownG, true);
    circle(c, 0, cy - 3.4, 1.8, flash ? "#FFF" : "#C65D4E", true);
    circle(c, -5.6, cy - 2.8, 1.25, flash ? "#FFF" : "#5B8FB8");
    circle(c, 5.6, cy - 2.8, 1.25, flash ? "#FFF" : "#5B8FB8");
  }
  c.restore();
}

// 一般敵人預渲染快取（LRU 上限，避免記憶體無限成長）
const spriteCache = new Map<string, HTMLCanvasElement>();
// 上限依畫質：每張約 100-300KB，300 張在 Android webview 可達近百 MB，是當機主因之一
const spriteCacheMax = () => [200, 140, 88][spriteQuality]!;
function cachedEnemySprite(
  def: EnemyDef, facing: number, phase: number, flash: boolean, s: number, motion: SpriteMotion,
): { canvas: HTMLCanvasElement; w: number; h: number; anchorY: number } {
  const motif = enemyMotif(def);
  const w = (motif === "horse" ? 158 : 112) * s;
  const h = 132 * s;
  const anchorY = 84 * s;
  const phaseSteps = spriteQuality === 2 ? 6 : 8;
  const phaseQ = Math.floor((((phase % TAU) + TAU) % TAU) / TAU * phaseSteps);
  const attackQ = Math.round(Math.min(1, Math.max(0, motion.attack ?? 0)) * (spriteQuality === 2 ? 1 : 2));
  const key = `${def.id}|${facing < 0 ? -1 : 1}|${phaseQ}|${flash ? 1 : 0}|${attackQ}|${s.toFixed(2)}`;
  let canvas = spriteCache.get(key);
  if (canvas) {
    spriteCache.delete(key);
    spriteCache.set(key, canvas);
    return { canvas, w, h, anchorY };
  }
  const ss = spriteQuality === 2 ? 1 : spriteQuality === 1 ? 1.25 : Math.max(w, h) > 230 ? 1.25 : 1.6;
  canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * ss);
  canvas.height = Math.ceil(h * ss);
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.scale(ss, ss);
    ctx.translate(w / 2, anchorY);
    drawEnemyInternal(ctx, def, facing, (phaseQ / phaseSteps) * TAU, flash, false, s, {
      attack: spriteQuality === 2 ? attackQ : attackQ / 2,
      hurt: flash ? 1 : 0,
      time: motion.time,
    });
  }
  spriteCache.set(key, canvas);
  while (spriteCache.size > spriteCacheMax()) {
    const oldest = spriteCache.keys().next().value;
    if (oldest === undefined) break;
    const evicted = spriteCache.get(oldest);
    spriteCache.delete(oldest);
    if (evicted) { evicted.width = 0; evicted.height = 0; } // 立即釋放 GPU 記憶體
  }
  return { canvas, w, h, anchorY };
}

export function drawEnemy(
  c: Ctx, def: EnemyDef, x: number, y: number, facing: number, phase: number,
  flash: boolean, elite: boolean, charmed: boolean, scaleMul = 1, motion: SpriteMotion = {},
) {
  const s = (def.radius / 15) * scaleMul;
  const motif = enemyMotif(def);
  groundShadow(c, x, y + 19 * s, (motif === "horse" ? 25 : 15.5) * s, elite ? 0.30 : 0.23);
  if (elite) { // 精英金色光環
    const time = motion.time ?? phase * 0.16;
    const pulse = 0.5 + Math.sin(time * 4.2) * 0.16;
    if (spriteQuality < 2) {
    const g = c.createRadialGradient(x, y - 8 * s, 4, x, y - 8 * s, 38 * s);
    g.addColorStop(0, `rgba(242,200,75,${0.22 * pulse + 0.10})`);
    g.addColorStop(1, "rgba(242,200,75,0)");
    c.fillStyle = g;
    c.beginPath(); c.arc(x, y - 8 * s, 38 * s, 0, TAU); c.fill();
    }
    c.strokeStyle = `rgba(242,200,75,${0.55 * pulse + 0.25})`;
    c.lineWidth = 2.2 * s;
    c.setLineDash([7 * s, 6 * s]);
    c.lineDashOffset = -time * 26 * s;
    c.beginPath(); c.ellipse(x, y + 17 * s, 21 * s, 7.6 * s, 0, 0, TAU); c.stroke();
    c.setLineDash([]);
  }
  if (!elite && scaleMul === 1 && typeof document !== "undefined") {
    const spr = cachedEnemySprite(def, facing, phase, flash, s, motion);
    c.drawImage(spr.canvas, x - spr.w / 2, y - spr.anchorY, spr.w, spr.h);
  } else {
    c.save(); c.translate(x, y);
    drawEnemyInternal(c, def, facing, phase, flash, elite, s, motion);
    c.restore();
  }
  if (charmed) {
    const time = motion.time ?? phase * 0.16;
    for (let i = 0; i < 3; i++) {
      const hx = x + Math.sin(time * 3.1 + i * 2.1) * 13 * s;
      const hy = y - (30 + i * 7) * s + Math.cos(time * 4 + i) * 2.4 * s;
      heartShape(c, hx, hy, (4.6 - i * 0.7) * s, i === 1 ? "#F28CB8" : "#E86A92");
      circle(c, hx - 1.4 * s, hy - 1.6 * s, 0.9 * s, "rgba(255,255,255,0.9)");
    }
  }
}

// ============================================================
// Boss（專屬造型 + 光環 + 名牌）
// ============================================================
function drawBossHead(c: Ctx, def: BossDef, pal: Palette, phase: number, flash: boolean, enraged: boolean) {
  const motif = def.visual?.motif ?? "warlord";
  const hy = -16.5;
  circle(c, 0, hy, 12.4, vgrad(c, hy - 12, hy + 12, shade(pal.skin, 0.10), shade(pal.skin, -0.10)), true);
  ellipse(c, -4.4, hy - 6.8, 5.4, 3.5, "rgba(255,255,255,0.28)", -0.5);
  drawFace(c, 0, hy + 1.3, motif === "talisman" ? "sly" : "fierce", pal.skin, "rgba(242,150,140,0.36)");
  if (enraged && !flash) { // 狂暴紅眼（三角眼染朱砂紅，與 drawFace 的眼位對齊）
    for (const dir of [-1, 1]) {
      drawTriangleEye(c, dir * 5.15, hy + 0.8, dir, motif === "talisman" ? "sly" : "fierce", {
        pupil: "rgba(232,80,60,0.95)",
        sclera: "rgba(255,232,214,0.92)",
      });
    }
  }
  if (motif === "talisman") { // 張寶：黃巾道冠 + 長鬚 + 符額
    const cloth = vgrad(c, hy - 17, hy - 4, flash ? "#FFF" : "#F2D96B", flash ? "#FFF" : "#B8912A");
    c.fillStyle = cloth;
    c.beginPath(); c.arc(0, hy - 3.6, 12.9, Math.PI * 1.02, Math.PI * 1.98);
    c.quadraticCurveTo(0, hy - 11, -12.9, hy - 3.6); c.closePath(); c.fill();
    c.strokeStyle = OUTLINE; c.lineWidth = 1.2; c.stroke();
    rr(c, -13.2, hy - 8.6, 26.4, 4.9, 2.45, cloth, true);
    rr(c, -4.6, hy - 18.6, 9.2, 7.5, 2.4, cloth, true);
    drawMotif(c, "talisman", 0, hy - 14.8, flash ? "#FFF" : "#C65D4E", 0.82);
    for (const dir of [-1, 1]) {
      curve(c, dir * 12.6, hy - 6, dir * 17.5, hy + 1 + Math.sin(phase * 1.8 + dir) * 1.8, dir * 15.6, hy + 10.5, flash ? "#FFF" : "#E8C84A", 3.4);
      curve(c, dir * 12.2, hy - 4.5, dir * 15.8, hy + 3, dir * 13.8, hy + 11.5, flash ? "#FFF" : "#C9A832", 2.0);
    }
    const beardG = vgrad(c, hy + 4, hy + 24, shade(pal.hair, 0.34), shade(pal.hair, 0.02));
    c.fillStyle = beardG;
    c.beginPath();
    c.moveTo(-8.8, hy + 3);
    c.quadraticCurveTo(-8.6, hy + 16, -3.4, hy + 23.5 + Math.sin(phase * 1.3) * 1.1);
    c.quadraticCurveTo(0, hy + 26, 3.4, hy + 23.5 + Math.cos(phase * 1.3) * 1.1);
    c.quadraticCurveTo(8.6, hy + 16, 8.8, hy + 3);
    c.quadraticCurveTo(4.4, hy + 7.2, 0, hy + 6.6);
    c.quadraticCurveTo(-4.4, hy + 7.2, -8.8, hy + 3);
    c.closePath(); c.fill();
    for (let i = -2; i <= 2; i++) curve(c, i * 3.1, hy + 8, i * 3.4, hy + 15.5, i * 2.1, hy + 22.5 - Math.abs(i) * 1.5, alpha(shade(pal.hair, 0.62), 0.6), 1.3);
    ellipse(c, 0, hy + 6.8, 4.2, 1.9, shade(pal.hair, 0.12));
  } else if (motif === "tyrant") { // 董卓：進賢冠 + 濃髯 + 金飾
    const beardG = vgrad(c, hy + 3, hy + 20, shade(pal.hair, 0.20), shade(pal.hair, -0.08));
    c.fillStyle = beardG;
    c.beginPath();
    c.moveTo(-10.8, hy + 1.5);
    c.quadraticCurveTo(-12, hy + 13.5, -5, hy + 19);
    c.quadraticCurveTo(0, hy + 21, 5, hy + 19);
    c.quadraticCurveTo(12, hy + 13.5, 10.8, hy + 1.5);
    c.quadraticCurveTo(6, hy + 6.6, 0, hy + 6.2);
    c.quadraticCurveTo(-6, hy + 6.6, -10.8, hy + 1.5);
    c.closePath(); c.fill();
    for (let i = -3; i <= 3; i++) curve(c, i * 2.9, hy + 7.5, i * 3.3, hy + 13, i * 2.2, hy + 18.5 - Math.abs(i), alpha(shade(pal.hair, 0.5), 0.5), 1.25);
    ellipse(c, 0, hy + 6.6, 4.8, 2.05, shade(pal.hair, -0.03));
    const hat = vgrad(c, hy - 19, hy - 5, flash ? "#FFF" : "#5C4A5E", flash ? "#FFF" : "#332638");
    c.fillStyle = hat;
    c.beginPath();
    c.moveTo(-12.6, hy - 5.8);
    c.quadraticCurveTo(-13.2, hy - 16.5, -6, hy - 17.8);
    c.lineTo(6, hy - 17.8);
    c.quadraticCurveTo(13.2, hy - 16.5, 12.6, hy - 5.8);
    c.quadraticCurveTo(0, hy - 9.6, -12.6, hy - 5.8);
    c.closePath(); c.fill();
    c.strokeStyle = OUTLINE; c.lineWidth = 1.2; c.stroke();
    rr(c, -13, hy - 9.4, 26, 4.6, 2.3, vgrad(c, hy - 9.4, hy - 4.8, flash ? "#FFF" : "#7A5A72", flash ? "#FFF" : "#46324A"), true);
    line(c, -12, hy - 7.1, 12, hy - 7.1, flash ? "#FFF" : "#D9A441", 1.5);
    for (let i = -2; i <= 2; i++) circle(c, i * 5.4, hy - 13.8, 1.65, flash ? "#FFF" : "#F2C84B", true);
    circle(c, 0, hy - 7.1, 2.9, flash ? "#FFF" : "#C65D4E", true);
    circle(c, -0.9, hy - 8.1, 0.9, "rgba(255,255,255,0.9)");
    for (const dir of [-1, 1]) { // 冠帶 + 耳墜
      curve(c, dir * 12.4, hy - 6.5, dir * 16.4, hy + 1 + Math.sin(phase * 1.6 + dir) * 1.5, dir * 14.8, hy + 9.5, flash ? "#FFF" : "#C65D4E", 3.0);
      circle(c, dir * 12.2, hy + 5.6, 2.0, flash ? "#FFF" : "#F2C84B", true);
    }
  } else if (motif === "admiral") { // 蔡瑁：水師將帽 + 短髯 + 波浪紋
    const hat = vgrad(c, hy - 18, hy - 5, flash ? "#FFF" : "#5E8A94", flash ? "#FFF" : "#2E4A52");
    c.fillStyle = hat;
    c.beginPath();
    c.moveTo(-12.8, hy - 5.8);
    c.quadraticCurveTo(-13.4, hy - 16, -6, hy - 17.4);
    c.lineTo(6, hy - 17.4);
    c.quadraticCurveTo(13.4, hy - 16, 12.8, hy - 5.8);
    c.quadraticCurveTo(0, hy - 9.4, -12.8, hy - 5.8);
    c.closePath(); c.fill();
    c.strokeStyle = OUTLINE; c.lineWidth = 1.2; c.stroke();
    rr(c, -13.2, hy - 9.2, 26.4, 4.6, 2.3, vgrad(c, hy - 9.2, hy - 4.6, flash ? "#FFF" : "#7FA8B2", flash ? "#FFF" : "#3E5E66"), true);
    for (let i = -2; i <= 2; i++) {
      c.strokeStyle = flash ? "#FFF" : "rgba(191,227,216,0.9)"; c.lineWidth = 1.5; c.lineCap = "round";
      c.beginPath(); c.arc(i * 5.2, hy - 12.6, 2.7, Math.PI * 1.08, Math.PI * 1.92); c.stroke();
    }
    circle(c, 0, hy - 7, 2.7, flash ? "#FFF" : "#F2A65A", true);
    for (const dir of [-1, 1]) curve(c, dir * 12.6, hy - 6, dir * 16.4, hy + 1 + Math.sin(phase * 1.7 + dir) * 1.5, dir * 14.8, hy + 9.5, flash ? "#FFF" : "#7FD8C9", 3.0);
    const beardG = vgrad(c, hy + 4, hy + 17, shade(pal.hair, 0.18), shade(pal.hair, -0.06));
    c.fillStyle = beardG;
    c.beginPath();
    c.moveTo(-9.6, hy + 2.5);
    c.quadraticCurveTo(-10, hy + 12.5, -4, hy + 16.5);
    c.quadraticCurveTo(0, hy + 18, 4, hy + 16.5);
    c.quadraticCurveTo(10, hy + 12.5, 9.6, hy + 2.5);
    c.quadraticCurveTo(5, hy + 6.8, 0, hy + 6.4);
    c.quadraticCurveTo(-5, hy + 6.8, -9.6, hy + 2.5);
    c.closePath(); c.fill();
    ellipse(c, 0, hy + 6.7, 4.4, 1.95, shade(pal.hair, -0.03));
  } else if (motif === "strategist") { // 司馬懿：深色綸巾 + 山羊鬍 + 鷹視
    for (const dir of [-1, 1]) {
      curve(c, dir * 11.4, hy - 5, dir * 14.6, hy + 5 + Math.sin(phase * 1.4 + dir) * 1.4, dir * 12.6, hy + 13, flash ? "#FFF" : "#332E3E", 3.4);
      curve(c, dir * 11.4, hy - 5, dir * 13.6, hy + 4, dir * 12, hy + 11.5, alpha("#B8A2E8", 0.8), 1.3);
    }
    const cloth = vgrad(c, hy - 19, hy - 5, flash ? "#FFF" : "#5A5266", flash ? "#FFF" : "#2E2A38");
    c.fillStyle = cloth;
    c.beginPath();
    c.moveTo(-12.4, hy - 5.8);
    c.quadraticCurveTo(-13, hy - 16.5, -5.8, hy - 17.8);
    c.lineTo(5.8, hy - 17.8);
    c.quadraticCurveTo(13, hy - 16.5, 12.4, hy - 5.8);
    c.quadraticCurveTo(0, hy - 9.8, -12.4, hy - 5.8);
    c.closePath(); c.fill();
    c.strokeStyle = OUTLINE; c.lineWidth = 1.2; c.stroke();
    rr(c, -5.6, hy - 21.6, 11.2, 5.6, 2.6, cloth, true);
    rr(c, -12.8, hy - 8.8, 25.6, 4.2, 2.1, vgrad(c, hy - 8.8, hy - 4.6, flash ? "#FFF" : "#7A6E94", flash ? "#FFF" : "#463E5C"), true);
    drawMotif(c, "eye", 0, hy - 13.4, flash ? "#FFF" : "#D8C8F2", 0.8);
    const beardG = vgrad(c, hy + 5, hy + 20, shade(pal.hair, 0.30), shade(pal.hair, 0.02));
    c.fillStyle = beardG;
    c.beginPath();
    c.moveTo(-5.2, hy + 5.5);
    c.quadraticCurveTo(-4, hy + 15, 0, hy + 20);
    c.quadraticCurveTo(4, hy + 15, 5.2, hy + 5.5);
    c.quadraticCurveTo(0, hy + 8.6, -5.2, hy + 5.5);
    c.closePath(); c.fill();
    ellipse(c, 0, hy + 6.4, 4.0, 1.8, shade(pal.hair, 0.05));
  } else if (motif === "cavalier") { // 曹純/夏侯恩：騎兵兜鍪 + 金纓 + 短髯
    const steel = vgrad(c, hy - 16, hy - 2, flash ? "#FFF" : "#D8D2E4", flash ? "#FFF" : "#7A6E94");
    for (const dir of [-1, 1]) {
      c.fillStyle = steel;
      c.beginPath();
      c.moveTo(dir * 10, hy - 7.5);
      c.quadraticCurveTo(dir * 19, hy - 14, dir * 20, hy - 4.5);
      c.quadraticCurveTo(dir * 14, hy - 3.2, dir * 11, hy - 1.6);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
      rr(c, dir > 0 ? 9.2 : -13.2, hy - 3.6, 4, 9.2, 1.9, steel, true);
    }
    c.fillStyle = steel;
    c.beginPath(); c.arc(0, hy - 3.4, 13, Math.PI * 1.02, Math.PI * 1.98);
    c.quadraticCurveTo(0, hy - 10.2, -13, hy - 3.4); c.closePath(); c.fill();
    c.strokeStyle = OUTLINE; c.lineWidth = 1.2; c.stroke();
    rr(c, -13.3, hy - 7, 26.6, 4, 2, vgrad(c, hy - 7, hy - 3, flash ? "#FFF" : "#9A8AB2", flash ? "#FFF" : "#5A4A72"), true);
    const sway = Math.sin(phase * 1.8) * 2.6;
    for (let i = -3; i <= 3; i++) curve(c, 0, hy - 15.8, i * 2.4 + sway * 0.5, hy - 23.5, i * 3.5 + sway, hy - 18.5 - Math.abs(i) * 0.8, flash ? "#FFF" : "#F2C84B", 2.5);
    circle(c, 0, hy - 15.9, 3.2, flash ? "#FFF" : "#D9A441", true);
    drawMotif(c, "lion", 0, hy - 11.2, flash ? "#FFF" : "#5A4A72", 0.78);
    const beardG = vgrad(c, hy + 4, hy + 16, shade(pal.hair, 0.18), shade(pal.hair, -0.06));
    c.fillStyle = beardG;
    c.beginPath();
    c.moveTo(-9.6, hy + 2.5);
    c.quadraticCurveTo(-10, hy + 12, -4, hy + 16);
    c.quadraticCurveTo(0, hy + 17.5, 4, hy + 16);
    c.quadraticCurveTo(10, hy + 12, 9.6, hy + 2.5);
    c.quadraticCurveTo(5, hy + 6.8, 0, hy + 6.4);
    c.quadraticCurveTo(-5, hy + 6.8, -9.6, hy + 2.5);
    c.closePath(); c.fill();
    ellipse(c, 0, hy + 6.7, 4.4, 1.95, shade(pal.hair, -0.03));
  } else { // 華雄 / 通用武將 Boss：兜鍪 + 紅纓 + 短髯
    const steel = vgrad(c, hy - 16, hy - 2, flash ? "#FFF" : "#E4D8C8", flash ? "#FFF" : "#9A8468");
    for (const dir of [-1, 1]) {
      c.fillStyle = steel;
      c.beginPath();
      c.moveTo(dir * 10, hy - 7.5);
      c.quadraticCurveTo(dir * 18.5, hy - 13.5, dir * 19.5, hy - 5);
      c.quadraticCurveTo(dir * 14, hy - 3.6, dir * 11, hy - 1.8);
      c.closePath(); c.fill();
      c.strokeStyle = OUTLINE_SOFT; c.lineWidth = 1; c.stroke();
      rr(c, dir > 0 ? 9.2 : -13.2, hy - 3.6, 4, 9.2, 1.9, steel, true);
    }
    c.fillStyle = steel;
    c.beginPath(); c.arc(0, hy - 3.4, 13, Math.PI * 1.02, Math.PI * 1.98);
    c.quadraticCurveTo(0, hy - 10.2, -13, hy - 3.4); c.closePath(); c.fill();
    c.strokeStyle = OUTLINE; c.lineWidth = 1.2; c.stroke();
    rr(c, -13.3, hy - 7, 26.6, 4, 2, vgrad(c, hy - 7, hy - 3, flash ? "#FFF" : "#C9A86A", flash ? "#FFF" : "#8A6D3E"), true);
    const sway = Math.sin(phase * 1.7) * 2.4;
    for (let i = -3; i <= 3; i++) {
      curve(c, 0, hy - 15.8, i * 2.3 + sway * 0.5, hy - 22.5, i * 3.3 + sway, hy - 18 - Math.abs(i) * 0.8, flash ? "#FFF" : "#C65D4E", 2.5);
    }
    circle(c, 0, hy - 15.9, 3.2, flash ? "#FFF" : "#D9A441", true);
    drawMotif(c, "tiger", 0, hy - 11.2, flash ? "#FFF" : "#7A4A3A", 0.78);
    const beardG = vgrad(c, hy + 4, hy + 16, shade(pal.hair, 0.18), shade(pal.hair, -0.06));
    c.fillStyle = beardG;
    c.beginPath();
    c.moveTo(-9.6, hy + 2.5);
    c.quadraticCurveTo(-10, hy + 12, -4, hy + 16);
    c.quadraticCurveTo(0, hy + 17.5, 4, hy + 16);
    c.quadraticCurveTo(10, hy + 12, 9.6, hy + 2.5);
    c.quadraticCurveTo(5, hy + 6.8, 0, hy + 6.4);
    c.quadraticCurveTo(-5, hy + 6.8, -9.6, hy + 2.5);
    c.closePath(); c.fill();
    ellipse(c, 0, hy + 6.7, 4.4, 1.95, shade(pal.hair, -0.03));
  }
}

export function drawBoss(
  c: Ctx, def: BossDef, x: number, y: number, facing: number, phase: number,
  flash: boolean, motion: SpriteMotion = {},
) {
  const s = def.radius / 15;
  const motif = def.visual?.motif ?? "warlord";
  const bulk = def.visual?.bulk ?? 1.12;
  const glow = def.visual?.glow ?? def.trim;
  const pal: Palette = flash
    ? { robe: "#FFF", trim: "#F4F7F7", skin: "#FFF", hair: "#EEF2F2", accent: "#FFF", cape: "#F7FAFA", glow: "#FFF" }
    : { robe: def.color, trim: def.trim, skin: "#F2C49B", hair: "#33291F", accent: def.trim, cape: def.visual?.cape ?? shade(def.color, -0.25), glow };
  const attack = motion.attack ?? 0;
  const hurt = motion.hurt ?? (flash ? 1 : 0);
  const time = motion.time ?? phase * 0.16;
  const enraged = motion.enraged ?? false;
  // 壓迫感光環：地面法陣 + 身後輝光
  const auraR = 44 * s;
  const g = c.createRadialGradient(x, y - 10 * s, 4, x, y - 10 * s, auraR);
  g.addColorStop(0, alpha(glow, enraged ? 0.34 : 0.22));
  g.addColorStop(0.62, alpha(glow, enraged ? 0.16 : 0.09));
  g.addColorStop(1, alpha(glow, 0));
  c.fillStyle = g;
  c.beginPath(); c.arc(x, y - 10 * s, auraR, 0, TAU); c.fill();
  groundShadow(c, x, y + 20 * s, 23 * s * bulk, 0.34);
  c.strokeStyle = alpha(glow, 0.55 + Math.sin(time * 3.6) * 0.14);
  c.lineWidth = 2.4 * s;
  c.setLineDash([10 * s, 7 * s]);
  c.lineDashOffset = -time * 34 * s;
  c.beginPath(); c.ellipse(x, y + 18 * s, 27 * s, 9.5 * s, 0, 0, TAU); c.stroke();
  c.setLineDash([]);
  c.strokeStyle = alpha(glow, 0.30);
  c.lineWidth = 1.5 * s;
  c.beginPath(); c.ellipse(x, y + 18 * s, 21 * s, 7.2 * s, 0, 0, TAU); c.stroke();
  for (let i = 0; i < 8; i++) { // 法陣刻痕
    const a = time * 0.7 + (i / 8) * TAU;
    const rx = x + Math.cos(a) * 27 * s, ry = y + 18 * s + Math.sin(a) * 9.5 * s;
    sparkle(c, rx, ry, 2.6 * s, alpha(glow, 0.75), a);
  }
  if (enraged && !flash) { // 狂暴火焰
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU + Math.sin(time * 5 + i) * 0.14;
      const fx = x + Math.cos(a) * 21 * s;
      const fy = y + 8 * s + Math.sin(a) * 7 * s;
      const fh = (10 + Math.sin(time * 11 + i * 2.3) * 3.4) * s;
      ellipse(c, fx, fy - fh * 0.42, 3.6 * s, fh * 0.55, "rgba(242,140,75,0.72)");
      ellipse(c, fx, fy - fh * 0.34, 1.9 * s, fh * 0.36, "rgba(248,217,140,0.88)");
    }
  }
  const bob = Math.abs(Math.sin(phase)) * 1.7;
  c.save();
  c.translate(x + (hurt > 0 ? Math.sin(time * 66) * 2.4 * hurt * s : 0), y - bob * s);
  c.scale((facing < 0 ? -1 : 1) * s * (1 + hurt * 0.09), s * (1 - hurt * 0.11));
  c.rotate(weaponSwing(attack) * 0.055 - hurt * 0.04);
  drawCape(c, pal.cape, phase, bulk * 1.12, 38);
  drawBoots(c, phase, bulk, "#3E342C", pal.trim);
  drawArm(c, pal, -1, phase, 0, { armor: motif !== "talisman", wideSleeve: motif === "talisman" });
  drawTorso(c, pal, bulk, phase, {
    armor: motif !== "talisman",
    motif: motif === "talisman" ? "talisman" : motif === "tyrant" ? "demon" : motif === "admiral" ? "target" : motif === "strategist" ? "eye" : motif === "cavalier" ? "lion" : "tiger",
    sash: flash ? "#FFF" : pal.trim,
  });
  // 肩甲金邊加強
  for (const dir of [-1, 1]) {
    ellipse(c, dir * 11.8 * bulk, -5.2, 6.4, 4.1, vgrad(c, -10, 0, shade(pal.robe, 0.30), shade(pal.robe, -0.14)));
    curve(c, dir * 6.4, -7.6, dir * 11.8, -9.4, dir * 17, -6.4, alpha(flash ? "#FFF" : "#F2C84B", 0.95), 1.8);
    circle(c, dir * 11.8 * bulk, -5.4, 1.7, flash ? "#FFF" : "#F2C84B", true);
  }
  const hand = drawArm(c, pal, 1, phase, attack, { armor: motif !== "talisman", wideSleeve: motif === "talisman", reach: 2 });
  if (motif === "talisman") drawEnemyWeapon(c, "talisman", hand, phase, attack, flash, glow);
  else if (motif === "tyrant") drawHalberdWeapon(c, hand.hx + 1.5, hand.hy, phase, attack, flash);
  else if (motif === "strategist") drawFanWeapon(c, hand.hx + 2, hand.hy - 1, phase, attack, flash);
  else if (motif === "cavalier") drawSpearWeapon(c, hand.hx + 1.5, hand.hy, phase, attack, flash);
  else drawDaoWeapon(c, hand.hx + 1.5, hand.hy, phase, attack, flash, true);
  ellipse(c, hand.hx + 1.2, hand.hy + 0.4, 3.3, 2.8, vgrad(c, hand.hy - 3, hand.hy + 3.6, shade(pal.skin, 0.08), shade(pal.skin, -0.14)));
  drawBossHead(c, def, pal, phase, flash, enraged);
  c.restore();
  // 名牌（不隨朝向翻轉）
  const label = `${def.title}・${def.name}`;
  c.font = `900 ${Math.max(14, Math.round(13.5 * s))}px "Zen Maru Gothic", "Noto Sans TC", sans-serif`;
  c.textAlign = "center"; c.textBaseline = "middle";
  const w = c.measureText(label).width + 34;
  const ly = y - 56 * s;
  const plateG = c.createLinearGradient(x, ly - 13, x, ly + 13);
  plateG.addColorStop(0, "rgba(74,58,48,0.92)");
  plateG.addColorStop(0.5, "rgba(51,65,59,0.94)");
  plateG.addColorStop(1, "rgba(38,48,44,0.94)");
  rr(c, x - w / 2, ly - 13, w, 26, 13, plateG);
  c.strokeStyle = alpha(glow, 0.95); c.lineWidth = 2;
  c.beginPath(); c.roundRect(x - w / 2, ly - 13, w, 26, 13); c.stroke();
  c.strokeStyle = "rgba(255,243,214,0.45)"; c.lineWidth = 1;
  c.beginPath(); c.roundRect(x - w / 2 + 3, ly - 10, w - 6, 20, 10); c.stroke();
  const plateMotif = motif === "talisman" ? "talisman" : motif === "tyrant" ? "demon" : motif === "admiral" ? "target" : motif === "strategist" ? "eye" : motif === "cavalier" ? "lion" : "tiger";
  drawMotif(c, plateMotif, x - w / 2 + 15, ly, alpha(glow, 0.98), 0.72);
  drawMotif(c, plateMotif, x + w / 2 - 15, ly, alpha(glow, 0.98), 0.72);
  c.fillStyle = "#FFF6E0";
  c.fillText(label, x, ly + 0.5);
}
