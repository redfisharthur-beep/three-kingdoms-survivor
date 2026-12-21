import { useCallback, useEffect, useRef, useState } from "react";
import { api, type RunRecord } from "./api";
import {
HEROES, MAPS, WEAPONS, PASSIVES, META_UPGRADES, ACHIEVEMENTS, metaCost,
weaponById, defaultProfile, type HeroDef, type Profile,
} from "./game/data";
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
      // 立繪舞台：放射光 + 漸層底 + 飾環
      ctx.save();
      ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.clip();
      const bg = ctx.createRadialGradient(cx, cy - R * 0.42, 4, cx, cy, R * 1.18);
      bg.addColorStop(0, "#FBF5E4");
      bg.addColorStop(0.5, hero.colors.robe + "2E");
      bg.addColorStop(1, hero.colors.robe + "5C");
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, size, size);
      // 遠山淡影（兩層墨山 + 朱砂小日）
      ctx.fillStyle = "rgba(176,58,46,0.82)";
      ctx.beginPath(); ctx.arc(cx + R * 0.52, cy - R * 0.52, R * 0.13, 0, Math.PI * 2); ctx.fill();
      for (const [baseY, amp, col] of [[0.34, 0.34, "rgba(70,86,80,0.30)"], [0.52, 0.26, "rgba(52,66,60,0.42)"]] as const) {
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(cx - R, cy + R * baseY);
        const peaks = [0.2, 0.85, 0.42, 1, 0.5, 0.78, 0.3];
        peaks.forEach((pk, i) => {
          ctx.lineTo(cx - R + ((i + 0.5) / peaks.length) * R * 2, cy + R * baseY - R * amp * pk);
          ctx.lineTo(cx - R + ((i + 1) / peaks.length) * R * 2, cy + R * baseY - R * amp * 0.18);
        });
        ctx.lineTo(cx + R, cy + R); ctx.lineTo(cx - R, cy + R);
        ctx.closePath(); ctx.fill();
      }
      // 霧帶
      ctx.fillStyle = "rgba(251,245,228,0.55)";
      ctx.beginPath(); ctx.ellipse(cx + Math.sin(t / 2400) * R * 0.12, cy + R * 0.30, R * 0.95, R * 0.13, 0, 0, Math.PI * 2); ctx.fill();
      // 地面光暈
      const ground = ctx.createRadialGradient(cx, cy + R * 0.62, 2, cx, cy + R * 0.62, R * 0.72);
      ground.addColorStop(0, glow + "55");
      ground.addColorStop(1, glow + "00");
      ctx.fillStyle = ground;
      ctx.beginPath(); ctx.ellipse(cx, cy + R * 0.62, R * 0.72, R * 0.24, 0, 0, Math.PI * 2); ctx.fill();
      // 漂浮光塵
      for (let i = 0; i < 7; i++) {
        const px = cx + Math.sin(t / 1300 + i * 2.35) * R * (0.42 + (i % 3) * 0.17);
        const py = cy + Math.cos(t / 1600 + i * 1.71) * R * 0.58;
        ctx.fillStyle = i % 2 ? "rgba(255,243,200,0.85)" : glow + "AA";
        ctx.beginPath(); ctx.arc(px, py, 1.4 + (i % 3) * 0.55, 0, Math.PI * 2); ctx.fill();
      }
      ctx.restore();
      // 圓相墨環（筆壓漸變、未閉合）+ 勢力色細環
      ctx.lineCap = "round";
      for (let i = 0; i < 40; i++) {
        const a0 = -t / 9000 + (i / 40) * Math.PI * 2 * 0.88;
        const a1 = -t / 9000 + ((i + 1) / 40) * Math.PI * 2 * 0.88;
        const press = Math.sin((i / 40) * Math.PI);
        ctx.strokeStyle = `rgba(43,38,32,${0.28 + press * 0.55})`;
        ctx.lineWidth = 1 + press * 3.4;
        ctx.beginPath(); ctx.arc(cx, cy, R - 2.4, a0, a1); ctx.stroke();
      }
      ctx.strokeStyle = glow + "AA";
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(cx, cy, R - 7.6, 0, Math.PI * 2); ctx.stroke();
      // 姓氏朱砂印章
      const sealS = Math.max(17, R * 0.34);
      const sealX = cx + R * 0.60, sealY = cy + R * 0.56;
      ctx.save();
      ctx.translate(sealX, sealY); ctx.rotate(-0.045);
      ctx.fillStyle = "#B03A2E";
      ctx.beginPath(); ctx.roundRect(-sealS / 2, -sealS / 2, sealS, sealS, 3.5); ctx.fill();
      ctx.strokeStyle = "rgba(251,243,224,0.7)"; ctx.lineWidth = 1.3;
      ctx.beginPath(); ctx.roundRect(-sealS / 2 + 2.2, -sealS / 2 + 2.2, sealS - 4.4, sealS - 4.4, 2.4); ctx.stroke();
      ctx.fillStyle = "#FBF3E0";
      ctx.font = `${Math.round(sealS * 0.72)}px "Ma Shan Zheng", "Noto Serif TC", serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(hero.name.slice(0, 1), 0, 1.5);
      ctx.restore();
      // 武將本體（定期揮武姿勢）
      const cycle = (t % 3400) / 3400;
      const attack = cycle < 0.16 ? 1 - cycle / 0.16 : 0;
      ctx.save();
      if (locked) ctx.filter = "grayscale(0.92) opacity(0.52)";
      drawHero(ctx, hero, cx, cy + size * 0.10, 1, t / 250, false, size / 70,
        { time: t / 1000, attack: locked ? 0 : attack, portrait: true });
      ctx.restore();
      if (locked) {
        ctx.font = `${Math.round(size * 0.30)}px serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText("🔒", cx + R * 0.52, cy + R * 0.55);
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
    const fortress = (map.theme ?? "field") === "fortress";
    const draw = (t: number) => {
      raf = requestAnimationFrame(draw);
      if (document.hidden || t - lastDraw < 33) return;
      lastDraw = t;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      if (canvas.width !== W * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      // 天空
      const sky = ctx.createLinearGradient(0, 0, 0, H);
      if (fortress) { sky.addColorStop(0, "#EFE0C4"); sky.addColorStop(0.55, "#F3E7CE"); sky.addColorStop(1, "#E9D9B8"); }
      else { sky.addColorStop(0, "#F3EAD2"); sky.addColorStop(0.55, "#F7EFDA"); sky.addColorStop(1, "#EFE3C6"); }
      ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
      // 太陽 + 光暈
      const sunX = fortress ? W * 0.80 : W * 0.16, sunY = 27;
      const sunG = ctx.createRadialGradient(sunX, sunY, 2, sunX, sunY, 40);
      sunG.addColorStop(0, "rgba(176,58,46,0.30)");
      sunG.addColorStop(1, "rgba(176,58,46,0)");
      ctx.fillStyle = sunG; ctx.beginPath(); ctx.arc(sunX, sunY, 40, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#B03A2E"; ctx.beginPath(); ctx.arc(sunX, sunY, 12.5, 0, Math.PI * 2); ctx.fill();
      // 雲
      ctx.fillStyle = "rgba(251,245,228,0.85)";
      for (let i = 0; i < 3; i++) {
        const cx = ((i * 137 + t / (46 + i * 13)) % (W + 110)) - 55;
        const cy = 18 + i * 13;
        ctx.beginPath();
        ctx.ellipse(cx, cy, 27, 9.5, 0, 0, Math.PI * 2);
        ctx.ellipse(cx - 17, cy + 3.5, 18, 7.5, 0, 0, Math.PI * 2);
        ctx.ellipse(cx + 18, cy + 3, 19, 8, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      // 遠山
      ctx.fillStyle = fortress ? "rgba(104,88,70,0.42)" : "rgba(84,106,92,0.40)";
      ctx.beginPath();
      ctx.moveTo(0, 78);
      ctx.lineTo(52, 42); ctx.lineTo(104, 72); ctx.lineTo(158, 36);
      ctx.lineTo(216, 70); ctx.lineTo(272, 44); ctx.lineTo(W, 74);
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      ctx.fillStyle = fortress ? "rgba(80,66,52,0.48)" : "rgba(62,84,70,0.48)";
      ctx.beginPath();
      ctx.moveTo(0, 92); ctx.lineTo(78, 58); ctx.lineTo(150, 88); ctx.lineTo(232, 54); ctx.lineTo(W, 90);
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      // 地面
      const ground = ctx.createLinearGradient(0, 78, 0, H);
      ground.addColorStop(0, map.ground); ground.addColorStop(1, map.ground2);
      ctx.fillStyle = ground;
      ctx.beginPath();
      ctx.moveTo(0, 88);
      ctx.quadraticCurveTo(W * 0.32, 76, W * 0.58, 86);
      ctx.quadraticCurveTo(W * 0.82, 94, W, 86);
      ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
      // 道路
      ctx.fillStyle = (map.path ?? "#CBB98F") + "D9";
      ctx.beginPath();
      ctx.moveTo(W * 0.44, 84); ctx.lineTo(W * 0.56, 84); ctx.lineTo(W * 0.70, H); ctx.lineTo(W * 0.30, H);
      ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(150,128,92,0.45)"; ctx.lineWidth = 2; ctx.setLineDash([7, 7]);
      ctx.beginPath(); ctx.moveTo(W * 0.50, 86); ctx.lineTo(W * 0.50, H); ctx.stroke();
      ctx.setLineDash([]);
      const flag = (fx: number, fy: number, col: string, ch: string, scale = 1) => {
        ctx.strokeStyle = "#6E5640"; ctx.lineWidth = 3 * scale; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - 44 * scale); ctx.stroke();
        const wave = Math.sin(t / 260 + fx) * 2.4 * scale;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(fx + 1.5, fy - 43 * scale);
        ctx.quadraticCurveTo(fx + 15 * scale, fy - 42 * scale + wave, fx + 27 * scale, fy - 37 * scale + wave);
        ctx.quadraticCurveTo(fx + 15 * scale, fy - 34 * scale, fx + 1.5, fy - 33 * scale);
        ctx.closePath(); ctx.fill();
        ctx.fillStyle = "rgba(255,246,224,0.95)";
        ctx.font = `900 ${Math.round(11 * scale)}px "Zen Maru Gothic", sans-serif`;
        ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(ch, fx + 12.5 * scale, fy - 38 * scale + wave * 0.55);
      };
      if (!fortress) {
        // 營帳
        for (const [tx, ts] of [[66, 1], [262, 0.82]] as const) {
          const ty = 112;
          ctx.fillStyle = "#F2E6CC";
          ctx.beginPath(); ctx.moveTo(tx - 30 * ts, ty); ctx.lineTo(tx, ty - 34 * ts); ctx.lineTo(tx + 30 * ts, ty); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#D8C49E";
          ctx.beginPath(); ctx.moveTo(tx, ty - 34 * ts); ctx.lineTo(tx + 30 * ts, ty); ctx.lineTo(tx, ty); ctx.closePath(); ctx.fill();
          ctx.fillStyle = "#8A6544";
          ctx.beginPath(); ctx.moveTo(tx - 8 * ts, ty); ctx.lineTo(tx, ty - 15 * ts); ctx.lineTo(tx + 8 * ts, ty); ctx.closePath(); ctx.fill();
          flag(tx, ty - 30 * ts, map.accent ?? "#E8C84A", "黃", 0.72 * ts);
        }
        // 樹
        for (const [tx, ts] of [[128, 1], [306, 0.86], [24, 0.78]] as const) {
          const ty = 116;
          ctx.fillStyle = "#7A5A3E"; ctx.fillRect(tx - 3.4 * ts, ty - 24 * ts, 6.8 * ts, 24 * ts);
          const sway = Math.sin(t / 700 + tx) * 1.4;
          for (const [bx, by, br, col] of [[0, -42, 22, "#6E8A6A"], [-15, -32, 15, "#86A37E"], [15, -33, 16, "#75926E"]] as const) {
            ctx.fillStyle = col;
            ctx.beginPath(); ctx.arc(tx + bx * ts + sway, ty + by * ts, br * ts, 0, Math.PI * 2); ctx.fill();
          }
          ctx.fillStyle = "rgba(240,238,214,0.5)";
          ctx.beginPath(); ctx.ellipse(tx - 7 * ts + sway, ty - 50 * ts, 9 * ts, 5 * ts, -0.5, 0, Math.PI * 2); ctx.fill();
        }
        flag(196, 116, map.accent ?? "#E8C84A", "黃", 1.05);
      } else {
        // 城牆 + 塔樓
        const wallY = 112;
        const wallG = ctx.createLinearGradient(0, 58, 0, wallY);
        wallG.addColorStop(0, "#C4B294"); wallG.addColorStop(1, "#7E6E56");
        ctx.fillStyle = wallG;
        ctx.fillRect(18, 72, W - 36, wallY - 72);
        ctx.strokeStyle = "rgba(110,94,72,0.45)"; ctx.lineWidth = 1.6;
        for (let row = 0; row < 3; row++) {
          ctx.beginPath(); ctx.moveTo(18, 84 + row * 11); ctx.lineTo(W - 18, 84 + row * 11); ctx.stroke();
        }
        for (let i = 0; i < 11; i++) {
          ctx.fillStyle = "#D8C6A4";
          ctx.beginPath(); ctx.roundRect(22 + i * 27.5, 59, 16, 14, 2.5); ctx.fill();
          ctx.strokeStyle = "rgba(100,84,62,0.5)"; ctx.lineWidth = 1.2; ctx.stroke();
        }
        ctx.fillStyle = "#B8A88F"; ctx.fillRect(16, 71, W - 32, 4.5);
        // 城門
        const gateG = ctx.createLinearGradient(0, 82, 0, wallY);
        gateG.addColorStop(0, "#6E5640"); gateG.addColorStop(1, "#46362A");
        ctx.fillStyle = gateG;
        ctx.beginPath();
        ctx.moveTo(W / 2 - 21, wallY); ctx.lineTo(W / 2 - 21, 94);
        ctx.quadraticCurveTo(W / 2, 78, W / 2 + 21, 94);
        ctx.lineTo(W / 2 + 21, wallY); ctx.closePath(); ctx.fill();
        ctx.strokeStyle = "rgba(60,44,32,0.65)"; ctx.lineWidth = 2; ctx.stroke();
        ctx.strokeStyle = "rgba(217,164,65,0.8)"; ctx.lineWidth = 2.4;
        ctx.beginPath(); ctx.moveTo(W / 2, 84); ctx.lineTo(W / 2, wallY); ctx.stroke();
        // 塔樓
        for (const tx of [52, W - 52]) {
          ctx.fillStyle = wallG;
          ctx.beginPath();
          ctx.moveTo(tx - 23, wallY); ctx.lineTo(tx - 19, 48); ctx.lineTo(tx + 19, 48); ctx.lineTo(tx + 23, wallY);
          ctx.closePath(); ctx.fill();
          ctx.strokeStyle = "rgba(100,84,62,0.5)"; ctx.lineWidth = 1.4; ctx.stroke();
          for (let i = 0; i < 3; i++) {
            ctx.fillStyle = "#D8C6A4";
            ctx.beginPath(); ctx.roundRect(tx - 20 + i * 14.5, 36, 10.5, 12.5, 2); ctx.fill(); ctx.stroke();
          }
          ctx.fillStyle = "#FFE8B8";
          ctx.beginPath(); ctx.roundRect(tx - 4.5, 60, 9, 15, 4.5); ctx.fill();
          flag(tx, 48, "#B03A2E", "虎", 0.92);
        }
        flag(W / 2 - 58, 76, "#B03A2E", "董", 0.95);
        flag(W / 2 + 58, 76, "#B03A2E", "董", 0.95);
        // 火盆光點
        for (const fx of [104, W - 104]) {
          const flick = Math.sin(t / 110 + fx) * 1.6;
          const g = ctx.createRadialGradient(fx, 104, 1, fx, 104, 24);
          g.addColorStop(0, "rgba(248,190,100,0.75)"); g.addColorStop(1, "rgba(248,190,100,0)");
          ctx.fillStyle = g; ctx.beginPath(); ctx.arc(fx, 104, 24, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#F28C4B";
          ctx.beginPath(); ctx.ellipse(fx, 101 - flick * 0.4, 5.2, 8.5 + flick, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#F8D98C";
          ctx.beginPath(); ctx.ellipse(fx, 103, 2.8, 4.8, 0, 0, Math.PI * 2); ctx.fill();
          ctx.fillStyle = "#5C4F38";
          ctx.beginPath(); ctx.moveTo(fx - 9, 107); ctx.lineTo(fx + 9, 107); ctx.lineTo(fx + 5.5, 114); ctx.lineTo(fx - 5.5, 114); ctx.closePath(); ctx.fill();
        }
      }
      // 前景草葉 / 碎石
      for (let i = 0; i < 16; i++) {
        const gx = (i * 47 + 18) % W;
        const gy = 118 + ((i * 29) % 11);
        if (fortress) {
          ctx.fillStyle = "rgba(138,122,95,0.65)";
          ctx.beginPath(); ctx.ellipse(gx, gy, 4.6, 2.7, i * 0.4, 0, Math.PI * 2); ctx.fill();
        } else {
          ctx.strokeStyle = "rgba(110,148,96,0.8)"; ctx.lineWidth = 2; ctx.lineCap = "round";
          const sway = Math.sin(t / 420 + i * 1.7) * 1.8;
          ctx.beginPath(); ctx.moveTo(gx, gy);
          ctx.quadraticCurveTo(gx + sway, gy - 6, gx + sway * 1.6, gy - 10);
          ctx.stroke();
        }
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [map]);
  return <canvas ref={ref} style={{ width: "100%", height: 118 }} className="block rounded-2xl" aria-label={`${map.name} 場景預覽`} role="img" />;
}

type Tab = "battle" | "shop" | "achieve" | "records" | "guide";

export function App() {
  const [profile, setProfile] = useState<Profile>(defaultProfile());
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [saveLoading, setSaveLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("battle");
  const [heroId, setHeroId] = useState("zhaoyun");
  const [mapId, setMapId] = useState("yellow_turban");
  const [inGame, setInGame] = useState(false);
  const [notice, setNotice] = useState("");
  const profileRef = useRef(profile);
  profileRef.current = profile;

  // 存檔載入（空間版走後端 DB，Cloudflare 靜態版走 localStorage，見 api.ts）
  useEffect(() => {
    let cancelled = false;
    api
      .getSave({})
      .then((save) => {
        if (cancelled) return;
        setProfile(save.profile);
        setRuns(save.runs);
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
        })
        .catch(() => setNotice("⚠️ 存檔失敗，請檢查網路後再試一次"));
    },
    [],
  );

  const hero = HEROES.find((h) => h.id === heroId) ?? HEROES[0]!;
  const map = MAPS.find((m) => m.id === mapId) ?? MAPS[0]!;
  const heroUnlocked = profile.unlocked.includes(heroId);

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
      survive_5: r.time >= 300,
      survive_10: r.time >= 600,
      level_20: r.level >= 20,
      level_30: r.level >= 30,
      boss_slayer: r.victory,
      win_hulao: r.victory && r.mapId === "hulao",
      unlock_all: next.unlocked.length >= HEROES.length,
      runs_10: next.totalRuns >= 10,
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
        onExit={() => { setInGame(false); audio.startMenuBgm(); }}
        onRunEnd={handleRunEnd}
        onToggleMute={toggleMute}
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

  return (
    <div className="menu-bg min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <main className="mx-auto max-w-3xl px-4 pb-28 pt-3">
        {/* 頂欄：金幣與紀錄 */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="panel-gloss flex items-center gap-2 rounded-full bg-[var(--surface)] px-4 py-2 text-lg font-black ring-1 ring-[#E8D9A8]">
            🪙 {profile.coins.toLocaleString()}
          </div>
          <div className="panel-gloss flex items-center gap-2 rounded-full bg-[var(--surface)] px-4 py-2 font-bold ring-1 ring-[var(--border)]">
            🏆 勝場 {profile.wins}・最佳 {fmtTime(profile.bestTime)}
          </div>
          <button type="button" onClick={toggleMute} aria-label={profile.muted ? "開啟音效" : "靜音"}
            className="panel-gloss ml-auto rounded-full bg-[var(--surface)] px-4 py-2 text-lg ring-1 ring-[var(--border)]">
            {profile.muted ? "🔇" : "🔊"}
          </button>
        </div>

        <h1 className="anim-title font-brush mt-4 text-center text-[52px] leading-tight text-[var(--ink)]" style={{ textShadow: "0 2px 0 rgba(251,245,228,0.65), 0 5px 14px rgba(90,76,52,0.28)" }}>
          三國倖存者
          <span className="seal ml-3 align-middle text-[19px]" style={{ width: 46, height: 46 }} aria-hidden="true">水墨<br />戰記</span>
        </h1>
        <div className="ink-divider mx-auto mt-2 max-w-sm" aria-hidden="true" />
        <p className="font-serif-tc mt-2 text-center text-lg font-bold text-[var(--dim)]">選一位武將，在怪潮中活下去，擊敗最終 Boss！</p>

        {notice && (
          <div role="status" className="anim-pop mt-3 rounded-2xl bg-[#FFF3D6] px-4 py-3 text-center font-bold text-[#7A5A14] ring-1 ring-[#E8D9A8]">
            {notice}
            <button type="button" aria-label="關閉通知" onClick={() => setNotice("")} className="ml-2 px-1">✕</button>
          </div>
        )}
        {saveLoading && <p className="mt-6 text-center text-[var(--dim)]">📖 讀取存檔中…</p>}

        {tab === "battle" && (
          <>
            <h2 className="mb-2 mt-6 font-serif-tc text-2xl font-black">🎭 選擇武將</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {HEROES.map((h) => {
                const unlocked = profile.unlocked.includes(h.id);
                const selected = heroId === h.id;
                return (
                  <button key={h.id} type="button" onClick={() => { audio.init(); audio.click(); setHeroId(h.id); }}
                    aria-label={`選擇武將 ${h.name}${unlocked ? "" : `，尚未解鎖，${h.unlockCost} 金幣`}`}
                    className={`panel-gloss relative overflow-hidden rounded-3xl p-3 text-center ring-2 transition duration-200 ${selected ? "ring-[var(--accent)] scale-[1.025] -translate-y-0.5" : "ring-[var(--border)] hover:-translate-y-0.5"}`}
                    style={{ background: `linear-gradient(168deg, ${h.colors.robe}30, var(--surface) 52%, ${h.visual?.glow ?? h.colors.accent}26)`, boxShadow: selected ? `0 14px 30px ${h.colors.robe}55, 0 4px 12px rgba(90,76,52,0.16)` : undefined }}>
                    <span className="seal absolute left-2.5 top-2.5 text-base" style={{ width: 30, height: 30, background: `linear-gradient(150deg, ${h.colors.accent}, ${h.colors.accent}CC)` }}>{h.faction}</span>
                    {selected && <span className="seal absolute right-2.5 top-2.5 text-sm" style={{ width: 30, height: 30 }} aria-hidden="true">戰</span>}
                    <div className="flex justify-center"><HeroPortrait hero={h} size={92} locked={!unlocked} /></div>
                    <div className="mt-1 text-xl font-black">{h.icon} {h.name}</div>
                    <div className="text-sm text-[var(--dim)]">{h.title}・{h.faction}</div>
                    <div className="mx-auto mt-1.5 w-fit rounded-full px-2.5 py-0.5 text-sm font-black ring-1" style={{ color: h.colors.accent, background: `${h.colors.robe}22`, ["--tw-ring-color" as string]: `${h.colors.robe}66` }}>
                      {weaponById(h.weapon).icon} {weaponById(h.weapon).name}
                    </div>
                    {!unlocked && <div className="mt-1 rounded-full bg-[#F6E8C8] px-2 py-0.5 text-sm font-bold text-[#7A5A14]">🔒 {h.unlockCost.toLocaleString()} 🪙</div>}
                  </button>
                );
              })}
            </div>

            <div className="anim-pop panel-gloss mt-4 rounded-3xl p-4 ring-1 ring-[var(--border)]" key={hero.id}
              style={{ background: `linear-gradient(150deg, ${hero.colors.robe}2E, var(--surface) 46%, ${hero.visual?.glow ?? hero.colors.accent}24)` }}>
              <div className="flex items-start gap-3">
                <HeroPortrait hero={hero} size={88} locked={!heroUnlocked} />
                <div className="min-w-0 flex-1">
                  <div className="text-2xl font-black">{hero.name} <span className="text-base font-bold text-[var(--dim)]">{hero.title}</span></div>
                  <p className="mt-0.5">{hero.desc}</p>
                  <div className="mt-2 flex flex-wrap gap-1.5 text-sm font-bold">
                    <span className="rounded-full bg-[#FBE3DE] px-2.5 py-1">❤️ 生命 {hero.hp}</span>
                    <span className="rounded-full bg-[#E1EDF6] px-2.5 py-1">🏃 移速 {hero.speed}</span>
                    <span className="rounded-full bg-[#FBEED3] px-2.5 py-1">💥 攻擊 ×{hero.damage}</span>
                    <span className="rounded-full bg-[#E4EFE4] px-2.5 py-1">🛡️ 護甲 {hero.armor}</span>
                    <span className="rounded-full bg-[#EFE4F4] px-2.5 py-1">🍀 暴擊 {Math.round(hero.crit * 100)}%</span>
                    <span className="rounded-full bg-[#DFF2EE] px-2.5 py-1">🧲 磁力 {hero.magnet}</span>
                  </div>
                  <div className="mt-3 space-y-1.5" aria-label={`${hero.name} 能力值`}>
                    {[
                      { label: "生命", value: hero.hp, max: 160, color: "#E88C7A" },
                      { label: "速度", value: hero.speed, max: 250, color: "#8FC4E8" },
                      { label: "攻擊", value: hero.damage * 100, max: 145, color: "#F2B84B" },
                      { label: "暴擊", value: hero.crit * 100, max: 24, color: "#B8A2E8" },
                    ].map((st) => (
                      <div key={st.label} className="flex items-center gap-2 text-xs font-black">
                        <span className="w-9 shrink-0 text-[var(--dim)]">{st.label}</span>
                        <span className="bar-gloss h-2.5 flex-1 overflow-hidden rounded-full bg-black/10 ring-1 ring-black/5">
                          <span className="block h-full rounded-full transition-all duration-500" style={{ width: `${Math.min(100, (st.value / st.max) * 100)}%`, background: `linear-gradient(90deg, ${st.color}99, ${st.color})` }} />
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 text-sm text-[var(--dim)]">
                    起始武器 {weaponById(hero.weapon).icon} <b>{weaponById(hero.weapon).name}</b>，進化為 🌟 <b>{weaponById(hero.weapon).evolveName}</b>
                  </p>
                </div>
              </div>
              {!heroUnlocked && (
                <button type="button" onClick={() => unlockHero(hero)}
                  className="btn-gloss mt-3 w-full rounded-2xl bg-gradient-to-b from-[#E8BC5E] to-[#C9973F] px-4 py-3 text-xl font-black text-white shadow-lg">
                  🔓 用 {hero.unlockCost.toLocaleString()} 🪙 解鎖{hero.name}
                </button>
              )}
            </div>

            <h2 className="mb-2 mt-6 font-serif-tc text-2xl font-black">🗺️ 選擇關卡</h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {MAPS.map((m) => (
                <button key={m.id} type="button" onClick={() => { audio.init(); audio.click(); setMapId(m.id); }}
                  aria-label={`選擇關卡 ${m.name}`}
                  className={`panel-gloss overflow-hidden rounded-3xl p-3 text-left ring-2 transition duration-200 ${mapId === m.id ? "ring-[var(--accent)] scale-[1.012] -translate-y-0.5" : "ring-[var(--border)] hover:-translate-y-0.5"}`}
                  style={{ background: `linear-gradient(155deg, ${m.ground}4D, var(--surface) 62%)`, boxShadow: mapId === m.id ? `0 14px 30px ${m.ground}66, 0 4px 12px rgba(90,76,52,0.16)` : undefined }}>
                  <span className="relative block overflow-hidden rounded-2xl ring-1 ring-black/10">
                    <MapPreview map={m} />
                    {mapId === m.id && <span className="seal absolute right-2 top-2 px-2 py-1 text-sm">已選擇</span>}
                  </span>
                  <div className="px-1 pb-1 pt-2.5">
                    <div className="text-2xl font-black">{m.icon} {m.name}</div>
                    <p className="mt-0.5">{m.desc}</p>
                    <p className="mt-1 text-sm font-bold text-[var(--dim)]">⏱️ 約 15 分鐘・7 分鐘華雄・14 分鐘最終 Boss</p>
                  </div>
                </button>
              ))}
            </div>

            <button type="button" disabled={!heroUnlocked}
              onClick={() => { audio.init(); audio.click(); setInGame(true); }}
              className="btn-gloss start-glow font-serif-tc mt-6 w-full rounded-3xl bg-gradient-to-b from-[#C8503F] via-[var(--accent)] to-[#8C2E22] px-6 py-4 text-3xl font-black text-[var(--on-accent)] ring-2 ring-[#E8B8A8]/70 transition enabled:hover:scale-[1.02] disabled:opacity-40 disabled:shadow-none">
              {heroUnlocked ? `⚔️ ${hero.name} 出陣！` : "🔒 先解鎖這位武將"}
            </button>
            <div className="panel-gloss mt-4 rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
              <h3 className="text-lg font-black">🎮 玩法小抄</h3>
              <ul className="mt-1 list-inside space-y-1">
                <li>🕹️ 移動：WASD／方向鍵，手機拖曳虛擬搖桿；武器自動攻擊</li>
                <li>💎 撿經驗寶石升級，三選一組出你的流派（最多 6 武器＋6 被動）</li>
                <li>🌟 武器 Lv.5＋對應被動 → 升級時出現「進化」選項</li>
                <li>👑 精英與華雄掉寶箱；14 分鐘最終 Boss，擊敗即通關</li>
                <li>🪙 金幣帶回局外，解鎖武將與永久強化</li>
              </ul>
            </div>
          </>
        )}

        {tab === "shop" && (
          <>
            <h2 className="font-serif-tc mb-1 mt-6 text-2xl font-black">🏋️ 永久強化</h2>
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

        {tab === "achieve" && (
          <>
            <h2 className="font-serif-tc mb-1 mt-6 text-2xl font-black">🏆 成就（{profile.achievements.length}／{ACHIEVEMENTS.length}）</h2>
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

        {tab === "records" && (
          <>
            <h2 className="font-serif-tc mb-3 mt-6 text-2xl font-black">📜 戰績紀錄</h2>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { icon: "⚔️", label: "總擊殺", value: profile.totalKills.toLocaleString() },
                { icon: "🗺️", label: "總局數", value: `${profile.totalRuns}` },
                { icon: "🏆", label: "通關次數", value: `${profile.wins}` },
                { icon: "⏱️", label: "最佳存活", value: fmtTime(profile.bestTime) },
              ].map((s) => (
                <div key={s.label} className="panel-gloss rounded-3xl bg-[var(--surface)] p-4 text-center ring-1 ring-[var(--border)]">
                  <div className="text-3xl">{s.icon}</div>
                  <div className="text-2xl font-black">{s.value}</div>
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

        {tab === "guide" && <GuideTab />}
      </main>

      {/* 底部分頁 */}
      <nav aria-label="主選單" className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)]/95 pb-safe backdrop-blur">
        <div className="mx-auto flex max-w-3xl">
          {tabs.map((t) => (
            <button key={t.id} type="button" onClick={() => { audio.init(); audio.click(); setTab(t.id); }}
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
    </div>
  );
}

function GuideTab() {
  const code = "overflow-x-auto rounded-2xl bg-[#2E3833] p-4 text-sm leading-relaxed text-[#E8F0E4]";
  return (
    <div className="mt-6 space-y-4">
      <h2 className="font-serif-tc text-2xl font-black">🧩 擴充指南</h2>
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
  color: "#E8A23E", trim: "#8A5A14", unlockMin: 6, weight: 2,
  visual: { motif: "horse", accent: "#C65D4E" } }
  // motif 配件組：turban/spear/bow/hood/shield/
  // horse/rock/talisman/club，未填依 behavior 選用
// behavior: chase 追擊 / shooter 射擊 / dasher 衝刺 /
// tank 坦克 / lobber 投石 / zigzag 蛇行 /
// summoner 召喚 / brute 重擊`}</pre>
      </section>

      <section className="rounded-3xl bg-[var(--surface)] p-4 ring-1 ring-[var(--border)]">
        <h3 className="text-xl font-black">🗺️ 新增關卡</h3>
        <p className="mb-2 text-[var(--dim)]"><code>data.ts</code> 的 <code>MAPS</code> 加一筆（地面配色、最終 Boss）；怪潮節奏在 <code>content.ts</code> 的 <code>TIMELINE</code> 以「每分鐘生成率／血量倍率／事件」宣告式調整：</p>
        <pre className={code}>{`{ id: "chibi", name: "赤壁之戰", icon: "🔥",
  desc: "火燒連環船…", boss: "caocao_boss",
  bossName: "丞相・曹操",
  ground: "#A8B8B2", ground2: "#99AAA2", decor: "#6E8A80",
  theme: "fortress", accent: "#F28C4B",
  fog: "#E8DCC8", path: "#9A8B72" }
  // theme 裝飾組：field 原野 / fortress 要塞
// TIMELINE 每分鐘一筆：
// { spawnPerSec: 3.2, hpMul: 4.5, event: "elite" }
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
        <h3 className="text-xl font-black">☁️ Cloudflare Pages 部署</h3>
        <p className="mb-2 text-[var(--dim)]">同一份程式碼可部署到 Cloudflare Pages（靜態版存檔走瀏覽器 localStorage）。完整步驟見專案根目錄 <code>README.md</code>，重點如下：</p>
        <pre className={code}>{`# Cloudflare Pages 連接 GitHub repo 後設定：
#   Build command:        bun run build:cf
#   Build output directory: dist
# 或本機直接部署：
bun install
bun run build:cf        # 產出 dist/
bunx wrangler pages deploy dist`}</pre>
      </section>
    </div>
  );
}

// ============================================================
// 遊戲畫面：Canvas + HUD + 虛擬搖桿 + 升級三選一 + 結算
// ============================================================
function GameScreen({ hero, map, profile, onExit, onRunEnd, onToggleMute }: {
  hero: HeroDef;
  map: (typeof MAPS)[number];
  profile: Profile;
  onExit: () => void;
  onRunEnd: (r: RunResult) => { newAchievements: string[]; bonus: number };
  onToggleMute: () => void;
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

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const engine = new Engine(canvas, hero.id, map, profile, {
      onHud: setHud,
      onLevelUp: (c) => { setChoices(c); setRerolls(engine.getRerolls()); },
      onBanner: (text, sub) => {
        window.clearTimeout(bannerTimer.current);
        setBanner({ text, sub, key: Date.now() });
        bannerTimer.current = window.setTimeout(() => setBanner(null), 2650);
      },
      onError: () => setPaused(true),
      onAutoPause: () => setPaused(true),
      onGameOver: (r) => {
        if (resultSaved.current) return;
        resultSaved.current = true;
        const { newAchievements, bonus } = onRunEnd(r);
        setResult({ ...r, newAchievements, bonus });
      },
    });
    engineRef.current = engine;
    engine.start();
    return () => { engine.destroy(); engineRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const togglePause = useCallback(() => {
    const engine = engineRef.current;
    if (!engine || choices || result) return;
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

  const pickChoice = (c: Choice) => {
    audio.init(); audio.click();
    setChoices(null);
    engineRef.current?.applyChoice(c);
  };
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
    if (joyBaseRef.current) joyBaseRef.current.style.transform = `translate(${baseX - 56}px, ${baseY - 56}px)`;
    if (joyKnobRef.current) joyKnobRef.current.style.transform = `translate(${baseX + dx - 28}px, ${baseY + dy - 28}px)`;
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
    <div className="fixed inset-0 overflow-hidden bg-[#E9DFC6] text-[var(--text)]" style={{ touchAction: "none" }}>
      <canvas ref={canvasRef} className="absolute inset-0 h-full w-full" aria-label="遊戲戰場" role="img" />
      {/* 搖桿感應層 */}
      <div className="absolute inset-0" onPointerDown={onPointerDown} onPointerMove={onPointerMove}
        onPointerUp={onPointerUp} onPointerCancel={onPointerUp} aria-hidden="true" />
      {joyActive && (
        <>
          <div ref={joyBaseRef} className="pointer-events-none absolute left-0 top-0 z-10 h-28 w-28 rounded-full border-4 border-[#2B2620]/35 bg-[#FBF5E4]/15 shadow-[inset_0_0_24px_rgba(43,38,32,0.18)] will-change-transform" />
          <div ref={joyKnobRef} className="pointer-events-none absolute left-0 top-0 z-10 flex h-14 w-14 items-center justify-center rounded-full bg-gradient-to-b from-[#FBF5E4]/95 to-[#E9DFC6]/80 text-xl shadow-lg ring-2 ring-[#2B2620]/40 will-change-transform">🕹️</div>
        </>
      )}

      {/* HUD */}
      <div className="pointer-events-none absolute inset-x-0 top-0 z-20 px-3 pt-safe">
        <div className="mx-auto max-w-3xl">
          {/* 經驗條 */}
          <div className="bar-gloss mt-2 h-[18px] overflow-hidden rounded-full bg-[#2B2620]/55 shadow-inner ring-2 ring-[#FBF5E4]/70">
            <div className="bar-flow relative h-full rounded-full bg-gradient-to-r from-[#3E6B5E] via-[#5E9A84] to-[#A8D8C0] transition-all duration-300" style={{ width: `${expPct}%` }} />
          </div>
          <div className="mt-2 flex items-start gap-2">
            <div className="rounded-2xl bg-gradient-to-b from-[#3A332A]/90 to-[#241F19]/85 px-3 py-1.5 text-[#FBF3E0] shadow-lg ring-1 ring-[#C9A227]/80">
              <span className="text-lg font-black">⭐ Lv.{hud?.level ?? 1}</span>
            </div>
            <div className="min-w-0 flex-1">
              <div className="bar-gloss h-7 overflow-hidden rounded-full bg-[#2B2620]/55 shadow-inner ring-2 ring-[#FBF5E4]/70">
                <div className={`bar-flow relative h-full rounded-full transition-all duration-300 ${hpPct < 30 ? "hp-low bg-gradient-to-r from-[#8C2E22] via-[#B03A2E] to-[#D8705C]" : "bg-gradient-to-r from-[#3E6B4F] via-[#5E9A72] to-[#A8D8B0]"}`} style={{ width: `${hpPct}%` }} />
              </div>
              <div className="-mt-7 text-center text-lg font-black text-white" style={{ textShadow: "0 1px 3px rgba(0,0,0,0.75), 0 0 10px rgba(0,0,0,0.35)" }}>
                ❤️ {hud?.hp ?? "—"} / {hud?.maxHp ?? "—"}
              </div>
            </div>
            <div className="rounded-2xl bg-[#2B2620]/70 px-3 py-1.5 text-center text-[#FBF3E0] shadow-lg ring-1 ring-[#FBF5E4]/40">
              <span className="text-lg font-black">⏱️ {fmtTime(hud?.time ?? 0)}</span>
            </div>
          </div>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-full bg-[#2B2620]/70 px-2.5 py-1 font-black text-[#FBF3E0] shadow ring-1 ring-[#FBF5E4]/35">⚔️ {hud?.kills ?? 0}</span>
            <span className="rounded-full bg-[#2B2620]/70 px-2.5 py-1 font-black text-[#F2D98C] shadow ring-1 ring-[#C9A227]/60">🪙 {hud?.coins ?? 0}</span>
            {hud?.weapons.map((w, i) => (
              <span key={i} title={`${w.name} Lv.${w.level}`} className={`rounded-full px-2 py-1 font-black shadow ring-1 ${w.evolved ? "bg-gradient-to-b from-[#F8E08C] to-[#E8B84B] text-[#5C430A] ring-[#FFF3D6]" : "bg-[#2B2620]/70 text-[#FBF3E0] ring-[#FBF5E4]/35"}`}>
                {w.icon}<span className="text-xs">{w.evolved ? "🌟" : w.level}</span>
              </span>
            ))}
            {hud?.passives.map((p, i) => (
              <span key={`p${i}`} title={`${p.name} Lv.${p.level}`} className="rounded-full bg-[#2B2620]/55 px-2 py-1 font-bold text-[#FBF3E0]/95 shadow ring-1 ring-[#FBF5E4]/25">
                {p.icon}<span className="text-xs">{p.level}</span>
              </span>
            ))}
            <span className="pointer-events-auto ml-auto flex gap-1.5">
              <button type="button" onClick={onToggleMute} aria-label={profile.muted ? "開啟音效" : "靜音"}
                className="rounded-full bg-[#2B2620]/70 px-3 py-1.5 text-lg text-[#FBF3E0] shadow ring-1 ring-[#FBF5E4]/40">{profile.muted ? "🔇" : "🔊"}</button>
              <button type="button" onClick={togglePause} aria-label="暫停遊戲"
                className="rounded-full bg-[#2B2620]/70 px-3 py-1.5 text-lg font-black text-[#FBF3E0] shadow ring-1 ring-[#FBF5E4]/40">⏸️</button>
            </span>
          </div>
          {hud?.boss && (
            <div className="anim-pop mt-2">
              <div className="font-serif-tc mx-auto w-fit rounded-full bg-gradient-to-b from-[#4A2620]/92 to-[#241F19]/88 px-4 py-0.5 text-center text-lg font-black text-[#FBF3E0] shadow-lg ring-1 ring-[#C9A227]/80" style={{ textShadow: "0 2px 6px rgba(0,0,0,0.8)" }}>
                👹 {hud.boss.name}
              </div>
              <div className="bar-gloss mt-1 h-6 overflow-hidden rounded-full bg-[#2B2620]/65 shadow-inner ring-2 ring-[#B03A2E]">
                <div className="bar-flow relative h-full bg-gradient-to-r from-[#7A2A20] via-[#B03A2E] to-[#D88C5A] transition-all duration-200"
                  style={{ width: `${Math.max(0, (hud.boss.hp / hud.boss.maxHp) * 100)}%` }} />
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 橫幅 */}
      {banner && (
        <div key={banner.key} className="anim-banner pointer-events-none absolute inset-x-0 top-[24%] z-30 text-center">
          <div className="inline-block rounded-2xl bg-gradient-to-b from-[#3A332A]/95 to-[#241F19]/95 px-8 py-3.5 shadow-2xl ring-2 ring-[#C9A227]" style={{ boxShadow: "0 18px 44px rgba(35,29,24,0.45), inset 0 0 0 4px rgba(201,162,39,0.20)" }}>
            <div className="font-brush text-4xl text-[#FBF3E0]" style={{ textShadow: "0 2px 8px rgba(0,0,0,0.55)" }}>{banner.text}</div>
            {banner.sub && <div className="font-serif-tc font-bold text-[#E9DFC6]/90">{banner.sub}</div>}
          </div>
        </div>
      )}

      {/* 升級三選一 */}
      {choices && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#1E1A16]/70 p-4">
          <div className="w-full max-w-2xl">
            <h2 className="anim-pop font-brush mb-1 text-center text-5xl text-[#FBF3E0]" style={{ textShadow: "0 3px 10px rgba(0,0,0,0.6)" }}>
              ⭐ 升級！Lv.{hud?.level}
            </h2>
            <p className="mb-4 text-center font-bold text-white/85">選擇一項強化（鍵盤 1／2／3 也可以）</p>
            <div className="grid gap-3 sm:grid-cols-3">
              {choices.map((c, i) => (
                <button key={`${c.kind}-${c.id}-${i}`} type="button" onClick={() => pickChoice(c)}
                  aria-label={`選擇 ${c.title}，${c.tag}，${c.desc}`}
                  className="anim-pop panel-gloss relative overflow-hidden rounded-3xl bg-[var(--surface)] p-4 pt-5 text-center ring-4 transition duration-200 hover:-translate-y-1 hover:scale-[1.035]"
                  style={{ ["--tw-ring-color" as string]: rarityColor[c.rarity], animationDelay: `${i * 70}ms`, background: `linear-gradient(168deg, ${rarityColor[c.rarity]}2E, var(--surface) 48%, ${rarityColor[c.rarity]}1F)`, boxShadow: `0 18px 40px ${rarityColor[c.rarity]}55, 0 6px 16px rgba(0,0,0,0.28)` }}>
                  <span className="absolute inset-x-0 top-0 h-2" style={{ background: `linear-gradient(90deg, transparent, ${rarityColor[c.rarity]}, transparent)` }} aria-hidden="true" />
                  <div className="mx-auto flex h-[76px] w-[76px] items-center justify-center rounded-full text-5xl shadow-inner ring-2" style={{ background: `radial-gradient(circle at 35% 28%, #FFFDF4, ${rarityColor[c.rarity]}44 72%)`, ["--tw-ring-color" as string]: `${rarityColor[c.rarity]}88` }}>{c.icon}</div>
                  <div className="font-serif-tc mt-1 text-2xl font-black">{c.title}</div>
                  <div className="mt-1 inline-block rounded-full px-2.5 py-0.5 text-sm font-black text-white" style={{ background: rarityColor[c.rarity] }}>
                    {c.rarity}・{c.tag}
                  </div>
                  <p className="mt-2">{c.desc}</p>
                </button>
              ))}
            </div>
            <div className="mt-4 text-center">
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
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#1E1A16]/70 p-4">
          <div className="anim-pop panel-gloss w-full max-w-sm rounded-3xl bg-[var(--surface)] p-6 text-center ring-2 ring-[#E8D9A8]">
            <div className="anim-floaty text-5xl">⏸️</div>
            <h2 className="font-brush mt-1 text-4xl">暫停中</h2>
            <p className="mt-1 text-[var(--dim)]">{hero.icon} {hero.name}・{map.icon} {map.name}・⏱️ {fmtTime(hud?.time ?? 0)}・⚔️ {hud?.kills ?? 0} 殺</p>
            <div className="mt-3 flex flex-wrap justify-center gap-1.5">
              {hud?.weapons.map((w, i) => (
                <span key={i} className="rounded-full bg-[#F0E8D2] px-2.5 py-1 font-bold">{w.icon} {w.name} {w.evolved ? "🌟" : `Lv.${w.level}`}</span>
              ))}
              {hud?.passives.map((p, i) => (
                <span key={`p${i}`} className="rounded-full bg-[#E4EFE4] px-2.5 py-1 font-bold">{p.icon} {p.name} Lv.{p.level}</span>
              ))}
            </div>
            <button type="button" onClick={togglePause} className="btn-gloss mt-5 w-full rounded-2xl bg-gradient-to-b from-[#74A887] to-[#4E7A5E] px-4 py-3 text-2xl font-black text-white shadow-lg">
              ▶️ 繼續戰鬥
            </button>
            <button type="button" onClick={onExit} className="btn-gloss mt-2 w-full rounded-2xl bg-gradient-to-b from-[#F4EAD2] to-[#E0D2AE] px-4 py-3 text-xl font-black text-[#6E5A2E] shadow">
              🏳️ 撤退（本局不結算）
            </button>
          </div>
        </div>
      )}

      {/* 結算 */}
      {result && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#1E1A16]/70 p-4">
          <div className="anim-pop panel-gloss w-full max-w-md rounded-3xl p-6 text-center ring-2 ring-[#E8D9A8]"
            style={{ background: result.victory ? "linear-gradient(165deg,#FFF6DC,var(--surface) 46%,#FBEBC0)" : "linear-gradient(165deg,#F2E8E4,var(--surface) 48%,#E8DFC8)" }}>
            <div className="anim-floaty text-6xl">{result.victory ? "🏆" : "💀"}</div>
            <h2 className="font-brush mt-1 text-5xl">{result.victory ? "大獲全勝！" : "力戰而亡"}</h2>
            <p className="mt-1 text-[var(--dim)]">
              {hero.icon} {hero.name} 於 {map.icon} {map.name}
              {result.victory ? ` 擊敗 ${map.bossName}，名垂青史！` : " 的傳說暫告一段落…"}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2 text-left">
              {[
                { icon: "⏱️", label: "存活時間", value: fmtTime(result.time) },
                { icon: "⚔️", label: "擊殺敵人", value: result.kills.toLocaleString() },
                { icon: "⭐", label: "達到等級", value: `Lv.${result.level}` },
                { icon: "🪙", label: "獲得金幣", value: `+${result.coins}` },
              ].map((s) => (
                <div key={s.label} className="panel-gloss rounded-2xl bg-[#F6F1E7] px-4 py-3 ring-1 ring-[var(--border)]">
                  <div className="text-sm font-bold text-[var(--dim)]">{s.icon} {s.label}</div>
                  <div className="text-2xl font-black">{s.value}</div>
                </div>
              ))}
            </div>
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
            <button type="button" onClick={onExit} className="btn-gloss font-serif-tc mt-5 w-full rounded-2xl bg-gradient-to-b from-[#C8503F] to-[#8C2E22] px-4 py-3.5 text-2xl font-black text-[var(--on-accent)] shadow-lg">
              🏠 回到主選單
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
