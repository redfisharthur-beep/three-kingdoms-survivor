import { useCallback, useEffect, useRef, useState } from "react";
import { api, type RunRecord } from "./api";
import {
HEROES, MAPS, WEAPONS, PASSIVES, META_UPGRADES, ACHIEVEMENTS, metaCost,
weaponById, defaultProfile, matchTeamBond, TEAM_PRESETS, type HeroDef, type Profile,
} from "./game/data";
import {
  LobbyClient, RoomClient, probeOnline, createRoom, getPlayerId,
  getNickname, setNickname, getCfUrl, setCfUrl,
  type LobbyRoom, type RoomPlayer, type NetMessage,
} from "./game/net";
import { Engine, type Choice, type HudState, type RunResult } from "./game/engine";
import { drawHero } from "./game/sprites";
import { audio } from "./game/audio";

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

// 頂部安全區遮罩（本地實作，不依賴平台 SDK）：覆蓋狀態列 inset 並向下漸隱，
// 桌面／靜態部署時 inset 為 0，高度自動塌陷。
function SafeAreaTopScrim({ backgroundColor = "var(--bg)" }: { backgroundColor?: string }) {
  return (
    <div
      aria-hidden="true"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        right: 0,
        zIndex: 40,
        pointerEvents: "none",
        height: "calc(var(--twsa-safe-area-inset-top, 0px) + min(2rem, var(--twsa-safe-area-inset-top, 0px)))",
        backgroundColor,
        maskImage:
          "linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.9) 30%, rgba(0,0,0,0.5) 60%, rgba(0,0,0,0) 100%)",
        WebkitMaskImage:
          "linear-gradient(to bottom, rgba(0,0,0,1) 0%, rgba(0,0,0,0.9) 30%, rgba(0,0,0,0.5) 60%, rgba(0,0,0,0) 100%)",
      }}
    />
  );
}

function HeroPortrait({ hero, size = 92, locked = false }: { hero: HeroDef; size?: number; locked?: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let lastDraw = 0;
    const glow = hero.visual?.glow ?? hero.colors.accent;
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (document.hidden || t - lastDraw < 33) return;
      lastDraw = t;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (canvas.width !== size * dpr) { canvas.width = size * dpr; canvas.height = size * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, size, size);
      const cx = size / 2, cy = size / 2;
      const R = size / 2 - 3;
      // 立繪舞台：清爽圓盤（角色本體維持水墨工筆，舞台回到明亮莫蘭迪）
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
      const bg = ctx.createRadialGradient(cx, cy - R * 0.42, 4, cx, cy, R * 1.18);
      bg.addColorStop(0, "#FFFFFF");
      bg.addColorStop(0.55, hero.colors.robe + "26");
      bg.addColorStop(1, hero.colors.robe + "4D");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, size, size);
      // 構圖參數（每位武將不同：位移、遠近、傾斜、朝向、留白側）
      const comp = hero.visual?.portrait ?? { dx: 0, dy: 0, scale: 1, tilt: 0, glowSide: 1 as const };
      const glowSide = comp.glowSide ?? 1;
      // 留白側大光暈（構圖呼吸感，各角色左右不同）
      const sideGlow = ctx.createRadialGradient(cx + glowSide * R * 0.55, cy - R * 0.38, 2, cx + glowSide * R * 0.55, cy - R * 0.38, R * 0.85);
      sideGlow.addColorStop(0, glow + "38");
      sideGlow.addColorStop(1, glow + "00");
      ctx.fillStyle = sideGlow;
      ctx.fillRect(0, 0, size, size);
      // 地面光暈（隨角色位移）
      const ground = ctx.createRadialGradient(cx + comp.dx * size, cy + R * 0.62, 2, cx + comp.dx * size, cy + R * 0.62, R * 0.72);
      ground.addColorStop(0, glow + "4D");
      ground.addColorStop(1, glow + "00");
      ctx.fillStyle = ground;
      ctx.beginPath(); ctx.ellipse(cx + comp.dx * size, cy + R * 0.62, R * 0.72, R * 0.24, 0, 0, Math.PI * 2); ctx.fill();
      // 少量漂浮光塵
      for (let i = 0; i < 4; i++) {
        const px = cx + Math.sin(t / 1300 + i * 2.35) * R * (0.5 + (i % 2) * 0.22);
        const py = cy + Math.cos(t / 1600 + i * 1.71) * R * 0.52;
        ctx.fillStyle = glow + "99";
        ctx.beginPath(); ctx.arc(px, py, 1.6 + (i % 2) * 0.7, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      // 圓盤邊環
      ctx.strokeStyle = hero.colors.robe + "B3";
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(cx, cy, R - 2, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "rgba(255,255,255,0.85)";
      ctx.lineWidth = 1.4;
      ctx.beginPath(); ctx.arc(cx, cy, R - 5.4, 0, Math.PI * 2); ctx.stroke();
      // 姓氏圓徽
      const badgeR = Math.max(10, R * 0.20);
      const badgeX = cx - (hero.visual?.portrait?.glowSide ?? 1) * R * 0.62, badgeY = cy + R * 0.60;
      ctx.beginPath(); ctx.arc(badgeX, badgeY, badgeR, 0, Math.PI * 2);
      ctx.fillStyle = hero.colors.accent; ctx.fill();
      ctx.strokeStyle = "rgba(255,255,255,0.92)"; ctx.lineWidth = 2.2; ctx.stroke();
      ctx.fillStyle = "#FFFFFF";
      ctx.font = `900 ${Math.round(badgeR * 1.05)}px "Zen Maru Gothic", "Noto Sans TC", sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(hero.name.slice(0, 1), badgeX, badgeY + 1);
      // 武將本體（定期揮武姿勢；相位依角色錯開，構圖依 portrait 參數變化）
      const comp2 = hero.visual?.portrait ?? { dx: 0, dy: 0, scale: 1, tilt: 0 };
      const phaseOff = [...hero.id].reduce((a, ch) => a + ch.charCodeAt(0), 0) % 3400;
      const cycle = ((t + phaseOff) % 3400) / 3400;
      const attack = cycle < 0.16 ? 1 - cycle / 0.16 : 0;
      ctx.save();
      if (locked) ctx.filter = "grayscale(0.92) opacity(0.52)";
      ctx.translate(cx + comp2.dx * size, cy + size * 0.10 + comp2.dy * size);
      ctx.rotate(comp2.tilt);
      drawHero(ctx, hero, 0, 0, comp2.flip ? -1 : 1, t / 250 + phaseOff / 900, false, (size / 70) * comp2.scale,
        { time: t / 1000 + phaseOff / 1000, attack: locked ? 0 : attack, portrait: true });
      ctx.restore();
      if (locked) {
        ctx.font = `${Math.round(size * 0.30)}px serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("🔒", cx - (hero.visual?.portrait?.glowSide ?? 1) * R * 0.52, cy + R * 0.55);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [hero, size, locked]);
  return <canvas ref={ref} style={{ width: size, height: size }} aria-label={`${hero.name} 肖像`} role="img" />;
}

function MapPreview({ map }: { map: (typeof MAPS)[number] }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let raf = 0;
    let lastDraw = 0;
    const W = 340, H = 132;
    const theme = map.theme ?? "field";
    const fortress = theme === "fortress";
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (document.hidden || t - lastDraw < 33) return;
      lastDraw = t;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (canvas.width !== W * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // 清爽天空 + 柔和太陽 + 兩朵雲
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      if (fortress || theme === "road") { sky.addColorStop(0, "#F4E7CE"); sky.addColorStop(1, "#FAF3E2"); }
      else if (theme === "river") { sky.addColorStop(0, "#D8ECEC"); sky.addColorStop(1, "#F6EEDC"); }
      else if (theme === "autumn") { sky.addColorStop(0, "#F6E3C8"); sky.addColorStop(1, "#FAF0DC"); }
      else { sky.addColorStop(0, "#DCEBF2"); sky.addColorStop(1, "#F2F4E4"); }
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      const sunX = fortress ? W * 0.82 : W * 0.15;
      ctx.fillStyle = "#F2C84B";
      ctx.beginPath(); ctx.arc(sunX, 26, 13, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "rgba(255,255,255,0.9)";
      for (let i = 0; i < 2; i++) {
        const cx = ((i * 190 + t / (60 + i * 18)) % (W + 120)) - 60;
        const cy = 20 + i * 16;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 26, 9, 0, 0, Math.PI * 2);
        ctx.ellipse(cx - 16, cy + 3, 17, 7, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + 17, cy + 3, 18, 7.5, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // 乾淨地面 + 一條淡路
      const ground = ctx.createLinearGradient(0, 80, 0, H);
      ground.addColorStop(0, map.ground); ground.addColorStop(1, map.ground2);
      ctx.fillStyle = ground;
      ctx.beginPath();
      ctx.moveTo(0, 88);
      ctx.quadraticCurveTo(W * 0.5, 78, W, 88);
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = (map.path ?? "#E7DCC0") + "CC";
      ctx.beginPath();
      ctx.moveTo(W * 0.45, 84); ctx.lineTo(W * 0.55, 84); ctx.lineTo(W * 0.68, H); ctx.lineTo(W * 0.32, H);
      ctx.closePath(); ctx.fill();
      const flag = (fx: number, fy: number, col: string, ch: string, scale = 1) => {
        ctx.strokeStyle = "#8A6B52"; ctx.lineWidth = 3 * scale; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - 42 * scale); ctx.stroke();
        const wave = Math.sin(t / 260 + fx) * 2.2 * scale;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(fx + 1.5, fy - 41 * scale);
        ctx.quadraticCurveTo(fx + 14 * scale, fy - 40 * scale + wave, fx + 26 * scale, fy - 35.5 * scale + wave);
        ctx.quadraticCurveTo(fx + 14 * scale, fy - 32.5 * scale, fx + 1.5, fy - 31.5 * scale);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = "rgba(255,255,255,0.96)";
        ctx.font = `900 ${Math.round(11 * scale)}px "Zen Maru Gothic", sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(ch, fx + 12 * scale, fy - 36.5 * scale + wave * 0.55);
      };
      if (theme === "field") {
        // 一頂營帳 + 兩棵樹 + 一面旗（物件減量）
        const tx = 74, ty = 114;
        ctx.fillStyle = "#FBF3E0";
        ctx.beginPath(); ctx.moveTo(tx - 30, ty); ctx.lineTo(tx, ty - 34); ctx.lineTo(tx + 30, ty); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#E4D2AE";
        ctx.beginPath(); ctx.moveTo(tx, ty - 34); ctx.lineTo(tx + 30, ty); ctx.lineTo(tx, ty); ctx.closePath(); ctx.fill();
        ctx.fillStyle = "#8A6544";
        ctx.beginPath(); ctx.moveTo(tx - 8, ty); ctx.lineTo(tx, ty - 15); ctx.lineTo(tx + 8, ty); ctx.closePath(); ctx.fill();
        flag(tx, ty - 30, map.accent ?? "#D9A441", map.flagChar, 0.72);
        for (const [gx, gs] of [[150, 1], [288, 0.85]] as const) {
          const gy = 116;
          ctx.fillStyle = "#8A6B52"; ctx.fillRect(gx - 3.2 * gs, gy - 22 * gs, 6.4 * gs, 22 * gs);
          const sway = Math.sin(t / 700 + gx) * 1.3;
          for (const [bx, by, br, col] of [[0, -40, 21, "#7E9A7A"], [-14, -30, 14, "#93B08C"], [14, -31, 15, "#86A37E"]] as const) {
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.arc(gx + bx * gs + sway, gy + by * gs, br * gs, 0, Math.PI * 2); ctx.fill();
          }
        }
        flag(216, 116, map.accent ?? "#D9A441", map.flagChar, 1.02);
      } else if (fortress) {
        // 簡潔城牆 + 城門 + 兩面旗
        const wallY = 114;
        ctx.fillStyle = "#C9B896";
        ctx.fillRect(34, 74, W - 68, wallY - 74);
        for (let i = 0; i < 9; i++) {
          ctx.fillStyle = "#DCC9A6";
          ctx.beginPath(); ctx.roundRect(40 + i * 30, 61, 17, 14, 2.5); ctx.fill();
        }
        ctx.fillStyle = "#B8A88F"; ctx.fillRect(32, 73, W - 64, 4.5);
        ctx.fillStyle = "#6E5640";
        ctx.beginPath();
        ctx.moveTo(W / 2 - 20, wallY); ctx.lineTo(W / 2 - 20, 95);
        ctx.quadraticCurveTo(W / 2, 80, W / 2 + 20, 95);
        ctx.lineTo(W / 2 + 20, wallY); ctx.closePath(); ctx.fill();
        flag(W / 2 - 66, 78, "#C65D4E", map.flagChar, 0.95);
        flag(W / 2 + 66, 78, "#C65D4E", "虎", 0.95);
      } else if (theme === "river") {
        // 江面 + 火船帆影 + 蘆葦（物件減量）
        ctx.fillStyle = "rgba(127,184,196,0.55)";
        ctx.beginPath();
        ctx.moveTo(0, 104); ctx.quadraticCurveTo(W * 0.5, 96, W, 104);
        ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 2; ctx.lineCap = "round";
        for (let i = 0; i < 4; i++) {
          const wx = 36 + i * 82 + Math.sin(t / 500 + i * 1.9) * 5;
          ctx.beginPath(); ctx.moveTo(wx, 116 + (i % 2) * 7); ctx.quadraticCurveTo(wx + 13, 112 + (i % 2) * 7, wx + 27, 116 + (i % 2) * 7); ctx.stroke();
        }
        const bx = 128, by = 112;
        ctx.fillStyle = "#8A6544";
        ctx.beginPath();
        ctx.moveTo(bx - 42, by - 4); ctx.quadraticCurveTo(bx - 32, by + 8, bx - 12, by + 9);
        ctx.lineTo(bx + 28, by + 9); ctx.quadraticCurveTo(bx + 40, by + 6, bx + 44, by - 6);
        ctx.quadraticCurveTo(bx, by + 1, bx - 42, by - 4); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "#6E5640"; ctx.lineWidth = 3.4;
        ctx.beginPath(); ctx.moveTo(bx, by + 2); ctx.lineTo(bx, by - 52); ctx.stroke();
        const wave = Math.sin(t / 300) * 2.4;
        ctx.fillStyle = "#FFF8E8";
        ctx.beginPath();
        ctx.moveTo(bx + 2, by - 50);
        ctx.quadraticCurveTo(bx + 26 + wave, by - 38, bx + 29 + wave, by - 13);
        ctx.quadraticCurveTo(bx + 15, by - 17, bx + 2, by - 15);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = "rgba(242,120,62,0.92)";
        ctx.beginPath();
        ctx.moveTo(bx + 31, by - 5); ctx.quadraticCurveTo(bx + 34.5, by - 17 - Math.sin(t / 90) * 2, bx + 38, by - 5);
        ctx.quadraticCurveTo(bx + 34.5, by - 2, bx + 31, by - 5); ctx.fill();
        flag(bx, by - 48, map.accent ?? "#E86A3C", map.flagChar, 0.72);
        for (const gx of [238, 292]) {
          ctx.strokeStyle = "#5E8A72"; ctx.lineWidth = 2.6; ctx.lineCap = "round";
          for (let i = -2; i <= 2; i++) {
            const sway = Math.sin(t / 420 + gx + i) * 2.2;
            ctx.beginPath(); ctx.moveTo(gx + i * 5, 118);
            ctx.quadraticCurveTo(gx + i * 6 + sway * 0.5, 98, gx + i * 7 + sway, 84 - (2 - Math.abs(i)) * 3);
            ctx.stroke();
            ctx.fillStyle = "#E8DCC0";
            ctx.beginPath(); ctx.ellipse(gx + i * 7 + sway, 82 - (2 - Math.abs(i)) * 3, 2.4, 5.4, 0, 0, Math.PI * 2); ctx.fill();
          }
        }
      } else if (theme === "road") {
        // 塵土官道 + 路標 + 一棵樹（物件減量）
        ctx.fillStyle = "rgba(220,201,160,0.85)";
        ctx.beginPath();
        ctx.moveTo(W * 0.38, 84); ctx.lineTo(W * 0.62, 84); ctx.lineTo(W * 0.86, H); ctx.lineTo(W * 0.14, H);
        ctx.closePath(); ctx.fill();
        const sx2 = 96, sy2 = 116;
        ctx.strokeStyle = "#7A5A3E"; ctx.lineWidth = 4.6; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(sx2, sy2); ctx.lineTo(sx2, sy2 - 44); ctx.stroke();
        ctx.fillStyle = "#B8845A";
        ctx.beginPath(); ctx.roundRect(sx2 - 2, sy2 - 46, 40, 13, 3); ctx.fill();
        ctx.beginPath(); ctx.roundRect(sx2 - 38, sy2 - 29, 40, 13, 3); ctx.fill();
        ctx.fillStyle = "#FFF6E0";
        ctx.font = '900 10px "Zen Maru Gothic", sans-serif';
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("當陽", sx2 + 18, sy2 - 39);
        ctx.fillText("長坂", sx2 - 18, sy2 - 22);
        const gx = 262, gy = 116;
        ctx.fillStyle = "#8A6B52"; ctx.fillRect(gx - 3.2, gy - 22, 6.4, 22);
        const sway = Math.sin(t / 700 + gx) * 1.3;
        for (const [ox, oy, r, col] of [[0, -40, 21, "#93A878"], [-14, -30, 14, "#A8B88C"], [14, -31, 15, "#9CAF82"]] as const) {
          ctx.fillStyle = col;
          ctx.beginPath(); ctx.arc(gx + ox + sway, gy + oy, r, 0, Math.PI * 2); ctx.fill();
        }
        flag(196, 116, map.accent ?? "#5B7FA6", map.flagChar, 1.0);
      } else {
        // 秋楓兩棵 + 落葉 + 旗（物件減量）
        for (const [gx, gs] of [[92, 1], [248, 0.85]] as const) {
          const gy = 116;
          ctx.fillStyle = "#7A5638"; ctx.fillRect(gx - 3.2 * gs, gy - 22 * gs, 6.4 * gs, 22 * gs);
          const sway = Math.sin(t / 700 + gx) * 1.3;
          for (const [ox, oy, r, col] of [[0, -42, 22, "#D97A3C"], [-15, -31, 15, "#E8A23E"], [15, -32, 16, "#C65D3E"]] as const) {
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.arc(gx + ox * gs + sway, gy + oy * gs, r * gs, 0, Math.PI * 2); ctx.fill();
          }
        }
        for (let i = 0; i < 7; i++) {
          const lx = 40 + ((i * 47 + t / 28) % 270);
          const ly = 34 + ((i * 29 + t / 55) % 78);
          ctx.save(); ctx.translate(lx, ly); ctx.rotate(t / 320 + i * 1.7);
          ctx.fillStyle = ["#D97A3C", "#E8B84A", "#C65D3E"][i % 3]!;
          ctx.beginPath();
          ctx.moveTo(0, -4.6); ctx.quadraticCurveTo(3.9, -1, 0, 4.6); ctx.quadraticCurveTo(-3.9, -1, 0, -4.6);
          ctx.fill(); ctx.restore();
        }
        flag(172, 116, map.accent ?? "#B85C3E", map.flagChar, 1.0);
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [map]);
  return <canvas ref={ref} style={{ width: "100%", height: 100 }} className="block rounded-2xl" aria-label={`${map.name} 場景預覽`} role="img" />;
}


// ---------- 分層手機介面：封面主視覺 / 步驟指示 / 選角輪播 ----------
const APP_VERSION = "3.0";

/** 封面主視覺：全幅水墨群像海報——墨色夜空、紅日、遠山霧帶、戰旗、
 *  七位武將群像（劉關張趙諸葛呂布貂蟬）與底部墨浪怪潮。
 *  依容器實際尺寸繪製（直式／橫式／桌面皆滿版不拉伸），30fps 上限、
 *  分頁隱藏暫停、prefers-reduced-motion 時只畫一幀靜態海報。 */
function CoverArt() {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const wrap = wrapRef.current;
    const canvas = canvasRef.current;
    if (!wrap || !canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    let W = wrap.clientWidth || 390;
    let H = wrap.clientHeight || 560;
    const ro = new ResizeObserver(() => {
      W = wrap.clientWidth || W;
      H = wrap.clientHeight || H;
    });
    ro.observe(wrap);
    // 群像構圖：fx 為橫向位置（以群像展開寬度計）、fy 為腳底高度（H 比例）、
    // s 為相對大小；後排（諸葛亮、呂布）→ 中排（趙雲、貂蟬）→ 前排（關張劉）依序繪製
    const cast: { id: string; fx: number; fy: number; s: number; facing: number }[] = [
      { id: "zhugeliang", fx: 0.105, fy: 0.800, s: 0.80, facing: 1 },
      { id: "lubu", fx: 0.885, fy: 0.795, s: 0.98, facing: -1 },
      { id: "zhaoyun", fx: 0.250, fy: 0.845, s: 0.94, facing: 1 },
      { id: "diaochan", fx: 0.775, fy: 0.850, s: 0.90, facing: -1 },
      { id: "guanyu", fx: 0.360, fy: 0.888, s: 1.07, facing: 1 },
      { id: "zhangfei", fx: 0.635, fy: 0.888, s: 1.07, facing: -1 },
      { id: "liubei", fx: 0.500, fy: 0.905, s: 1.16, facing: 1 },
    ];
    const heroes = cast
      .map((c) => ({ ...c, hero: HEROES.find((h) => h.id === c.id) }))
      .filter((c): c is typeof c & { hero: HeroDef } => !!c.hero);
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let lastDraw = 0;
    // 決定性偽隨機（星塵／金箔位置固定，不閃爍跳動）
    const rand = (seed: number) => {
      const v = Math.sin(seed * 127.1 + 311.7) * 43758.5453;
      return v - Math.floor(v);
    };
    const ridge = (base: number, peaks: [number, number][], color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.moveTo(-4, H + 4);
      ctx.lineTo(-4, base);
      for (const [px, py] of peaks) ctx.lineTo(px * W, py * H);
      ctx.lineTo(W + 4, base);
      ctx.lineTo(W + 4, H + 4);
      ctx.closePath();
      ctx.fill();
    };
    const pine = (x: number, y: number, s: number, color: string) => {
      ctx.fillStyle = color;
      ctx.fillRect(x - 1.6 * s, y - 14 * s, 3.2 * s, 14 * s);
      for (let i = 0; i < 3; i++) {
        const w = (17 - i * 4.2) * s;
        const ty = y - (12 + i * 9) * s;
        ctx.beginPath();
        ctx.moveTo(x - w, ty);
        ctx.quadraticCurveTo(x, ty - 7.5 * s, x + w, ty);
        ctx.quadraticCurveTo(x, ty + 2.6 * s, x - w, ty);
        ctx.fill();
      }
    };
    const draw = (t: number) => {
      if (!reduced) raf = requestAnimationFrame(draw);
      if (document.hidden || t - lastDraw < 33) return;
      lastDraw = t;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) {
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const horizon = H * 0.74;
      // —— 墨色夜空 → 黎明金暉 ——
      const sky = ctx.createLinearGradient(0, 0, 0, horizon);
      sky.addColorStop(0, "#12202A");
      sky.addColorStop(0.38, "#2C4550");
      sky.addColorStop(0.68, "#8A6A4E");
      sky.addColorStop(0.9, "#D9A86C");
      sky.addColorStop(1, "#F0D29A");
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      // 星塵（上空，微閃）
      for (let i = 0; i < 30; i++) {
        const sx = rand(i + 1) * W;
        const sy = rand(i + 41) * H * 0.34;
        const tw = 0.35 + 0.4 * (0.5 + 0.5 * Math.sin(t / 900 + i * 1.7));
        ctx.fillStyle = `rgba(242,222,170,${(tw * (1 - sy / (H * 0.42))).toFixed(3)})`;
        ctx.beginPath();
        ctx.arc(sx, sy, 1 + rand(i + 81) * 1.5, 0, Math.PI * 2);
        ctx.fill();
      }
      // —— 紅日與金暈（群像背後）——
      const sunX = W * 0.5, sunY = H * 0.615;
      const sunR = Math.min(W * 0.335, H * 0.255);
      const glow = ctx.createRadialGradient(sunX, sunY, sunR * 0.3, sunX, sunY, sunR * 2.5);
      glow.addColorStop(0, "rgba(242,180,92,0.50)");
      glow.addColorStop(0.45, "rgba(230,140,80,0.20)");
      glow.addColorStop(1, "rgba(230,140,80,0)");
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, W, H);
      const sun = ctx.createRadialGradient(sunX - sunR * 0.3, sunY - sunR * 0.35, sunR * 0.1, sunX, sunY, sunR);
      sun.addColorStop(0, "#E87A52");
      sun.addColorStop(0.72, "#D45A42");
      sun.addColorStop(1, "#B8432F");
      ctx.fillStyle = sun;
      ctx.beginPath();
      ctx.arc(sunX, sunY, sunR, 0, Math.PI * 2);
      ctx.fill();
      // 日面雲紋（水墨橫筆）
      ctx.strokeStyle = "rgba(253,240,214,0.35)";
      ctx.lineCap = "round";
      for (let i = 0; i < 3; i++) {
        const cy = sunY - sunR * 0.34 + i * sunR * 0.36;
        const drift = Math.sin(t / 3400 + i * 2.2) * sunR * 0.08;
        ctx.lineWidth = sunR * 0.075;
        ctx.beginPath();
        ctx.moveTo(sunX - sunR * 0.72 + drift, cy);
        ctx.quadraticCurveTo(sunX + drift, cy - sunR * 0.07, sunX + sunR * 0.72 + drift, cy);
        ctx.stroke();
      }
      // —— 遠山三層 + 霧帶 ——
      ridge(H * 0.60, [[0.08, 0.50], [0.24, 0.565], [0.40, 0.485], [0.58, 0.56], [0.76, 0.495], [0.92, 0.555]], "rgba(52,78,86,0.52)");
      ridge(H * 0.68, [[0.05, 0.585], [0.22, 0.65], [0.42, 0.565], [0.62, 0.655], [0.82, 0.575], [0.97, 0.64]], "rgba(36,58,62,0.72)");
      for (let i = 0; i < 3; i++) {
        const fy = H * (0.635 + i * 0.055);
        const drift = Math.sin(t / 3000 + i * 2.1) * W * 0.035;
        const fog = ctx.createLinearGradient(0, fy - H * 0.028, 0, fy + H * 0.028);
        fog.addColorStop(0, "rgba(250,238,210,0)");
        fog.addColorStop(0.5, `rgba(250,238,210,${0.20 - i * 0.035})`);
        fog.addColorStop(1, "rgba(250,238,210,0)");
        ctx.fillStyle = fog;
        ctx.beginPath();
        ctx.ellipse(W / 2 + drift, fy, W * 0.64, H * 0.028, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      ridge(H * 0.79, [[0.06, 0.705], [0.26, 0.765], [0.48, 0.70], [0.70, 0.77], [0.90, 0.71]], "rgba(24,42,42,0.92)");
      // 近山墨松剪影
      const pineS = Math.min(W, H) / 210;
      pine(W * 0.075, H * 0.745, pineS, "rgba(16,32,32,0.95)");
      pine(W * 0.155, H * 0.768, pineS * 0.72, "rgba(16,32,32,0.9)");
      pine(W * 0.925, H * 0.748, pineS, "rgba(16,32,32,0.95)");
      pine(W * 0.848, H * 0.772, pineS * 0.7, "rgba(16,32,32,0.9)");
      // 飛鳥
      ctx.strokeStyle = "rgba(18,30,34,0.65)";
      ctx.lineWidth = 2.2;
      ctx.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const bx = ((i * 0.27 + t / 52000) % 1.24 - 0.12) * W;
        const by = H * (0.30 + (i % 3) * 0.045) + Math.sin(t / 520 + i * 1.8) * 4;
        const flap = Math.sin(t / 170 + i * 2.2) * 3.6;
        const bw = Math.min(W, H) * 0.026;
        ctx.beginPath();
        ctx.moveTo(bx - bw, by + flap);
        ctx.quadraticCurveTo(bx - bw * 0.35, by - bw * 0.45, bx, by);
        ctx.quadraticCurveTo(bx + bw * 0.35, by - bw * 0.45, bx + bw, by + flap);
        ctx.stroke();
      }
      // —— 地面：墨綠戰場 + 金色光池 ——
      const ground = ctx.createLinearGradient(0, H * 0.78, 0, H);
      ground.addColorStop(0, "#2A4034");
      ground.addColorStop(0.45, "#1A2C23");
      ground.addColorStop(1, "#0D1712");
      ctx.fillStyle = ground;
      ctx.beginPath();
      ctx.moveTo(0, H * 0.815);
      ctx.quadraticCurveTo(W * 0.5, H * 0.775, W, H * 0.815);
      ctx.lineTo(W, H);
      ctx.lineTo(0, H);
      ctx.closePath();
      ctx.fill();
      const pool = ctx.createRadialGradient(W / 2, H * 0.905, 8, W / 2, H * 0.905, W * 0.52);
      pool.addColorStop(0, "rgba(242,200,116,0.26)");
      pool.addColorStop(0.6, "rgba(242,200,116,0.08)");
      pool.addColorStop(1, "rgba(242,200,116,0)");
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.ellipse(W / 2, H * 0.905, W * 0.52, H * 0.085, 0, 0, Math.PI * 2);
      ctx.fill();
      // —— 兩側戰旗（蜀／漢，隨風擺動）——
      const flag = (fx: number, col: string, ch: string, dir: 1 | -1) => {
        const top = H * 0.468, bottom = H * 0.885;
        const fw = Math.min(W * 0.135, 84);
        ctx.strokeStyle = "#241A12";
        ctx.lineWidth = Math.max(3.5, W * 0.011);
        ctx.lineCap = "round";
        ctx.beginPath();
        ctx.moveTo(fx, bottom);
        ctx.lineTo(fx, top);
        ctx.stroke();
        ctx.fillStyle = "#C9A227";
        ctx.beginPath();
        ctx.arc(fx, top - 4, Math.max(3, W * 0.009), 0, Math.PI * 2);
        ctx.fill();
        const wave = Math.sin(t / 300 + fx * 0.05) * H * 0.008;
        const fh = H * 0.080;
        const cloth = ctx.createLinearGradient(fx, top, fx + dir * fw, top + fh);
        cloth.addColorStop(0, col);
        cloth.addColorStop(1, col + "CC");
        ctx.fillStyle = cloth;
        ctx.beginPath();
        ctx.moveTo(fx, top + 4);
        ctx.quadraticCurveTo(fx + dir * fw * 0.55, top + wave, fx + dir * fw, top + fh * 0.30 + wave);
        ctx.quadraticCurveTo(fx + dir * fw * 0.5, top + fh * 0.62, fx, top + fh);
        ctx.closePath();
        ctx.fill();
        ctx.strokeStyle = "rgba(242,200,116,0.75)";
        ctx.lineWidth = 1.6;
        ctx.stroke();
        ctx.fillStyle = "rgba(255,248,232,0.97)";
        ctx.font = `900 ${Math.round(fh * 0.52)}px "Zen Maru Gothic", "Noto Sans TC", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(ch, fx + dir * fw * 0.40, top + fh * 0.47 + wave * 0.45);
      };
      flag(W * 0.045, "#3E6B4F", "蜀", 1);
      flag(W * 0.955, "#A83A2C", "漢", -1);
      // —— 武將群像 ——
      const spread = Math.min(W * 0.94, H * 1.28);
      const baseScale = Math.min(W / 148, H / 232);
      heroes.forEach((c, i) => {
        const x = W / 2 + (c.fx - 0.5) * spread;
        const y = H * c.fy;
        const cycle = ((t + i * 1450) % 5600) / 5600;
        const attack = cycle < 0.13 ? 1 - cycle / 0.13 : 0;
        drawHero(ctx, c.hero, x, y, c.facing, t / 340 + i * 1.7, false, baseScale * c.s,
          { time: t / 1000 + i * 0.9, attack, portrait: true });
      });
      // —— 底部墨浪怪潮（剪影 + 幽光眼睛）——
      ctx.fillStyle = "#08110D";
      ctx.beginPath();
      ctx.moveTo(0, H + 2);
      const bumps = 15;
      for (let i = 0; i <= bumps; i++) {
        const bx = (i / bumps) * W;
        const br = H * (0.020 + rand(i + 7) * 0.020) + Math.sin(t / 620 + i * 1.35) * H * 0.004;
        ctx.quadraticCurveTo(bx - W / bumps / 2, H - br * 2.1, bx, H - br * 0.7);
      }
      ctx.lineTo(W, H + 2);
      ctx.closePath();
      ctx.fill();
      for (let i = 0; i < 11; i++) {
        const ex = (0.045 + rand(i + 21) * 0.91) * W;
        const ey = H - H * (0.016 + rand(i + 31) * 0.026);
        const blink = 0.45 + 0.55 * Math.abs(Math.sin(t / 1400 + i * 2.4));
        ctx.fillStyle = `rgba(242,184,75,${(0.85 * blink).toFixed(3)})`;
        const gap = 3.4 + rand(i + 51) * 2.4;
        ctx.beginPath();
        ctx.arc(ex - gap, ey, 1.7, 0, Math.PI * 2);
        ctx.arc(ex + gap, ey, 1.7, 0, Math.PI * 2);
        ctx.fill();
      }
      // 墨浪浪花筆觸
      ctx.strokeStyle = "rgba(190,216,196,0.20)";
      ctx.lineWidth = 2;
      for (let i = 0; i < 4; i++) {
        const wy = H * (0.955 + i * 0.012);
        const drift = Math.sin(t / 800 + i * 1.6) * W * 0.02;
        ctx.beginPath();
        ctx.moveTo(W * 0.06 + drift, wy);
        ctx.quadraticCurveTo(W * 0.3 + drift, wy - H * 0.010, W * 0.52 + drift, wy);
        ctx.quadraticCurveTo(W * 0.74 + drift, wy + H * 0.008, W * 0.94 + drift, wy - H * 0.004);
        ctx.stroke();
      }
      // —— 飄落花瓣與金箔 ——
      for (let i = 0; i < 15; i++) {
        const px = ((rand(i + 61) + t / (26000 + i * 900)) % 1.08 - 0.04) * W;
        const py = ((rand(i + 71) + t / (34000 + i * 700)) % 1) * H;
        ctx.save();
        ctx.translate(px, py);
        ctx.rotate(t / 460 + i * 1.9);
        ctx.fillStyle = i % 3 === 0 ? "rgba(232,140,150,0.55)" : "rgba(244,196,150,0.50)";
        const ps = 3.6 + rand(i + 91) * 2.6;
        ctx.beginPath();
        ctx.moveTo(0, -ps);
        ctx.quadraticCurveTo(ps * 0.85, -ps * 0.2, 0, ps);
        ctx.quadraticCurveTo(-ps * 0.85, -ps * 0.2, 0, -ps);
        ctx.fill();
        ctx.restore();
      }
      for (let i = 0; i < 18; i++) {
        const gx = rand(i + 101) * W + Math.sin(t / 1600 + i * 2.3) * 9;
        const gy = ((rand(i + 111) + 1 - (t / (42000 + i * 1100)) % 1) % 1) * H;
        const gs = 1.8 + rand(i + 121) * 2.4;
        ctx.save();
        ctx.translate(gx, gy);
        ctx.rotate(t / 700 + i * 1.3);
        ctx.fillStyle = `rgba(242,210,120,${0.35 + 0.4 * Math.abs(Math.sin(t / 800 + i))})`;
        ctx.beginPath();
        ctx.moveTo(0, -gs);
        ctx.lineTo(gs * 0.62, 0);
        ctx.lineTo(0, gs);
        ctx.lineTo(-gs * 0.62, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
      // —— 暗角 + 頂部壓暗（標題可讀）+ 底部銜接按鈕區 ——
      const vig = ctx.createRadialGradient(W / 2, H * 0.52, Math.min(W, H) * 0.42, W / 2, H * 0.52, Math.max(W, H) * 0.78);
      vig.addColorStop(0, "rgba(6,12,10,0)");
      vig.addColorStop(1, "rgba(6,12,10,0.46)");
      ctx.fillStyle = vig;
      ctx.fillRect(0, 0, W, H);
      const topShade = ctx.createLinearGradient(0, 0, 0, H * 0.40);
      topShade.addColorStop(0, "rgba(8,16,20,0.62)");
      topShade.addColorStop(1, "rgba(8,16,20,0)");
      ctx.fillStyle = topShade;
      ctx.fillRect(0, 0, W, H * 0.40);
      const botShade = ctx.createLinearGradient(0, H * 0.90, 0, H);
      botShade.addColorStop(0, "rgba(13,23,18,0)");
      botShade.addColorStop(1, "rgba(13,23,18,0.92)");
      ctx.fillStyle = botShade;
      ctx.fillRect(0, H * 0.90, W, H * 0.10);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);
  return (
    <div ref={wrapRef} className="absolute inset-0" role="img"
      aria-label="三國倖存者封面：劉備、關羽、張飛、趙雲、諸葛亮、呂布、貂蟬水墨群像，紅日遠山與怪潮">
      <canvas ref={canvasRef} className="block h-full w-full" />
    </div>
  );
}

/** 流程步驟指示：封面 → 選角 → 選關 → 出陣 */
function StepBar({ step }: { step: 0 | 1 | 2 }) {
  const steps = ["封面", "選角", "選關", "出陣"];
  return (
    <ol className="flex items-center justify-center gap-1" aria-label={`目前步驟：${steps[step]}`}>
      {steps.map((label, i) => (
        <li key={label} className="flex items-center gap-1">
          <span className={`flex items-center gap-0.5 whitespace-nowrap rounded-full px-1.5 py-0.5 text-[12px] font-black ring-1 transition sm:px-2.5 sm:text-sm ${
            i === step ? "bg-[var(--accent)] text-white ring-[#E8B8A8]"
            : i < step ? "bg-[#E4EFE4] text-[#2E5A3E] ring-[#B8D8C0]"
            : "bg-[var(--surface)] text-[var(--dim)] ring-[var(--border)]"}`}>
            <span aria-hidden="true">{i < step ? "✓" : i + 1}</span>{label}
          </span>
          {i < steps.length - 1 && <span aria-hidden="true" className="text-[var(--dim)]">›</span>}
        </li>
      ))}
    </ol>
  );
}

/** 選角大立繪輪播：手機左右滑動切換武將，點下方小頭像快速跳轉。 */
function HeroCarousel({ heroId, onSelect, isUnlocked, onUnlock, coins, companionIds, showCompanionBadge }: {
  heroId: string;
  onSelect: (id: string) => void;
  isUnlocked: (h: HeroDef) => boolean;
  onUnlock: (h: HeroDef) => void;
  coins: number;
  companionIds: string[];
  showCompanionBadge: boolean;
}) {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const index = Math.max(0, HEROES.findIndex((h) => h.id === heroId));
  const scrollToIndex = useCallback((i: number, smooth = true) => {
    const el = scrollerRef.current;
    const card = el?.children[i] as HTMLElement | undefined;
    if (!el || !card) return;
    el.scrollTo({ left: card.offsetLeft - (el.clientWidth - card.clientWidth) / 2, behavior: smooth ? "smooth" : "auto" });
  }, []);
  // 外部改變選擇（推薦組合、解鎖）時同步輪播位置；使用者滑動造成的變更已在正確位置，不重複捲動
  useEffect(() => {
    const el = scrollerRef.current;
    const card = el?.children[index] as HTMLElement | undefined;
    if (!el || !card) return;
    const target = card.offsetLeft - (el.clientWidth - card.clientWidth) / 2;
    if (Math.abs(el.scrollLeft - target) > card.clientWidth * 0.4) scrollToIndex(index);
  }, [index, scrollToIndex]);
  const onScroll = () => {
    const el = scrollerRef.current;
    if (!el) return;
    const center = el.scrollLeft + el.clientWidth / 2;
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < el.children.length; i++) {
      const card = el.children[i] as HTMLElement;
      const dist = Math.abs(card.offsetLeft + card.clientWidth / 2 - center);
      if (dist < bestDist) { bestDist = dist; best = i; }
    }
    const h = HEROES[best];
    if (h && h.id !== heroId) onSelect(h.id);
  };
  return (
    <div>
      <div ref={scrollerRef} onScroll={onScroll}
        className="flex snap-x snap-mandatory gap-3 overflow-x-auto px-[9%] pb-2 pt-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        role="listbox" aria-label="武將輪播，左右滑動選擇">
        {HEROES.map((h) => {
          const unlocked = isUnlocked(h);
          const selected = h.id === heroId;
          const weapon = weaponById(h.weapon);
          return (
            <article key={h.id} role="option" aria-selected={selected} aria-label={`${h.name}，${h.title}${unlocked ? "" : `，尚未解鎖，${h.unlockCost} 金幣`}`}
              className={`panel-gloss w-[84%] max-w-[340px] shrink-0 snap-center rounded-[1.75rem] p-3.5 text-center ring-2 transition duration-200 sm:w-[62%] ${selected ? "ring-[var(--accent)]" : "opacity-75 ring-[var(--border)]"}`}
              style={{ background: `linear-gradient(168deg, ${h.colors.robe}38, var(--surface) 52%, ${h.visual?.glow ?? h.colors.accent}2E)`, boxShadow: selected ? `0 16px 34px ${h.colors.robe}55, 0 4px 12px rgba(90,76,52,0.16)` : undefined }}>
              <div className="flex items-center justify-between">
                <span className="flex h-9 w-9 items-center justify-center rounded-full text-lg font-black text-white shadow ring-2 ring-white/85" style={{ background: h.colors.accent }}>{h.faction}</span>
                {selected
                  ? <span className="rounded-full bg-[var(--accent)] px-3 py-1 text-sm font-black text-white shadow ring-2 ring-white/85">⚔️ 主控</span>
                  : showCompanionBadge && companionIds.includes(h.id)
                    ? <span className="rounded-full bg-[#4E7A5E] px-3 py-1 text-sm font-black text-white shadow ring-2 ring-white/85">🤖 隊友</span>
                    : <span className="rounded-full bg-[var(--surface)] px-3 py-1 text-sm font-black text-[var(--dim)] ring-1 ring-[var(--border)]">{unlocked ? "✅ 已解鎖" : `🔒 ${h.unlockCost.toLocaleString()} 🪙`}</span>}
              </div>
              <div className="mt-0.5 flex justify-center"><HeroPortrait hero={h} size={130} locked={!unlocked} /></div>
              <h3 className="mt-0.5 text-[1.7rem] font-black leading-tight">{h.icon} {h.name}</h3>
              <div className="font-bold text-[var(--dim)]">{h.title}・{h.faction}勢力</div>
              <p className="mx-auto mt-1.5 min-h-[2.9em] max-w-[17em] text-[15px] leading-snug">{h.desc}</p>
              <div className="mx-auto mt-2 w-fit rounded-full px-3 py-1 font-black ring-1" style={{ color: h.colors.accent, background: `${h.colors.robe}22`, ["--tw-ring-color" as string]: `${h.colors.robe}66` }}>
                {weapon.icon} {weapon.name} → 🌟 {weapon.evolveName}
              </div>
              <div className="mt-3 space-y-1.5 text-left" aria-label={`${h.name} 能力值`}>
                {[
                  { label: "生命", value: h.hp, max: 160, color: "#E88C7A", text: `${h.hp}` },
                  { label: "速度", value: h.speed, max: 250, color: "#8FC4E8", text: `${h.speed}` },
                  { label: "攻擊", value: h.damage * 100, max: 145, color: "#F2B84B", text: `×${h.damage}` },
                  { label: "暴擊", value: h.crit * 100, max: 24, color: "#B8A2E8", text: `${Math.round(h.crit * 100)}%` },
                ].map((st) => (
                  <div key={st.label} className="flex items-center gap-2 text-sm font-black">
                    <span className="w-10 shrink-0 text-[var(--dim)]">{st.label}</span>
                    <span className="bar-gloss h-3 flex-1 overflow-hidden rounded-full bg-black/10 ring-1 ring-black/5">
                      <span className="block h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, (st.value / st.max) * 100)}%`, background: `linear-gradient(90deg, ${st.color}99, ${st.color})` }} />
                    </span>
                    <span className="w-12 shrink-0 text-right">{st.text}</span>
                  </div>
                ))}
              </div>
              <div className="mt-2.5 flex flex-wrap justify-center gap-1.5 text-sm font-bold">
                <span className="rounded-full bg-[#E4EFE4] px-2.5 py-1">🛡️ 護甲 {h.armor}</span>
                <span className="rounded-full bg-[#DFF2EE] px-2.5 py-1">🧲 磁力 {h.magnet}</span>
              </div>
              {!unlocked && (
                <button type="button" onClick={() => onUnlock(h)}
                  aria-label={`用 ${h.unlockCost} 金幣解鎖${h.name}，目前金幣 ${coins}`}
                  className="btn-gloss mt-3 min-h-[3.4rem] w-full rounded-2xl bg-gradient-to-b from-[#E8BC5E] to-[#C9973F] px-4 py-3 text-xl font-black text-white shadow-lg">
                  🔓 {h.unlockCost.toLocaleString()} 🪙 解鎖{h.name}
                </button>
              )}
            </article>
          );
        })}
      </div>
      <div className="mt-1 flex items-center justify-center gap-3">
        <button type="button" aria-label="上一位武將" disabled={index === 0}
          onClick={() => { const h = HEROES[index - 1]; if (h) { onSelect(h.id); scrollToIndex(index - 1); } }}
          className="panel-gloss flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)] text-2xl font-black ring-1 ring-[var(--border)] disabled:opacity-35">‹</button>
        <span className="min-w-[5.5rem] text-center font-black text-[var(--dim)]">{index + 1} / {HEROES.length}・左右滑動</span>
        <button type="button" aria-label="下一位武將" disabled={index === HEROES.length - 1}
          onClick={() => { const h = HEROES[index + 1]; if (h) { onSelect(h.id); scrollToIndex(index + 1); } }}
          className="panel-gloss flex h-11 w-11 items-center justify-center rounded-full bg-[var(--surface)] text-2xl font-black ring-1 ring-[var(--border)] disabled:opacity-35">›</button>
      </div>
      <div className="mt-2 flex gap-1.5 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" aria-label="武將快速選擇">
        {HEROES.map((h, i) => (
          <button key={h.id} type="button" aria-label={`選擇武將 ${h.name}${isUnlocked(h) ? "" : "（未解鎖）"}`} aria-pressed={h.id === heroId}
            onClick={() => { onSelect(h.id); scrollToIndex(i); }}
            className={`shrink-0 rounded-2xl p-1 ring-2 transition ${h.id === heroId ? "bg-[#F3E3D2] ring-[var(--accent)]" : "bg-[var(--surface)] ring-[var(--border)]"}`}>
            <HeroPortrait hero={h} size={46} locked={!isUnlocked(h)} />
            <span className="block text-center text-xs font-black leading-tight">{h.name}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

type Tab = "battle" | "shop" | "achieve" | "records" | "guide";
type Screen = "cover" | "hero" | "map" | "hub";


export function App() {
  const [profile, setProfile] = useState<Profile>(defaultProfile());
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [saveLoading, setSaveLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("battle");
  const [screen, setScreen] = useState<Screen>("cover");
  const [heroId, setHeroId] = useState("zhaoyun");
  const [mapId, setMapId] = useState("yellow_turban");
  const [inGame, setInGame] = useState(false);
  // 組隊闖關：AI 隊友 / 真人連線（Cloudflare 版）
  const [mode, setMode] = useState<"solo" | "team">("solo");
  const [teamKind, setTeamKind] = useState<"ai" | "online">("ai");
  const [companionIds, setCompanionIds] = useState<string[]>(["guanyu", "zhangfei"]);
  const [onlineAvailable, setOnlineAvailable] = useState<boolean | null>(null);
  const [nickname, setNicknameState] = useState(getNickname());
  const [cfUrl, setCfUrlState] = useState(getCfUrl());
  const [rooms, setRooms] = useState<LobbyRoom[]>([]);
  const [roomCode, setRoomCode] = useState("");
  const [roomPlayers, setRoomPlayers] = useState<RoomPlayer[]>([]);
  const [roomHostId, setRoomHostId] = useState("");
  const [roomStatus, setRoomStatus] = useState("waiting");
  const [netStatus, setNetStatus] = useState("");
  const [netGame, setNetGame] = useState<{ code: string; hostId: string; players: RoomPlayer[]; mapId: string } | null>(null);
  const roomClientRef = useRef<RoomClient | null>(null);
  const lobbyClientRef = useRef<LobbyClient | null>(null);
  const playerIdRef = useRef(getPlayerId());
  const inGameRef = useRef(false);
  inGameRef.current = inGame;
  const [notice, setNotice] = useState("");
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const runsRef = useRef<RunRecord[]>([]);

  // 存檔載入（空間版走後端 DB，Cloudflare 靜態版走 localStorage，見 api.ts）
  useEffect(() => {
    let cancelled = false;
    api
      .getSave({})
      .then((save) => {
        if (cancelled) return;
        setProfile(save.profile);
        setRuns(save.runs);
        runsRef.current = save.runs;
        audio.setMuted(save.profile.muted);
      })
      .catch(() => {
        if (!cancelled) setNotice("⚠️ 存檔讀取失敗，請檢查網路後重新整理");
      })
      .finally(() => {
        if (!cancelled) setSaveLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // 主選單 BGM（CC0 中國風）：首次點擊/按鍵後開始，之後進出遊戲自動切換
  useEffect(() => {
    const start = () => { if (!inGame) audio.startMenuBgm(); };
    window.addEventListener("pointerdown", start);
    window.addEventListener("keydown", start);
    return () => {
      window.removeEventListener("pointerdown", start);
      window.removeEventListener("keydown", start);
    };
  }, [inGame]);

  const hero = HEROES.find((h) => h.id === heroId) ?? HEROES[0]!;
  const map = MAPS.find((m) => m.id === mapId) ?? MAPS[0]!;
  const isUnlocked = useCallback((h: HeroDef) => h.unlockCost === 0 || profile.unlocked.includes(h.id), [profile.unlocked]);
  const heroUnlocked = isUnlocked(hero);
  const companions = companionIds
    .map((id) => HEROES.find((h) => h.id === id))
    .filter((h): h is HeroDef => !!h);
  const teamBond = matchTeamBond([heroId, ...companionIds]).bond;
  const teamReady = heroUnlocked && companions.length === 2 && companions.every((h) => isUnlocked(h));

  // 隊友名單校正：不可與主控重複、最多 2 名
  useEffect(() => {
    setCompanionIds((prev) => {
      const valid = [...new Set(prev)].filter((id) => id !== heroId).slice(0, 2);
      if (valid.length === prev.length && valid.every((id, i) => id === prev[i])) return prev;
      const pool = HEROES.filter((h) => h.id !== heroId && !valid.includes(h.id) && isUnlocked(h));
      while (valid.length < 2 && pool.length) valid.push(pool.shift()!.id);
      return valid;
    });
  }, [heroId, isUnlocked]);

  // 真人連線：切到連線分頁時偵測 Cloudflare 環境並訂閱大廳清單
  useEffect(() => {
    if (mode !== "team" || teamKind !== "online") return;
    let cancelled = false;
    probeOnline().then((ok) => {
      if (cancelled) return;
      setOnlineAvailable(ok);
      if (ok && !lobbyClientRef.current) {
        const lobby = new LobbyClient((list) => setRooms(list));
        lobbyClientRef.current = lobby;
        lobby.start();
      }
    });
    return () => { cancelled = true; };
  }, [mode, teamKind]);
  useEffect(() => () => {
    lobbyClientRef.current?.close();
    roomClientRef.current?.close();
  }, []);

  const startNetGame = useCallback((code: string, hostId: string, players: RoomPlayer[], gameMapId: string) => {
    const me = players.find((pl) => pl.playerId === playerIdRef.current);
    if (me) setHeroId(me.heroId);
    setMapId(gameMapId);
    setRoomStatus("playing");
    setNetGame({ code, hostId, players, mapId: gameMapId });
    setInGame(true);
  }, []);

  const handleRoomMessage = useCallback((code: string, msg: NetMessage) => {
    if (msg.type === "welcome" || msg.type === "lobby") {
      const players = (msg.players as RoomPlayer[]) ?? [];
      setRoomPlayers(players);
      setRoomHostId(String(msg.hostId ?? ""));
      if (typeof msg.mapId === "string") setMapId(msg.mapId);
      setRoomStatus(String(msg.status ?? "waiting"));
      if (msg.type === "welcome" && msg.status === "playing" && !inGameRef.current) {
        // 中途加入進行中的房間
        startNetGame(code, String(msg.hostId ?? ""), players, String(msg.mapId ?? "yellow_turban"));
      }
      if (msg.type === "welcome" && msg.hostId === playerIdRef.current && msg.status === "waiting") {
        roomClientRef.current?.sendMap(mapIdRef.current);
      }
    } else if (msg.type === "start") {
      startNetGame(code, String(msg.hostId ?? ""), (msg.players as RoomPlayer[]) ?? [], String(msg.mapId ?? "yellow_turban"));
    } else if (msg.type === "playerJoined" || msg.type === "playerReconnected") {
      const player = msg.player as RoomPlayer;
      setRoomPlayers((prev) => {
        const rest = prev.filter((pl) => pl.playerId !== player.playerId);
        return [...rest, player];
      });
    } else if (msg.type === "playerDisconnected") {
      setRoomPlayers((prev) => prev.map((pl) => pl.playerId === msg.playerId ? { ...pl, connected: false, ready: false } : pl));
    } else if (msg.type === "hostChanged") {
      setRoomHostId(String(msg.hostId ?? ""));
    } else if (msg.type === "error") {
      setNotice(`⚠️ ${String(msg.message ?? "連線錯誤")}`);
      setNetStatus(`⚠️ ${String(msg.message ?? "連線錯誤")}`);
    }
  }, [startNetGame]);
  const mapIdRef = useRef(mapId);
  mapIdRef.current = mapId;

  const joinRoom = useCallback((code: string) => {
    const clean = code.trim().toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(clean)) { setNotice("⚠️ 房號格式不正確"); return; }
    if (!heroUnlocked) { setNotice("🔒 先解鎖你選擇的武將再加入房間"); return; }
    roomClientRef.current?.close();
    const name = nickname.trim() || "無名武將";
    setNickname(name);
    const client = new RoomClient(clean, { playerId: playerIdRef.current, nickname: name, heroId }, {
      onMessage: (msg) => handleRoomMessage(clean, msg),
      onStatus: (st) => setNetStatus(st === "open" ? "🟢 已連線" : st === "reconnecting" ? "🟡 重新連線中…" : st === "connecting" ? "🟡 連線中…" : ""),
    });
    roomClientRef.current = client;
    setRoomCode(clean);
    setRoomPlayers([]);
    setRoomStatus("waiting");
    audio.init(); audio.click();
    client.connect();
  }, [heroId, heroUnlocked, nickname, handleRoomMessage]);

  const createAndJoinRoom = useCallback(async () => {
    try {
      setNotice("🏠 建立房間中…");
      const code = await createRoom();
      setNotice(`🏠 房間 ${code} 建立成功，已顯示在大廳清單，朋友點房間即可加入！`);
      joinRoom(code);
    } catch (err) {
      setNotice(`⚠️ ${err instanceof Error ? err.message : "建立房間失敗"}`);
    }
  }, [joinRoom]);

  const leaveRoom = useCallback(() => {
    roomClientRef.current?.leave();
    roomClientRef.current = null;
    setRoomCode("");
    setRoomPlayers([]);
    setRoomHostId("");
    setRoomStatus("waiting");
    setNetGame(null);
    setNetStatus("");
  }, []);

  // 存檔寫入序列化，避免連續 persist（解鎖＋結算等）互相覆蓋或戰績順序錯亂
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const persist = useCallback(
    (next: Profile, run?: { hero: string; mapId: string; timeSec: number; kills: number; level: number; victory: boolean; coins: number }) => {
      setProfile(next);
      saveQueueRef.current = saveQueueRef.current
        .then(async () => {
          await api.updateSave({ profile: next, run });
          const save = await api.getSave({});
          setRuns(save.runs);
          runsRef.current = save.runs;
        })
        .catch(() => setNotice("⚠️ 存檔失敗，請檢查網路後再試一次"));
    },
    [],
  );


  const unlockHero = (h: HeroDef) => {
    audio.init(); audio.click();
    if (profile.coins < h.unlockCost) { setNotice(`🪙 金幣不足，還差 ${h.unlockCost - profile.coins}（打怪撿金幣、開寶箱、完成成就都能賺）`); return; }
    const next = { ...profile, coins: profile.coins - h.unlockCost, unlocked: [...profile.unlocked, h.id] };
    persist(next);
    setHeroId(h.id);
    setNotice(`🎉 解鎖武將「${h.name}」！`);
    audio.evolve();
  };
  const buyUpgrade = (id: string) => {
    audio.init(); audio.click();
    const def = META_UPGRADES.find((u) => u.id === id)!;
    const lvl = profile.upgrades[id] ?? 0;
    if (lvl >= def.max) return;
    const cost = metaCost(def, lvl);
    if (profile.coins < cost) { setNotice(`🪙 金幣不足，還差 ${cost - profile.coins}`); return; }
    persist({ ...profile, coins: profile.coins - cost, upgrades: { ...profile.upgrades, [id]: lvl + 1 } });
    setNotice(`✅ ${def.icon} ${def.name} 升到 Lv.${lvl + 1}！`);
    audio.chest();
  };
  const toggleMute = () => {
    const next = { ...profile, muted: !profile.muted };
    audio.init(); audio.setMuted(next.muted);
    persist(next);
  };
  const toggleShake = () => {
    audio.init(); audio.click();
    persist({ ...profile, shake: profile.shake === false });
  };

  const handleRunEnd = useCallback((r: RunResult): { newAchievements: string[]; bonus: number } => {
    const p = profileRef.current;
    const next: Profile = {
      ...p,
      coins: p.coins + r.coins,
      totalKills: p.totalKills + r.kills,
      totalRuns: p.totalRuns + 1,
      wins: p.wins + (r.victory ? 1 : 0),
      bestTime: Math.max(p.bestTime, r.time),
      bestKills: Math.max(p.bestKills, r.kills),
    };
    const checks: Record<string, boolean> = {
      first_blood: next.totalKills >= 100,
      kills_1000: next.totalKills >= 1000,
      kills_10000: next.totalKills >= 10000,
      survive_5: r.time >= 180,
      survive_10: r.time >= 420,
      level_20: r.level >= 20,
      level_30: r.level >= 30,
      boss_slayer: r.victory,
      win_hulao: r.victory && r.mapId === "hulao",
      win_chibi: r.victory && r.mapId === "chibi",
      win_changban: r.victory && r.mapId === "changban",
      win_wuzhang: r.victory && r.mapId === "wuzhang",
      win_all_maps: r.victory && MAPS.every((m) => m.id === r.mapId || runsRef.current.some((x) => x.victory && x.mapId === m.id)),
      unlock_all: HEROES.every((h) => h.unlockCost === 0 || next.unlocked.includes(h.id)),
      runs_10: next.totalRuns >= 10,
      team_debut: !!r.team,
      team_win: !!r.team && r.victory,
      team_rescue: !!r.team && (r.rescues ?? 0) >= 2,
      team_combo: !!r.team && (r.comboCount ?? 0) >= 3,
    };
    const newAchievements: string[] = [];
    let bonus = 0;
    for (const a of ACHIEVEMENTS) {
      if (checks[a.id] && !next.achievements.includes(a.id)) {
        newAchievements.push(a.id);
        bonus += a.reward;
      }
    }
    next.achievements = [...next.achievements, ...newAchievements];
    next.coins += bonus;
    persist(next, { hero: r.heroId, mapId: r.mapId, timeSec: r.time, kills: r.kills, level: r.level, victory: r.victory, coins: r.coins });
    return { newAchievements, bonus };
  }, [persist]);

  if (inGame) {
    return (
      <GameScreen
        hero={hero}
        map={map}
        profile={profile}
        companions={mode === "team" && teamKind === "ai" ? companions : []}
        net={netGame && roomClientRef.current ? {
          client: roomClientRef.current,
          code: netGame.code,
          hostId: netGame.hostId,
          players: netGame.players,
          selfId: playerIdRef.current,
        } : null}
        onExit={() => {
          setInGame(false);
          setScreen("cover");
          if (netGame) leaveRoom();
          audio.startMenuBgm();
        }}
        onRunEnd={handleRunEnd}
        onToggleMute={toggleMute}
        onToggleShake={toggleShake}
      />
    );
  }


  const tabs: { id: Tab; label: string; icon: string }[] = [
    { id: "battle", label: "出戰", icon: "⚔️" },
    { id: "shop", label: "強化", icon: "🏋️" },
    { id: "achieve", label: "成就", icon: "🏆" },
    { id: "records", label: "紀錄", icon: "📜" },
    { id: "guide", label: "擴充指南", icon: "🧩" },
  ];

  const goHero = (nextMode: "solo" | "team") => {
    audio.init(); audio.click();
    setMode(nextMode);
    setScreen("hero");
    window.scrollTo({ top: 0 });
  };
  const goScreen = (next: Screen) => {
    audio.init(); audio.click();
    setScreen(next);
    window.scrollTo({ top: 0 });
  };

  return (
    <div className={screen === "cover" ? "min-h-[100dvh] bg-[#0C1511] text-[var(--text)]" : "menu-bg min-h-screen bg-[var(--bg)] text-[var(--text)]"}>
      {screen !== "cover" && <SafeAreaTopScrim backgroundColor="var(--bg)" />}
      <main className={screen === "cover"
        ? "relative mx-auto flex min-h-[100dvh] w-full max-w-6xl flex-col"
        : "mx-auto w-full max-w-3xl px-3.5 pb-36 pt-2.5"}>
        {/* 頂欄：金幣、紀錄、震動與音樂開關（每一層都在） */}
        <div className={screen === "cover"
          ? "pointer-events-none absolute inset-x-0 top-0 z-30 flex items-center gap-2 px-3 pt-safe"
          : "flex flex-wrap items-center gap-2"}>
          <div className={screen === "cover"
            ? "pointer-events-auto mt-2 flex items-center gap-1.5 rounded-full bg-black/40 px-3.5 py-1.5 text-base font-black text-[#F2D98C] ring-1 ring-[#C9A227]/70 backdrop-blur"
            : "panel-gloss flex items-center gap-2 rounded-full bg-[var(--surface)] px-3.5 py-1.5 text-lg font-black ring-1 ring-[#E8D9A8]"}>
            🪙 {profile.coins.toLocaleString()}
          </div>
          {screen !== "cover" && (
            <div className="panel-gloss hidden items-center gap-2 rounded-full bg-[var(--surface)] px-3.5 py-1.5 font-bold ring-1 ring-[var(--border)] min-[420px]:flex">
              🏆 勝場 {profile.wins}・最佳 {fmtTime(profile.bestTime)}
            </div>
          )}
          <span className={`ml-auto flex gap-2 ${screen === "cover" ? "pointer-events-auto mt-2" : ""}`}>
            <button type="button" onClick={toggleShake} aria-label={profile.shake === false ? "開啟螢幕震動" : "關閉螢幕震動"} aria-pressed={profile.shake !== false}
              className={screen === "cover"
                ? "flex h-11 items-center justify-center gap-1 rounded-full bg-black/40 px-3 text-sm font-black text-[#FBF3E0] ring-1 ring-white/25 backdrop-blur"
                : "panel-gloss min-h-[2.75rem] rounded-full bg-[var(--surface)] px-3 py-1.5 font-black ring-1 ring-[var(--border)]"}>
              {profile.shake === false ? "📴" : "📳"}{screen === "cover" ? " 震動" : profile.shake === false ? " 震動關" : " 震動開"}
            </button>
            <button type="button" onClick={toggleMute} aria-label={profile.muted ? "開啟音樂與音效" : "關閉音樂與音效"} aria-pressed={!profile.muted}
              className={screen === "cover"
                ? "flex h-11 items-center justify-center gap-1 rounded-full bg-black/40 px-3 text-sm font-black text-[#FBF3E0] ring-1 ring-white/25 backdrop-blur"
                : "panel-gloss min-h-[2.75rem] rounded-full bg-[var(--surface)] px-3 py-1.5 font-black ring-1 ring-[var(--border)]"}>
              {profile.muted ? "🔇" : "🔊"}{screen === "cover" ? " 音樂" : profile.muted ? " 音樂關" : " 音樂開"}
            </button>
          </span>
        </div>

        {screen !== "cover" && (
          <div className="mt-2 flex items-center gap-2">
            <button type="button"
              aria-label={screen === "map" ? "返回選擇角色" : "返回封面"}
              onClick={() => goScreen(screen === "map" ? "hero" : "cover")}
              className="panel-gloss flex min-h-[2.75rem] shrink-0 items-center gap-1 rounded-full bg-[var(--surface)] px-3.5 py-1.5 text-lg font-black ring-1 ring-[var(--border)]">
              ‹ 返回
            </button>
            <div className="min-w-0 flex-1">
              {screen === "hub"
                ? <p className="text-center text-xl font-black">{tabs.find((t) => t.id === tab)?.icon} {tabs.find((t) => t.id === tab)?.label}</p>
                : <StepBar step={screen === "hero" ? 1 : 2} />}
            </div>
            <span className="hidden w-[5.2rem] shrink-0 sm:block" aria-hidden="true" />
          </div>
        )}

        {notice && (
          <div role="status" className="anim-pop mt-3 rounded-2xl bg-[#FFF3D6] px-4 py-3 text-center font-bold text-[#7A5A14] ring-1 ring-[#E8D9A8]">
            {notice}
            <button type="button" aria-label="關閉通知" onClick={() => setNotice("")} className="ml-2 px-1">✕</button>
          </div>
        )}
        {saveLoading && <p className="mt-4 text-center font-bold text-[var(--dim)]">📖 讀取存檔中…</p>}

        {/* ===== 第一層：封面（全幅水墨海報 + 底部按鈕塢）===== */}
        {screen === "cover" && (
          <section aria-label="遊戲封面" className="flex flex-1 flex-col landscape:flex-row">
            {/* 海報區：點海報也可開始（與單人按鈕同去向） */}
            <button type="button" onClick={() => goHero(mode)} aria-label="開始遊戲，進入選擇角色"
              className="relative block min-h-[54dvh] w-full flex-1 overflow-hidden text-left landscape:min-h-0">
              <CoverArt />
              {/* 標題組 */}
              <span className="pointer-events-none absolute inset-x-0 top-0 flex flex-col items-center px-4 pt-[4.6rem] text-center landscape:pt-14">
                <span className="flex items-center gap-2.5 text-[13px] font-black tracking-[0.34em] text-[#E8C87E]">
                  <span aria-hidden="true" className="h-px w-8 bg-gradient-to-r from-transparent to-[#C9A227]" />
                  亂世怪潮・八分鐘定生死
                  <span aria-hidden="true" className="h-px w-8 bg-gradient-to-l from-transparent to-[#C9A227]" />
                </span>
                <span className="cover-title anim-title mt-1.5 text-[clamp(2.75rem,13.5vw,4.9rem)] font-black leading-[1.08] tracking-[0.05em] landscape:text-[clamp(2.2rem,10vh,3.6rem)]">
                  三國倖存者
                </span>
                <span className="mt-2.5 flex items-center gap-2">
                  <span className="rounded-full bg-black/45 px-4 py-1.5 text-[15px] font-black text-[#FBF3E0] ring-1 ring-[#C9A227]/70 backdrop-blur-[2px]">
                    在怪潮中活下去，擊敗最終 Boss！
                  </span>
                  <span aria-hidden="true" className="seal-stamp">倖存</span>
                </span>
              </span>
              {/* 兩側直式題字 */}
              <span aria-hidden="true" className="vertical-text pointer-events-none absolute left-2.5 top-[23%] hidden text-[15px] font-black tracking-[0.42em] text-[#F2D98C]/75 min-[700px]:block">
                桃園結義
              </span>
              <span aria-hidden="true" className="vertical-text pointer-events-none absolute right-2.5 top-[23%] hidden text-[15px] font-black tracking-[0.42em] text-[#F2D98C]/75 min-[700px]:block">
                天下歸心
              </span>
            </button>

            {/* 按鈕塢：拇指區大按鈕，不遮海報群像 */}
            <div className="relative shrink-0 border-t border-[#C9A227]/35 bg-gradient-to-b from-[#16241E] to-[#0C1511] px-4 pb-safe landscape:flex landscape:w-[21rem] landscape:flex-col landscape:justify-center landscape:border-l landscape:border-t-0">
              <div className="mx-auto w-full max-w-3xl pb-3 pt-3.5 landscape:py-4">
                <div className="grid gap-2.5 sm:grid-cols-2 landscape:grid-cols-1">
                  <button type="button" onClick={() => goHero("solo")}
                    aria-label="單人闖關，選一位武將，8 分鐘一局"
                    className="btn-gloss start-glow flex min-h-[4.3rem] items-center gap-3 rounded-3xl bg-gradient-to-b from-[#D8705C] via-[#C65D4E] to-[#9C4034] px-5 py-3 text-left text-white ring-2 ring-[#E8B8A8]/70 transition hover:scale-[1.015] active:scale-[0.99]">
                    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/18 text-2xl ring-2 ring-[#F2D98C]/80">⚔️</span>
                    <span className="min-w-0">
                      <span className="block text-[1.65rem] font-black leading-tight">單人闖關</span>
                      <span className="block text-sm font-bold opacity-90">選一位武將，8 分鐘一局</span>
                    </span>
                    <span aria-hidden="true" className="ml-auto text-3xl font-black opacity-70">›</span>
                  </button>
                  <button type="button" onClick={() => goHero("team")}
                    aria-label="組隊闖關，AI 隊友或真人連線，三人同行"
                    className="btn-gloss flex min-h-[4.3rem] items-center gap-3 rounded-3xl bg-gradient-to-b from-[#74A887] to-[#40684F] px-5 py-3 text-left text-white shadow-lg ring-2 ring-[#B8D8C0]/70 transition hover:scale-[1.015] active:scale-[0.99]">
                    <span aria-hidden="true" className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/18 text-2xl ring-2 ring-[#F2D98C]/80">🤝</span>
                    <span className="min-w-0">
                      <span className="block text-[1.65rem] font-black leading-tight">組隊闖關</span>
                      <span className="block text-sm font-bold opacity-90">AI 隊友或真人連線，三人同行</span>
                    </span>
                    <span aria-hidden="true" className="ml-auto text-3xl font-black opacity-70">›</span>
                  </button>
                </div>
                <nav aria-label="其他功能" className="mt-2.5 grid grid-cols-4 gap-2 landscape:grid-cols-2">
                  {tabs.filter((t) => t.id !== "battle").map((t) => (
                    <button key={t.id} type="button"
                      aria-label={`開啟${t.label}`}
                      onClick={() => { audio.init(); audio.click(); setTab(t.id); setScreen("hub"); window.scrollTo({ top: 0 }); }}
                      className="flex min-h-[3.5rem] flex-col items-center justify-center gap-0.5 rounded-2xl bg-white/[0.07] px-1 py-2 font-black text-[#E9DFC6] ring-1 ring-white/15 transition hover:bg-white/[0.12] active:scale-[0.98]">
                      <span aria-hidden="true" className="text-[1.35rem] leading-none">{t.icon}</span>
                      <span className="whitespace-nowrap text-[13px] leading-tight">{t.label}</span>
                    </button>
                  ))}
                </nav>
                <p className="mt-2.5 text-center text-[13px] font-bold text-[#B9AC8C]">
                  🪙 {profile.coins.toLocaleString()}・🏆 勝場 {profile.wins}・⏱️ 最佳 {fmtTime(profile.bestTime)}・⚔️ {profile.totalKills.toLocaleString()} 殺・v{APP_VERSION}
                </p>
              </div>
            </div>
          </section>
        )}

        {/* ===== 第二層：選擇角色 ===== */}
        {screen === "hero" && (
          <>
            <div className="mt-3 grid grid-cols-2 gap-2" role="tablist" aria-label="遊戲模式">
              <button type="button" role="tab" aria-selected={mode === "solo"}
                onClick={() => { audio.init(); audio.click(); setMode("solo"); }}
                className={`btn-gloss min-h-[3rem] rounded-2xl px-4 py-2.5 text-lg font-black ring-2 transition ${mode === "solo" ? "bg-gradient-to-b from-[#D8705C] to-[#A84A3C] text-white ring-[#E8B8A8]" : "bg-[var(--surface)] ring-[var(--border)]"}`}>
                ⚔️ 單人闖關
              </button>
              <button type="button" role="tab" aria-selected={mode === "team"}
                onClick={() => { audio.init(); audio.click(); setMode("team"); }}
                className={`btn-gloss min-h-[3rem] rounded-2xl px-4 py-2.5 text-lg font-black ring-2 transition ${mode === "team" ? "bg-gradient-to-b from-[#74A887] to-[#4E7A5E] text-white ring-[#B8D8C0]" : "bg-[var(--surface)] ring-[var(--border)]"}`}>
                🤝 組隊闖關
              </button>
            </div>
            {mode === "team" && (
              <div className="mt-2 grid grid-cols-2 gap-2" role="tablist" aria-label="組隊方式">
                <button type="button" role="tab" aria-selected={teamKind === "ai"}
                  onClick={() => { audio.init(); audio.click(); setTeamKind("ai"); }}
                  className={`min-h-[2.75rem] rounded-2xl px-3 py-2 text-base font-black ring-2 transition ${teamKind === "ai" ? "bg-[#E4EFE4] ring-[#74A887]" : "bg-[var(--surface)] ring-[var(--border)]"}`}>
                  🤖 AI 隊友
                </button>
                <button type="button" role="tab" aria-selected={teamKind === "online"}
                  onClick={() => { audio.init(); audio.click(); setTeamKind("online"); }}
                  className={`min-h-[2.75rem] rounded-2xl px-3 py-2 text-base font-black ring-2 transition ${teamKind === "online" ? "bg-[#E1EDF6] ring-[#5B8FB8]" : "bg-[var(--surface)] ring-[var(--border)]"}`}>
                  🌐 真人連線
                </button>
              </div>
            )}
            <h2 className="mb-0.5 mt-3 text-xl font-black">
              {mode === "team" && teamKind === "ai" ? "🎭 選擇主控武將（你操控）" : mode === "team" ? "🎭 選擇你的武將" : "🎭 選擇武將"}
            </h2>
            <HeroCarousel
              heroId={heroId}
              onSelect={(id) => { audio.init(); audio.click(); setHeroId(id); if (roomCode) roomClientRef.current?.setHero(id); }}
              isUnlocked={isUnlocked}
              onUnlock={unlockHero}
              coins={profile.coins}
              companionIds={companionIds}
              showCompanionBadge={mode === "team" && teamKind === "ai"}
            />

            {mode === "team" && teamKind === "ai" && (
              <section aria-label="AI 隊友組隊" className="panel-gloss mt-4 rounded-3xl bg-[var(--surface)] p-3.5 ring-1 ring-[#B8D8C0]">
                <h3 className="text-2xl font-black">🤖 選擇 2 名 AI 隊友</h3>
                <p className="mt-1 text-[var(--dim)]">隊友會跟隨陣型、自動攻擊、撿寶石、避開 Boss 大招；倒下靠近救援。全隊共享經驗等級，升級由你選卡、隊友自動配裝。</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {TEAM_PRESETS.map((preset) => (
                    <button key={preset.name} type="button"
                      aria-label={`推薦組合 ${preset.name}：${preset.desc}`}
                      onClick={() => {
                        audio.init(); audio.click();
                        setHeroId(preset.heroes[0]);
                        setCompanionIds([preset.heroes[1], preset.heroes[2]]);
                      }}
                      className="rounded-full bg-[#E4EFE4] px-3.5 py-2 font-black ring-1 ring-[#74A887] transition hover:scale-[1.03]">
                      {preset.icon} {preset.name}
                    </button>
                  ))}
                </div>
                <div className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {HEROES.map((h) => {
                    const unlocked = isUnlocked(h);
                    const isMain = heroId === h.id;
                    const picked = companionIds.includes(h.id);
                    return (
                      <button key={h.id} type="button" disabled={isMain}
                        aria-label={isMain ? `${h.name} 是主控武將` : picked ? `取消隊友 ${h.name}` : unlocked ? `選 ${h.name} 為隊友` : `${h.name} 尚未解鎖，${h.unlockCost} 金幣`}
                        aria-pressed={picked}
                        onClick={() => {
                          audio.init(); audio.click();
                          if (!unlocked) { setHeroId(h.id); setNotice(`🔒 ${h.name} 尚未解鎖，在上方武將卡用 ${h.unlockCost.toLocaleString()} 🪙 解鎖後就能組隊`); return; }
                          setCompanionIds((prev) => picked
                            ? prev.filter((id) => id !== h.id)
                            : prev.length >= 2 ? [prev[1]!, h.id] : [...prev, h.id]);
                        }}
                        className={`relative rounded-2xl p-2 text-center ring-2 transition ${picked ? "bg-[#E4EFE4] ring-[#4E7A5E] scale-[1.02]" : "bg-[var(--space-surface-alt)] ring-[var(--border)]"} ${isMain ? "opacity-45" : ""}`}>
                        <div className="flex justify-center"><HeroPortrait hero={h} size={48} locked={!unlocked} /></div>
                        <div className="text-base font-black leading-tight">{h.name}</div>
                        <div className="text-xs font-bold text-[var(--dim)]">
                          {isMain ? "👑 主控" : picked ? "✅ 隊友" : unlocked ? weaponById(h.weapon).name : `🔒 ${h.unlockCost.toLocaleString()}🪙`}
                        </div>
                      </button>
                    );
                  })}
                </div>
                <div className="mt-3 rounded-2xl px-4 py-3 ring-1" style={{ background: `${teamBond.color}22`, ["--tw-ring-color" as string]: `${teamBond.color}88` }}>
                  <div className="text-lg font-black">
                    {teamBond.icon} 羈絆「{teamBond.name}」
                    <span className="ml-2 text-sm font-bold text-[var(--dim)]">{hero.name}＋{companions.map((c) => c.name).join("＋") || "未選滿隊友"}</span>
                  </div>
                  <p className="mt-0.5">{teamBond.desc}</p>
                  <p className="font-bold">✨ {teamBond.buffDesc}・合擊技「{teamBond.comboName}」（充能滿格按 🌟 或空白鍵）</p>
                </div>
                {companions.length < 2 && <p className="mt-2 font-bold text-[#B03A2E]">⚠️ 還需要選 {2 - companions.length} 名隊友才能出陣</p>}
              </section>
            )}

            {mode === "team" && teamKind === "online" && (
              <section aria-label="真人連線大廳" className="panel-gloss mt-4 rounded-3xl bg-[var(--surface)] p-3.5 ring-1 ring-[#A8C8E0]">
                <h3 className="text-2xl font-black">🌐 真人連線大廳</h3>
                {onlineAvailable === null && <p className="mt-2 font-bold text-[var(--dim)]">📡 偵測連線環境中…</p>}
                {onlineAvailable === false && (
                  <div className="mt-2">
                    <p>真人連線在 <b>Cloudflare 版</b> 提供（Workers + Durable Objects 房間伺服器）。目前這個 Muse 空間版請用 🤖 AI 隊友組隊；想和朋友真人連線，請開啟你部署的 Cloudflare 網址，在那邊按「組隊 → 真人連線」進大廳。</p>
                    <label className="mt-3 block font-bold" htmlFor="cf-url">你的 Cloudflare 網址</label>
                    <div className="mt-1 flex gap-2">
                      <input id="cf-url" type="url" inputMode="url" placeholder="https://three-kingdoms-survivor.你的帳號.workers.dev"
                        value={cfUrl}
                        onChange={(e) => { setCfUrlState(e.target.value); setCfUrl(e.target.value); }}
                        className="min-w-0 flex-1 rounded-2xl bg-[var(--space-surface-alt)] px-3 py-2.5 ring-1 ring-[var(--border)]" />
                      <a href={cfUrl.trim() ? (cfUrl.trim().startsWith("http") ? cfUrl.trim() : `https://${cfUrl.trim()}`) : undefined}
                        target="_blank" rel="noreferrer"
                        aria-label="前往 Cloudflare 版真人連線"
                        className={`btn-gloss shrink-0 rounded-2xl bg-gradient-to-b from-[#5B8FB8] to-[#3E6B8C] px-4 py-2.5 text-lg font-black text-white shadow ${cfUrl.trim() ? "" : "pointer-events-none opacity-40"}`}>
                        前往連線版 ↗
                      </a>
                    </div>
                    <button type="button" onClick={() => { setOnlineAvailable(null); probeOnline().then(setOnlineAvailable); }}
                      className="mt-2 rounded-full bg-[var(--space-surface-alt)] px-4 py-2 font-black ring-1 ring-[var(--border)]">
                      🔄 重新偵測
                    </button>
                  </div>
                )}
                {onlineAvailable === true && !roomCode && (
                  <div className="mt-2">
                    <label className="block font-bold" htmlFor="nickname">你的暱稱（顯示給隊友）</label>
                    <input id="nickname" type="text" maxLength={16} placeholder="例如：阿瑜"
                      value={nickname}
                      onChange={(e) => { setNicknameState(e.target.value); setNickname(e.target.value); }}
                      className="mt-1 w-full rounded-2xl bg-[var(--space-surface-alt)] px-3 py-2.5 text-lg ring-1 ring-[var(--border)]" />
                    <button type="button" onClick={createAndJoinRoom}
                      className="btn-gloss mt-3 w-full rounded-2xl bg-gradient-to-b from-[#74A887] to-[#4E7A5E] px-4 py-3.5 text-2xl font-black text-white shadow-lg">
                      🏠 建立房間（一鍵開房）
                    </button>
                    <p className="mt-1 text-center text-sm font-bold text-[var(--dim)]">建立後房間會自動出現在下方清單，朋友點房間就能加入，不用輸入房號</p>
                    <h4 className="mb-2 mt-4 text-xl font-black">🏯 現有房間（即時更新）</h4>
                    {rooms.length === 0 && (
                      <p className="rounded-2xl bg-[var(--space-surface-alt)] px-4 py-4 text-center font-bold text-[var(--dim)] ring-1 ring-[var(--border)]">
                        目前沒有房間，按上方「建立房間」開第一間吧！
                      </p>
                    )}
                    <div className="space-y-2">
                      {rooms.map((room) => {
                        const roomMap = MAPS.find((m) => m.id === room.mapId);
                        const full = room.players >= room.maxPlayers;
                        const playing = room.status === "playing";
                        return (
                          <div key={room.code} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl bg-[var(--space-surface-alt)] px-4 py-3 ring-1 ring-[var(--border)]">
                            <span className="rounded-lg bg-[#33413B] px-2.5 py-1 font-mono text-lg font-black tracking-widest text-[#FBF3E0]">{room.code}</span>
                            <span className="font-black">👑 {room.hostName}</span>
                            <span>{roomMap?.icon} {roomMap?.name ?? room.mapId}</span>
                            <span className="font-bold">👥 {room.players}/{room.maxPlayers}</span>
                            <span className={`rounded-full px-2.5 py-0.5 text-sm font-black ${playing ? "bg-[#FBEED3] text-[#7A5A14]" : "bg-[#E4EFE4] text-[#2E5A3E]"}`}>
                              {playing ? "⚔️ 進行中" : "⏳ 等待中"}
                            </span>
                            <button type="button" disabled={full}
                              aria-label={`加入房間 ${room.code}，房主 ${room.hostName}`}
                              onClick={() => joinRoom(room.code)}
                              className="btn-gloss ml-auto min-h-[2.75rem] rounded-xl bg-gradient-to-b from-[#5B8FB8] to-[#3E6B8C] px-4 py-2 text-lg font-black text-white shadow disabled:opacity-40">
                              {full ? "已滿房" : playing ? "中途加入" : "加入房間"}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                {onlineAvailable === true && roomCode && (
                  <div className="mt-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-lg font-black">房間</span>
                      <span className="rounded-lg bg-[#33413B] px-3 py-1 font-mono text-2xl font-black tracking-[0.2em] text-[#FBF3E0]">{roomCode}</span>
                      <span className="ml-auto font-bold text-[var(--dim)]">{netStatus}</span>
                    </div>
                    <p className="mt-1 font-bold text-[var(--dim)]">
                      {roomStatus === "playing" ? "⚔️ 戰鬥進行中…" : roomHostId === playerIdRef.current
                        ? "你是房主：選好下方關卡，等隊友準備後按開始（至少 2 人）"
                        : "等待房主開始：選好你的武將並按準備"}
                    </p>
                    <div className="mt-3 space-y-2">
                      {roomPlayers.map((pl) => {
                        const plHero = HEROES.find((h) => h.id === pl.heroId);
                        const isMe = pl.playerId === playerIdRef.current;
                        const isHost = pl.playerId === roomHostId;
                        return (
                          <div key={pl.playerId} className={`flex items-center gap-3 rounded-2xl px-3 py-2 ring-1 ${isMe ? "bg-[#E1EDF6] ring-[#5B8FB8]" : "bg-[var(--space-surface-alt)] ring-[var(--border)]"} ${pl.connected ? "" : "opacity-50"}`}>
                            {plHero && <HeroPortrait hero={plHero} size={48} />}
                            <div className="min-w-0 flex-1">
                              <div className="truncate text-lg font-black">
                                {isHost ? "👑 " : ""}{pl.nickname}{isMe ? "（你）" : ""}
                              </div>
                              <div className="text-sm font-bold text-[var(--dim)]">{plHero?.icon} {plHero?.name}・{plHero ? weaponById(plHero.weapon).name : ""}</div>
                            </div>
                            <span className={`rounded-full px-3 py-1 font-black ${!pl.connected ? "bg-[#F2E8E4] text-[#8C4A3E]" : isHost ? "bg-[#FBEED3] text-[#7A5A14]" : pl.ready ? "bg-[#E4EFE4] text-[#2E5A3E]" : "bg-[var(--surface)] text-[var(--dim)] ring-1 ring-[var(--border)]"}`}>
                              {!pl.connected ? "🔌 斷線" : isHost ? "房主" : pl.ready ? "✅ 已準備" : "⏳ 未準備"}
                            </span>
                          </div>
                        );
                      })}
                      {roomPlayers.length < 3 && roomStatus === "waiting" && (
                        <p className="rounded-2xl border-2 border-dashed border-[var(--border)] px-4 py-3 text-center font-bold text-[var(--dim)]">
                          等待隊友加入…（{roomPlayers.length}/3）朋友在大廳點你的房間即可加入
                        </p>
                      )}
                    </div>
                    {roomStatus === "waiting" && (
                      <div className="mt-3 grid grid-cols-2 gap-2">
                        {roomHostId === playerIdRef.current ? (
                          <button type="button" onClick={() => roomClientRef.current?.sendStart()}
                            className="btn-gloss rounded-2xl bg-gradient-to-b from-[#D8705C] to-[#A84A3C] px-4 py-3.5 text-2xl font-black text-white shadow-lg">
                            ⚔️ 開始闖關
                          </button>
                        ) : (
                          <button type="button"
                            aria-pressed={roomPlayers.find((pl) => pl.playerId === playerIdRef.current)?.ready ?? false}
                            onClick={() => {
                              const me = roomPlayers.find((pl) => pl.playerId === playerIdRef.current);
                              roomClientRef.current?.sendReady(!(me?.ready ?? false));
                            }}
                            className="btn-gloss rounded-2xl bg-gradient-to-b from-[#74A887] to-[#4E7A5E] px-4 py-3.5 text-2xl font-black text-white shadow-lg">
                            {roomPlayers.find((pl) => pl.playerId === playerIdRef.current)?.ready ? "✅ 已準備（取消）" : "🙋 我準備好了"}
                          </button>
                        )}
                        <button type="button" onClick={leaveRoom}
                          className="rounded-2xl bg-[var(--space-surface-alt)] px-4 py-3.5 text-xl font-black ring-1 ring-[var(--border)]">
                          🚪 離開房間
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* 選角層底部：下一步（拇指區大按鈕） */}
            <div className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/95 to-transparent pb-safe">
              <div className="mx-auto max-w-3xl px-3.5 pb-2.5 pt-5">
                <button type="button"
                  disabled={!heroUnlocked || (mode === "team" && teamKind === "ai" && !teamReady)}
                  onClick={() => goScreen("map")}
                  className="btn-gloss start-glow min-h-[3.9rem] w-full rounded-3xl bg-gradient-to-b from-[#D8705C] via-[var(--accent)] to-[#A84A3C] px-5 py-3 text-[1.35rem] font-black text-[var(--on-accent)] ring-2 ring-[#E8B8A8]/70 transition enabled:hover:scale-[1.015] disabled:opacity-40 disabled:shadow-none">
                  {!heroUnlocked ? `🔒 先解鎖${hero.name}（${hero.unlockCost.toLocaleString()} 🪙）`
                    : mode === "team" && teamKind === "ai" && companions.length < 2 ? "🤝 先選滿 2 名 AI 隊友"
                    : mode === "team" && teamKind === "online" && !roomCode ? "🗺️ 先看關卡（回來加入房間後出陣）›"
                    : mode === "team" && teamKind === "ai" ? "🗺️ 下一步：選關卡（三人組隊）›"
                    : `🗺️ 下一步：選關卡（${hero.name}）›`}
                </button>
              </div>
            </div>
          </>
        )}

        {/* ===== 第三層：選擇關卡 ===== */}
        {screen === "map" && (
          <>
            <div className="panel-gloss mt-3 flex items-center gap-2.5 rounded-3xl bg-[var(--surface)] p-2.5 ring-1 ring-[var(--border)]">
              <HeroPortrait hero={hero} size={48} locked={!heroUnlocked} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-xl font-black">
                  {mode === "team" && teamKind === "ai"
                    ? `🤝 ${hero.name}＋${companions.map((c) => c.name).join("＋")}`
                    : mode === "team" ? `🌐 ${hero.name}（真人連線）` : `⚔️ ${hero.name}`}
                </div>
                <div className="truncate text-sm font-bold text-[var(--dim)]">
                  {weaponById(hero.weapon).icon} {weaponById(hero.weapon).name}
                  {mode === "team" && teamKind === "ai" ? `・羈絆「${teamBond.name}」` : ""}
                  {mode === "team" && teamKind === "online" && roomCode ? `・房間 ${roomCode}` : ""}
                </div>
              </div>
              <button type="button" onClick={() => goScreen("hero")} aria-label="返回更換武將"
                className="shrink-0 rounded-2xl bg-[#F3E3D2] px-4 py-2.5 font-black ring-1 ring-[#D8B89E]">
                🎭 換武將
              </button>
            </div>
            {mode === "team" && teamKind === "online" && !roomCode && (
              <div className="mt-3 rounded-3xl bg-[#FFF3D6] px-4 py-3 font-bold text-[#7A5A14] ring-1 ring-[#E8D9A8]">
                🌐 你還沒加入房間：先看關卡沒問題，出陣前回上一層在大廳建立或加入房間。
                <button type="button" onClick={() => goScreen("hero")} className="ml-2 rounded-full bg-[#E8BC5E] px-3 py-1 font-black text-white">回大廳</button>
              </div>
            )}
            {mode === "team" && teamKind === "online" && roomCode && (
              <div className="panel-gloss mt-3 rounded-3xl bg-[var(--surface)] p-3 ring-1 ring-[#A8C8E0]">
                <div className="flex flex-wrap items-center gap-2 font-black">
                  <span>房間</span>
                  <span className="rounded-lg bg-[#33413B] px-2.5 py-0.5 font-mono text-lg tracking-[0.2em] text-[#FBF3E0]">{roomCode}</span>
                  <span className="text-[var(--dim)]">👥 {roomPlayers.length}/3・{roomHostId === playerIdRef.current ? "你是房主，選關卡後開始" : "關卡由房主決定"}</span>
                  <span className="ml-auto text-sm text-[var(--dim)]">{netStatus}</span>
                </div>
                <div className="mt-1 truncate font-bold text-[var(--dim)]">
                  {roomPlayers.map((pl) => `${pl.playerId === roomHostId ? "👑" : pl.ready ? "✅" : "⏳"} ${pl.nickname}`).join("　")}
                </div>
              </div>
            )}
            <h2 className="mb-2 mt-4 text-xl font-black">🗺️ 選擇關卡{mode === "team" && teamKind === "online" && roomCode && roomHostId !== playerIdRef.current ? "（房主決定）" : ""}</h2>
            <div className="grid gap-3">
              {MAPS.map((m) => {
                const mapRuns = runs.filter((r) => r.mapId === m.id);
                const mapWins = mapRuns.filter((r) => r.victory).length;
                const mapBestTime = mapRuns.reduce((best, r) => Math.max(best, r.timeSec), 0);
                const mapBestKills = mapRuns.reduce((best, r) => Math.max(best, r.kills), 0);
                return (
                <button key={m.id} type="button" onClick={() => { audio.init(); audio.click(); setMapId(m.id); if (roomCode && roomHostId === playerIdRef.current) roomClientRef.current?.sendMap(m.id); }}
                  aria-label={`選擇關卡 ${m.name}`}
                  className={`panel-gloss overflow-hidden rounded-3xl p-2.5 text-left ring-2 transition duration-200 ${mapId === m.id ? "ring-[var(--accent)] scale-[1.012] -translate-y-0.5" : "ring-[var(--border)] hover:-translate-y-0.5"}`}
                  style={{ background: `linear-gradient(155deg, ${m.ground}4D, var(--surface) 62%)`, boxShadow: mapId === m.id ? `0 14px 30px ${m.ground}66, 0 4px 12px rgba(90,76,52,0.16)` : undefined }}>
                  <span className="relative block overflow-hidden rounded-2xl ring-1 ring-black/10">
                    <MapPreview map={m} />
                    {mapId === m.id && <span className="absolute right-2 top-2 rounded-full bg-[var(--accent)] px-2.5 py-1 text-sm font-black text-white shadow ring-2 ring-white/85">✓ 已選擇</span>}
                  </span>
                  <div className="px-1 pb-1 pt-2.5">
                    <div className="text-[1.35rem] font-black leading-tight">{m.icon} {m.name}</div>
                    <p className="mt-0.5 text-[15px] leading-snug">{m.desc}</p>
                    <p className="mt-1 text-sm font-bold text-[var(--dim)]">⏱️ 約 8 分鐘一局・{m.difficulty}</p>
                    <p className="mt-0.5 text-sm font-bold text-[var(--dim)]">👑 3:30 中 Boss {m.midBossName}・7:00 最終 Boss {m.bossName}</p>
                    <p className="mt-0.5 text-sm font-black text-[#7A5A14]">
                      {mapRuns.length === 0
                        ? "🏅 尚無紀錄，來挑戰第一局！"
                        : `🏅 最近紀錄：通關 ${mapWins} 次・最佳存活 ${fmtTime(mapBestTime)}・最高擊殺 ${mapBestKills.toLocaleString()}`}
                    </p>
                  </div>
                </button>
                );
              })}
            </div>

            {!(mode === "team" && teamKind === "online") && (
              <div className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/95 to-transparent pb-safe">
                <div className="mx-auto max-w-3xl px-3.5 pb-2.5 pt-5">
              <button type="button" disabled={mode === "team" ? !teamReady : !heroUnlocked}
                onClick={() => { audio.init(); audio.click(); setInGame(true); }}
                className="btn-gloss start-glow min-h-[4rem] w-full rounded-3xl bg-gradient-to-b from-[#D8705C] via-[var(--accent)] to-[#A84A3C] px-5 py-3 text-2xl font-black text-[var(--on-accent)] ring-2 ring-[#E8B8A8]/70 transition enabled:hover:scale-[1.02] disabled:opacity-40 disabled:shadow-none">
                {!heroUnlocked ? "🔒 先解鎖這位武將"
                  : mode === "team"
                    ? companions.length < 2 ? "🤝 先選滿 2 名 AI 隊友" : `🤝 ${hero.name} 率 ${companions.map((c) => c.name).join("、")} 出陣！`
                    : `⚔️ ${hero.name} 出陣！`}
              </button>
                </div>
              </div>
            )}
            {mode === "team" && teamKind === "online" && roomCode && roomStatus === "waiting" && (
              <div className="fixed inset-x-0 bottom-0 z-20 bg-gradient-to-t from-[var(--bg)] via-[var(--bg)]/95 to-transparent pb-safe">
                <div className="mx-auto grid max-w-3xl grid-cols-[1fr_auto] gap-2 px-3.5 pb-2.5 pt-5">
                  {roomHostId === playerIdRef.current ? (
                    <button type="button" onClick={() => roomClientRef.current?.sendStart()}
                      className="btn-gloss start-glow min-h-[4rem] rounded-3xl bg-gradient-to-b from-[#D8705C] to-[#A84A3C] px-5 py-3 text-[1.35rem] font-black text-white ring-2 ring-[#E8B8A8]/70">
                      ⚔️ 在「{map.name}」開始闖關
                    </button>
                  ) : (
                    <button type="button"
                      aria-pressed={roomPlayers.find((pl) => pl.playerId === playerIdRef.current)?.ready ?? false}
                      onClick={() => {
                        const me = roomPlayers.find((pl) => pl.playerId === playerIdRef.current);
                        roomClientRef.current?.sendReady(!(me?.ready ?? false));
                      }}
                      className="btn-gloss min-h-[4rem] rounded-3xl bg-gradient-to-b from-[#74A887] to-[#4E7A5E] px-5 py-3 text-[1.35rem] font-black text-white shadow-lg">
                      {roomPlayers.find((pl) => pl.playerId === playerIdRef.current)?.ready ? "✅ 已準備，等房主開始" : "🙋 我準備好了"}
                    </button>
                  )}
                  <button type="button" onClick={() => { leaveRoom(); goScreen("hero"); }}
                    className="panel-gloss min-h-[4rem] rounded-3xl bg-[var(--surface)] px-4 py-3 text-lg font-black ring-1 ring-[var(--border)]">
                    🚪 離開
                  </button>
                </div>
              </div>
            )}
            <div className="panel-gloss mt-4 rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
              <h3 className="text-lg font-black">🎮 玩法小抄</h3>
              <ul className="mt-1 list-inside space-y-1">
                <li>🕹️ 移動：WASD／方向鍵，手機拖曳虛擬搖桿；武器自動攻擊</li>
                <li>💎 撿經驗寶石升級，三選一組出你的流派（最多 6 武器＋6 被動）</li>
                <li>🌟 武器 Lv.5＋對應被動 → 升級時出現「進化」選項</li>
                <li>👑 精英（6 分鐘後雙精英）與 3:30 中 Boss 掉寶箱；7:00 最終 Boss，8:00 前擊敗即通關，逾時敗北</li>
                <li>🌊 怪潮更密集、敵人更早登場，經驗與金幣掉落同步提高，8 分鐘打完一局</li>
                <li>🌲 地圖物件是實體：樹幹、巨石、山丘、城堡城牆、營帳不可穿越，要繞路；敵人也會繞行，躲在城牆/巨石後可擋箭，Boss 衝鋒撞牆會暈眩</li>
                <li>🪙 金幣帶回局外，解鎖武將與永久強化</li>
                <li>🤝 組隊闖關：AI 隊友或真人連線（Cloudflare 版大廳點房加入），共享等級、羈絆合擊、倒下可救援，敵人同步變強，經驗與金幣依三人火力平衡</li>
              </ul>
            </div>
          </>
        )}

        {screen === "hub" && tab === "shop" && (
          <>
            <h2 className="mb-1 mt-6 text-2xl font-black">🏋️ 永久強化</h2>
            <p className="mb-3 text-[var(--dim)]">用局外金幣強化所有武將，效果永久生效。目前 🪙 {profile.coins.toLocaleString()}</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {META_UPGRADES.map((u) => {
                const lvl = profile.upgrades[u.id] ?? 0;
                const maxed = lvl >= u.max;
                const cost = maxed ? 0 : metaCost(u, lvl);
                return (
                  <div key={u.id} className="panel-gloss rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
                    <div className="flex items-center justify-between">
                      <div className="text-xl font-black">{u.icon} {u.name}</div>
                      <div aria-label={`目前等級 ${lvl} / ${u.max}`} className="text-lg">{"⭐".repeat(lvl)}{"☆".repeat(u.max - lvl)}</div>
                    </div>
                    <p className="mt-1 text-[var(--dim)]">{u.desc}</p>
                    <button type="button" disabled={maxed} onClick={() => buyUpgrade(u.id)}
                      aria-label={maxed ? `${u.name} 已滿級` : `購買 ${u.name}，${cost} 金幣`}
                      className="btn-gloss mt-3 w-full rounded-2xl bg-gradient-to-b from-[#74A887] to-[#4E7A5E] px-4 py-2.5 text-lg font-black text-white shadow disabled:from-[#B9C4B4] disabled:to-[#A8B8A2]">
                      {maxed ? "✅ 已滿級" : `🪙 ${cost.toLocaleString()} 升級`}
                    </button>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {screen === "hub" && tab === "achieve" && (
          <>
            <h2 className="mb-1 mt-6 text-2xl font-black">🏆 成就（{profile.achievements.length}／{ACHIEVEMENTS.length}）</h2>
            <p className="mb-3 text-[var(--dim)]">達成自動發放金幣獎勵。</p>
            <div className="grid gap-3 sm:grid-cols-2">
              {ACHIEVEMENTS.map((a) => {
                const done = profile.achievements.includes(a.id);
                return (
                  <div key={a.id} className={`panel-gloss rounded-3xl p-4 ring-1 ${done ? "bg-gradient-to-br from-[#FFF6DC] to-[#FBEBC0] ring-[#E8D9A8]" : "bg-[var(--surface)] opacity-80 ring-[var(--border)]"}`}>
                    <div className="flex items-center justify-between">
                      <div className="text-xl font-black">{a.icon} {a.name}</div>
                      <div className="font-bold">{done ? "✅" : `🪙 ${a.reward}`}</div>
                    </div>
                    <p className="mt-1 text-[var(--dim)]">{a.desc}</p>
                  </div>
                );
              })}
            </div>
          </>
        )}

        {screen === "hub" && tab === "records" && (
          <>
            <h2 className="mb-3 mt-6 text-2xl font-black">📜 戰績紀錄</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { icon: "⚔️", label: "總擊殺", value: profile.totalKills.toLocaleString() },
                { icon: "🗺️", label: "總局數", value: `${profile.totalRuns}` },
                { icon: "🏆", label: "通關次數", value: `${profile.wins}` },
                { icon: "⏱️", label: "最佳存活", value: fmtTime(profile.bestTime) },
              ].map((s) => (
                <div key={s.label} className="panel-gloss rounded-3xl bg-[var(--surface)] p-4 text-center ring-1 ring-[var(--border)]">
                  <div className="text-3xl">{s.icon}</div>
                  <div className="text-[1.35rem] font-black leading-tight">{s.value}</div>
                  <div className="text-sm text-[var(--dim)]">{s.label}</div>
                </div>
              ))}
            </div>
            <h3 className="mb-2 mt-5 text-xl font-black">🕐 最近戰局</h3>
            {runs.length === 0 && <p className="rounded-3xl bg-[var(--surface)] p-4 text-[var(--dim)] ring-1 ring-[var(--border)]">還沒有戰績，快去打第一局吧！⚔️</p>}
            <div className="space-y-2">
              {runs.map((r) => {
                const h = HEROES.find((x) => x.id === r.hero);
                const m = MAPS.find((x) => x.id === r.mapId);
                return (
                  <div key={r.id} className="panel-gloss flex flex-wrap items-center gap-x-3 gap-y-1 rounded-2xl bg-[var(--surface)] px-4 py-3 ring-1 ring-[var(--border)]">
                    <span className="text-xl">{r.victory ? "🏆" : "💀"}</span>
                    <b>{h?.icon} {h?.name ?? r.hero}</b>
                    <span>{m?.icon} {m?.name ?? r.mapId}</span>
                    <span>⏱️ {fmtTime(r.timeSec)}</span>
                    <span>⚔️ {r.kills.toLocaleString()} 殺</span>
                    <span>⭐ Lv.{r.level}</span>
                    <span>🪙 +{r.coins}</span>
                    <span className="ml-auto text-sm text-[var(--dim)]">{new Date(r.createdAt).toLocaleDateString("zh-TW")}</span>
                  </div>
                );
              })}
            </div>
            <h3 className="mb-2 mt-6 text-xl font-black">🗡️ 武器圖鑑（{WEAPONS.length} 種）</h3>
            <div className="grid gap-2 sm:grid-cols-2">
              {WEAPONS.map((w) => (
                <div key={w.id} className="panel-gloss rounded-2xl bg-[var(--surface)] px-4 py-3 ring-1 ring-[var(--border)]">
                  <b>{w.icon} {w.name}</b> <span className="text-[var(--dim)]">→ 🌟 {w.evolveName}</span>
                  <div className="text-sm text-[var(--dim)]">{w.desc}；進化：{w.evolveDesc}</div>
                </div>
              ))}
            </div>
            <h3 className="mb-2 mt-6 text-xl font-black">🎒 被動道具（{PASSIVES.length} 種）</h3>
            <div className="flex flex-wrap gap-2">
              {PASSIVES.map((p) => (
                <span key={p.id} className="rounded-full bg-[var(--surface)] px-3 py-1.5 font-bold ring-1 ring-[var(--border)]">{p.icon} {p.name} <span className="text-[var(--dim)]">{p.per}</span></span>
              ))}
            </div>
          </>
        )}

        {screen === "hub" && tab === "guide" && <GuideTab />}
      </main>

      {/* 底部分頁（僅次要功能層顯示；出戰回封面） */}
      {screen === "hub" && (
      <nav aria-label="主選單" className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)]/95 pb-safe backdrop-blur">
        <div className="mx-auto flex max-w-3xl">
          {tabs.map((t) => (
            <button key={t.id} type="button" onClick={() => { audio.init(); audio.click(); if (t.id === "battle") { setScreen("cover"); window.scrollTo({ top: 0 }); } else setTab(t.id); }}
              aria-label={`分頁 ${t.label}`} aria-current={tab === t.id ? "page" : undefined}
              className={`flex flex-1 flex-col items-center gap-0.5 py-2 font-black transition ${tab === t.id ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}>
              <span className={`flex flex-col items-center gap-0.5 rounded-2xl px-2 py-1 transition sm:px-3.5 ${tab === t.id ? "bg-[#F3E3D2] shadow-inner ring-1 ring-[#D8B89E]" : ""}`}>
                <span className="text-2xl leading-none">{t.icon}</span>
                <span className="whitespace-nowrap text-[13px] leading-tight sm:text-sm">{t.label}</span>
              </span>
            </button>
          ))}
        </div>
      </nav>
      )}
    </div>
  );
}

function GuideTab() {
  const code = "overflow-x-auto rounded-2xl bg-[#2E3833] p-4 text-sm leading-relaxed text-[#E8F0E4]";
  return (
    <div className="mt-6 space-y-4">
      <h2 className="text-2xl font-black">🧩 擴充指南</h2>
      <p>本遊戲採<b>資料驅動（registry）架構</b>：核心引擎（迴圈、碰撞、生成、升級、渲染、存檔）與內容定義分離。新增角色／關卡／武器／敵人，<b>只需加一筆宣告式設定</b>，必要時再加一個行為函式，不必改引擎。完整說明也在專案根目錄 <code>EXTENDING.md</code>。</p>

      <section className="rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <h3 className="text-xl font-black">🎭 新增角色</h3>
        <p className="mb-2 text-[var(--dim)]">在 <code>client/src/game/data.ts</code> 的 <code>HEROES</code> 陣列加一筆：</p>
        <pre className={code}>{`{ id: "caocao", name: "曹操", title: "魏武帝", faction: "魏",
  icon: "🦅", desc: "…", weapon: "thunder",
  unlockCost: 2500, unlockHint: "2500 金幣解鎖",
  hp: 105, speed: 200, damage: 1.1, armor: 1,
  magnet: 75, crit: 0.1,
  colors: { robe: "#5B7FA6", trim: "#EAF2F8",
            skin: "#FFD9B8", hair: "#2E2A26", accent: "#33465E" },
  style: "fan",
  visual: { motif: "crane", cape: "#DDE8DC",
            glow: "#BFE3D8", bulk: 0.96 } }
  // 美術資料驅動：style 頭飾/武器、motif 徽記、
  // cape/glow/bulk 披風/光暈/體型；動畫自動套用`}</pre>
      </section>

      <section className="rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <h3 className="text-xl font-black">🗡️ 新增武器</h3>
        <p className="mb-2 text-[var(--dim)]">① <code>data.ts</code> 的 <code>WEAPONS</code> 加定義（名稱、進化、配對被動）；② <code>engine.ts</code> 的 <code>WEAPON_BEHAVIORS</code> 註冊行為函式：</p>
        <pre className={code}>{`// WEAPONS 加一筆
{ id: "fire_ox", name: "火牛陣", icon: "🐂",
  desc: "火牛衝向敵群爆炸", evolveName: "千牛奔騰",
  evolveDesc: "火牛成群", pairPassive: "war_horse", rarity: 6 }

// WEAPON_BEHAVIORS 註冊行為
fire_ox(e, w) {
  if (w.timer > 0) return;
  w.timer = 2.4 * e.cdMul;          // 冷卻
  const t = e.nearestEnemy(e.px, e.py, 600);
  const a = t ? Math.atan2(t.y - e.py, t.x - e.px) : 0;
  e.fire({ x: e.px, y: e.py, angle: a, speed: 420,
    dmg: 30 + w.level * 14, kind: "bomb", color: "#F28C4B",
    radius: 22, knock: 380, life: 1.1 });
}`}</pre>
        <p className="mt-2 text-[var(--dim)]">引擎 API：<code>fire / slashArc / explodeAt / nearestEnemy / enemiesNear / damageEnemy / spawnParticle / addText / rings / zones / bolts</code>。升級選項、圖鑑、進化判定會自動納入新武器。</p>
      </section>

      <section className="rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <h3 className="text-xl font-black">👹 新增敵人／Boss</h3>
        <p className="mb-2 text-[var(--dim)]">在 <code>client/src/game/content.ts</code> 的 <code>ENEMIES</code>／<code>BOSSES</code> 加一筆，選一種既有 AI 行為即可：</p>
        <pre className={code}>{`{ id: "tiger", name: "猛虎", icon: "🐅", behavior: "dasher",
  hp: 60, speed: 105, damage: 16, radius: 18, exp: 4,
  color: "#E8A23E", trim: "#8A5A14", unlockMin: 3, weight: 2, // unlockMin 可填小數（分鐘）
  visual: { motif: "horse", accent: "#C65D4E" } }
  // motif 配件組：turban/spear/bow/hood/shield/
  // horse/rock/talisman/club，未填依 behavior 選用
// behavior: chase 追擊 / shooter 射擊 / dasher 衝刺 /
// tank 坦克 / lobber 投石 / zigzag 蛇行 /
// summoner 召喚 / brute 重擊`}</pre>
      </section>

      <section className="rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <h3 className="text-xl font-black">🗺️ 新增關卡</h3>
        <p className="mb-2 text-[var(--dim)]"><code>data.ts</code> 的 <code>MAPS</code> 加一筆（地面配色、中／最終 Boss、難度倍率）；專屬怪潮與敵人組成在 <code>content.ts</code> 的 <code>MAP_TIMELINES</code>／<code>MAP_ENEMY_WEIGHTS</code> 宣告：</p>
        <pre className={code}>{`{ id: "guandu", name: "官渡之戰", icon: "🌾",
  desc: "烏巢糧倉…", boss: "yuanshao",
  bossName: "大將軍・袁紹",
  ground: "#EAF0DE", ground2: "#DFE9CF", decor: "#8FA98C",
  theme: "field", accent: "#D9A441", path: "#E7DCC0",
  midBoss: "yanliang", midBossName: "顏良",
  midBossQuote: "「河北顏良在此！」",
  spawnMul: 1.2, hpMul: 1.5,
  difficulty: "★★★☆☆ 挑戰", flagChar: "袁" }
  // theme 裝飾組：field 原野 / fortress 要塞 /
  // river 江岸 / road 官道 / autumn 秋原
// content.ts MAP_TIMELINES[mapId] 專屬怪潮（每 30 秒一段、16 段 = 8 分鐘）：
// { spawnPerSec: 3.2, hpMul: 4.5, event: "elite" }
// MAP_ENEMY_WEIGHTS[mapId] 敵人組成權重倍率
// event: ring 包圍 / swarm 怪潮 / elite 精英 /
//        midboss 中 Boss / boss 最終 Boss`}</pre>
      </section>

      <section className="rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <h3 className="text-xl font-black">🏗️ 模組地圖</h3>
        <ul className="list-inside space-y-1">
          <li><code>game/data.ts</code> — 武將／武器／被動／關卡／強化／成就註冊表</li>
          <li><code>game/content.ts</code> — 敵人／Boss／怪潮時間表註冊表</li>
          <li><code>game/engine.ts</code> — 核心引擎＋武器行為註冊表 <code>WEAPON_BEHAVIORS</code></li>
          <li><code>game/sprites.ts</code> — 水墨工筆角色 Canvas 繪製（visual 註冊 + 敵人精靈快取）</li>
          <li><code>game/audio.ts</code> — CC0 音樂音效（主選單／戰鬥／Boss BGM + 取樣音效，合成音備援）</li>
          <li><code>client/src/assets/audio/</code> — 打包於本地的 MP3 素材；<code>CREDITS.md</code> — 曲名、作者、來源與 CC0 授權記錄</li>
          <li><code>game/net.ts</code> — 真人連線客戶端（大廳訂閱、房間 WebSocket、自動重連）</li>
          <li><code>worker/src/index.ts</code> — Cloudflare Worker：Lobby／Room Durable Objects 房間伺服器</li>
          <li><code>App.tsx</code> — 選單／HUD／結算 UI</li>
          <li><code>api.ts</code> — 存檔：有後端走 <code>./actions</code>，靜態部署自動改 localStorage</li>
        </ul>
      </section>

      <section className="rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <h3 className="text-xl font-black">🎵 音樂與音效來源（CC0）</h3>
        <ul className="list-inside space-y-1">
          <li>🎼 主選單《Oriental Somber》、戰鬥《Asianoriental1》— Tozan（箏／三味線／尺八）</li>
          <li>🔥 戰鬥《Swordfight》— Kistol；Boss《Battle Theme A》— cynicmusic</li>
          <li>🗡️ 揮砍 artisticdude／StarNinjas、命中 AntumDeluge、銅鑼寶箱等 rubberduck</li>
          <li>全部為 CC0 公有領域素材，逐一查證授權後下載打包於本地（不熱連結）；完整記錄見專案根目錄 <code>CREDITS.md</code>。</li>
        </ul>
      </section>

      <section className="rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <h3 className="text-xl font-black">🤝 組隊闖關（AI 隊友／真人連線）</h3>
        <ul className="list-inside space-y-1">
          <li>🤖 <b>AI 隊友</b>：選主控＋2 名隊友（推薦組合：桃園三結義、五虎將先鋒、赤壁聯軍、臥龍出山）。隊友跟隨陣型、自動攻擊、撿寶石、避 Boss 大招，倒下靠近救援；主控倒下隊友可救援一次。</li>
          <li>✨ <b>羈絆</b>：桃園結義／五虎上將／江東雙璧／如魚得水等組合有全隊增益與合擊技（充能滿格按 🌟 按鈕或空白鍵）。全隊共享經驗等級，升級你選卡、AI 隊友自動配裝。</li>
          <li>🌐 <b>真人連線（Cloudflare 版）</b>：按「組隊 → 真人連線」進大廳，直接看見房間清單（房號、房主、關卡、人數、狀態），點房間加入或一鍵建立房間；2–3 人，房主選關卡開始，進行中可中途加入。</li>
          <li>👑 房主權威同步：房主模擬敵人／Boss／掉落並以約 10Hz 廣播快照，其他玩家送移動輸入、各自選自己的升級武器（不暫停全隊，12 秒倒數自動選）。斷線由 AI 接管、可重連回房；房主斷線 20 秒後自動遷移房主。</li>
          <li>⚖️ 組隊平衡：敵人血量／數量依 3 人隊伍上調，經驗與金幣係數下修平衡三人擊殺量，8 分鐘關卡與 Boss 機制不變。</li>
        </ul>
      </section>

      <section className="rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <h3 className="text-xl font-black">☁️ Cloudflare 部署</h3>
        <p className="mb-2 text-[var(--dim)]">同一份程式碼可部署到 Cloudflare Workers：靜態資產（遊戲本體，存檔走瀏覽器 localStorage）＋ Durable Objects 房間伺服器（真人連線）。完整步驟見專案根目錄 <code>README.md</code>，重點如下：</p>
        <pre className={code}>{`# Cloudflare 連接 GitHub repo 後設定：
#   Build command:      bun run build:cf
#   Deployment command: npx wrangler deploy
#   Root directory:     /
# 或本機直接部署：
bun install
bun run deploy:cf       # build:cf + wrangler deploy
# 本機測試連線（雙視窗開同一網址進大廳）：
bun run dev:cf          # build:cf + wrangler dev`}</pre>
        <p className="mt-2 text-[var(--dim)]">免費額度注意：Durable Objects 與 Workers 免費方案有每日請求／運算額度，房間快照約 10Hz 轉發、朋友小規模遊玩通常足夠，但額度政策可能調整，本專案不保證額度數字；若達上限，連線功能會暫時不可用，單人與 AI 組隊不受影響。</p>
      </section>
    </div>
  );
}

// ============================================================
// 遊戲畫面：Canvas + HUD + 虛擬搖桿 + 升級三選一 + 結算
// ============================================================
function GameScreen({ hero, map, profile, companions, net, onExit, onRunEnd, onToggleMute, onToggleShake }: {
  hero: HeroDef;
  map: (typeof MAPS)[number];
  profile: Profile;
  companions: HeroDef[];
  net: { client: RoomClient; code: string; hostId: string; players: RoomPlayer[]; selfId: string } | null;
  onExit: () => void;
  onRunEnd: (r: RunResult) => { newAchievements: string[]; bonus: number };
  onToggleMute: () => void;
  onToggleShake: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const [hud, setHud] = useState<HudState | null>(null);
  const [choices, setChoices] = useState<Choice[] | null>(null);
  const [rerolls, setRerolls] = useState(3);
  const [paused, setPaused] = useState(false);
  const [banner, setBanner] = useState<{ text: string; sub?: string; key: number } | null>(null);
  const [result, setResult] = useState<(RunResult & { newAchievements: string[]; bonus: number }) | null>(null);
  const [joyActive, setJoyActive] = useState(false);
  const joyBaseRef = useRef<HTMLDivElement>(null);
  const joyKnobRef = useRef<HTMLDivElement>(null);
  const joyState = useRef<{ baseX: number; baseY: number } | null>(null);
  const resultSaved = useRef(false);
  const bannerTimer = useRef<number>(0);
  const [netRole, setNetRole] = useState<"host" | "guest">(net && net.hostId === net.selfId ? "host" : "guest");
  const netRoleRef = useRef(netRole);
  netRoleRef.current = netRole;
  const [connStatus, setConnStatus] = useState("");
  const choicesQueueRef = useRef<Choice[][]>([]);
  const [choiceCountdown, setChoiceCountdown] = useState(0);
  const [leaveArm, setLeaveArm] = useState(false);
  const [showLoadout, setShowLoadout] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const isHost = !!net && net.hostId === net.selfId;
    const engine = new Engine(canvas, hero.id, map, profile, {
      onHud: setHud,
      onLevelUp: (c) => {
        setChoices((prev) => {
          if (prev) { choicesQueueRef.current.push(c); return prev; }
          return c;
        });
        setRerolls(engine.getRerolls());
      },
      onBanner: (text, sub) => {
        window.clearTimeout(bannerTimer.current);
        setBanner({ text, sub, key: Date.now() });
        bannerTimer.current = window.setTimeout(() => setBanner(null), 2650);
        if (net && netRoleRef.current === "host") net.client.sendBanner(text, sub);
      },
      onError: () => { if (!net) setPaused(true); },
      onAutoPause: () => { if (!net) setPaused(true); },
      onGameOver: (r) => {
        if (net && netRoleRef.current === "host") net.client.sendGameOver(r);
        if (resultSaved.current) return;
        resultSaved.current = true;
        const { newAchievements, bonus } = onRunEnd(r);
        setResult({ ...r, newAchievements, bonus });
      },
    }, net
      ? isHost
        ? { selfPlayerId: net.selfId, remote: net.players.filter((pl) => pl.playerId !== net.selfId).map((pl) => ({ playerId: pl.playerId, nickname: pl.nickname, heroId: pl.heroId })) }
        : { guestSelfId: net.selfId, guestPlayers: net.players.map((pl) => ({ playerId: pl.playerId, nickname: pl.nickname, heroId: pl.heroId })) }
      : { teamIds: companions.map((c) => c.id) });
    engineRef.current = engine;
    if (net) {
      engine.netHooks = {
        onSharedLevelUp: (level) => { if (netRoleRef.current === "host") net.client.sendLevelUp(level); },
        onGuestChoice: (choice) => net.client.sendChoice(choice),
        onGuestCombo: () => net.client.sendCombo(),
      };
      net.client.setHandlers({
        onStatus: (st) => setConnStatus(st === "open" ? "🟢" : st === "reconnecting" ? "🟡 重連中" : st === "connecting" ? "🟡" : ""),
        onMessage: (msg) => {
          if (msg.type === "snapshot" && netRoleRef.current === "guest") {
            engine.applySnapshot(msg.snap as Parameters<Engine["applySnapshot"]>[0]);
          } else if (msg.type === "input" && netRoleRef.current === "host") {
            engine.setRemoteInput(String(msg.from), Number(msg.x) || 0, Number(msg.y) || 0);
          } else if (msg.type === "choice" && netRoleRef.current === "host") {
            engine.applyRemoteChoice(String(msg.from), msg.choice as Choice);
          } else if (msg.type === "combo" && netRoleRef.current === "host") {
            engine.triggerCombo();
          } else if (msg.type === "event") {
            if (msg.kind === "banner" && netRoleRef.current === "guest") {
              window.clearTimeout(bannerTimer.current);
              setBanner({ text: String(msg.text ?? ""), sub: msg.sub ? String(msg.sub) : undefined, key: Date.now() });
              bannerTimer.current = window.setTimeout(() => setBanner(null), 2650);
            } else if (msg.kind === "gameover" && netRoleRef.current === "guest" && msg.result) {
              engine.guestGameOver(msg.result as RunResult);
            }
          } else if (msg.type === "playerJoined" || msg.type === "playerReconnected") {
            const player = msg.player as RoomPlayer;
            if (player && player.playerId !== net.selfId) {
              if (netRoleRef.current === "host") engine.addRemotePlayer({ playerId: player.playerId, nickname: player.nickname, heroId: player.heroId });
              else engine.addGuestPlayer({ playerId: player.playerId, nickname: player.nickname, heroId: player.heroId });
            }
          } else if (msg.type === "playerDisconnected") {
            engine.setRemoteConnected(String(msg.playerId), false);
          } else if (msg.type === "hostDisconnected") {
            window.clearTimeout(bannerTimer.current);
            setBanner({ text: "🟡 房主斷線", sub: "AI 接管中，20 秒未重連將遷移房主", key: Date.now() });
            bannerTimer.current = window.setTimeout(() => setBanner(null), 3000);
          } else if (msg.type === "hostChanged") {
            if (msg.hostId === net.selfId && netRoleRef.current === "guest") {
              engine.promoteToHost();
              setNetRole("host");
            }
          } else if (msg.type === "error") {
            window.clearTimeout(bannerTimer.current);
            setBanner({ text: `⚠️ ${String(msg.message ?? "連線錯誤")}`, key: Date.now() });
            bannerTimer.current = window.setTimeout(() => setBanner(null), 3000);
          }
        },
      });
    }
    engine.start();
    // 連線傳輸：房主 10Hz 快照 / 客人 14Hz 移動輸入
    let transportTimer: number | null = null;
    if (net) {
      transportTimer = window.setInterval(() => {
        if (netRoleRef.current === "host") net.client.sendSnapshot(engine.makeSnapshot());
        else {
          const dir = engine.getInputDir();
          net.client.sendInput(dir.x, dir.y);
        }
      }, 85);
    }
    return () => {
      if (transportTimer !== null) window.clearInterval(transportTimer);
      engine.destroy();
      engineRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { engineRef.current?.setShakeEnabled(profile.shake !== false); }, [profile.shake]);

  const togglePause = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || choices || result || net) return;
    setPaused((p) => { engine.setPaused(!p); return !p; });
  }, [choices, result]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || e.key.toLowerCase() === "p") togglePause();
      if (choices && ["1", "2", "3"].includes(e.key)) {
        const c = choices[Number(e.key) - 1];
        if (c) pickChoice(c);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [togglePause, choices]);

  const pickChoice = useCallback((c: Choice) => {
    audio.init(); audio.click();
    engineRef.current?.applyChoice(c);
    const next = choicesQueueRef.current.shift() ?? null;
    setChoices(next);
  }, []);
  // 連線升級選卡倒數：12 秒未選自動選第一張，不卡住全隊
  useEffect(() => {
    if (!net || !choices) { setChoiceCountdown(0); return; }
    setChoiceCountdown(12);
    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const left = 12 - (Date.now() - startedAt) / 1000;
      setChoiceCountdown(Math.max(0, left));
      if (left <= 0) {
        window.clearInterval(timer);
        setChoices((prev) => {
          if (prev && prev[0]) {
            engineRef.current?.applyChoice(prev[0]);
            return choicesQueueRef.current.shift() ?? null;
          }
          return prev;
        });
      }
    }, 200);
    return () => window.clearInterval(timer);
  }, [net, choices]);
  const doReroll = () => {
    const engine = engineRef.current;
    if (!engine) return;
    const next = engine.reroll();
    if (next) { setChoices(next); setRerolls(engine.getRerolls()); audio.click(); }
  };

  // 虛擬搖桿（觸控 + 滑鼠拖曳）
  const joyPointer = useRef<number | null>(null);
  // 搖桿位置直接寫 DOM transform，不走 React state：拖曳時 pointermove 每秒上百次，
  // setState 會讓整個 HUD 跟著重渲染，是手機卡頓/發熱主因之一。
  const placeJoy = (baseX: number, baseY: number, dx: number, dy: number) => {
    if (joyBaseRef.current) joyBaseRef.current.style.transform = `translate(${baseX - 48}px, ${baseY - 48}px)`;
    if (joyKnobRef.current) joyKnobRef.current.style.transform = `translate(${baseX + dx - 24}px, ${baseY + dy - 24}px)`;
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (choices || paused || result) return;
    joyPointer.current = e.pointerId;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    joyState.current = { baseX: e.clientX, baseY: e.clientY };
    setJoyActive(true);
    requestAnimationFrame(() => placeJoy(e.clientX, e.clientY, 0, 0));
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const joy = joyState.current;
    if (joyPointer.current !== e.pointerId || !joy) return;
    let dx = e.clientX - joy.baseX, dy = e.clientY - joy.baseY;
    const len = Math.hypot(dx, dy);
    const max = 52;
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    placeJoy(joy.baseX, joy.baseY, dx, dy);
    engineRef.current?.setJoystick(dx / max, dy / max);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (joyPointer.current !== e.pointerId) return;
    joyPointer.current = null;
    joyState.current = null;
    setJoyActive(false);
    engineRef.current?.setJoystick(0, 0);
  };

  const hpPct = hud ? Math.max(0, (hud.hp / hud.maxHp) * 100) : 100;
  const expPct = hud ? Math.min(100, (hud.exp / hud.expNext) * 100) : 0;
  const rarityColor: Record<Choice["rarity"], string> = {
    "普通": "#7E9470", "稀有": "#4E7A9A", "史詩": "#7A5A9E", "傳說": "#B03A2E",
  };

  return (
    <div className="fixed inset-0 overflow-hidden bg-[#EAF0DE] text-[var(--text)]" style={{ touchAction: "none" }}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label="遊戲戰場" role="img" />
      {/* 搖桿感應層 */}
      <div className="absolute inset-0" onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerUp} onPointerCancel={onPointerUp} aria-hidden="true" />
      {joyActive && (
        <>
          <div ref={joyBaseRef} className="pointer-events-none absolute left-0 top-0 z-10 h-24 w-24 rounded-full border-[3px] border-[#2B2620]/30 bg-[#FBF5E4]/10 shadow-[inset_0_0_20px_rgba(43,38,32,0.16)] will-change-transform" />
          <div ref={joyKnobRef} className="pointer-events-none absolute left-0 top-0 z-10 flex h-12 w-12 items-center justify-center rounded-full bg-gradient-to-b from-[#FBF5E4]/90 to-[#E9DFC6]/70 text-lg shadow-lg ring-2 ring-[#2B2620]/35 will-change-transform">🕹️</div>
        </>
      )}

      {/* HUD：貼邊精簡半透明，戰場可視範圍最大化。
          第一排 等級／血條／計時／暫停，第二排 擊殺金幣／武器小圖示／裝備收合，
          隊友與 Boss 各一條細列；全部不擋中央走位視野。 */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-2.5 pt-safe">
        <div className="mx-auto max-w-3xl">
          {/* 經驗細條（最頂端） */}
          <div className="mt-1.5 h-[7px] overflow-hidden rounded-full bg-[#1E1A16]/55 ring-1 ring-[#FBF5E4]/45" role="progressbar" aria-label="經驗值" aria-valuenow={Math.round(expPct)} aria-valuemin={0} aria-valuemax={100}>
            <div className="h-full rounded-full bg-gradient-to-r from-[#3E8C72] via-[#5EBC96] to-[#B8E8CC] transition-all duration-300" style={{ width: `${expPct}%` }} />
          </div>
          {/* 第一排：等級 + 血條 + 計時 + 暫停／離開 */}
          <div className="mt-1.5 flex items-center gap-1.5">
            <span className="shrink-0 rounded-full bg-[#241F19]/78 px-2.5 py-1 text-[15px] font-black text-[#F2D98C] shadow ring-1 ring-[#C9A227]/70 backdrop-blur-[2px]">
              ⭐{hud?.level ?? 1}
            </span>
            <div className="relative h-6 min-w-0 flex-1 overflow-hidden rounded-full bg-[#1E1A16]/55 shadow-inner ring-1 ring-[#FBF5E4]/55" role="progressbar" aria-label="生命值" aria-valuenow={hud?.hp ?? 0} aria-valuemin={0} aria-valuemax={hud?.maxHp ?? 0}>
              <div className={`h-full rounded-full transition-all duration-300 ${hpPct < 30 ? "hp-low bg-gradient-to-r from-[#8C2E22] via-[#C64536] to-[#E8705C]" : "bg-gradient-to-r from-[#3E7A52] via-[#5EAC72] to-[#A8D8B0]"}`} style={{ width: `${hpPct}%` }} />
              <span className="absolute inset-0 flex items-center justify-center text-[13px] font-black leading-none text-white" style={{ textShadow: "0 1px 3px rgba(0,0,0,0.8)" }}>
                ❤️ {hud?.hp ?? "—"}/{hud?.maxHp ?? "—"}
              </span>
            </div>
            <span className="shrink-0 rounded-full bg-[#241F19]/78 px-2.5 py-1 text-[15px] font-black text-[#FBF3E0] shadow ring-1 ring-[#FBF5E4]/35 backdrop-blur-[2px]">
              ⏱️{fmtTime(hud?.time ?? 0)}<span className="text-xs text-[#FBF3E0]/65">/8:00</span>
            </span>
            {net ? (
              <button type="button" aria-label={leaveArm ? "確認離開連線戰鬥" : "離開連線戰鬥"}
                onClick={() => { if (leaveArm) onExit(); else { setLeaveArm(true); window.setTimeout(() => setLeaveArm(false), 2600); } }}
                className={`pointer-events-auto flex h-11 shrink-0 items-center justify-center rounded-full text-lg font-black shadow ring-1 backdrop-blur-[2px] ${leaveArm ? "bg-[#B03A2E] px-3 text-white ring-[#E85D4E]" : "w-11 bg-[#241F19]/78 text-[#FBF3E0] ring-[#FBF5E4]/35"}`}>
                {leaveArm ? "確定離開？" : "🚪"}
              </button>
            ) : (
              <button type="button" onClick={togglePause} aria-label="暫停遊戲"
                className="pointer-events-auto flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#241F19]/78 text-lg shadow ring-1 ring-[#FBF5E4]/35 backdrop-blur-[2px]">⏸️</button>
            )}
          </div>
          {/* 第二排：擊殺／金幣 + 武器小圖示 + 裝備收合 + 靜音 */}
          <div className="mt-1 flex items-center gap-1.5">
            <span className="shrink-0 rounded-full bg-[#241F19]/68 px-2 py-0.5 text-sm font-black text-[#FBF3E0] shadow ring-1 ring-[#FBF5E4]/30 backdrop-blur-[2px]">⚔️{hud?.kills ?? 0}</span>
            <span className="shrink-0 rounded-full bg-[#241F19]/68 px-2 py-0.5 text-sm font-black text-[#F2D98C] shadow ring-1 ring-[#C9A227]/55 backdrop-blur-[2px]">🪙{hud?.coins ?? 0}</span>
            <span className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden" aria-label="目前武器">
              {hud?.weapons.map((w, i) => (
                <span key={i} title={`${w.name} Lv.${w.level}`}
                  className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[13px] shadow ring-1 backdrop-blur-[2px] ${w.evolved ? "bg-gradient-to-b from-[#F8E08C] to-[#E8B84B] ring-[#FFF3D6]" : "bg-[#241F19]/68 ring-[#FBF5E4]/30"}`}>
                  {w.icon}
                </span>
              ))}
            </span>
            <button type="button" onClick={() => setShowLoadout((v) => !v)}
              aria-label={showLoadout ? "收合裝備清單" : "展開裝備清單"} aria-expanded={showLoadout}
              className="pointer-events-auto flex h-9 shrink-0 items-center gap-1 rounded-full bg-[#241F19]/68 px-2.5 text-sm font-black text-[#FBF3E0] shadow ring-1 ring-[#FBF5E4]/30 backdrop-blur-[2px]">
              🎒{(hud?.weapons.length ?? 0) + (hud?.passives.length ?? 0)} {showLoadout ? "▴" : "▾"}
            </button>
            <button type="button" onClick={onToggleMute} aria-label={profile.muted ? "開啟音效" : "靜音"}
              className="pointer-events-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#241F19]/68 text-base shadow ring-1 ring-[#FBF5E4]/30 backdrop-blur-[2px]">{profile.muted ? "🔇" : "🔊"}</button>
          </div>
          {/* 裝備展開面板（點 🎒 開關，平時收合不擋視野） */}
          {showLoadout && (
            <div className="anim-pop pointer-events-auto mt-1.5 max-w-sm rounded-2xl bg-[#241F19]/88 p-3 text-[#FBF3E0] shadow-xl ring-1 ring-[#C9A227]/60 backdrop-blur">
              <div className="flex items-center justify-between">
                <span className="font-black">🎒 目前裝備</span>
                <button type="button" onClick={() => setShowLoadout(false)} aria-label="關閉裝備清單"
                  className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 font-black ring-1 ring-white/20">✕</button>
              </div>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {hud?.weapons.map((w, i) => (
                  <span key={i} className={`rounded-full px-2.5 py-1 text-sm font-bold ring-1 ${w.evolved ? "bg-gradient-to-b from-[#F8E08C] to-[#E8B84B] text-[#5C430A] ring-[#FFF3D6]" : "bg-white/10 ring-white/20"}`}>
                    {w.icon} {w.name} {w.evolved ? "🌟" : `Lv.${w.level}`}
                  </span>
                ))}
                {hud?.passives.map((p, i) => (
                  <span key={`p${i}`} className="rounded-full bg-white/[0.07] px-2.5 py-1 text-sm font-bold ring-1 ring-white/15">
                    {p.icon} {p.name} Lv.{p.level}
                  </span>
                ))}
                {(hud?.weapons.length ?? 0) + (hud?.passives.length ?? 0) === 0 && (
                  <span className="text-sm text-[#FBF3E0]/70">還沒有裝備，升級時三選一取得</span>
                )}
              </div>
            </div>
          )}
          {/* 隊友細列 */}
          {hud?.team && (
            <div className="mt-1 flex flex-wrap items-center gap-1" aria-label="隊伍狀態">
              {hud.team.map((m) => (
                <span key={`${m.heroId}-${m.name}`} className={`flex items-center gap-1 rounded-full py-0.5 pl-1.5 pr-2 text-[13px] font-black shadow ring-1 backdrop-blur-[2px] ${m.down ? "bg-[#8C2E22]/92 text-[#FFE3DE] ring-[#E85D4E]" : "bg-[#241F19]/68 text-[#FBF3E0] ring-[#FBF5E4]/30"}`}>
                  <span>{m.down ? "🆘" : m.icon}{m.name}{m.isPlayer ? "・你" : ""}</span>
                  <span className="relative h-2 w-10 overflow-hidden rounded-full bg-black/50">
                    <span className={`absolute inset-y-0 left-0 rounded-full ${m.down ? "bg-[#F2C84B]" : m.hp / Math.max(1, m.maxHp) < 0.3 ? "bg-[#E85D4E]" : "bg-[#7FBF8A]"}`}
                      style={{ width: `${Math.min(100, (m.down ? m.revivePct : m.hp / Math.max(1, m.maxHp)) * 100)}%` }} />
                  </span>
                  <span className="text-[11px]">{m.down ? `${Math.round(m.revivePct * 100)}%` : m.hp}</span>
                </span>
              ))}
              {net && <span className="rounded-full bg-[#241F19]/68 px-2 py-0.5 text-[13px] font-black text-[#FBF3E0] shadow ring-1 ring-[#FBF5E4]/30 backdrop-blur-[2px]">🌐{net.code} {connStatus}</span>}
            </div>
          )}
          {/* Boss 細條 */}
          {hud?.boss && (
            <div className="anim-pop mt-1.5 flex items-center gap-2">
              <span className="shrink-0 rounded-full bg-[#4A2620]/88 px-2.5 py-0.5 text-sm font-black text-[#FBF3E0] shadow ring-1 ring-[#C9A227]/70 backdrop-blur-[2px]">
                👹 {hud.boss.name}
              </span>
              <div className="relative h-3.5 min-w-0 flex-1 overflow-hidden rounded-full bg-[#1E1A16]/60 shadow-inner ring-1 ring-[#B03A2E]/90" role="progressbar" aria-label={`${hud.boss.name} 生命值`} aria-valuenow={Math.max(0, Math.round(hud.boss.hp))} aria-valuemin={0} aria-valuemax={Math.round(hud.boss.maxHp)}>
                <div className="h-full bg-gradient-to-r from-[#7A2A20] via-[#C64536] to-[#E88C5A] transition-all duration-200"
                  style={{ width: `${Math.max(0, (hud.boss.hp / hud.boss.maxHp) * 100)}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>
      {hud?.playerDown && !result && (
        <div className="anim-pop pointer-events-none absolute inset-x-0 top-[21%] z-30 flex justify-center px-4">
          <span className="rounded-full bg-[#B03A2E]/95 px-5 py-2 text-lg font-black text-white shadow-2xl ring-2 ring-[#E85D4E]">🆘 你倒下了，等隊友救援！</span>
        </div>
      )}

      {/* 羈絆合擊按鈕 */}
      {hud?.combo && !result && (
        <button type="button"
          aria-label={`施放合擊技 ${hud.combo.name}，充能 ${Math.round(hud.combo.charge * 100)}%`}
          disabled={hud.combo.charge < 1}
          onClick={() => {
            audio.init();
            if (net && netRole === "guest") net.client.sendCombo();
            else engineRef.current?.triggerCombo();
          }}
          className={`absolute bottom-safe-offset-16 right-3 z-30 flex h-[4.5rem] w-[4.5rem] flex-col items-center justify-center rounded-full text-center shadow-2xl ring-[3px] transition ${hud.combo.charge >= 1 ? "anim-pop bg-gradient-to-b from-[#F8E08C] to-[#E8A23E] text-[#5C430A] ring-[#FFF3D6] hover:scale-105" : "bg-[#2B2620]/70 text-[#FBF3E0] ring-[#FBF5E4]/40"}`}
          style={hud.combo.charge < 1 ? { background: `conic-gradient(rgba(242,200,75,0.85) ${hud.combo.charge * 360}deg, rgba(43,38,32,0.72) 0deg)` } : undefined}>
          <span className="text-2xl leading-none">{hud.combo.icon}</span>
          <span className="mt-0.5 px-1 text-xs font-black leading-tight">
            {hud.combo.charge >= 1 ? "合擊！" : `合擊 ${Math.round(hud.combo.charge * 100)}%`}
          </span>
          {hud.combo.charge >= 1 && <span className="px-1 text-[10px] font-bold leading-tight opacity-85">{hud.combo.bondName}</span>}
        </button>
      )}

      {/* 橫幅 */}
      {banner && (
        <div key={banner.key} className="anim-banner pointer-events-none absolute inset-x-0 top-[15%] z-30 px-4 text-center">
          <div className="inline-block max-w-[92vw] rounded-2xl bg-gradient-to-b from-[#3A332A]/92 to-[#241F19]/92 px-6 py-2.5 shadow-2xl ring-2 ring-[#C9A227]" style={{ boxShadow: "0 18px 44px rgba(35,29,24,0.45), inset 0 0 0 4px rgba(201,162,39,0.20)" }}>
            <div className="font-black text-[1.7rem] leading-tight text-[#FBF3E0] sm:text-4xl" style={{ textShadow: "0 2px 8px rgba(0,0,0,0.55)" }}>{banner.text}</div>
            {banner.sub && <div className="font-bold text-[#E9DFC6]/90">{banner.sub}</div>}
          </div>
        </div>
      )}

      {/* 升級三選一 */}
      {choices && (
        <div className="absolute inset-0 z-40 flex items-end justify-center bg-[#1E1A16]/62 p-3 pb-safe sm:items-center sm:p-4">
          <div className="max-h-[94dvh] w-full max-w-2xl overflow-y-auto px-0.5 py-2">
            <h2 className="anim-pop font-black mb-1 text-center text-4xl text-[#FBF3E0] sm:text-5xl" style={{ textShadow: "0 3px 10px rgba(0,0,0,0.6)" }}>
              ⭐ 升級！Lv.{hud?.level}
            </h2>
            <p className="mb-3 text-center text-[15px] font-bold text-white/85">
              {net ? `共享等級升級！選你的武器（戰鬥持續中，${Math.ceil(choiceCountdown)} 秒後自動選第一張）` : hud?.team ? "全隊共享等級升級！你選卡，AI 隊友自動配裝（鍵盤 1／2／3 也可以）" : "選擇一項強化（鍵盤 1／2／3 也可以）"}
            </p>
            <div className="grid gap-2.5 sm:grid-cols-3 sm:gap-3">
              {choices.map((c, i) => (
                <button key={`${c.kind}-${c.id}-${i}`} type="button" onClick={() => pickChoice(c)}
                  aria-label={`選擇 ${c.title}，${c.tag}，${c.desc}`}
                  className="anim-pop panel-gloss relative flex items-center gap-3 overflow-hidden rounded-3xl bg-[var(--surface)] p-3 text-left ring-[3px] transition duration-200 hover:-translate-y-1 hover:scale-[1.02] active:scale-[0.99] sm:flex-col sm:p-4 sm:pt-5 sm:text-center sm:ring-4"
                  style={{ ["--tw-ring-color" as string]: rarityColor[c.rarity], animationDelay: `${i * 70}ms`, background: `linear-gradient(168deg, ${rarityColor[c.rarity]}2E, var(--surface) 48%, ${rarityColor[c.rarity]}1F)`, boxShadow: `0 18px 40px ${rarityColor[c.rarity]}55, 0 6px 16px rgba(0,0,0,0.28)` }}>
                  <span className="absolute inset-x-0 top-0 h-2" style={{ background: `linear-gradient(90deg, transparent, ${rarityColor[c.rarity]}, transparent)` }} aria-hidden="true" />
                  <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-4xl shadow-inner ring-2 sm:mx-auto sm:h-[76px] sm:w-[76px] sm:text-5xl" style={{ background: `radial-gradient(circle at 35% 28%, #FFFDF4, ${rarityColor[c.rarity]}44 72%)`, ["--tw-ring-color" as string]: `${rarityColor[c.rarity]}88` }}>{c.icon}</div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 sm:flex-col">
                      <span className="text-xl font-black leading-tight sm:mt-1 sm:text-2xl">{c.title}</span>
                      <span className="inline-block rounded-full px-2.5 py-0.5 text-[13px] font-black text-white" style={{ background: rarityColor[c.rarity] }}>
                        {c.rarity}・{c.tag}
                      </span>
                    </div>
                    <p className="mt-1 text-[15px] leading-snug sm:mt-2">{c.desc}</p>
                  </div>
                </button>
              ))}
            </div>
            <div className="mt-3 text-center">
              <button type="button" onClick={doReroll} disabled={rerolls <= 0}
                aria-label={`重新抽選，剩餘 ${rerolls} 次`}
                className="btn-gloss rounded-full bg-gradient-to-b from-white to-[#F0E8D2] px-5 py-2.5 text-lg font-black text-[#33413B] shadow-lg ring-1 ring-white/80 disabled:opacity-40">
                🎲 重新抽選（剩 {rerolls} 次）
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 暫停 */}
      {paused && !choices && !result && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#1E1A16]/62 p-3 pb-safe">
          <div className="anim-pop panel-gloss max-h-[94dvh] w-full max-w-sm overflow-y-auto rounded-3xl bg-[var(--surface)] p-5 text-center ring-2 ring-[#E8D9A8]">
            <div className="anim-floaty text-4xl">⏸️</div>
            <h2 className="font-black mt-1 text-[2rem] leading-tight">暫停中</h2>
            <p className="mt-1 text-[var(--dim)]">{hero.icon} {hero.name}・{map.icon} {map.name}・⏱️ {fmtTime(hud?.time ?? 0)}・⚔️ {hud?.kills ?? 0} 殺</p>
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              {hud?.weapons.map((w, i) => (
                <span key={i} className="rounded-full bg-[#F0E8D2] px-2.5 py-1 font-bold">{w.icon} {w.name} {w.evolved ? "🌟" : `Lv.${w.level}`}</span>
              ))}
              {hud?.passives.map((p, i) => (
                <span key={`p${i}`} className="rounded-full bg-[#E4EFE4] px-2.5 py-1 font-bold">{p.icon} {p.name} Lv.{p.level}</span>
              ))}
            </div>
            <button type="button" onClick={togglePause} className="btn-gloss mt-4 w-full rounded-2xl bg-gradient-to-b from-[#74A887] to-[#4E7A5E] px-4 py-3 text-2xl font-black text-white shadow-lg">
              ▶️ 繼續戰鬥
            </button>
            <div className="mt-2 grid grid-cols-2 gap-2">
              <button type="button" onClick={onToggleShake} aria-label={profile.shake === false ? "開啟螢幕震動" : "關閉螢幕震動"} aria-pressed={profile.shake !== false}
                className="btn-gloss rounded-2xl bg-gradient-to-b from-[#F4EAD2] to-[#E0D2AE] px-3 py-2.5 text-lg font-black text-[#6E5A2E] shadow">
                {profile.shake === false ? "📴 震動：關" : "📳 震動：開"}
              </button>
              <button type="button" onClick={onToggleMute} aria-label={profile.muted ? "開啟音效" : "靜音"}
                className="btn-gloss rounded-2xl bg-gradient-to-b from-[#F4EAD2] to-[#E0D2AE] px-3 py-2.5 text-lg font-black text-[#6E5A2E] shadow">
                {profile.muted ? "🔇 音效：關" : "🔊 音效：開"}
              </button>
            </div>
            <button type="button" onClick={onExit} className="btn-gloss mt-2 w-full rounded-2xl bg-gradient-to-b from-[#F4EAD2] to-[#E0D2AE] px-4 py-3 text-xl font-black text-[#6E5A2E] shadow">
              🏳️ 撤退（本局不結算）
            </button>
          </div>
        </div>
      )}

      {/* 結算 */}
      {result && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#1E1A16]/62 p-3 pb-safe">
          <div className="anim-pop panel-gloss max-h-[94dvh] w-full max-w-md overflow-y-auto rounded-3xl p-5 text-center ring-2 ring-[#E8D9A8]"
            style={{ background: result.victory ? "linear-gradient(165deg,#FFF6DC,var(--surface) 46%,#FBEBC0)" : "linear-gradient(165deg,#F2E8E4,var(--surface) 48%,#E8DFC8)" }}>
            <div className="anim-floaty text-5xl">{result.victory ? "🏆" : "💀"}</div>
            <h2 className="font-black mt-1 text-4xl">{result.victory ? "大獲全勝！" : "力戰而亡"}</h2>
            <p className="mt-1 text-[var(--dim)]">
              {result.team ? `🤝 組隊闖關於 ${map.icon} ${map.name}` : `${hero.icon} ${hero.name} 於 ${map.icon} ${map.name}`}
              {result.victory ? ` 擊敗 ${map.bossName}，名垂青史！` : " 的傳說暫告一段落…"}
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 text-left">
              {[
                { icon: "⏱️", label: "存活時間", value: fmtTime(result.time) },
                { icon: "⚔️", label: "擊殺敵人", value: result.kills.toLocaleString() },
                { icon: "⭐", label: "達到等級", value: `Lv.${result.level}` },
                { icon: "🪙", label: "獲得金幣", value: `+${result.coins}` },
              ].map((s) => (
                <div key={s.label} className="panel-gloss rounded-2xl bg-[#F6F1E7] px-3.5 py-2.5 ring-1 ring-[var(--border)]">
                  <div className="text-sm font-bold text-[var(--dim)]">{s.icon} {s.label}</div>
                  <div className="text-2xl font-black">{s.value}</div>
                </div>
              ))}
            </div>
            {result.team && result.members && (
              <div className="mt-3 rounded-2xl bg-[#F6F1E7] px-4 py-3 text-left ring-1 ring-[var(--border)]">
                <div className="text-center font-black">
                  🤝 全隊戰績{result.bondName ? `・羈絆「${result.bondName}」` : ""}・合擊 {result.comboCount ?? 0} 次・救援 {result.rescues ?? 0} 次
                </div>
                <div className="mt-2 space-y-1.5">
                  {result.members.map((m) => (
                    <div key={`${m.heroId}-${m.name}`} className="flex flex-wrap items-center gap-x-2.5 rounded-xl bg-white/70 px-3 py-1.5 text-sm font-bold">
                      <span>{m.icon} {m.name}{m.isPlayer ? "（你）" : ""}</span>
                      <span className="ml-auto">⚔️ {m.kills.toLocaleString()} 殺</span>
                      <span>💥 {m.damage.toLocaleString()}</span>
                      <span>🆘 救援 {m.rescues}</span>
                      <span>💤 倒下 {m.downCount}</span>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {result.newAchievements.length > 0 && (
              <div className="mt-3 rounded-2xl bg-[#FFF6DC] px-4 py-3 ring-1 ring-[#E8D9A8]">
                <div className="font-black">🎉 新成就解鎖！獎勵 🪙 +{result.bonus}</div>
                <div className="mt-1 flex flex-wrap justify-center gap-1.5">
                  {result.newAchievements.map((id) => {
                    const a = ACHIEVEMENTS.find((x) => x.id === id);
                    return <span key={id} className="rounded-full bg-white px-2.5 py-1 font-bold">{a?.icon} {a?.name}</span>;
                  })}
                </div>
              </div>
            )}
            <button type="button" onClick={onExit} className="btn-gloss mt-4 w-full rounded-2xl bg-gradient-to-b from-[#D8705C] to-[#A84A3C] px-4 py-3.5 text-2xl font-black text-[var(--on-accent)] shadow-lg">
              🏠 回到主選單
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
