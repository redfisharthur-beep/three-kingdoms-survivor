// ============================================================
// 核心引擎（與內容定義分離）
// 遊戲迴圈 / 碰撞 / 生成 / 升級 / 渲染 / 打擊感
// 內容來自 data.ts + content.ts 註冊表；武器行為在下方
// WEAPON_BEHAVIORS 註冊表，新增武器只需加一筆定義 + 一個行為函式。
// ============================================================
import { HEROES, WEAPONS, PASSIVES, weaponById, passiveById, matchTeamBond, type HeroDef, type MapDef, type Profile, type TeamBond } from "./data";
import { ENEMIES, TIMELINE, MAP_TIMELINES, MAP_ENEMY_WEIGHTS, bossById, enemyById, BOSS_AT_SEC, MIDBOSS_AT_SEC, BOSS_WARN_AT_SEC, FINAL_WARN_AT_SEC, RUN_LIMIT_SEC, SEGMENT_SEC, type EnemyDef, type BossDef, type TimelineSegment } from "./content";
import { drawHero, drawEnemy, drawBoss, setSpriteQuality } from "./sprites";
import { audio } from "./audio";
import {
  obstaclesInRect, resolveCollisions, segmentBlocked, findClearPoint, steerAround, pointBlocked,
  type Obstacle, type ObstacleHeight,
} from "./obstacles";

export interface Choice {
  kind: "weapon" | "passive" | "evolve" | "heal" | "gold";
  id: string; title: string; icon: string; desc: string;
  rarity: "普通" | "稀有" | "史詩" | "傳說"; tag: string;
}
export interface TeamMemberHud {
  heroId: string; name: string; icon: string; hp: number; maxHp: number;
  down: boolean; revivePct: number; isPlayer: boolean; weapons: string;
}
export interface HudState {
  hp: number; maxHp: number; level: number; exp: number; expNext: number;
  time: number; kills: number; coins: number;
  weapons: { icon: string; level: number; evolved: boolean; name: string }[];
  passives: { icon: string; level: number; name: string }[];
  boss: { name: string; hp: number; maxHp: number } | null;
  /** 組隊闖關：全隊狀態（主控＋AI 隊友）；單人模式為 null */
  team: TeamMemberHud[] | null;
  /** 羈絆合擊：名稱與充能進度 0..1（滿格可施放）；單人模式為 null */
  combo: { name: string; bondName: string; icon: string; charge: number } | null;
  playerDown: boolean;
}
export interface MemberResult {
  heroId: string; name: string; icon: string; isPlayer: boolean;
  kills: number; damage: number; rescues: number; downCount: number;
}
export interface RunResult {
  victory: boolean; time: number; kills: number; level: number; coins: number;
  heroId: string; mapId: string;
  /** 組隊闖關結算（單人模式缺省） */
  team?: boolean; bondName?: string; comboCount?: number; rescues?: number;
  members?: MemberResult[];
}
/** 真人連線快照（房主權威，約 10Hz 廣播；緊湊陣列格式） */
export interface NetSnapshot {
  v: 1; t: number; lv: number; exp: number; expNext: number;
  kills: number; coins: number; combo: number;
  boss: [string, number, number] | null;
  pl: [string, number, number, number, number, number, number, number, string, string, number, number, number, number, number][];
  en: [number, number, number, number, number, number, number, number, string, number, number][];
  pk: [number, number, number, number][];
  pr: [string, number, number, number, number, string][];
  ep: [string, number, number, number][];
  tg: [number, number, number, number, string][];
  zn: [number, number, number, string][];
  sl: [number, number, number, number, number, string, number][];
  rg: [number, number, number, string, number][];
  bo: [number, number, number, number][];
  pi: [number, number, string, number, number, number][];
}
export interface RemotePlayerInfo { playerId: string; nickname: string; heroId: string }
interface Callbacks {
  onHud: (h: HudState) => void;
  onLevelUp: (choices: Choice[]) => void;
  onGameOver: (r: RunResult) => void;
  onBanner: (text: string, sub?: string) => void;
  /** 連續異常自動恢復失敗時通知 UI 顯示暫停（避免黑屏卡死） */
  onError?: () => void;
  /** 切到背景自動暫停時通知 UI 同步暫停狀態 */
  onAutoPause?: () => void;
}

interface Enemy {
  id: number;
  def: EnemyDef; x: number; y: number; vx: number; vy: number;
  hp: number; maxHp: number; speed: number; damage: number; radius: number;
  flash: number; phase: number; touchCd: number; shootCd: number; dashCd: number; dashT: number;
  slowT: number; burnT: number; burnDps: number; poisonT: number; poisonDps: number;
  charmedT: number; elite: boolean; boss: BossDef | null; skillCd: number; skillT: number; attackT: number;
  knockX: number; knockY: number; dead: boolean; summonCd: number;
  /** 撞牆暈眩（Boss 衝鋒/敵人突進撞上實體物件時） */
  stunT: number;
  /** 防卡死：錨點位移監測 + 側移逃逸（物件夾角/怪群擠壓時） */
  anchorX: number; anchorY: number; stuckT: number; escapeT: number; escapeSide: number;
  /** 最後攻擊者（組隊戰績歸屬：持續傷害擊殺也算到正確武將） */
  lastHitBy?: StatRef;
}
/** 戰績統計（主控與每名 AI 隊友各一份） */
interface StatRef { kills: number; damage: number; rescues: number; downCount: number }
interface Projectile {
  x: number; y: number; vx: number; vy: number; dmg: number; radius: number;
  pierce: number; life: number; kind: string; color: string; knock: number;
  homing: number; slow: number; burn: number; charm: boolean; hitSet: Set<Enemy>;
  critBonus: number; critMul: number;
  angle: number; spin: number; friendly: boolean;
  /** 發射者（組隊戰績歸屬） */
  owner?: StatRef;
}
interface Pickup { id: number; x: number; y: number; vx: number; vy: number; kind: "gem" | "coin" | "meat" | "magnet" | "bomb" | "chest"; value: number; magnet: boolean; phase: number }
interface Particle { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; size: number; color: string; gravity: number; shape: "circle" | "rect" | "heart" | "star" | "spark" | "leaf" | "smoke" | "soul" }
interface DmgText { x: number; y: number; vx: number; vy: number; life: number; maxLife: number; text: string; color: string; size: number }
interface Zone { x: number; y: number; radius: number; dps: number; life: number; kind: string; tick: number; owner?: StatRef }
interface Telegraph { x: number; y: number; radius: number; t: number; maxT: number; dmg: number; kind: string }
interface SlashFx { x: number; y: number; angle: number; arc: number; radius: number; life: number; maxLife: number; color: string }
interface RingFx { x: number; y: number; radius: number; maxRadius: number; life: number; color: string; width: number }
interface BoltFx { x1: number; y1: number; x2: number; y2: number; life: number }
interface PillarFx { x: number; y: number; life: number; maxLife: number; color: string; width: number; height: number }
interface OwnedWeapon { id: string; level: number; evolved: boolean; timer: number; angle: number; side: number }
/** AI 隊友（組隊闖關）：跟隨陣型、自動攻擊、撿寶石、避大招、可救援 */
interface Companion {
  hero: HeroDef; slot: number;
  x: number; y: number; facing: number; walkPhase: number; moving: boolean;
  hp: number; maxHp: number; speed: number; dmgMul: number; crit: number;
  armor: number; magnetR: number; cdMul: number; areaMul: number;
  weapons: OwnedWeapon[]; iframes: number; hurtFlash: number; attack: number;
  down: boolean; reviveProg: number; stats: StatRef;
  anchorX: number; anchorY: number; stuckT: number; escapeT: number; escapeSide: number;
  gemTarget: { x: number; y: number } | null; gemScanT: number;
  /** 真人連線：remote 為真人玩家（移動由輸入控制、武器由該玩家選卡）；斷線時 aiTakeover 由 AI 接管 */
  remote?: boolean; playerId?: string; nickname?: string;
  inputX: number; inputY: number; inputAt: number; connected: boolean;
  ownPassives: Map<string, number>;
}

const TAU = Math.PI * 2;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
const dist2 = (ax: number, ay: number, bx: number, by: number) => { const dx = ax - bx, dy = ay - by; return dx * dx + dy * dy; };
function hash2(x: number, y: number) { let h = (x * 374761393 + y * 668265263) | 0; h = (h ^ (h >> 13)) | 0; h = Math.imul(h, 1274126177); return ((h ^ (h >> 16)) >>> 0) / 4294967295; }
/** 升級經驗曲線（下修約 37%）：前期更快成形，8 分鐘內能完成 build 並進化。
 *  舊：8 + Lv*5.2 + Lv^1.55（升 Lv10 需 95、Lv20 需 216，累計至 Lv20 約 1903）
 *  新：3 + Lv*3.0 + Lv^1.42（升 Lv10 需 59、Lv20 需 133，累計至 Lv20 約 1180） */
export function expNeedFor(level: number): number {
  return Math.max(5, Math.round(3 + level * 3.0 + Math.pow(level, 1.42)));
}

export class Engine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private hero: HeroDef;
  private map: MapDef;
  private profile: Profile;
  private cb: Callbacks;
  private raf = 0;
  private lastT = 0;
  private destroyed = false;
  paused = false;
  private over = false;
  private overTimer = -1;
  private victory = false;

  // 玩家
  px = 0; py = 0; facing = 1; private walkPhase = 0; private moving = false;
  private hp = 100; private level = 1; private exp = 0; private expNext = expNeedFor(1);
  private pendingLevels = 0;
  private iframes = 0; private reviveLeft = 0; private hurtFlash = 0;
  // 屬性（recompute 計算）
  private maxHp = 100; private speed = 200; private dmgMul = 1; private armor = 0;
  private magnetR = 70; private crit = 0.1; private expMul = 1; private goldMul = 1;
  cdMul = 1; areaMul = 1; private regen = 0;

  private weapons: OwnedWeapon[] = [];
  private passives = new Map<string, number>();
  // 組隊闖關（AI 隊友）：companions 為空即單人模式，行為與舊版完全相同
  private companions: Companion[] = [];
  private bond: TeamBond | null = null;
  private comboCharge = 0;
  private comboCount = 0;
  private playerDown = false;
  private playerReviveProg = 0;
  private teamRescueLeft = 1;
  private playerStats: StatRef = { kills: 0, damage: 0, rescues: 0, downCount: 0 };
  private currentAttacker: StatRef = this.playerStats;
  /** 目前施放者戰績（武器行為建立區域時標記歸屬） */
  get currentStats(): StatRef { return this.currentAttacker; }
  private currentCompanion: Companion | null = null;
  private playerMoveAngle = -Math.PI / 2;
  get teamMode() { return this.companions.length > 0; }
  /** 真人連線模式（房主權威）：netMode 時升級不暫停、快照由外部傳輸 */
  netMode = false;
  netHooks: {
    onSharedLevelUp?: (level: number) => void;
    onGuestChoice?: (choice: Choice) => void;
    onGuestCombo?: () => void;
  } | null = null;
  /** 客人端（非房主）：只渲染房主快照＋預測自身移動 */
  netGuest = false;
  private selfPlayerId = "";
  private guestBoss: { name: string; hp: number; maxHp: number } | null = null;
  private guestLastLevel = 1;
  private guestSynced = false; // 首份快照只同步等級（中途加入不補發一串選卡，配裝由房主補強）
  private enemyTargets = new Map<number, { x: number; y: number }>();
  private companionTargets = new Map<string, { x: number; y: number }>();
  enemies: Enemy[] = [];
  private projectiles: Projectile[] = [];
  private eProjectiles: Projectile[] = [];
  private pickups: Pickup[] = [];
  private particles: Particle[] = [];
  private texts: DmgText[] = [];
  zones: Zone[] = [];
  private telegraphs: Telegraph[] = [];
  private slashes: SlashFx[] = [];
  rings: RingFx[] = [];
  bolts: BoltFx[] = [];
  private pillars: PillarFx[] = [];
  private heroAttack = 0;
  private bossIntroT = 0;
  private ambientAcc = 0;

  time = 0; private kills = 0; private coins = 0;
  private spawnAcc = 0; private firedEvents = new Set<string>();
  private boss: Enemy | null = null;
  private enemySeq = 0;
  private pickupSeq = 0;
  shake = 0; private hitstop = 0;
  /** 螢幕震動開關（設定可關；關閉時 shake 一律歸零，hitstop 保留） */
  shakeEnabled = true;
  addShake(v: number) { if (this.shakeEnabled) this.shake = Math.max(this.shake, v); }
  /** 玩家碰撞半徑：依武將體型 scale 調整（大隻略大、小隻靈活），平衡公平 */
  playerRadius() { return 16 * (this.hero.visual?.scale ?? 1); }
  /** 目前地圖主題（決定實體物件組） */
  private theme(): string { return this.map.theme ?? "field"; }
  /** 把實體位置推出地圖物件（滑牆繞路）；回傳碰撞資訊供撞牆判定 */
  private resolveEntity(pos: { x: number; y: number }, radius: number) {
    return resolveCollisions(this.theme(), pos, radius);
  }
  private camX = 0; private camY = 0;
  private keys = new Set<string>();
  private joyX = 0; private joyY = 0;
  private hudTimer = 0; private gemCombo = 0; private gemComboT = 0;
  private rerolls = 3;
  // WeakMap：敵人死亡後自動釋放，避免整局累積死敵物件（記憶體洩漏）
  orbitHitCd = new WeakMap<Enemy, number>();
  private grid = new Map<string, Enemy[]>();
  private gridPool: Enemy[][] = [];
  private scratchNear: Enemy[] = [];
  private sortScratch: Enemy[] = [];
  private tallScratch: Obstacle[] = [];
  private obstacleScratch: Obstacle[] = [];
  private resolveScratch = { x: 0, y: 0 };
  private particlePool: Particle[] = [];
  // 畫質等級 0=高 1=中 2=低：依裝置與實際幀耗時自動調整（降 DPR/粒子/氛圍層）
  private quality: 0 | 1 | 2 = 0;
  private initialQuality: 0 | 1 | 2 = 0;
  private frameEma = 16;
  private qualityCooldown = 0;
  private goodFrames = 0;
  private qualityNotified = false;
  private errorStreak = 0;
  private started = false;
  private lastRenderAt = 0;

  constructor(canvas: HTMLCanvasElement, heroId: string, map: MapDef, profile: Profile, cb: Callbacks,
    opts: { teamIds?: string[]; remote?: RemotePlayerInfo[]; guestSelfId?: string; guestPlayers?: RemotePlayerInfo[]; selfPlayerId?: string } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d")!;
    this.hero = HEROES.find((h) => h.id === heroId) ?? HEROES[0]!;
    this.map = map;
    this.profile = profile;
    this.cb = cb;
    this.weapons = [{ id: this.hero.weapon, level: 1, evolved: false, timer: 0.3, angle: 0, side: 1 }];
    this.reviveLeft = (profile.upgrades["m_revive"] ?? 0) > 0 ? 1 : 0;
    this.shakeEnabled = profile.shake !== false;
    // 組隊闖關：建立隊友（AI 或真人遠端玩家，最多 2 名）並判定羈絆
    this.selfPlayerId = opts.selfPlayerId ?? opts.guestSelfId ?? "";
    if (opts.guestSelfId) { this.netGuest = true; this.netMode = true; }
    if (opts.remote && opts.remote.length > 0) this.netMode = true;
    const entries: { heroId: string; remote?: RemotePlayerInfo }[] = opts.guestPlayers
      ? opts.guestPlayers.filter((pl) => pl.playerId !== opts.guestSelfId).slice(0, 2).map((pl) => ({ heroId: pl.heroId, remote: pl }))
      : opts.remote && opts.remote.length > 0
        ? opts.remote.slice(0, 2).map((pl) => ({ heroId: pl.heroId, remote: pl }))
        : [...new Set(opts.teamIds ?? [])].filter((id) => id !== heroId).slice(0, 2).map((id) => ({ heroId: id }));
    if (entries.length > 0) {
      this.bond = matchTeamBond([heroId, ...entries.map((e) => e.heroId)]).bond;
      this.companions = entries.map((entry, i) => {
        const hero = HEROES.find((h) => h.id === entry.heroId) ?? HEROES[0]!;
        const start = findClearPoint(this.theme(), (i === 0 ? -78 : 78), 52, 16);
        return {
          hero, slot: i, x: start.x, y: start.y, facing: 1, walkPhase: rand(0, TAU), moving: false,
          hp: hero.hp, maxHp: hero.hp, speed: hero.speed, dmgMul: hero.damage, crit: hero.crit,
          armor: hero.armor, magnetR: hero.magnet * 1.2, cdMul: 1, areaMul: 1,
          weapons: [{ id: hero.weapon, level: 1, evolved: false, timer: 0.55 + i * 0.35, angle: 0, side: 1 }],
          iframes: 0, hurtFlash: 0, attack: 0, down: false, reviveProg: 0,
          stats: { kills: 0, damage: 0, rescues: 0, downCount: 0 },
          anchorX: start.x, anchorY: start.y, stuckT: 0, escapeT: 0, escapeSide: i === 0 ? 1 : -1,
          gemTarget: null, gemScanT: rand(0, 0.15),
          inputX: 0, inputY: 0, inputAt: 0, connected: true, ownPassives: new Map(),
          remote: !!entry.remote, playerId: entry.remote?.playerId, nickname: entry.remote?.nickname,
        };
      });
    }
    this.recompute();
    this.hp = this.maxHp;
    for (const c of this.companions) c.hp = c.maxHp;
    // 手機/低階裝置直接從中畫質起步，避免先卡頓再降級；桌機維持高畫質
    const nav = navigator as Navigator & { deviceMemory?: number };
    const cores = nav.hardwareConcurrency ?? 8;
    const mem = nav.deviceMemory ?? 8;
    const touch = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
    this.quality = cores <= 4 || mem <= 3 ? 2 : touch || cores <= 6 || mem <= 4 ? 1 : 0;
    this.initialQuality = this.quality;
    setSpriteQuality(this.quality);
    this.resize();
    window.addEventListener("resize", this.resize);
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    document.addEventListener("visibilitychange", this.onVisibility);
  }
  private onVisibility = () => {
    // 切到背景（來電/切 App）自動暫停：避免回來時 dt 跳變與音效/迴圈堆積
    // 連線組隊不自動暫停：房主暫停會凍結全隊、客人暫停無 UI 可恢復；dt 已 clamp，切回來直接續打
    if (document.hidden && !this.netMode && !this.paused && !this.over && !this.destroyed) {
      this.paused = true;
      this.cb.onAutoPause?.();
    }
  };
  private particleCap() { return [640, 420, 240][this.quality]!; }
  private textCap() { return [70, 48, 30][this.quality]!; }
  private setQuality(q: 0 | 1 | 2) {
    if (q === this.quality || this.destroyed) return;
    const downgrade = q > this.quality;
    this.quality = q;
    setSpriteQuality(q);
    while (this.particles.length > this.particleCap()) {
      const p = this.particles.pop()!;
      if (this.particlePool.length < 700) this.particlePool.push(p);
    }
    if (this.texts.length > this.textCap()) this.texts.splice(0, this.texts.length - this.textCap());
    this.resize();
    if (downgrade && !this.qualityNotified) {
      this.qualityNotified = true;
      this.cb.onBanner("🍃 已自動調整畫質", "確保戰鬥流暢，玩法與平衡不變");
    }
  }
  private monitorFrame(costMs: number, dt: number) {
    if (this.paused || this.over) return;
    this.frameEma = this.frameEma * 0.92 + Math.min(costMs, 120) * 0.08;
    this.qualityCooldown = Math.max(0, this.qualityCooldown - dt);
    if (this.frameEma > 27 && this.quality < 2 && this.qualityCooldown <= 0) {
      this.setQuality((this.quality + 1) as 0 | 1 | 2);
      this.qualityCooldown = 5;
      this.frameEma = 16;
      this.goodFrames = 0;
    } else if (this.frameEma < 10.5 && this.quality > this.initialQuality && this.qualityCooldown <= 0) {
      if (++this.goodFrames > 900) { // 連續約 15 秒輕鬆才升回，避免來回切換
        this.setQuality((this.quality - 1) as 0 | 1 | 2);
        this.qualityCooldown = 8;
        this.goodFrames = 0;
      }
    } else this.goodFrames = 0;
  }

  private resize = () => {
    const dprCap = [2, 1.5, 1.2][this.quality]!;
    const dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    // Android 網址列收合會頻繁觸發 resize；尺寸未變就不重配 backing store（昂貴且清屏）
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.lastRenderAt = 0; // 強制下一幀重繪（暫停中也一樣）
  };
  private onKeyDown = (e: KeyboardEvent) => {
    const k = e.key.toLowerCase();
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
    if (k === " " && !e.repeat) this.triggerCombo();
    this.keys.add(k);
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(e.key.toLowerCase());

  setJoystick(x: number, y: number) { this.joyX = x; this.joyY = y; }
  setShakeEnabled(on: boolean) { this.shakeEnabled = on; if (!on) this.shake = 0; }
  setPaused(p: boolean) { this.paused = p; this.lastT = performance.now(); }
  getRerolls() { return this.rerolls; }

  private watchdog: number | null = null;
  private lastFrameAt = 0;
  /** 單步推進：異常時自動恢復（清特效、重置畫布狀態），連續失敗才暫停交給 UI，絕不黑屏卡死 */
  private step(dt: number) {
    const t0 = performance.now();
    try {
      if (!this.paused) this.update(dt);
      // 暫停/升級選卡時畫面靜止：降到約 4fps 重繪，避免 GPU 空轉發熱
      const now = performance.now();
      if (!this.paused || now - this.lastRenderAt > 240) {
        this.render();
        this.lastRenderAt = now;
      }
      if (this.errorStreak > 0) this.errorStreak--;
      this.monitorFrame(performance.now() - t0, dt);
    } catch (err) {
      this.handleError(err);
    }
  }
  private handleError(err: unknown) {
    console.error("[三國倖存者] 幀異常，已自動恢復", err);
    this.errorStreak++;
    // 清掉可能損壞的特效狀態，保留敵人/玩家/進度
    for (const p of this.particles) if (this.particlePool.length < 700) this.particlePool.push(p);
    this.particles = [];
    this.texts = []; this.slashes = []; this.rings = []; this.bolts = [];
    this.pillars = []; this.telegraphs = [];
    if (!Number.isFinite(this.px) || !Number.isFinite(this.py)) { this.px = 0; this.py = 0; }
    if (!Number.isFinite(this.hp)) this.hp = Math.max(1, this.maxHp * 0.5);
    if (!Number.isFinite(this.time)) this.time = 0;
    this.camX = this.px; this.camY = this.py;
    try { this.resize(); this.render(); this.lastRenderAt = performance.now(); } catch { /* 下一幀再試 */ }
    if (this.errorStreak >= 8 && !this.paused) {
      this.errorStreak = 0;
      if (this.netMode) {
        // 連線模式不暫停（無暫停 UI、且會凍結全隊），只提示並繼續
        this.cb.onBanner("⚠️ 已自動修復異常", "連線戰鬥繼續進行");
      } else {
        this.paused = true;
        this.cb.onBanner("⚠️ 已自動修復異常", "遊戲已暫停，按繼續即可接著打");
        this.cb.onError?.();
      }
    }
  }
  start() {
    if (this.started || this.destroyed) return; // 防止 rAF 迴圈重複啟動
    this.started = true;
    audio.init(); audio.startBgm();
    this.lastT = performance.now();
    this.lastFrameAt = this.lastT;
    this.cb.onBanner(`${this.map.icon} ${this.map.name}${this.teamMode ? "・組隊闖關" : ""}`,
      this.teamMode
        ? `${this.hero.name} 率 ${this.companions.map((c) => c.hero.name).join("、")} 出陣！羈絆「${this.bond!.name}」${this.bond!.buffDesc}`
        : `${this.hero.name} 出陣！8 分鐘決戰：3:30 中 Boss、7:00 ${this.map.bossName}`);
    this.pushHud();
    try { this.render(); } catch (err) { this.handleError(err); } // 同步繪製首幀，避免 rAF 被 webview 節流時黑屏
    this.lastRenderAt = performance.now();
    const loop = (t: number) => {
      if (this.destroyed) return;
      this.raf = requestAnimationFrame(loop);
      const rawDt = (t - this.lastT) / 1000;
      const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0.016;
      this.lastT = t;
      this.lastFrameAt = performance.now();
      this.step(dt);
    };
    this.raf = requestAnimationFrame(loop);
    // 看門狗：rAF 在某些 iframe/webview 會被節流或暫停，逾時改以 interval 推進。
    // 門檻拉高到 520ms 且背景不跑，避免一般卡頓時與 rAF 雙重推進加重負載。
    this.watchdog = window.setInterval(() => {
      if (this.destroyed || this.paused || document.hidden) return;
      const now = performance.now();
      if (now - this.lastFrameAt > 520) {
        const rawDt = (now - this.lastT) / 1000;
        const dt = Number.isFinite(rawDt) ? Math.min(Math.max(rawDt, 0), 0.05) : 0.016;
        this.lastT = now;
        this.lastFrameAt = now;
        this.step(dt);
      }
    }, 160);
  }
  destroy() {
    this.destroyed = true;
    cancelAnimationFrame(this.raf);
    if (this.watchdog !== null) { clearInterval(this.watchdog); this.watchdog = null; }
    audio.stopBgm();
    window.removeEventListener("resize", this.resize);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    document.removeEventListener("visibilitychange", this.onVisibility);
    // 釋放大型陣列，協助 webview 回收記憶體
    this.enemies = []; this.projectiles = []; this.eProjectiles = [];
    this.pickups = []; this.particles = []; this.particlePool = [];
    this.texts = []; this.zones = []; this.grid.clear(); this.gridPool = [];
  }

  // ---------- 屬性 ----------
  private recompute() {
    const h = this.hero, u = this.profile.upgrades, p = this.passives;
    const prevMax = this.maxHp;
    this.maxHp = h.hp + (u["m_hp"] ?? 0) * 10 + (p.get("elixir") ?? 0) * 25;
    if (this.maxHp > prevMax && this.time > 0) this.hp += this.maxHp - prevMax;
    this.speed = h.speed * (1 + (u["m_speed"] ?? 0) * 0.03 + (p.get("war_horse") ?? 0) * 0.08);
    this.dmgMul = h.damage * (1 + (u["m_dmg"] ?? 0) * 0.04 + (p.get("war_drum") ?? 0) * 0.10);
    this.armor = h.armor + (u["m_armor"] ?? 0) + (p.get("iron_armor") ?? 0) * 2;
    // 8 分鐘節奏：基礎拾取範圍 +20%，寶石回收跟得上怪潮密度
    this.magnetR = h.magnet * 1.2 * (1 + (u["m_magnet"] ?? 0) * 0.12 + (p.get("jade_seal") ?? 0) * 0.45);
    this.crit = h.crit + (p.get("lucky_charm") ?? 0) * 0.06;
    this.expMul = 1 + (u["m_exp"] ?? 0) * 0.04 + (p.get("strategy_book") ?? 0) * 0.12 + (this.hero.id === "zhugeliang" ? 0.15 : 0);
    this.goldMul = 1 + (u["m_gold"] ?? 0) * 0.10 + (p.get("money_bag") ?? 0) * 0.25;
    this.cdMul = Math.pow(0.92, p.get("wind_boots") ?? 0);
    this.areaMul = 1 + (p.get("strong_bow") ?? 0) * 0.12;
    this.regen = (p.get("wine_gourd") ?? 0) * 0.6;
    if (this.teamMode && this.bond) {
      // 羈絆增益（全隊）；組隊經驗/金幣係數下修，平衡三人擊殺量（模擬校準）
      const b = this.bond;
      this.dmgMul *= 1 + b.dmg;
      this.speed *= 1 + b.speed;
      const bondedMax = Math.round(this.maxHp * (1 + b.hp));
      if (bondedMax > this.maxHp && this.time > 0) this.hp += bondedMax - this.maxHp;
      this.maxHp = bondedMax;
      this.expMul *= 0.75 * (1 + b.exp);
      this.goldMul *= 0.52 * (1 + b.gold);
      // AI 隊友屬性：起始能力＋局外強化與共享被動的 70%＋羈絆；傷害略縮放避免三人火力溢出
      for (const c of this.companions) {
        const ch = c.hero;
        // AI 隊友共享主控被動 70%；真人隊友用自己選的被動（全額）
        const cp = (id: string) => c.remote ? (c.ownPassives.get(id) ?? 0) : (p.get(id) ?? 0) * 0.7;
        const prevC = c.maxHp;
        c.maxHp = Math.round((ch.hp + (u["m_hp"] ?? 0) * 5 + cp("elixir") * 25) * (1 + b.hp));
        if (c.maxHp > prevC && this.time > 0 && !c.down) c.hp = Math.min(c.maxHp, c.hp + (c.maxHp - prevC));
        c.speed = Math.min(315, ch.speed * 1.10 * (1 + (u["m_speed"] ?? 0) * 0.03 + cp("war_horse") * 0.08) * (1 + b.speed));
        c.dmgMul = ch.damage * (1 + (u["m_dmg"] ?? 0) * 0.04 + cp("war_drum") * 0.10) * (1 + b.dmg) * 0.78;
        c.armor = ch.armor + (u["m_armor"] ?? 0) + cp("iron_armor") * 2;
        c.magnetR = ch.magnet * 1.05 * (1 + (u["m_magnet"] ?? 0) * 0.12 + cp("jade_seal") * 0.45);
        c.crit = ch.crit + cp("lucky_charm") * 0.06;
        c.cdMul = Math.pow(0.92, cp("wind_boots")) * 1.10;
        c.areaMul = 1 + cp("strong_bow") * 0.12;
      }
      // 真人隊友的經驗/金幣被動貢獻全隊
      for (const c of this.companions) {
        if (!c.remote) continue;
        this.expMul *= 1 + (c.ownPassives.get("strategy_book") ?? 0) * 0.12;
        this.goldMul *= 1 + (c.ownPassives.get("money_bag") ?? 0) * 0.25;
      }
    }
  }

  // ---------- 主更新 ----------
  private update(rawDt: number) {
    if (this.hitstop > 0) { this.hitstop -= rawDt; rawDt *= 0.12; }
    const dt = rawDt;
    if (this.over) {
      this.overTimer -= dt;
      this.updateFx(dt);
      if (this.overTimer <= 0 && !this.destroyed) {
        this.paused = true;
        this.pushHud();
        this.cb.onGameOver(this.makeResult());
      }
      return;
    }
    if (this.netGuest) { this.updateGuest(dt); return; }
    this.time += dt;
    this.iframes = Math.max(0, this.iframes - dt);
    this.hurtFlash = Math.max(0, this.hurtFlash - dt * 2.4);
    this.heroAttack = Math.max(0, this.heroAttack - dt * 3.4);
    this.bossIntroT = Math.max(0, this.bossIntroT - dt);
    this.shake = Math.max(0, this.shake - dt * 26);
    // 環境氛圍粒子：原野飄葉瓣、要塞飄火星（純視覺，不影響玩法）
    this.ambientAcc += dt * [2.6, 1.6, 0.8][this.quality]!;
    while (this.ambientAcc >= 1) {
      this.ambientAcc -= 1;
      const theme = this.map.theme ?? "field";
      const ax = this.px + rand(-520, 520), ay = this.py + rand(-420, 320);
      if (theme === "fortress" || theme === "river") this.spawnParticle(ax, ay, rand(-16, 26), rand(-42, -18), rand(1.6, 2.8), rand(1.8, 3.2), Math.random() < 0.5 ? "#F2A65A" : "#F8D98C", -12, "spark");
      else if (theme === "autumn") this.spawnParticle(ax, ay, rand(-40, -12), rand(14, 38), rand(2.2, 3.6), rand(3.4, 5.6), ["#D97A3C", "#C65D3E", "#E8B84A", "#B85C3E"][Math.floor(Math.random() * 4)]!, 5, "leaf");
      else if (theme === "road") this.spawnParticle(ax, ay, rand(-46, -18), rand(2, 16), rand(1.8, 3.0), rand(2.6, 4.6), ["#E8DCC0", "#D8C49E", "#C9B896"][Math.floor(Math.random() * 3)]!, 2, "leaf");
      else this.spawnParticle(ax, ay, rand(-34, -8), rand(8, 30), rand(2.2, 3.6), rand(3.2, 5.4), ["#E8A2B8", "#8FA998", "#B03A2E", "#E8DCC0"][Math.floor(Math.random() * 4)]!, 4, "leaf");
    }
    this.gemComboT -= dt; if (this.gemComboT <= 0) this.gemCombo = 0;
    if (this.regen > 0 && !this.playerDown) this.hp = Math.min(this.maxHp, this.hp + this.regen * dt);
    if (this.teamMode) this.comboCharge = Math.min(1, this.comboCharge + dt / 42);

    this.movePlayer(dt);
    if (this.teamMode) this.updateCompanions(dt);
    this.spawner(dt);
    this.buildGrid();
    this.updateWeapons(dt);
    this.updateEnemies(dt);
    this.updateProjectiles(dt);
    this.updateZones(dt);
    this.updateTelegraphs(dt);
    this.updatePickups(dt);
    this.updateFx(dt);
    // 8 分鐘上限：未擊敗最終 Boss 即判定敗北（一局保證 8 分鐘內分出勝負）
    if (this.time >= RUN_LIMIT_SEC && !this.over) this.loseGame(true);

    this.hudTimer -= dt;
    if (this.hudTimer <= 0) { this.hudTimer = this.quality === 2 ? 0.2 : 0.12; this.pushHud(); }
    if (this.pendingLevels > 0 && !this.over) {
      this.pendingLevels--;
      // 連線組隊不暫停全隊：升級選卡在戰鬥中進行（UI 有倒數自動選），避免卡住隊友
      if (!this.netMode) this.paused = true;
      audio.levelup();
      this.pushHud();
      this.cb.onLevelUp(this.makeChoices());
      if (this.netMode) this.netHooks?.onSharedLevelUp?.(this.level);
    }
  }

  private movePlayer(dt: number) {
    if (this.playerDown) { this.moving = false; this.camX = this.px; this.camY = this.py; return; }
    let mx = this.joyX, my = this.joyY;
    if (this.keys.has("a") || this.keys.has("arrowleft")) mx -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) mx += 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) my -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) my += 1;
    const len = Math.hypot(mx, my);
    this.moving = len > 0.12;
    if (this.moving) {
      const n = Math.min(len, 1) / (len || 1);
      this.px += mx * n * this.speed * dt;
      this.py += my * n * this.speed * dt;
      if (Math.abs(mx) > 0.1) this.facing = mx > 0 ? 1 : -1;
      this.playerMoveAngle = Math.atan2(my, mx);
      this.walkPhase += dt * 11;
      if (Math.random() < dt * 6) this.spawnParticle(this.px + rand(-8, 8), this.py + 15, rand(-14, 14), rand(-6, 4), 0.5, rand(2, 4), "rgba(255,250,235,0.5)", 0, "circle");
    }
    // 實體物件不可穿越：推出並沿邊緣滑行（樹幹/巨石/山丘/城堡城牆/營帳…需繞路）
    this.resolveScratch.x = this.px; this.resolveScratch.y = this.py;
    this.resolveEntity(this.resolveScratch, this.playerRadius());
    this.px = this.resolveScratch.x; this.py = this.resolveScratch.y;
    this.camX = this.px; this.camY = this.py;
  }

  // ---------- 生成 ----------
  private timeline(): TimelineSegment[] { return MAP_TIMELINES[this.map.id] ?? TIMELINE; }
  /** 目前怪潮段（每 30 秒一段，共 16 段 = 8 分鐘）。 */
  private segment() { const tl = this.timeline(); return Math.max(0, Math.min(Math.floor(this.time / SEGMENT_SEC) || 0, tl.length - 1)); }
  private spawner(dt: number) {
    const timeline = this.timeline();
    const tl = timeline[this.segment()]!;
    const cap = this.quality === 2 ? 170 : 205; // 場上敵人軟上限（效能＋避免密度失控）
    this.spawnAcc += tl.spawnPerSec * dt * this.map.spawnMul * (this.teamMode ? 1.42 : 1);
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.enemies.length < cap) this.spawnEnemy(this.pickEnemyDef());
    }
    // 事件
    const t = this.time;
    const ev = (key: string, at: number, fn: () => void) => {
      if (t >= at && !this.firedEvents.has(key)) { this.firedEvents.add(key); fn(); }
    };
    for (let m = 1; m < timeline.length; m++) {
      const e = timeline[m]!.event;
      if (!e || e === "boss" || e === "midboss") continue;
      ev(`ev${m}`, m * SEGMENT_SEC, () => {
        // Boss 在場時事件怪潮減半：避免中 Boss＋包圍疊加成無解局面
        const bossAlive = this.enemies.some((en) => en.boss && !en.dead);
        if (e === "ring") { this.cb.onBanner("⚠️ 敵軍包圍！", "四面八方湧來了"); this.ringSpawn(Math.round((bossAlive ? 28 : t < 90 ? 36 : 48) * (this.teamMode ? 1.25 : 1))); }
        if (e === "swarm") { this.cb.onBanner("🌊 怪潮來襲！", "撐住這一波"); const n = Math.round((bossAlive ? 32 : 56) * (this.teamMode ? 1.25 : 1)); for (let i = 0; i < n; i++) this.spawnEnemy(this.pickEnemyDef()); }
        if (e === "elite") {
          const n = t >= 360 ? 2 : 1; // 6 分鐘後雙精英，寶箱掉落加倍
          this.cb.onBanner(n > 1 ? "👑👑 雙精英敵人出現！" : "👑 精英敵人出現！", "擊敗可獲得寶箱");
          for (let i = 0; i < n; i++) this.spawnEnemy(this.pickEnemyDef(true), true);
        }
      });
    }
    ev("midboss", MIDBOSS_AT_SEC, () => {
      this.cb.onBanner(`⚔️ ${this.map.midBossName}來襲！`, this.map.midBossQuote);
      audio.boss();
      this.spawnBoss(this.map.midBoss, false);
    });
    ev("boss", BOSS_AT_SEC, () => {
      this.cb.onBanner(`👹 ${this.map.bossName} 現身！`, "8:00 前擊敗他，贏得勝利！");
      audio.boss(); this.addShake(10);
      this.spawnBoss(this.map.boss, true);
    });
    ev("warnBoss", BOSS_WARN_AT_SEC, () => this.cb.onBanner("⏰ 最終 Boss 即將到來", "30 秒後現身，收集寶石強化自己"));
    ev("warnFinal", FINAL_WARN_AT_SEC, () => this.cb.onBanner("⏰ 最後 30 秒！", "全力輸出，8:00 前擊敗最終 Boss"));
  }
  private pickEnemyDef(strong = false): EnemyDef {
    const min = this.time / 60;
    const weights = MAP_ENEMY_WEIGHTS[this.map.id];
    const weightOf = (e: EnemyDef) => e.weight * (weights?.[e.id] ?? 1);
    const pool = ENEMIES.filter((e) =>
      min >= e.unlockMin && (!strong || e.hp >= 40) &&
      (!e.maps || e.maps.includes(this.map.id)) && weightOf(e) > 0);
    // 精英池為空（開局尚無強敵解鎖）時，改選目前已解鎖的最強敵人當精英
    const list = pool.length ? pool
      : ENEMIES.filter((e) => min >= e.unlockMin && (!e.maps || e.maps.includes(this.map.id)))
          .sort((a, b) => b.hp - a.hp).slice(0, 1);
    let total = 0; for (const e of list) total += weightOf(e);
    let r = Math.random() * total;
    for (const e of list) { r -= weightOf(e); if (r <= 0) return e; }
    return list[0]!;
  }
  private spawnPos(): { x: number; y: number } {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const R = Math.hypot(w, h) / 2 + rand(16, 84);
    const a = Math.random() * TAU;
    return { x: this.px + Math.cos(a) * R, y: this.py + Math.sin(a) * R };
  }
  private ringSpawn(n: number) {
    const R = Math.max(this.canvas.clientWidth, this.canvas.clientHeight) / 2 + 60;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU;
      this.spawnEnemy(this.pickEnemyDef(), false, this.px + Math.cos(a) * R, this.py + Math.sin(a) * R);
    }
  }
  private spawnEnemy(def: EnemyDef, elite = false, x?: number, y?: number) {
    // 硬上限：包圍/怪潮/召喚等事件路徑也受控，避免敵人無上限累積（精英/Boss 不受限）
    if (!elite && this.enemies.length >= 250) return;
    const rawPos = x !== undefined && y !== undefined ? { x, y } : this.spawnPos();
    // 生成保護：敵人不生在實體物件內（就近移到空點）
    const pos = findClearPoint(this.theme(), rawPos.x, rawPos.y, def.radius * (elite ? 1.7 : 1));
    const tl = this.timeline()[this.segment()]!;
    // 精英血量：8 倍（舊版 22 倍在 8 分鐘節奏下幾乎打不死、寶箱拿不到），並封頂避免力士精英變成無敵牆
    const teamHp = this.teamMode ? 2.15 : 1;
    const hp = elite
      ? Math.min(def.hp * tl.hpMul * this.map.hpMul * 7 * teamHp, this.teamMode ? 11800 : 6500)
      : def.hp * tl.hpMul * this.map.hpMul * teamHp;
    this.enemies.push({
      id: ++this.enemySeq,
      def, x: pos.x, y: pos.y, vx: 0, vy: 0, hp, maxHp: hp,
      speed: def.speed * rand(0.88, 1.12) * (1 + this.segment() * 0.008) * (elite ? 0.92 : 1),
      // 傷害成長放緩（每段 +3%）：密度已大幅提高，單隻再疊舊版成長會中段秒死
      damage: def.damage * (1 + this.segment() * 0.03) * (elite ? 1.35 : 1) * (this.teamMode ? 0.92 : 1),
      radius: def.radius * (elite ? 1.7 : 1),
      flash: 0, phase: rand(0, TAU), touchCd: 0, shootCd: rand(1, 2.4), dashCd: rand(1.5, 3), dashT: 0,
      slowT: 0, burnT: 0, burnDps: 0, poisonT: 0, poisonDps: 0, charmedT: 0,
      elite, boss: null, skillCd: 3, skillT: 0, attackT: 0, knockX: 0, knockY: 0, dead: false, summonCd: rand(4, 7), stunT: 0, anchorX: pos.x, anchorY: pos.y, stuckT: 0, escapeT: 0, escapeSide: 1,
    });
  }
  private spawnBoss(bossId: string, isFinal: boolean) {
    const def = bossById(bossId);
    // Boss 在畫面邊緣登場（看得見登場特效），距離與原本畫面外生成相近
    const bw = this.canvas.clientWidth || 800, bh = this.canvas.clientHeight || 600;
    const ba = Math.random() * TAU;
    const br = Math.max(300, Math.min(bw, bh) / 2 + 46);
    const pos = findClearPoint(this.theme(), this.px + Math.cos(ba) * br, this.py + Math.sin(ba) * br * 0.82, def.radius);
    const mapMul = this.map.id === "hulao" && isFinal ? 1 : 1;
    const e: Enemy = {
      id: ++this.enemySeq,
      def: enemyById("brute"), x: pos.x, y: pos.y, vx: 0, vy: 0,
      hp: def.hp * mapMul * (this.teamMode ? 2.3 : 1), maxHp: def.hp * mapMul * (this.teamMode ? 2.3 : 1), speed: def.speed,
      damage: def.damage, radius: def.radius, flash: 0, phase: 0, touchCd: 0,
      shootCd: 2, dashCd: 3, dashT: 0, slowT: 0, burnT: 0, burnDps: 0,
      poisonT: 0, poisonDps: 0, charmedT: 0, elite: false, boss: def,
      skillCd: 3.2, skillT: 0, attackT: 1, knockX: 0, knockY: 0, dead: false, summonCd: 6, stunT: 0, anchorX: pos.x, anchorY: pos.y, stuckT: 0, escapeT: 0, escapeSide: 1,
    };
    (e as Enemy & { isFinal?: boolean }).isFinal = isFinal;
    this.enemies.push(e);
    if (isFinal) this.boss = e;
    // 登場演出：光柱、衝擊波、塵土與電影黑邊
    this.bossIntroT = 2.4;
    this.addShake(isFinal ? 12 : 8);
    const glow = def.visual?.glow ?? def.trim;
    this.pillars.push({ x: pos.x, y: pos.y, life: 1.15, maxLife: 1.15, color: glow, width: 64, height: 340 });
    this.rings.push({ x: pos.x, y: pos.y, radius: 16, maxRadius: 300, life: 0.8, color: glow, width: 11 });
    this.rings.push({ x: pos.x, y: pos.y, radius: 8, maxRadius: 190, life: 0.6, color: "#FFF3D6", width: 6 });
    for (let i = 0; i < 46; i++) {
      const a = Math.random() * TAU, sp = rand(50, 330);
      this.spawnParticle(pos.x, pos.y + rand(-8, 14), Math.cos(a) * sp, Math.sin(a) * sp * 0.55 - rand(20, 110), rand(0.5, 1.15), rand(3, 7.5), [glow, "#FFF3D6", "#C9B896"][i % 3]!, 240, i % 5 === 0 ? "star" : i % 3 === 0 ? "smoke" : "circle");
    }
    this.pushHud();
  }

  private buildGrid() {
    for (const arr of this.grid.values()) { arr.length = 0; if (this.gridPool.length < 400) this.gridPool.push(arr); }
    this.grid.clear();
    for (const e of this.enemies) {
      const key = `${Math.floor(e.x / 80)},${Math.floor(e.y / 80)}`;
      let arr = this.grid.get(key);
      if (!arr) { arr = this.gridPool.pop() ?? []; this.grid.set(key, arr); }
      arr.push(e);
    }
  }
  enemiesNearInto(x: number, y: number, r: number, out: Enemy[]): Enemy[] {
    out.length = 0;
    const c = 80, x0 = Math.floor((x - r) / c), x1 = Math.floor((x + r) / c);
    const y0 = Math.floor((y - r) / c), y1 = Math.floor((y + r) / c);
    for (let gx = x0; gx <= x1; gx++) for (let gy = y0; gy <= y1; gy++) {
      const arr = this.grid.get(`${gx},${gy}`);
      if (arr) for (const e of arr) if (!e.dead && dist2(x, y, e.x, e.y) <= (r + e.radius) * (r + e.radius)) out.push(e);
    }
    return out;
  }
  enemiesNear(x: number, y: number, r: number): Enemy[] {
    return this.enemiesNearInto(x, y, r, []);
  }
  nearestEnemy(x: number, y: number, maxR = 900): Enemy | null {
    let best: Enemy | null = null, bd = maxR * maxR;
    for (const e of this.enemies) {
      if (e.dead || e.charmedT > 0) continue;
      const d = dist2(x, y, e.x, e.y);
      if (d < bd) { bd = d; best = e; }
    }
    return best;
  }

  // ---------- 傷害 ----------
  damageEnemy(e: Enemy, raw: number, knock = 0, kx = 0, ky = 0, opts: { slow?: number; burn?: number; poison?: number; charm?: number; noCrit?: boolean; critBonus?: number; critMul?: number } = {}): number {
    if (e.dead) return 0;
    const crit = !opts.noCrit && Math.random() < this.crit + (opts.critBonus ?? 0);
    const dmg = raw * this.dmgMul * (crit ? (opts.critMul ?? 2) : 1) * rand(0.9, 1.1);
    e.hp -= dmg;
    e.lastHitBy = this.currentAttacker;
    this.currentAttacker.damage += dmg;
    e.flash = crit ? 0.16 : 0.12;
    if (knock > 0 && !e.boss) { const m = e.elite ? 0.3 : 1.28; e.knockX += kx * knock * m; e.knockY += ky * knock * m; }
    if (opts.slow) e.slowT = Math.max(e.slowT, opts.slow);
    if (opts.burn) { e.burnT = Math.max(e.burnT, 2.5); e.burnDps = Math.max(e.burnDps, opts.burn * this.dmgMul); }
    if (opts.poison) { e.poisonT = Math.max(e.poisonT, 3); e.poisonDps = Math.max(e.poisonDps, opts.poison * this.dmgMul); }
    if (opts.charm && !e.boss) e.charmedT = Math.max(e.charmedT, opts.charm);
    this.addText(e.x + rand(-9, 9), e.y - e.radius - 8, `${Math.round(dmg)}${crit ? "!" : ""}`, crit ? "#F07D1E" : "#FFF6E0", crit ? 27 : 17);
    if (crit) {
      audio.crit();
      this.rings.push({ x: e.x, y: e.y - e.radius * 0.4, radius: 6, maxRadius: e.radius * 2.1 + 16, life: 0.3, color: "#F8B84B", width: 4.5 });
      if (e.elite || e.boss) { this.hitstop = Math.max(this.hitstop, 0.035); this.addShake(2.6); }
    } else audio.hit();
    for (let i = 0; i < 3; i++) this.spawnParticle(e.x, e.y, rand(-90, 90), rand(-110, 20), 0.35, rand(2, 4.5), crit ? "#F2B84B" : "#E8E0C8", 260, "circle");
    // 方向性命中火花（沿擊退方向噴出）
    const sparkN = crit ? 11 : 5;
    for (let i = 0; i < sparkN; i++) {
      const spread = rand(-0.75, 0.75);
      const baseA = Math.atan2(ky, kx) + spread;
      const sp = rand(150, crit ? 380 : 300);
      this.spawnParticle(e.x, e.y - e.radius * 0.35, Math.cos(baseA) * sp, Math.sin(baseA) * sp - 36, rand(0.16, 0.34), rand(2.2, crit ? 4.6 : 3.6), crit ? "#F8D98C" : "#FFF6E0", 120, "spark");
    }
    if (crit) {
      this.spawnParticle(e.x, e.y - e.radius - 6, 0, -34, 0.5, 11, "#F2B84B", -30, "star");
      for (let i = 0; i < 6; i++) { const a = (i / 6) * TAU + rand(-0.3, 0.3); this.spawnParticle(e.x, e.y - e.radius * 0.4, Math.cos(a) * rand(90, 190), Math.sin(a) * rand(90, 190) - 30, 0.34, 3.6, "#F8D98C", 140, "spark"); }
    }
    if (e.hp <= 0) this.killEnemy(e);
    return dmg;
  }
  /** 回復玩家生命（吸血等武器用）；回傳實際回復量。 */
  healPlayer(amount: number): number {
    if (this.over || amount <= 0) return 0;
    if (this.currentCompanion) {
      const c = this.currentCompanion;
      if (c.down) return 0;
      const beforeC = c.hp;
      c.hp = Math.min(c.maxHp, c.hp + amount);
      const healedC = c.hp - beforeC;
      if (healedC >= 1) this.addText(c.x, c.y - 46, `💚 +${Math.round(healedC)}`, "#8FC97F", 16);
      return healedC;
    }
    if (this.playerDown) return 0;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    const healed = this.hp - before;
    if (healed >= 1) {
      this.addText(this.px, this.py - 46, `💚 +${Math.round(healed)}`, "#8FC97F", 16);
      for (let i = 0; i < 5; i++) this.spawnParticle(this.px + rand(-14, 14), this.py - 8, rand(-18, 18), rand(-72, -36), 0.55, 3.6, "#A8E0A0", -40, "heart");
    }
    return healed;
  }
  private killEnemy(e: Enemy) {
    if (e.dead) return;
    e.dead = true;
    this.kills++;
    (e.lastHitBy ?? this.playerStats).kills++;
    if (this.teamMode) this.comboCharge = Math.min(1, this.comboCharge + (e.boss ? 0.16 : e.elite ? 0.09 : 0.0016));
    audio.kill();
    const burst = e.boss ? 72 : e.elite ? 38 : 16;
    for (let i = 0; i < burst; i++) {
      const a = Math.random() * TAU, sp = rand(40, e.boss ? 340 : 200);
      this.spawnParticle(e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp - 40, rand(0.35, 0.8), rand(2.5, 6), [e.def.color, "#2B2620", "#B03A2E", "#FFF3D6"][i % 4]!, 320, i % 4 === 0 ? "star" : "circle");
    }
    // 擊殺消散：魂火上升 + 煙霧；精英/Boss 加衝擊波
    const soulN = e.boss ? 22 : e.elite ? 13 : 4;
    for (let i = 0; i < soulN; i++) {
      this.spawnParticle(e.x + rand(-e.radius * 0.55, e.radius * 0.55), e.y + rand(-8, 10), rand(-22, 22), rand(-118, -58), rand(0.55, 1.05), rand(4.5, e.boss ? 10 : 7.5), e.boss ? (e.boss.visual?.glow ?? "#F2C84B") : "#DFF2EE", -55, "soul");
    }
    for (let i = 0; i < (e.boss ? 14 : e.elite ? 8 : 2); i++) {
      this.spawnParticle(e.x + rand(-12, 12), e.y + rand(-6, 10), rand(-46, 46), rand(-42, -8), rand(0.55, 1.0), rand(6, 12), "rgba(238,232,216,0.75)", -26, "smoke");
    }
    // 擊殺爆墨：濃墨飛濺（水墨消散感），一般敵人也有小衝擊圈
    for (let i = 0; i < (e.boss ? 26 : e.elite ? 16 : 7); i++) {
      const a = Math.random() * TAU, sp = rand(60, e.boss ? 360 : 250);
      this.spawnParticle(e.x, e.y - 4, Math.cos(a) * sp, Math.sin(a) * sp - 70, rand(0.3, 0.7), rand(2.4, 5.4), i % 3 === 0 ? "#B03A2E" : "#2B2620", 380, "circle");
    }
    if (!e.elite && !e.boss && Math.random() < 0.4) {
      this.rings.push({ x: e.x, y: e.y, radius: 8, maxRadius: e.radius * 2.6, life: 0.32, color: "#3A332A", width: 3.5 });
    }
    if (e.elite || e.boss) {
      this.addShake(e.boss ? 16 : 7.5); this.hitstop = Math.max(this.hitstop, e.boss ? 0.16 : 0.09);
      this.rings.push({ x: e.x, y: e.y, radius: 14, maxRadius: e.boss ? 340 : 190, life: 0.65, color: e.boss ? (e.boss.visual?.glow ?? "#F2C84B") : "#F2C84B", width: e.boss ? 11 : 8 });
      if (e.boss) this.pillars.push({ x: e.x, y: e.y, life: 1.25, maxLife: 1.25, color: e.boss.visual?.glow ?? "#F2C84B", width: 72, height: 380 });
    }
    // 掉落（8 分鐘版提高：經驗寶石 ×1.3、金幣機率與面額提高，
    // 讓一局升級節奏與總收益接近舊 15 分鐘版，解鎖進度不變慢）
    // 經驗前期加成較高（幫忙成形）、後期收斂（避免等級暴衝）
    const expVal = e.boss ? 100 : e.elite ? 45 : e.def.exp * (this.time < 240 ? 1.5 : 1.15);
    this.dropPickup(e.x, e.y, "gem", expVal);
    const coinChance = e.boss ? 1 : e.elite ? 1 : 0.10;
    if (Math.random() < coinChance) this.dropPickup(e.x + rand(-14, 14), e.y + rand(-10, 10), "coin", e.boss ? 200 : e.elite ? 65 : Math.round(rand(3, 6)));
    if (e.elite || (e.boss && !(e as Enemy & { isFinal?: boolean }).isFinal)) this.dropPickup(e.x, e.y, "chest", 1);
    if (e.boss && !(e as Enemy & { isFinal?: boolean }).isFinal) audio.resumeBattleBgm();
    else if (Math.random() < 0.01) this.dropPickup(e.x, e.y, "meat", 40);
    else if (Math.random() < 0.003) this.dropPickup(e.x, e.y, "magnet", 1);
    else if (Math.random() < 0.002) this.dropPickup(e.x, e.y, "bomb", 1);
    if (e.boss && (e as Enemy & { isFinal?: boolean }).isFinal) {
      this.boss = null;
      this.winGame();
    }
    // 不在此 pushHud：擊殺頻率極高，HUD 由 hudTimer 節流更新，避免 React 重渲染風暴
  }
  private dropPickup(x: number, y: number, kind: Pickup["kind"], value: number) {
    // 寶石/金幣不撿會留在場上：總量過高時合併進同類拾取，避免無上限累積（價值不損失）
    if ((kind === "gem" || kind === "coin") && this.pickups.length > 420) {
      const g = this.pickups.find((p) => p.kind === kind);
      if (g) { g.value += value; return; }
    }
    if (this.pickups.length > 560 && kind !== "chest") return;
    // 拾取保護：寶石/寶箱不落在物件內（磁鐵吸取仍可越過物件飛向玩家）
    const clear = findClearPoint(this.theme(), x, y, kind === "chest" ? 18 : 11);
    this.pickups.push({ id: ++this.pickupSeq, x: clear.x, y: clear.y, vx: rand(-30, 30), vy: rand(-50, -10), kind, value, magnet: false, phase: rand(0, TAU) });
  }
  private hurtPlayer(raw: number) {
    if (this.iframes > 0 || this.over || this.playerDown) return;
    const dmg = Math.max(1, raw - this.armor);
    this.hp -= dmg;
    this.iframes = 0.4;
    this.hurtFlash = 1;
    this.addShake(6.5); this.hitstop = Math.max(this.hitstop, 0.04);
    audio.hurt();
    this.addText(this.px, this.py - 42, `-${Math.round(dmg)}`, "#E85D4E", 19);
    for (let i = 0; i < 8; i++) this.spawnParticle(this.px, this.py - 8, rand(-120, 120), rand(-140, 0), 0.4, rand(2, 4.5), "#E85D4E", 300, "circle");
    for (let i = 0; i < 6; i++) {
      const a = Math.random() * TAU;
      this.spawnParticle(this.px, this.py - 12, Math.cos(a) * rand(130, 240), Math.sin(a) * rand(130, 240) - 40, 0.28, 3.2, "#FFB8A8", 90, "spark");
    }
    if (this.hp <= 0) {
      if (this.teamMode && this.teamRescueLeft > 0 && this.companions.some((c) => !c.down)) {
        // 主控倒下：隊友可救援一次（靠近讀條），全隊倒下才敗北
        this.hp = 0;
        this.playerDown = true;
        this.playerReviveProg = 0;
        this.playerStats.downCount++;
        this.iframes = 999;
        this.cb.onBanner("🆘 你倒下了！", "隊友正在趕來救援，撐住！");
        audio.defeat();
        this.rings.push({ x: this.px, y: this.py, radius: 12, maxRadius: 170, life: 0.6, color: "#E85D4E", width: 8 });
        this.pushHud();
      } else if (this.reviveLeft > 0) {
        this.reviveLeft--;
        this.hp = this.maxHp * 0.5;
        this.iframes = 2.5;
        this.cb.onBanner("🕊️ 起死回生！", "以 50% 生命復活");
        audio.evolve();
        this.rings.push({ x: this.px, y: this.py, radius: 10, maxRadius: 260, life: 0.6, color: "#F2D98C", width: 8 });
        for (const e of this.enemiesNear(this.px, this.py, 260)) this.damageEnemy(e, 120, 420, (e.x - this.px) / 60, (e.y - this.py) / 60);
      } else {
        this.hp = 0;
        this.loseGame();
      }
    }
  }
  private winGame() {
    if (this.over) return;
    this.over = true; this.victory = true; this.overTimer = 2.2;
    audio.victory(); audio.stopBgm();
    this.cb.onBanner("🏆 大獲全勝！", "天下歸心，名垂青史");
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * TAU, sp = rand(60, 380);
      this.spawnParticle(this.px, this.py - 20, Math.cos(a) * sp, Math.sin(a) * sp - 120, rand(0.7, 1.6), rand(3, 6), ["#F2C84B", "#E86A92", "#7FB8A4", "#8FA8C9"][i % 4]!, 240, "rect");
    }
  }
  private loseGame(timeout = false) {
    if (this.over) return;
    this.over = true; this.victory = false; this.overTimer = 1.8;
    audio.defeat(); audio.stopBgm();
    this.addShake(12);
    if (timeout) this.cb.onBanner("⏰ 時間到！", `${this.map.bossName} 仍未倒下，本局敗北`);
    else this.cb.onBanner("💀 力戰而亡", `${this.hero.name} 的傳說到此為止…`);
  }

  // ---------- 組隊：AI 隊友 / 救援 / 合擊 ----------
  private companionRadius(c: Companion) { return 16 * (c.hero.visual?.scale ?? 1); }
  private hurtCompanion(c: Companion, raw: number) {
    if (c.iframes > 0 || c.down || this.over) return;
    const dmg = Math.max(1, raw - c.armor);
    c.hp -= dmg;
    c.iframes = 0.45;
    c.hurtFlash = 1;
    audio.hurt();
    this.addText(c.x, c.y - 42, `-${Math.round(dmg)}`, "#E85D4E", 17);
    for (let i = 0; i < 6; i++) this.spawnParticle(c.x, c.y - 8, rand(-110, 110), rand(-130, 0), 0.4, rand(2, 4.2), "#E85D4E", 300, "circle");
    if (c.hp <= 0) {
      c.hp = 0;
      c.down = true;
      c.reviveProg = 0;
      c.stats.downCount++;
      const label = c.nickname ?? c.hero.name;
      this.cb.onBanner(`🆘 ${label} 倒下了！`, "靠近他身邊救援讀條");
      this.rings.push({ x: c.x, y: c.y, radius: 12, maxRadius: 160, life: 0.6, color: "#E85D4E", width: 8 });
      audio.defeat();
      this.checkTeamWipe();
      this.pushHud();
    }
  }
  private checkTeamWipe() {
    if (this.over || !this.teamMode) return;
    const playerAlive = !this.playerDown && this.hp > 0;
    if (!playerAlive && this.companions.every((c) => c.down)) this.loseGame();
  }
  private reviveCompanion(c: Companion, rescuer: StatRef) {
    c.down = false;
    c.hp = Math.round(c.maxHp * 0.45);
    c.iframes = 2.2;
    c.reviveProg = 0;
    rescuer.rescues++;
    const label = c.nickname ?? c.hero.name;
    this.addText(c.x, c.y - 52, `💚 ${label} 站起來了！`, "#8FC97F", 19);
    this.cb.onBanner(`💚 ${label} 被救援成功！`, "以 45% 生命重返戰場");
    audio.evolve();
    this.rings.push({ x: c.x, y: c.y, radius: 10, maxRadius: 210, life: 0.6, color: "#A8E0A0", width: 8 });
    for (let i = 0; i < 16; i++) this.spawnParticle(c.x + rand(-16, 16), c.y - 10, rand(-30, 30), rand(-110, -40), 0.6, 4, "#A8E0A0", -40, "heart");
    this.pushHud();
  }
  private revivePlayer(rescuer: StatRef) {
    this.playerDown = false;
    this.teamRescueLeft = Math.max(0, this.teamRescueLeft - 1);
    this.hp = Math.round(this.maxHp * 0.42);
    this.iframes = 2.5;
    this.playerReviveProg = 0;
    rescuer.rescues++;
    this.cb.onBanner("💚 隊友把你救起來了！", "以 42% 生命重返戰場（救援機會已用完）");
    audio.evolve();
    this.rings.push({ x: this.px, y: this.py, radius: 10, maxRadius: 240, life: 0.65, color: "#A8E0A0", width: 9 });
    this.pushHud();
  }
  /** 羈絆合擊技：充能滿格施放（按鈕 / 空白鍵 / 隊友連線觸發） */
  triggerCombo(): boolean {
    if (!this.teamMode || !this.bond || this.over || this.comboCharge < 1) return false;
    if (this.netGuest) { this.netHooks?.onGuestCombo?.(); return true; } // 客人（含空白鍵）只送請求，房主權威施放
    if (this.playerDown && this.companions.every((c) => c.down)) return false;
    this.comboCharge = 0;
    this.comboCount++;
    const bond = this.bond;
    this.cb.onBanner(`${bond.icon} 合擊・${bond.comboName}！`, `羈絆「${bond.name}」${bond.buffDesc}`);
    audio.evolve(); audio.explosion(); audio.thunder();
    this.addShake(11);
    this.hitstop = Math.max(this.hitstop, 0.09);
    const actors = [...(this.playerDown ? [] : [{ x: this.px, y: this.py }]), ...this.companions.filter((c) => !c.down)];
    for (const a of actors) {
      this.pillars.push({ x: a.x, y: a.y, life: 1.15, maxLife: 1.15, color: bond.color, width: 62, height: 380 });
      this.rings.push({ x: a.x, y: a.y, radius: 14, maxRadius: 330, life: 0.7, color: bond.color, width: 10 });
      for (let i = 0; i < 22; i++) {
        const ang = Math.random() * TAU, sp = rand(70, 330);
        this.spawnParticle(a.x, a.y - 14, Math.cos(ang) * sp, Math.sin(ang) * sp - 70, rand(0.45, 0.95), rand(3, 6.5), [bond.color, "#FFF3D6", "#F2C84B"][i % 3]!, 220, i % 4 === 0 ? "star" : "circle");
      }
    }
    // 全隊合擊傷害（以隊伍中心大範圍）＋遲緩＋全隊回復
    const dmg = 150 + this.level * 24;
    const prevAttacker = this.currentAttacker;
    this.currentAttacker = this.playerStats;
    for (const e of [...this.enemies]) {
      if (e.dead || e.charmedT > 0) continue;
      const d = Math.hypot(e.x - this.px, e.y - this.py);
      if (d < 660) this.damageEnemy(e, e.boss ? dmg * 0.62 : dmg, 460, (e.x - this.px) / (d || 1), (e.y - this.py) / (d || 1), { slow: 1.3 });
    }
    this.currentAttacker = prevAttacker;
    if (!this.playerDown) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.12);
    for (const c of this.companions) if (!c.down) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.12);
    this.pushHud();
    return true;
  }
  /** 隊友自動配裝（共享等級升級時）：進化 > 補新武器（上限隨等級）> 升最低等武器 */
  private companionAutoBuild(c: Companion) {
    if (c.remote && c.connected) return; // 真人隊友自己選卡
    const evolve = c.weapons.find((w) => w.level >= 5 && !w.evolved && (this.passives.get(weaponById(w.id).pairPassive) ?? 0) > 0);
    if (evolve) {
      evolve.evolved = true;
      this.addText(c.x, c.y - 56, `🌟 ${c.hero.name} ${weaponById(evolve.id).evolveName}！`, "#F2C84B", 17);
      return;
    }
    const targetCount = Math.min(4, 1 + Math.floor(this.level / 6));
    if (c.weapons.length < targetCount) {
      const owned = new Set(c.weapons.map((w) => w.id));
      const pool = WEAPONS.filter((w) => !owned.has(w.id));
      const aoe = pool.filter((w) => w.aoe);
      const pickFrom = aoe.length && Math.random() < 0.72 ? aoe : pool;
      const pick = pickFrom[Math.floor(Math.random() * pickFrom.length)]!;
      c.weapons.push({ id: pick.id, level: 1, evolved: false, timer: 0.4, angle: 0, side: 1 });
      this.addText(c.x, c.y - 56, `${pick.icon} ${c.hero.name} 獲得${pick.name}`, "#BFE3D8", 15);
      return;
    }
    const up = [...c.weapons].filter((w) => w.level < 5).sort((a, b) => a.level - b.level)[0];
    if (up) {
      up.level++;
      this.addText(c.x, c.y - 56, `${weaponById(up.id).icon} ${c.hero.name} ${weaponById(up.id).name} Lv.${up.level}`, "#BFE3D8", 15);
    }
  }
  private updateCompanions(dt: number) {
    // 救援讀條：主控倒下由最近的存活隊友救援；隊友倒下由主控或另一名隊友救援
    if (this.playerDown) {
      const rescuer = this.companions.filter((c) => !c.down)
        .sort((a, b) => dist2(a.x, a.y, this.px, this.py) - dist2(b.x, b.y, this.px, this.py))[0];
      if (rescuer && dist2(rescuer.x, rescuer.y, this.px, this.py) < 58 * 58) {
        this.playerReviveProg += dt / 2.6;
        if (Math.random() < dt * 7) this.spawnParticle(this.px + rand(-16, 16), this.py - 12, rand(-16, 16), rand(-72, -34), 0.55, 3.8, "#A8E0A0", -40, "heart");
        if (this.playerReviveProg >= 1) this.revivePlayer(rescuer.stats);
      } else {
        this.playerReviveProg = Math.max(0, this.playerReviveProg - dt * 0.06);
      }
    }
    for (const c of this.companions) {
      if (!c.down) continue;
      let rescuerStats: StatRef | null = null;
      if (!this.playerDown && dist2(this.px, this.py, c.x, c.y) < 60 * 60) rescuerStats = this.playerStats;
      else {
        const mate = this.companions.find((o) => o !== c && !o.down && dist2(o.x, o.y, c.x, c.y) < 58 * 58);
        if (mate) rescuerStats = mate.stats;
      }
      if (rescuerStats) {
        c.reviveProg += dt / 2.3;
        if (Math.random() < dt * 7) this.spawnParticle(c.x + rand(-16, 16), c.y - 12, rand(-16, 16), rand(-72, -34), 0.55, 3.8, "#A8E0A0", -40, "heart");
        if (c.reviveProg >= 1) this.reviveCompanion(c, rescuerStats);
      } else {
        c.reviveProg = Math.max(0, c.reviveProg - dt * 0.06);
      }
    }
    for (const c of this.companions) {
      c.iframes = Math.max(0, c.iframes - dt);
      c.hurtFlash = Math.max(0, c.hurtFlash - dt * 2.4);
      c.attack = Math.max(0, c.attack - dt * 3.4);
      if (c.down) { c.moving = false; continue; }
      const cRegen = c.remote ? (c.ownPassives.get("wine_gourd") ?? 0) * 0.6 : this.regen * 0.7;
      if (cRegen > 0) c.hp = Math.min(c.maxHp, c.hp + cRegen * dt);
      this.moveCompanion(c, dt);
    }
  }
  private moveCompanion(c: Companion, dt: number) {
    let tx = this.px, ty = this.py;
    let arriveR = 24;
    let speedMul = 1;
    const remoteControlled = c.remote && c.connected && this.time - c.inputAt < 1.2;
    if (remoteControlled) {
      // 真人輸入：方向向量移動（房主權威位置）
      const len = Math.hypot(c.inputX, c.inputY);
      c.moving = len > 0.12;
      if (c.moving) {
        const n = Math.min(len, 1) / (len || 1);
        c.x += c.inputX * n * c.speed * dt;
        c.y += c.inputY * n * c.speed * dt;
        if (Math.abs(c.inputX) > 0.1) c.facing = c.inputX > 0 ? 1 : -1;
        c.walkPhase += dt * 11;
      }
      this.resolveScratch.x = c.x; this.resolveScratch.y = c.y;
      this.resolveEntity(this.resolveScratch, this.companionRadius(c));
      c.x = this.resolveScratch.x; c.y = this.resolveScratch.y;
      return;
    }
    // AI 目標優先序：救援主控 > 救援隊友（主控太遠時）> 撿寶石 > 陣型跟隨
    const downedMate = this.companions.find((o) => o !== c && o.down);
    if (this.playerDown) {
      tx = this.px; ty = this.py; arriveR = 40; speedMul = 1.18;
    } else if (downedMate && dist2(this.px, this.py, downedMate.x, downedMate.y) > 320 * 320) {
      const nearest = this.companions.filter((o) => !o.down)
        .sort((a, b) => dist2(a.x, a.y, downedMate.x, downedMate.y) - dist2(b.x, b.y, downedMate.x, downedMate.y))[0];
      if (nearest === c) { tx = downedMate.x; ty = downedMate.y; arriveR = 42; speedMul = 1.15; }
      else this.formationTarget(c, (x, y) => { tx = x; ty = y; });
    } else {
      // 寶石掃描（節流）：附近有寶石且主控較遠時順路撿
      c.gemScanT -= dt;
      if (c.gemScanT <= 0) {
        c.gemScanT = 0.18;
        c.gemTarget = null;
        let bestD = 250 * 250;
        for (const pk of this.pickups) {
          if (pk.kind !== "gem" && pk.kind !== "coin") continue;
          const d = dist2(pk.x, pk.y, c.x, c.y);
          if (d < bestD && dist2(pk.x, pk.y, this.px, this.py) > d + 60 * 60) {
            bestD = d;
            c.gemTarget = { x: pk.x, y: pk.y };
          }
        }
      }
      if (c.gemTarget && dist2(c.x, c.y, this.px, this.py) < 340 * 340) {
        tx = c.gemTarget.x; ty = c.gemTarget.y; arriveR = 18;
      } else {
        this.formationTarget(c, (x, y) => { tx = x; ty = y; });
      }
    }
    let dx = tx - c.x, dy = ty - c.y;
    const dist = Math.hypot(dx, dy);
    // 落後太遠：加速追趕；極遠（被物件/怪潮隔開）直接傳送回隊伍附近，保證不卡死
    const distToPlayer = Math.hypot(c.x - this.px, c.y - this.py);
    if (distToPlayer > 780 && !this.playerDown) {
      const pos = findClearPoint(this.theme(), this.px + (c.slot === 0 ? -70 : 70), this.py + 54, this.companionRadius(c));
      c.x = pos.x; c.y = pos.y;
      c.anchorX = c.x; c.anchorY = c.y; c.stuckT = 0;
      this.rings.push({ x: c.x, y: c.y, radius: 8, maxRadius: 90, life: 0.45, color: c.hero.visual?.glow ?? "#BFE3D8", width: 5 });
      return;
    }
    if (distToPlayer > 300) speedMul = Math.max(speedMul, 1.42);
    else if (distToPlayer > 190) speedMul = Math.max(speedMul, 1.18);
    let mvx = 0, mvy = 0;
    if (dist > arriveR) {
      mvx = (dx / dist) * c.speed * speedMul;
      mvy = (dy / dist) * c.speed * speedMul;
    }
    // 避開 Boss 大招 / 投石預警範圍
    for (const t of this.telegraphs) {
      const d = Math.hypot(c.x - t.x, c.y - t.y);
      if (d < t.radius + 26) {
        const away = (t.radius + 46 - d) / (t.radius + 46);
        mvx += ((c.x - t.x) / (d || 1)) * c.speed * 1.5 * away;
        mvy += ((c.y - t.y) / (d || 1)) * c.speed * 1.5 * away;
      }
    }
    // Boss 衝鋒時側移閃避
    if (this.boss && !this.boss.dead && this.boss.skillT > 0) {
      const d = Math.hypot(c.x - this.boss.x, c.y - this.boss.y);
      if (d < 210) {
        const side = c.slot === 0 ? 1 : -1;
        mvx += (-(c.y - this.boss.y) / (d || 1)) * c.speed * 1.25 * side;
        mvy += ((c.x - this.boss.x) / (d || 1)) * c.speed * 1.25 * side;
      }
    }
    // 敵群太密時後撤拉開（低血更積極）
    {
      let nearCount = 0, cx = 0, cy = 0;
      for (const e of this.enemiesNearInto(c.x, c.y, 62, this.scratchNear)) {
        if (e.charmedT > 0) continue;
        nearCount++; cx += e.x; cy += e.y;
      }
      const threshold = c.hp < c.maxHp * 0.35 ? 2 : 5;
      if (nearCount >= threshold) {
        cx /= nearCount; cy /= nearCount;
        const d = Math.hypot(c.x - cx, c.y - cy) || 1;
        mvx += ((c.x - cx) / d) * c.speed * 0.85;
        mvy += ((c.y - cy) / d) * c.speed * 0.85;
      }
    }
    // 防卡死側移逃逸（與敵人相同機制）
    const mvLen = Math.hypot(mvx, mvy);
    if (c.escapeT > 0) {
      c.escapeT -= dt;
      const pxn = dist > 1 ? -dy / dist : 0, pyn = dist > 1 ? dx / dist : 1;
      mvx = (pxn * c.escapeSide * 1.1 + (dist > 1 ? dx / dist : 0) * 0.25) * c.speed;
      mvy = (pyn * c.escapeSide * 1.1 + (dist > 1 ? dy / dist : 0) * 0.25) * c.speed;
      c.anchorX = c.x; c.anchorY = c.y; c.stuckT = 0;
    } else if (mvLen > c.speed * 0.4 && dist > arriveR + 40) {
      if (Math.hypot(c.x - c.anchorX, c.y - c.anchorY) > 52) {
        c.anchorX = c.x; c.anchorY = c.y; c.stuckT = 0;
      } else {
        c.stuckT += dt;
        if (c.stuckT > 1.25) {
          c.escapeT = 1.0;
          const pxn = dist > 1 ? -dy / dist : 0, pyn = dist > 1 ? dx / dist : 1;
          const clearPlus = !pointBlocked(this.theme(), c.x + pxn * 86, c.y + pyn * 86, this.companionRadius(c));
          const clearMinus = !pointBlocked(this.theme(), c.x - pxn * 86, c.y - pyn * 86, this.companionRadius(c));
          c.escapeSide = clearPlus && !clearMinus ? 1 : clearMinus && !clearPlus ? -1 : -c.escapeSide;
          c.stuckT = 0;
          c.anchorX = c.x; c.anchorY = c.y;
        }
      }
    } else {
      c.anchorX = c.x; c.anchorY = c.y; c.stuckT = 0;
    }
    // 避障繞行 + 實體碰撞（樹/巨石/城牆不可穿越）
    const finalLen = Math.hypot(mvx, mvy);
    if (finalLen > 12 && c.escapeT <= 0) {
      const avoid = steerAround(this.theme(), c.x, c.y, this.companionRadius(c), mvx / finalLen, mvy / finalLen, c.slot === 0 ? 1 : -1);
      mvx += avoid.x * c.speed * 1.25;
      mvy += avoid.y * c.speed * 1.25;
    }
    c.moving = Math.hypot(mvx, mvy) > 24;
    if (c.moving) {
      c.x += mvx * dt;
      c.y += mvy * dt;
      c.walkPhase += dt * 11;
      if (Math.abs(mvx) > 18) c.facing = mvx > 0 ? 1 : -1;
    }
    this.resolveScratch.x = c.x; this.resolveScratch.y = c.y;
    this.resolveEntity(this.resolveScratch, this.companionRadius(c));
    c.x = this.resolveScratch.x; c.y = this.resolveScratch.y;
    // 面向最近敵人（攻擊姿勢方向）
    const near = this.nearestEnemy(c.x, c.y, 430);
    if (near && Math.abs(near.x - c.x) > 14) c.facing = near.x > c.x ? 1 : -1;
  }
  private formationTarget(c: Companion, set: (x: number, y: number) => void) {
    // 陣型：主控移動方向後方左右 0.72 rad、距離 96（三角陣）
    const back = this.playerMoveAngle + Math.PI + (c.slot === 0 ? -0.72 : 0.72);
    set(this.px + Math.cos(back) * 96, this.py + Math.sin(back) * 96);
  }
  /** 以隊友為施放者執行武器行為：暫時切換座標/屬性，行為函式原封不動重用 */
  private withCompanion(c: Companion, fn: () => void) {
    const saved = {
      px: this.px, py: this.py, facing: this.facing, dmgMul: this.dmgMul, crit: this.crit,
      cdMul: this.cdMul, areaMul: this.areaMul, heroAttack: this.heroAttack,
      attacker: this.currentAttacker, companion: this.currentCompanion,
    };
    this.px = c.x; this.py = c.y; this.facing = c.facing;
    this.dmgMul = c.dmgMul; this.crit = c.crit; this.cdMul = c.cdMul; this.areaMul = c.areaMul;
    this.heroAttack = c.attack;
    this.currentAttacker = c.stats;
    this.currentCompanion = c;
    try { fn(); } finally {
      c.x = this.px; c.y = this.py; c.facing = this.facing; c.attack = this.heroAttack;
      this.px = saved.px; this.py = saved.py; this.facing = saved.facing;
      this.dmgMul = saved.dmgMul; this.crit = saved.crit; this.cdMul = saved.cdMul;
      this.areaMul = saved.areaMul; this.heroAttack = saved.heroAttack;
      this.currentAttacker = saved.attacker; this.currentCompanion = saved.companion;
    }
  }
  private makeResult(): RunResult {
    const base: RunResult = {
      victory: this.victory, time: Math.floor(this.time), kills: this.kills,
      level: this.level, coins: this.coins, heroId: this.hero.id, mapId: this.map.id,
    };
    if (!this.teamMode) return base;
    const members: MemberResult[] = [
      { heroId: this.hero.id, name: this.hero.name, icon: this.hero.icon, isPlayer: true, kills: this.playerStats.kills, damage: Math.round(this.playerStats.damage), rescues: this.playerStats.rescues, downCount: this.playerStats.downCount },
      ...this.companions.map((c) => ({
        heroId: c.hero.id, name: c.nickname ? `${c.nickname}（${c.hero.name}）` : c.hero.name, icon: c.hero.icon, isPlayer: false,
        kills: c.stats.kills, damage: Math.round(c.stats.damage), rescues: c.stats.rescues, downCount: c.stats.downCount,
      })),
    ];
    return {
      ...base, team: true, bondName: this.bond?.name, comboCount: this.comboCount,
      rescues: members.reduce((a, m) => a + m.rescues, 0), members,
    };
  }

  // ---------- 敵人 AI ----------
  private updateEnemies(dt: number) {
    for (const e of this.enemies) {
      if (e.dead) continue;
      e.flash = Math.max(0, e.flash - dt);
      e.attackT = Math.max(0, e.attackT - dt * 3.1);
      e.touchCd = Math.max(0, e.touchCd - dt);
      e.phase += dt * (e.speed / 9);
      // 持續傷害
      if (e.burnT > 0) { e.burnT -= dt; e.hp -= e.burnDps * dt; if (Math.random() < dt * 8) this.spawnParticle(e.x + rand(-8, 8), e.y - 6, rand(-15, 15), rand(-70, -35), 0.4, rand(3, 6), "#F28C4B", -60, "circle"); if (e.hp <= 0) { this.killEnemy(e); continue; } }
      if (e.poisonT > 0) { e.poisonT -= dt; e.hp -= e.poisonDps * dt; if (Math.random() < dt * 5) this.spawnParticle(e.x + rand(-8, 8), e.y - 10, rand(-12, 12), rand(-45, -20), 0.5, rand(3, 5), "#8FC97F", -40, "circle"); if (e.hp <= 0) { this.killEnemy(e); continue; } }
      e.slowT = Math.max(0, e.slowT - dt);
      e.charmedT = Math.max(0, e.charmedT - dt);

      // 目標：被魅惑時攻擊其他敵人；組隊時追最近的存活隊員（略偏好主控，Boss 只追主控）
      let tx = this.px, ty = this.py;
      let targetCompanion: Companion | null = null;
      if (this.teamMode && e.charmedT <= 0 && !e.boss) {
        let bestD = this.playerDown ? Infinity : dist2(e.x, e.y, this.px, this.py) * 0.68;
        for (const c of this.companions) {
          if (c.down) continue;
          const d = dist2(e.x, e.y, c.x, c.y);
          if (d < bestD) { bestD = d; targetCompanion = c; tx = c.x; ty = c.y; }
        }
        if (this.playerDown && !targetCompanion) { tx = e.x; ty = e.y; }
      }
      if (e.charmedT > 0) {
        let best: Enemy | null = null, bd = 420 * 420;
        for (const o of this.enemiesNearInto(e.x, e.y, 420, this.scratchNear)) {
          if (o === e || o.dead || o.charmedT > 0) continue;
          const d = dist2(e.x, e.y, o.x, o.y);
          if (d < bd) { bd = d; best = o; }
        }
        if (best) {
          tx = best.x; ty = best.y;
          if (bd < (e.radius + best.radius + 6) ** 2 && e.touchCd <= 0) {
            e.touchCd = 0.7; e.attackT = 1;
            best.hp -= e.damage * 2.2; best.flash = 0.09;
            this.addText(best.x, best.y - best.radius - 6, `${Math.round(e.damage * 2.2)}`, "#F2A0C0", 14);
            if (best.hp <= 0) this.killEnemy(best);
          }
        } else { tx = e.x; ty = e.y; }
      }
      const dx = tx - e.x, dy = ty - e.y;
      const d = Math.hypot(dx, dy) || 1;
      const slowMul = e.slowT > 0 ? 0.45 : 1;
      let mvx = (dx / d) * e.speed * slowMul;
      let mvy = (dy / d) * e.speed * slowMul;

      const beh = e.boss ? "chase" : e.def.behavior;
      if (beh === "shooter" || beh === "lobber" || beh === "summoner") {
        const want = beh === "shooter" ? 250 : 290;
        if (d < want - 30) { mvx = -mvx; mvy = -mvy; }
        else if (d < want + 40) { mvx *= 0.25; mvy *= 0.25; }
        e.shootCd -= dt;
        if (e.shootCd <= 0 && d < 520 && e.charmedT <= 0) {
          e.attackT = 1;
          if (beh === "shooter") { e.shootCd = rand(2.2, 3); this.enemyShoot(e, 235, tx, ty); }
          else if (beh === "lobber") { e.shootCd = rand(3, 4); this.telegraphs.push({ x: tx + rand(-30, 30), y: ty + rand(-30, 30), radius: 62, t: 0, maxT: 1.05, dmg: e.damage * 1.3, kind: "rock" }); }
          else { e.shootCd = rand(5, 7); for (let i = 0; i < 3; i++) this.spawnEnemy(enemyById("yellow"), false, e.x + rand(-46, 46), e.y + rand(-46, 46)); this.rings.push({ x: e.x, y: e.y, radius: 8, maxRadius: 70, life: 0.45, color: "#B8A2E8", width: 4 }); }
        }
      } else if (beh === "zigzag") {
        const pxn = -dy / d, pyn = dx / d;
        const w = Math.sin(this.time * 5 + e.phase) * 0.85;
        mvx += pxn * e.speed * w; mvy += pyn * e.speed * w;
      } else if (beh === "dasher") {
        e.dashCd -= dt;
        if (e.dashT > 0) { e.dashT -= dt; mvx = e.vx; mvy = e.vy; if (Math.random() < dt * 20) this.spawnParticle(e.x, e.y + 8, rand(-20, 20), rand(-10, 10), 0.35, 4, "rgba(200,180,150,0.6)", 0, "circle"); }
        else if (e.dashCd <= 0 && d < 340 && d > 90 && e.charmedT <= 0) {
          e.dashCd = rand(2.6, 3.6); e.dashT = 0.42; e.attackT = 1;
          e.vx = (dx / d) * 460; e.vy = (dy / d) * 460;
          audio.slash();
        }
      } else if (beh === "brute") {
        e.shootCd -= dt;
        if (e.shootCd <= 0 && d < 130 && e.charmedT <= 0) {
          e.shootCd = 2.6; e.attackT = 1;
          this.telegraphs.push({ x: e.x, y: e.y, radius: 105, t: 0, maxT: 0.75, dmg: e.damage * 1.4, kind: "slam" });
        }
      }
      if (e.boss) this.bossAI(e, dt, d, dx, dy);
      // 撞牆暈眩中：停步（Boss 衝鋒/突進撞上實體物件的懲罰窗口）
      if (e.stunT > 0) { e.stunT -= dt; mvx = 0; mvy = 0; }
      // 防卡死：想移動卻長時間沒位移（物件夾角/怪群擠壓）→ 側移逃逸繞開
      {
        const intended = Math.hypot(mvx, mvy);
        const trying = intended > e.speed * 0.45 && d > e.radius + 64 &&
          e.dashT <= 0 && e.skillT <= 0 && e.stunT <= 0;
        if (e.escapeT > 0) {
          e.escapeT -= dt;
          const pxn = -dy / d, pyn = dx / d;
          mvx = (pxn * e.escapeSide * 1.12 + (dx / d) * 0.22) * e.speed * slowMul;
          mvy = (pyn * e.escapeSide * 1.12 + (dy / d) * 0.22) * e.speed * slowMul;
          e.anchorX = e.x; e.anchorY = e.y; e.stuckT = 0;
        } else if (trying) {
          if (Math.hypot(e.x - e.anchorX, e.y - e.anchorY) > 52) {
            e.anchorX = e.x; e.anchorY = e.y; e.stuckT = 0;
          } else {
            e.stuckT += dt;
            if (e.stuckT > 1.35) {
              e.escapeT = 1.05;
              // 逃逸方向選有空隙的一邊（兩邊都通/都堵時交替）
              const pxn = -dy / d, pyn = dx / d;
              const clearPlus = !pointBlocked(this.theme(), e.x + pxn * 86, e.y + pyn * 86, e.radius);
              const clearMinus = !pointBlocked(this.theme(), e.x - pxn * 86, e.y - pyn * 86, e.radius);
              e.escapeSide = clearPlus && !clearMinus ? 1 : clearMinus && !clearPlus ? -1 : -e.escapeSide;
              e.stuckT = 0;
              e.anchorX = e.x; e.anchorY = e.y;
            }
          }
        } else {
          e.anchorX = e.x; e.anchorY = e.y; e.stuckT = 0;
        }
      }
      // 分離（避免完全重疊）
      const near = this.enemiesNearInto(e.x, e.y, e.radius + 14, this.scratchNear);
      for (const o of near) {
        if (o === e) continue;
        const sx = e.x - o.x, sy = e.y - o.y;
        const sd = Math.hypot(sx, sy);
        if (sd > 0.1 && sd < e.radius + o.radius) { mvx += (sx / sd) * 46; mvy += (sy / sd) * 46; }
      }
      // 避障繞行：前方有實體物件時切線轉向繞邊緣走，不頂牆卡死
      // （突進/Boss 衝鋒中不轉向，撞上高物會暈眩，見下方）
      const mvLen = Math.hypot(mvx, mvy);
      if (mvLen > 12 && e.dashT <= 0 && e.skillT <= 0 && e.stunT <= 0 && e.escapeT <= 0) {
        const avoid = steerAround(this.theme(), e.x, e.y, e.radius, mvx / mvLen, mvy / mvLen, Math.sin(e.phase) >= 0 ? 1 : -1);
        mvx += avoid.x * e.speed * 1.3;
        mvy += avoid.y * e.speed * 1.3;
      }
      e.x += (mvx + e.knockX) * dt;
      e.y += (mvy + e.knockY) * dt;
      e.knockX *= Math.pow(0.0018, dt); e.knockY *= Math.pow(0.0018, dt);
      // 實體物件不可穿越：推出滑牆（含擊退推入的情況）
      this.resolveScratch.x = e.x; this.resolveScratch.y = e.y;
      const hit = this.resolveEntity(this.resolveScratch, e.radius);
      e.x = this.resolveScratch.x; e.y = this.resolveScratch.y;
      if (hit.hit && hit.depth > 2.5) {
        if (e.boss && e.skillT > 0 && hit.hitHigh) {
          // Boss 衝鋒撞上城牆/山丘/巨石：停頓暈眩 + 震動 + 塵土（輸出窗口）
          e.skillT = 0; e.stunT = 1.15; e.skillCd = Math.max(e.skillCd, 1.7);
          e.vx = 0; e.vy = 0;
          this.addShake(9); this.hitstop = Math.max(this.hitstop, 0.05);
          audio.explosion();
          this.addText(e.x, e.y - e.radius - 36, "💥 撞牆暈眩！", "#F2C84B", 21);
          this.rings.push({ x: e.x, y: e.y, radius: 14, maxRadius: 150, life: 0.45, color: "#C9B896", width: 8 });
          for (let i = 0; i < 22; i++) {
            const a = Math.random() * TAU, sp = rand(50, 260);
            this.spawnParticle(e.x, e.y + rand(-8, 14), Math.cos(a) * sp, Math.sin(a) * sp * 0.5 - rand(20, 90), rand(0.4, 0.9), rand(3, 7), ["#C9B896", "#E8DCC0", "#8A7A5F"][i % 3]!, 260, i % 3 === 0 ? "rect" : "circle");
          }
        } else if (e.dashT > 0) {
          // 突進敵人撞牆：中斷突進、短暫暈眩
          e.dashT = 0; e.stunT = Math.max(e.stunT, 0.38);
          for (let i = 0; i < 8; i++) {
            this.spawnParticle(e.x, e.y + rand(-6, 10), rand(-90, 90), rand(-80, -10), 0.4, rand(2.5, 5), "#C9B896", 240, "circle");
          }
        }
      }
      // 接觸傷害（主控與隊友都算）
      if (e.charmedT <= 0 && e.touchCd <= 0) {
        if (!this.playerDown && dist2(e.x, e.y, this.px, this.py) < (e.radius + this.playerRadius()) ** 2) {
          e.touchCd = 0.65; e.attackT = 1;
          this.hurtPlayer(e.damage);
        } else if (this.teamMode) {
          for (const c of this.companions) {
            if (c.down) continue;
            if (dist2(e.x, e.y, c.x, c.y) < (e.radius + this.companionRadius(c)) ** 2) {
              e.touchCd = 0.65; e.attackT = 1;
              this.hurtCompanion(c, e.damage);
              break;
            }
          }
        }
      }
      // 太遠的敵人回收到玩家附近（保持壓力）
      if (!e.boss && dist2(e.x, e.y, this.px, this.py) > 1500 * 1500) {
        const raw = this.spawnPos();
        const pos = findClearPoint(this.theme(), raw.x, raw.y, e.radius);
        e.x = pos.x; e.y = pos.y;
      }
    }
    let ew = 0;
    for (let i = 0; i < this.enemies.length; i++) { const e = this.enemies[i]!; if (!e.dead) this.enemies[ew++] = e; }
    this.enemies.length = ew;
  }
  private enemyShoot(e: Enemy, speed: number, tx = this.px, ty = this.py) {
    const a = Math.atan2(ty - e.y, tx - e.x) + rand(-0.06, 0.06);
    // 出箭火花：混戰中也能注意到射手位置
    for (let i = 0; i < 4; i++) this.spawnParticle(e.x, e.y - 8, Math.cos(a) * rand(40, 110) + rand(-26, 26), Math.sin(a) * rand(40, 110) + rand(-26, 26), 0.22, 3.2, "#FF8A3D", 0, "spark");
    this.eProjectiles.push({
      x: e.x, y: e.y - 8, vx: Math.cos(a) * speed, vy: Math.sin(a) * speed,
      dmg: e.damage, radius: 7, pierce: 0, life: 3.2, kind: "arrow", color: "#FF5A2A",
      knock: 0, homing: 0, slow: 0, burn: 0, charm: false, hitSet: new Set(), angle: a, spin: 0, friendly: false, critBonus: 0, critMul: 2,
    });
  }
  private bossAI(e: Enemy, dt: number, d: number, dx: number, dy: number) {
    const def = e.boss!;
    e.skillCd -= dt;
    if (e.skillT > 0) { // 衝鋒中
      e.skillT -= dt;
      e.x += e.vx * dt; e.y += e.vy * dt;
      if (Math.random() < dt * 30) this.spawnParticle(e.x + rand(-20, 20), e.y + rand(-10, 16), rand(-30, 30), rand(-30, 10), 0.4, rand(4, 8), "rgba(210,190,160,0.7)", 0, "circle");
      return;
    }
    if (e.skillCd > 0) return;
    const enraged = e.hp < e.maxHp * 0.35;
    e.skillCd = enraged ? rand(2.2, 3) : rand(3.2, 4.4);
    const skill = def.skills[Math.floor(Math.random() * def.skills.length)]!;
    e.attackT = 1;
    if (skill === "charge" && d > 120) {
      this.addText(e.x, e.y - e.radius - 34, "💢 衝鋒！", "#E85D4E", 20);
      const a = Math.atan2(dy, dx);
      e.vx = Math.cos(a) * 430; e.vy = Math.sin(a) * 430; e.skillT = 0.65;
      audio.slash(); this.addShake(4);
    } else if (skill === "barrage") {
      this.addText(e.x, e.y - e.radius - 34, "🏹 萬箭齊發！", "#E85D4E", 20);
      const n = enraged ? 22 : 15;
      const base = Math.random() * TAU;
      for (let i = 0; i < n; i++) {
        const a = base + (i / n) * TAU;
        this.eProjectiles.push({ x: e.x, y: e.y - 14, vx: Math.cos(a) * 215, vy: Math.sin(a) * 215, dmg: e.damage * 0.8, radius: 8, pierce: 0, life: 3.4, kind: "fireball", color: "#FF6A2A", knock: 0, homing: 0, slow: 0, burn: 0, charm: false, hitSet: new Set(), angle: a, spin: 0, friendly: false, critBonus: 0, critMul: 2 });
      }
      audio.explosion();
      this.rings.push({ x: e.x, y: e.y, radius: 18, maxRadius: 170, life: 0.5, color: "#F28C4B", width: 8 });
      for (let i = 0; i < 18; i++) {
        const a = Math.random() * TAU;
        this.spawnParticle(e.x, e.y - 16, Math.cos(a) * rand(90, 220), Math.sin(a) * rand(90, 220) - 30, 0.38, 3.4, "#F8D98C", 60, "spark");
      }
    } else if (skill === "summon") {
      this.addText(e.x, e.y - e.radius - 34, "📣 召喚援軍！", "#E85D4E", 20);
      for (let i = 0; i < (enraged ? 9 : 6); i++) {
        const a = (i / 6) * TAU;
        const sx2 = e.x + Math.cos(a) * 110, sy2 = e.y + Math.sin(a) * 110;
        this.spawnEnemy(this.pickEnemyDef(), false, sx2, sy2);
        this.rings.push({ x: sx2, y: sy2, radius: 6, maxRadius: 52, life: 0.5, color: def.visual?.glow ?? "#C65D4E", width: 4.5 });
        for (let k = 0; k < 5; k++) this.spawnParticle(sx2 + rand(-12, 12), sy2 + 8, rand(-18, 18), rand(-95, -45), 0.6, 4.6, def.visual?.glow ?? "#C65D4E", -40, "soul");
      }
      this.rings.push({ x: e.x, y: e.y, radius: 12, maxRadius: 150, life: 0.55, color: "#C65D4E", width: 6 });
    } else { // slam
      this.addText(e.x, e.y - e.radius - 34, "💥 泰山壓頂！", "#E85D4E", 20);
      this.telegraphs.push({ x: e.x, y: e.y, radius: 175, t: 0, maxT: 0.85, dmg: e.damage * 1.5, kind: "slam" });
      const slamTarget = this.playerDown ? this.companions.find((c) => !c.down) : null;
      this.telegraphs.push({ x: slamTarget ? slamTarget.x : this.px, y: slamTarget ? slamTarget.y : this.py, radius: 95, t: 0, maxT: 1.0, dmg: e.damage * 1.3, kind: "rock" });
    }
  }

  // ---------- 武器 ----------
  fire(opts: Partial<Projectile> & { x: number; y: number; angle: number; speed: number; dmg: number; kind: string; color: string }) {
    if (this.projectiles.length > 460) return;
    if (dist2(opts.x, opts.y, this.px, this.py) < 90 * 90) this.heroAttack = Math.max(this.heroAttack, 0.88);
    this.projectiles.push({
      x: opts.x, y: opts.y, vx: Math.cos(opts.angle) * opts.speed, vy: Math.sin(opts.angle) * opts.speed,
      dmg: opts.dmg, radius: opts.radius ?? 12, pierce: opts.pierce ?? 0, life: opts.life ?? 1.6,
      kind: opts.kind, color: opts.color, knock: opts.knock ?? 120, homing: opts.homing ?? 0,
      slow: opts.slow ?? 0, burn: opts.burn ?? 0, charm: opts.charm ?? false,
      hitSet: new Set(), angle: opts.angle, spin: opts.spin ?? 0, friendly: true,
      critBonus: opts.critBonus ?? 0, critMul: opts.critMul ?? 2,
      owner: this.currentAttacker,
    });
  }
  slashArc(angle: number, arc: number, radius: number, dmg: number, knock: number, color: string, opts: { slow?: number; burn?: number; charm?: number; critBonus?: number } = {}): number {
    this.heroAttack = 1;
    this.slashes.push({ x: this.px, y: this.py, angle, arc, radius, life: 0.3, maxLife: 0.3, color });
    // 揮砍殘影（第二道較小較淡的軌跡，強化揮擊速度感）
    this.slashes.push({ x: this.px, y: this.py, angle: angle - 0.32, arc: arc * 0.92, radius: radius * 0.86, life: 0.2, maxLife: 0.2, color });
    audio.slash();
    // 刃口粒子沿弧噴出
    for (let i = 0; i < 7; i++) {
      const a = angle + (Math.random() - 0.5) * arc;
      this.spawnParticle(this.px + Math.cos(a) * radius * rand(0.72, 0.98), this.py + Math.sin(a) * radius * rand(0.72, 0.98),
        Math.cos(a) * rand(60, 170), Math.sin(a) * rand(60, 170) - 24, 0.3, 3.2, color, 60, "spark");
    }
    let total = 0;
    let hitCount = 0;
    for (const e of this.enemiesNear(this.px, this.py, radius)) {
      if (e.charmedT > 0) continue;
      // 高物（城牆/山丘/巨石）擋斬擊視線；低矮物件可越過
      if (segmentBlocked(this.theme(), this.px, this.py, e.x, e.y, "high")) continue;
      let da = Math.atan2(e.y - this.py, e.x - this.px) - angle;
      while (da > Math.PI) da -= TAU; while (da < -Math.PI) da += TAU;
      if (Math.abs(da) <= arc / 2 + Math.atan2(e.radius, Math.max(30, Math.hypot(e.x - this.px, e.y - this.py)))) {
        const d = Math.hypot(e.x - this.px, e.y - this.py) || 1;
        total += this.damageEnemy(e, dmg, knock, (e.x - this.px) / d, (e.y - this.py) / d, opts);
        hitCount++;
      }
    }
    // 群體命中回饋：打中越多，震動與頓幀越明顯（有上限，不干擾操作）
    if (hitCount >= 12) { this.addShake(5); this.hitstop = Math.max(this.hitstop, 0.028); }
    else if (hitCount >= 6) this.addShake(3);
    return total;
  }
  explodeAt(x: number, y: number, radius: number, dmg: number, color: string, knock = 260, opts: { burn?: number; slow?: number; exclude?: Enemy } = {}) {
    audio.explosion();
    this.addShake(Math.min(7, 2.6 + radius / 34));
    this.rings.push({ x, y, radius: 10, maxRadius: radius, life: 0.36, color, width: 10 });
    this.rings.push({ x, y, radius: 6, maxRadius: radius * 0.62, life: 0.28, color: "#FFF3D6", width: 6 });
    for (let i = 0; i < 30; i++) {
      const a = Math.random() * TAU, sp = rand(50, 300);
      this.spawnParticle(x, y, Math.cos(a) * sp, Math.sin(a) * sp - 50, rand(0.3, 0.65), rand(3, 7), [color, "#F2C84B", "#FFF3D6"][i % 3]!, 200, "circle");
    }
    let hitCount = 0;
    for (const e of this.enemiesNear(x, y, radius)) {
      if (e.charmedT > 0 || e === opts.exclude) continue;
      // 爆炸被高物遮擋的敵人不受傷（躲城牆後有效，低矮物件擋不住）
      if (segmentBlocked(this.theme(), x, y, e.x, e.y, "high")) continue;
      const d = Math.hypot(e.x - x, e.y - y) || 1;
      this.damageEnemy(e, dmg, knock, (e.x - x) / d, (e.y - y) / d, { burn: opts.burn, slow: opts.slow });
      hitCount++;
    }
    if (hitCount >= 8) this.hitstop = Math.max(this.hitstop, 0.03);
  }

  /** 火雨流星落地：範圍爆裂＋點燃；進化版（burn>0）留下燃燒火海 */
  private meteorExplode(p: Projectile) {
    const radius = (p.spin > 0 ? p.spin : 84) * this.areaMul;
    this.explodeAt(p.x, p.y, radius, p.dmg, "#F28C4B", 320, { burn: 16 });
    if (p.burn > 0) {
      this.zones.push({ owner: p.owner, x: p.x, y: p.y, radius: radius * 0.82, dps: p.burn, life: 2.6, kind: "fire", tick: 0 });
    }
  }

  private updateWeapons(dt: number) {
    if (!this.playerDown) {
      for (const w of this.weapons) {
        w.timer -= dt;
        const behavior = WEAPON_BEHAVIORS[w.id];
        if (behavior) behavior(this, w, dt);
      }
    }
    // 隊友武器（AI 與真人隊友皆由房主模擬，粒子/投射物共用上限）
    for (const c of this.companions) {
      if (c.down) continue;
      this.withCompanion(c, () => {
        for (const w of c.weapons) {
          w.timer -= dt;
          const behavior = WEAPON_BEHAVIORS[w.id];
          if (behavior) behavior(this, w, dt);
        }
      });
    }
  }

  // ---------- 投射物 / 區域 / 預警 ----------
  /** 投射物被哪種高度的物件擋下：箭矢被樹幹、營帳與高物擋（躲物件後可避箭）；
   *  槍影/風刃/雙環/騎兵/火球只被高物（城牆/山丘/巨石）擋；
   *  拋射（石彈/火雨）與魅惑越過一切。 */
  private projectileBlockHeight(kind: string): ObstacleHeight | null {
    switch (kind) {
      case "arrow": return "mid";
      case "spear": case "lance": case "wind": case "ring": case "horse": case "fireball": return "high";
      default: return null; // bomb / meteor / heart：拋射或魔法，越過物件
    }
  }
  private projectileImpactFx(p: Projectile) {
    const n = p.kind === "horse" ? 16 : 7;
    for (let i = 0; i < n; i++) {
      this.spawnParticle(p.x, p.y + rand(-6, 8), rand(-110, 110), rand(-110, -10), rand(0.3, 0.6), rand(2.5, 5.5),
        ["#C9B896", "#E8DCC0", "#FFF3D6"][i % 3]!, 280, i % 3 === 0 ? "spark" : "circle");
    }
    if (p.kind === "horse") { this.addShake(3.5); audio.hit(); }
  }
  private updateProjectiles(dt: number) {
    for (const p of this.projectiles) {
      p.life -= dt;
      const ox = p.x, oy = p.y;
      if (p.homing > 0) {
        const t = this.nearestEnemy(p.x, p.y, 460);
        if (t) {
          const want = Math.atan2(t.y - p.y, t.x - p.x);
          let da = want - p.angle;
          while (da > Math.PI) da -= TAU; while (da < -Math.PI) da += TAU;
          p.angle += Math.max(-p.homing * dt, Math.min(p.homing * dt, da));
          const sp = Math.hypot(p.vx, p.vy);
          p.vx = Math.cos(p.angle) * sp; p.vy = Math.sin(p.angle) * sp;
        }
      }
      p.x += p.vx * dt; p.y += p.vy * dt;
      if (p.kind === "heart" && Math.random() < dt * 14) this.spawnParticle(p.x, p.y, rand(-16, 16), rand(-30, -8), 0.5, 4, "#F2A0C0", 0, "heart");
      if (p.kind === "spear" && Math.random() < dt * 20) this.spawnParticle(p.x, p.y, rand(-12, 12), rand(-12, 12), 0.28, 3, "rgba(190,220,240,0.8)", 0, "circle");
      if (p.kind === "meteor" && Math.random() < dt * 30) this.spawnParticle(p.x + rand(-8, 8), p.y - rand(0, 18), rand(-24, 24), rand(-70, -20), 0.42, rand(3.5, 6.5), "#F28C4B", -30, "circle");
      if (p.life <= 0) {
        if (p.kind === "meteor") {
          const prevAtk2 = this.currentAttacker;
          if (p.owner) this.currentAttacker = p.owner;
          this.meteorExplode(p);
          this.currentAttacker = prevAtk2;
        }
        continue;
      }
      // 實體物件擋投射物（依類型與物件高度判定）
      const blockH = this.projectileBlockHeight(p.kind);
      if (blockH && segmentBlocked(this.theme(), ox, oy, p.x, p.y, blockH, 2)) {
        p.life = 0;
        this.projectileImpactFx(p);
        continue;
      }
      for (const e of this.enemiesNear(p.x, p.y, p.radius + 6)) {
        if (p.hitSet.has(e) || e.charmedT > 0) continue;
        p.hitSet.add(e);
        const prevAtk = this.currentAttacker;
        if (p.owner) this.currentAttacker = p.owner;
        if (p.kind === "bomb") { p.life = 0; this.explodeAt(p.x, p.y, 108 * this.areaMul, p.dmg * 0.95, "#F28C4B"); this.currentAttacker = prevAtk; break; }
        if (p.kind === "meteor") { p.life = 0; this.meteorExplode(p); this.currentAttacker = prevAtk; break; }
        const d = Math.hypot(e.x - p.x, e.y - p.y) || 1;
        this.damageEnemy(e, p.dmg, p.knock, (e.x - p.x) / d, (e.y - p.y) / d, {
          slow: p.slow || undefined, burn: p.burn || undefined, charm: p.charm ? 3.2 : undefined,
          critBonus: p.critBonus || undefined, critMul: p.critMul,
        });
        // 濺射（spin = 濺射半徑）：連弩進化/寶雕弓/龍膽槍進化命中時波及周邊
        if (p.spin > 0) this.explodeAt(p.x, p.y, p.spin * this.areaMul, p.dmg * 0.45, p.color, 170, { exclude: e });
        this.currentAttacker = prevAtk;
        if (p.pierce > 0) p.pierce--;
        else { p.life = 0; break; }
      }
    }
    { let w = 0; for (let i = 0; i < this.projectiles.length; i++) { const p = this.projectiles[i]!; if (p.life > 0) this.projectiles[w++] = p; } this.projectiles.length = w; }
    for (const p of this.eProjectiles) {
      p.life -= dt;
      const ox = p.x, oy = p.y;
      p.x += p.vx * dt; p.y += p.vy * dt;
      // 敵箭被樹幹/營帳/城牆擋下、火球被高物擋下：躲物件後可避箭
      const blockH = this.projectileBlockHeight(p.kind);
      if (p.life > 0 && blockH && segmentBlocked(this.theme(), ox, oy, p.x, p.y, blockH, 2)) {
        p.life = 0;
        this.projectileImpactFx(p);
        continue;
      }
      if (p.life > 0 && !this.playerDown && dist2(p.x, p.y, this.px, this.py - 8) < (p.radius + this.playerRadius() - 1) ** 2) {
        p.life = 0;
        this.hurtPlayer(p.dmg);
      } else if (p.life > 0 && this.teamMode) {
        for (const c of this.companions) {
          if (c.down) continue;
          if (dist2(p.x, p.y, c.x, c.y - 8) < (p.radius + this.companionRadius(c) - 1) ** 2) {
            p.life = 0;
            this.hurtCompanion(c, p.dmg);
            break;
          }
        }
      }
    }
    { let w = 0; for (let i = 0; i < this.eProjectiles.length; i++) { const p = this.eProjectiles[i]!; if (p.life > 0) this.eProjectiles[w++] = p; } this.eProjectiles.length = w; }
    if (this.eProjectiles.length > 240) this.eProjectiles.splice(0, this.eProjectiles.length - 240);
  }
  private updateZones(dt: number) {
    for (const z of this.zones) {
      z.life -= dt; z.tick -= dt;
      if (z.tick <= 0) {
        z.tick = 0.34;
        const prevZoneAtk = this.currentAttacker;
        if (z.owner) this.currentAttacker = z.owner;
        for (const e of this.enemiesNear(z.x, z.y, z.radius)) {
          if (e.charmedT > 0) continue;
          // 區域效果被高物遮擋處不生效（落雷自天而降除外）；低矮物件可越過
          if (z.kind !== "storm" && segmentBlocked(this.theme(), z.x, z.y, e.x, e.y, "high")) continue;
          if (z.kind === "poison") this.damageEnemy(e, z.dps * 0.34, 0, 0, 0, { poison: z.dps * 0.5, noCrit: true });
          else if (z.kind === "fire") this.damageEnemy(e, z.dps * 0.34, 20, (e.x - z.x) / 80, (e.y - z.y) / 80, { burn: z.dps * 0.45, noCrit: true });
          else if (z.kind === "frost") this.damageEnemy(e, z.dps * 0.34, 12, (e.x - z.x) / 80, (e.y - z.y) / 80, { slow: 1.1, noCrit: true });
          else if (z.kind !== "storm") this.damageEnemy(e, z.dps * 0.34, 30, (e.x - z.x) / 80, (e.y - z.y) / 80, { noCrit: true });
        }
        if (z.kind === "storm") {
          // 落雷陣：每 tick 劈向陣中隨機 1-2 名敵人並連鎖周邊（受 bolts 上限控管）
          const inZone = this.enemiesNear(z.x, z.y, z.radius).filter((e) => e.charmedT <= 0);
          const strikes = Math.min(inZone.length, z.dps > 60 ? 2 : 1);
          for (let i = 0; i < strikes; i++) {
            const t = inZone[Math.floor(Math.random() * inZone.length)]!;
            this.bolts.push({ x1: t.x + rand(-28, 28), y1: t.y - 210, x2: t.x, y2: t.y - 8, life: 0.24 });
            this.damageEnemy(t, z.dps * 0.62, 90, 0, -0.3);
            for (const n of this.enemiesNear(t.x, t.y, 130)) {
              if (n !== t && n.charmedT <= 0) { this.bolts.push({ x1: t.x, y1: t.y - 10, x2: n.x, y2: n.y - 8, life: 0.2 }); this.damageEnemy(n, z.dps * 0.34, 50, 0, -0.2); break; }
            }
          }
          if (strikes > 0) audio.thunder();
        }
        this.currentAttacker = prevZoneAtk;
      }
      if (Math.random() < dt * 10) {
        const a = Math.random() * TAU, r = Math.random() * z.radius;
        this.spawnParticle(z.x + Math.cos(a) * r, z.y + Math.sin(a) * r, rand(-10, 10), rand(-46, -18), 0.7, rand(4, 8), z.kind === "poison" ? "rgba(140,200,120,0.55)" : z.kind === "fire" ? "rgba(242,140,75,0.6)" : z.kind === "storm" ? "rgba(248,214,110,0.65)" : "rgba(170,224,248,0.6)", -30, "circle");
      }
    }
    { let w = 0; for (let i = 0; i < this.zones.length; i++) { const z = this.zones[i]!; if (z.life > 0) this.zones[w++] = z; } this.zones.length = w; }
    if (this.zones.length > 28) this.zones.splice(0, this.zones.length - 28);
  }
  private updateTelegraphs(dt: number) {
    for (const t of this.telegraphs) {
      t.t += dt;
      if (t.t >= t.maxT) {
        audio.explosion();
        this.addShake(4);
        this.rings.push({ x: t.x, y: t.y, radius: 12, maxRadius: t.radius, life: 0.35, color: "#C65D4E", width: 10 });
        for (let i = 0; i < 18; i++) {
          const a = Math.random() * TAU;
          this.spawnParticle(t.x + Math.cos(a) * t.radius * Math.random(), t.y + Math.sin(a) * t.radius * Math.random(), rand(-40, 40), rand(-190, -60), rand(0.35, 0.7), rand(3, 7), "#B8A88F", 420, "rect");
        }
        if (!this.playerDown && dist2(t.x, t.y, this.px, this.py) < t.radius * t.radius) this.hurtPlayer(t.dmg);
        if (this.teamMode) for (const c of this.companions) {
          if (!c.down && dist2(t.x, t.y, c.x, c.y) < t.radius * t.radius) this.hurtCompanion(c, t.dmg);
        }
      }
    }
    { let w = 0; for (let i = 0; i < this.telegraphs.length; i++) { const t = this.telegraphs[i]!; if (t.t < t.maxT) this.telegraphs[w++] = t; } this.telegraphs.length = w; }
    if (this.telegraphs.length > 48) this.telegraphs.splice(0, this.telegraphs.length - 48);
  }

  // ---------- 拾取 / 經驗 ----------
  private updatePickups(dt: number) {
    let anyCollected = false;
    for (const p of this.pickups) {
      p.phase += dt * 4;
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.vx *= Math.pow(0.01, dt); p.vy *= Math.pow(0.01, dt);
      // 磁力目標：最近的存活隊員（組隊共享經驗，誰撿都算全隊）
      let ax = this.px, ay = this.py, aMagnet = this.magnetR;
      let collector: Companion | null = null;
      let d2 = this.playerDown ? Infinity : dist2(p.x, p.y, this.px, this.py);
      if (this.teamMode) {
        for (const c of this.companions) {
          if (c.down) continue;
          const cd = dist2(p.x, p.y, c.x, c.y);
          if (cd < d2) { d2 = cd; ax = c.x; ay = c.y; aMagnet = c.magnetR; collector = c; }
        }
      }
      if (p.kind === "gem" || p.kind === "coin") {
        if (d2 < aMagnet * aMagnet) p.magnet = true;
        if (p.magnet && d2 < 900 * 900) {
          const d = Math.sqrt(d2) || 1;
          const sp = 620;
          p.x += ((ax - p.x) / d) * sp * dt;
          p.y += ((ay - 10 - p.y) / d) * sp * dt;
        }
      }
      if (d2 < 32 * 32) {
        p.value = -Math.abs(p.value) - 100000; // 標記已拾取（value 另存）
        anyCollected = true;
        this.collect(p, collector);
      }
    }
    if (anyCollected) this.pickups = this.pickups.filter((p) => p.value > -100000);
  }
  private collect(p: Pickup, collector: Companion | null = null) {
    const value = Math.abs(p.value + 100000);
    const cx = collector ? collector.x : this.px;
    const cy = collector ? collector.y : this.py;
    if (p.kind === "gem") {
      this.gemCombo++; this.gemComboT = 1.2;
      audio.gem(this.gemCombo);
      this.gainExp(value);
      this.spawnParticle(cx, cy - 14, rand(-30, 30), rand(-70, -30), 0.4, 3.5, "#7FD8C9", 0, "star");
    } else if (p.kind === "coin") {
      const got = Math.max(1, Math.round(value * this.goldMul));
      this.coins += got;
      audio.coin();
      this.addText(cx, cy - 44, `🪙 +${got}`, "#F2C84B", 16);
    } else if (p.kind === "meat") {
      if (collector) collector.hp = Math.min(collector.maxHp, collector.hp + value);
      else if (!this.playerDown) this.hp = Math.min(this.maxHp, this.hp + value);
      if (this.teamMode) {
        if (!this.playerDown && collector) this.hp = Math.min(this.maxHp, this.hp + value * 0.3);
        for (const c of this.companions) if (c !== collector && !c.down) c.hp = Math.min(c.maxHp, c.hp + value * 0.3);
      }
      audio.chest();
      this.addText(cx, cy - 46, `🍗 +${value}`, "#8FC97F", 19);
      for (let i = 0; i < 12; i++) this.spawnParticle(cx + rand(-16, 16), cy - 10, rand(-24, 24), rand(-90, -40), 0.6, 4, "#A8E0A0", -40, "heart");
    } else if (p.kind === "magnet") {
      audio.evolve();
      this.cb.onBanner("🧲 全場寶石吸附！");
      for (const q of this.pickups) if (q.kind === "gem" || q.kind === "coin") q.magnet = true;
      this.rings.push({ x: cx, y: cy, radius: 14, maxRadius: 420, life: 0.7, color: "#7FD8C9", width: 6 });
    } else if (p.kind === "bomb") {
      this.cb.onBanner("💥 天雷掃蕩全場！");
      this.addShake(14); audio.explosion(); audio.thunder();
      this.rings.push({ x: cx, y: cy, radius: 20, maxRadius: 900, life: 0.8, color: "#F2E6B8", width: 16 });
      const prevBombAtk = this.currentAttacker;
      this.currentAttacker = collector ? collector.stats : this.playerStats;
      for (const e of [...this.enemies]) {
        if (dist2(e.x, e.y, cx, cy) < 900 * 900) this.damageEnemy(e, e.boss ? 500 : 99999, 300, (e.x - cx) / 200, (e.y - cy) / 200);
      }
      this.currentAttacker = prevBombAtk;
    } else if (p.kind === "chest") {
      this.openChest(collector);
    }
  }
  private openChest(collector: Companion | null = null) {
    audio.chest();
    const cx = collector ? collector.x : this.px;
    const cy = collector ? collector.y : this.py;
    this.pillars.push({ x: cx, y: cy, life: 0.95, maxLife: 0.95, color: "#F2C84B", width: 52, height: 300 });
    this.rings.push({ x: cx, y: cy, radius: 12, maxRadius: 190, life: 0.6, color: "#F2C84B", width: 7 });
    for (let i = 0; i < 34; i++) {
      const a = Math.random() * TAU, sp = rand(50, 280);
      this.spawnParticle(cx, cy - 16, Math.cos(a) * sp, Math.sin(a) * sp - 90, rand(0.5, 1.1), rand(3, 6), ["#F2C84B", "#FFF3D6", "#E86A92"][i % 3]!, 260, "rect");
    }
    const roll = Math.random();
    // 組隊寶箱武器獎勵隨機給一名隊員（含真人隊友，經快照同步）
    const memberWeapons: { owner: string; weapons: OwnedWeapon[] }[] = [
      { owner: this.hero.name, weapons: this.weapons },
      ...this.companions.map((c) => ({ owner: c.nickname ?? c.hero.name, weapons: c.weapons })),
    ];
    const upgradableMembers = memberWeapons.filter((m) => m.weapons.some((w) => w.level < 5));
    if (roll < 0.42 && upgradableMembers.length) {
      const member = upgradableMembers[Math.floor(Math.random() * upgradableMembers.length)]!;
      const ups = member.weapons.filter((w) => w.level < 5);
      const w = ups[Math.floor(Math.random() * ups.length)]!;
      w.level++;
      const msg = `🎁 寶箱：${this.teamMode ? `${member.owner} ` : ""}${weaponById(w.id).icon} ${weaponById(w.id).name} Lv.${w.level}！`;
      this.cb.onBanner(msg);
    } else if (roll < 0.68) {
      const got = Math.round(rand(90, 180) * this.goldMul);
      this.coins += got;
      this.cb.onBanner(`🎁 寶箱：🪙 金幣 +${got}`);
    } else if (roll < 0.88) {
      if (!this.playerDown) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.4);
      for (const c of this.companions) if (!c.down) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.4);
      this.cb.onBanner(this.teamMode ? "🎁 寶箱：❤️ 全隊生命回復 40%" : "🎁 寶箱：❤️ 生命回復 40%");
    } else {
      for (const q of this.pickups) if (q.kind === "gem") q.magnet = true;
      this.gainExp(50);
      this.cb.onBanner("🎁 寶箱：✨ 經驗大豐收！");
    }
  }
  private gainExp(v: number) {
    this.exp += v * this.expMul;
    if (this.teamMode) this.comboCharge = Math.min(1, this.comboCharge + 0.0012);
    while (this.exp >= this.expNext) {
      this.exp -= this.expNext;
      this.level++;
      this.pendingLevels++;
      this.expNext = expNeedFor(this.level);
      this.rings.push({ x: this.px, y: this.py, radius: 10, maxRadius: 150, life: 0.65, color: "#F2D98C", width: 7 });
      this.pillars.push({ x: this.px, y: this.py, life: 1.05, maxLife: 1.05, color: "#F2D98C", width: 58, height: 360 });
      for (const c of this.companions) {
        if (c.down) continue;
        c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.08);
        this.rings.push({ x: c.x, y: c.y, radius: 8, maxRadius: 110, life: 0.55, color: "#F2D98C", width: 5 });
      }
      for (let i = 0; i < 18; i++) this.spawnParticle(this.px + rand(-22, 22), this.py + 12, rand(-24, 24), rand(-190, -110), rand(0.5, 0.9), rand(3, 5.5), "#F2D98C", -60, "star");
    }
  }

  // ---------- 升級選項 ----------
  makeChoices(): Choice[] {
    const pool: { choice: Choice; weight: number }[] = [];
    // 進化（保證出現）
    for (const w of this.weapons) {
      const def = weaponById(w.id);
      if (w.level >= 5 && !w.evolved && (this.passives.get(def.pairPassive) ?? 0) > 0) {
        pool.push({ weight: 1000, choice: { kind: "evolve", id: w.id, title: def.evolveName, icon: "🌟", desc: `${def.name} 進化！${def.evolveDesc}`, rarity: "傳說", tag: "武器進化" } });
      }
    }
    for (const def of WEAPONS) {
      const owned = this.weapons.find((w) => w.id === def.id);
      if (owned && owned.level < 5) {
        // 範圍/群體技能出現率提高：升級權重 26→36、新武器權重 ×1.5→×2.7
        pool.push({ weight: def.aoe ? 36 : 26, choice: { kind: "weapon", id: def.id, title: def.name, icon: def.icon, desc: def.desc, rarity: owned.level >= 3 ? "史詩" : "稀有", tag: def.aoe ? `🌊 範圍 Lv.${owned.level} → Lv.${owned.level + 1}` : `Lv.${owned.level} → Lv.${owned.level + 1}` } });
      } else if (!owned && this.weapons.length < 6) {
        pool.push({ weight: def.rarity * (def.aoe ? 2.7 : 1.5), choice: { kind: "weapon", id: def.id, title: def.name, icon: def.icon, desc: def.desc, rarity: def.rarity <= 7 ? "史詩" : "稀有", tag: def.aoe ? "🌊 範圍・新武器" : "新武器" } });
      }
    }
    for (const def of PASSIVES) {
      const lvl = this.passives.get(def.id) ?? 0;
      if (lvl < 5 && (lvl > 0 || this.passives.size < 6)) {
        pool.push({ weight: 15, choice: { kind: "passive", id: def.id, title: def.name, icon: def.icon, desc: `${def.desc}（目前 Lv.${lvl}）`, rarity: lvl >= 3 ? "稀有" : "普通", tag: lvl > 0 ? `Lv.${lvl} → Lv.${lvl + 1}` : "新被動" } });
      }
    }
    const picks: Choice[] = [];
    const evolve = pool.find((p) => p.weight >= 1000);
    if (evolve) { picks.push(evolve.choice); pool.splice(pool.indexOf(evolve), 1); }
    while (picks.length < 3 && pool.length) {
      let total = 0; for (const p of pool) total += p.weight;
      let r = Math.random() * total;
      let idx = 0;
      for (let i = 0; i < pool.length; i++) { r -= pool[i]!.weight; if (r <= 0) { idx = i; break; } }
      picks.push(pool[idx]!.choice);
      pool.splice(idx, 1);
    }
    // 保底：三選一至少出現一張範圍/群體技能（池中有可用範圍技時）
    const aoeIds = new Set(WEAPONS.filter((w) => w.aoe).map((w) => w.id));
    if (!picks.some((c) => (c.kind === "weapon" || c.kind === "evolve") && aoeIds.has(c.id))) {
      const aoePool = pool.filter((pp) => pp.choice.kind === "weapon" && aoeIds.has(pp.choice.id));
      if (aoePool.length && picks.length >= 3) {
        picks[2] = aoePool[Math.floor(Math.random() * aoePool.length)]!.choice;
      }
    }
    while (picks.length < 3) {
      picks.push(picks.length % 2 === 0
        ? { kind: "heal", id: "heal", title: "華佗靈藥", icon: "💊", desc: "立即回復 45% 生命", rarity: "普通", tag: "回復" }
        : { kind: "gold", id: "gold", title: "金銀財寶", icon: "🪙", desc: "立即獲得 120 金幣", rarity: "普通", tag: "財寶" });
    }
    return picks;
  }
  reroll(): Choice[] | null {
    if (this.rerolls <= 0) return null;
    this.rerolls--;
    return this.makeChoices();
  }
  applyChoice(choice: Choice) {
    if (choice.kind === "weapon") {
      const owned = this.weapons.find((w) => w.id === choice.id);
      if (owned) owned.level = Math.min(5, owned.level + 1);
      else this.weapons.push({ id: choice.id, level: 1, evolved: false, timer: 0.2, angle: 0, side: 1 });
      audio.chest();
    } else if (choice.kind === "evolve") {
      const owned = this.weapons.find((w) => w.id === choice.id);
      if (owned) { owned.evolved = true; owned.level = 5; }
      audio.evolve();
      this.cb.onBanner(`🌟 ${weaponById(choice.id).evolveName}！`, "武器進化完成");
      this.addShake(6);
      this.rings.push({ x: this.px, y: this.py, radius: 12, maxRadius: 240, life: 0.75, color: "#F2C84B", width: 10 });
      this.pillars.push({ x: this.px, y: this.py, life: 1.3, maxLife: 1.3, color: "#F2C84B", width: 72, height: 420 });
      for (let i = 0; i < 34; i++) {
        const a = Math.random() * TAU;
        this.spawnParticle(this.px + Math.cos(a) * rand(8, 42), this.py + 14, Math.cos(a) * rand(24, 90), rand(-240, -130), rand(0.6, 1.1), rand(3.5, 6), ["#F2C84B", "#FFF3D6", "#F2A0C0"][i % 3]!, -50, "star");
      }
    } else if (choice.kind === "passive") {
      this.passives.set(choice.id, (this.passives.get(choice.id) ?? 0) + 1);
      this.recompute();
      audio.chest();
    } else if (choice.kind === "heal") {
      if (!this.playerDown) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.45);
      for (const c of this.companions) if (!c.down) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.25);
    } else if (choice.kind === "gold") {
      this.coins += Math.round(120 * this.goldMul);
      audio.coin();
    }
    // 共享等級：AI 隊友同步自動配裝（真人隊友各自選卡）
    for (const c of this.companions) this.companionAutoBuild(c);
    if (this.netGuest) this.netHooks?.onGuestChoice?.(choice);
    if (!this.netMode) this.paused = false;
    this.lastT = performance.now();
    this.pushHud();
  }

  // ---------- 特效 ----------
  spawnParticle(x: number, y: number, vx: number, vy: number, life: number, size: number, color: string, gravity: number, shape: Particle["shape"]) {
    if (this.particles.length >= this.particleCap()) return;
    // 中/低畫質機率性削減裝飾粒子（打擊回饋仍充足），降低 GPU 與 GC 壓力
    if (this.quality === 2 && Math.random() < 0.45) return;
    if (this.quality === 1 && Math.random() < 0.22) return;
    const p = this.particlePool.pop() ?? { x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 0, size: 0, color: "", gravity: 0, shape: "circle" as Particle["shape"] };
    p.x = x; p.y = y; p.vx = vx; p.vy = vy; p.life = life; p.maxLife = life;
    p.size = size; p.color = color; p.gravity = gravity; p.shape = shape;
    this.particles.push(p);
  }
  addText(x: number, y: number, text: string, color: string, size: number) {
    if (this.texts.length >= this.textCap()) {
      if (size < 17) return; // 滿版時保留暴擊/玩家等重要數字
      this.texts.shift();
    }
    const life = size >= 24 ? 0.95 : 0.78;
    this.texts.push({ x, y, vx: rand(-26, 26), vy: size >= 24 ? -86 : -66, life, maxLife: life, text, color, size });
  }
  private updateFx(dt: number) {
    // 原地壓縮 + 粒子回收進物件池，避免每幀 filter 配置新陣列造成 GC 抖動
    let w = 0;
    for (let i = 0; i < this.particles.length; i++) {
      const p = this.particles[i]!;
      p.life -= dt; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += p.gravity * dt;
      if (p.life > 0) this.particles[w++] = p;
      else if (this.particlePool.length < 700) this.particlePool.push(p);
    }
    this.particles.length = w;
    w = 0;
    for (let i = 0; i < this.texts.length; i++) {
      const t = this.texts[i]!;
      t.life -= dt; t.x += t.vx * dt; t.y += t.vy * dt; t.vy *= Math.pow(0.02, dt); t.vx *= Math.pow(0.02, dt);
      if (t.life > 0) this.texts[w++] = t;
    }
    this.texts.length = w;
    const compact = <T extends { life: number }>(arr: T[], cap: number): T[] => {
      let ww = 0;
      for (let i = 0; i < arr.length; i++) { const v = arr[i]!; v.life -= dt; if (v.life > 0) arr[ww++] = v; }
      arr.length = ww;
      if (arr.length > cap) arr.splice(0, arr.length - cap);
      return arr;
    };
    this.slashes = compact(this.slashes, 28);
    for (const r of this.rings) r.radius += (r.maxRadius - r.radius) * dt * 7;
    this.rings = compact(this.rings, 48);
    this.bolts = compact(this.bolts, 48);
    this.pillars = compact(this.pillars, 14);
  }
  private pushHud() {
    this.cb.onHud({
      hp: Math.ceil(this.hp), maxHp: Math.round(this.maxHp), level: this.level,
      exp: this.exp, expNext: this.expNext, time: this.time, kills: this.kills, coins: this.coins,
      weapons: this.weapons.map((w) => ({ icon: weaponById(w.id).icon, level: w.level, evolved: w.evolved, name: w.evolved ? weaponById(w.id).evolveName : weaponById(w.id).name })),
      passives: [...this.passives.entries()].map(([id, level]) => ({ icon: passiveById(id).icon, level, name: passiveById(id).name })),
      boss: this.netGuest ? this.guestBoss : this.boss && !this.boss.dead ? { name: `${this.boss.boss!.title}・${this.boss.boss!.name}`, hp: Math.max(0, this.boss.hp), maxHp: this.boss.maxHp } : null,
      team: this.teamMode ? [
        { heroId: this.hero.id, name: this.hero.name, icon: this.hero.icon, hp: Math.ceil(Math.max(0, this.hp)), maxHp: Math.round(this.maxHp), down: this.playerDown, revivePct: this.playerReviveProg, isPlayer: true, weapons: this.weapons.map((w) => weaponById(w.id).icon).join("") },
        ...this.companions.map((c) => ({
          heroId: c.hero.id, name: c.nickname ?? c.hero.name, icon: c.hero.icon,
          hp: Math.ceil(Math.max(0, c.hp)), maxHp: Math.round(c.maxHp), down: c.down,
          revivePct: c.reviveProg, isPlayer: false,
          weapons: c.weapons.map((w) => weaponById(w.id).icon).join(""),
        })),
      ] : null,
      combo: this.teamMode && this.bond ? { name: this.bond.comboName, bondName: this.bond.name, icon: this.bond.icon, charge: this.comboCharge } : null,
      playerDown: this.playerDown,
    });
  }

  // ---------- 渲染 ----------
  private render() {
    const c = this.ctx;
    const W = this.canvas.clientWidth, H = this.canvas.clientHeight;
    const shAmp = this.shakeEnabled ? this.shake : 0;
    const shX = shAmp ? rand(-shAmp, shAmp) : 0;
    const shY = shAmp ? rand(-shAmp, shAmp) : 0;
    const camX = this.camX - W / 2 + shX;
    const camY = this.camY - H / 2 + shY;
    const sx = (x: number) => x - camX;
    const sy = (y: number) => y - camY;
    const tallDecor = this.drawGround(c, camX, camY, W, H);
    this.drawZones(c, sx, sy);
    this.drawTelegraphs(c, sx, sy);
    this.drawPickups(c, sx, sy, W, H);
    this.drawOrbitals(c, sx, sy);
    this.drawPillars(c, sx, sy, false);
    this.drawEntities(c, sx, sy, W, H, tallDecor);
    this.drawPillars(c, sx, sy, true);
    this.drawSlashes(c, sx, sy);
    this.drawProjectiles(c, sx, sy, W, H);
    this.drawBoltsAndRings(c, sx, sy);
    this.drawParticles(c, sx, sy);
    this.drawDamageTexts(c, sx, sy);
    this.drawAtmosphere(c, W, H);
  }

  private drawZones(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number) {
    for (const z of this.zones) {
      const x = sx(z.x), y = sy(z.y);
      const poison = z.kind === "poison";
      const fire = z.kind === "fire";
      const storm = z.kind === "storm";
      const frost = z.kind === "frost";
      const g = c.createRadialGradient(x, y, 4, x, y, z.radius);
      if (fire) {
        g.addColorStop(0, "rgba(248,190,90,0.46)");
        g.addColorStop(0.62, "rgba(242,120,62,0.34)");
        g.addColorStop(1, "rgba(198,80,45,0.06)");
      } else if (storm) {
        g.addColorStop(0, "rgba(248,224,140,0.44)");
        g.addColorStop(0.62, "rgba(184,162,232,0.32)");
        g.addColorStop(1, "rgba(140,120,200,0.06)");
      } else if (poison) {
        g.addColorStop(0, "rgba(168,216,138,0.42)");
        g.addColorStop(0.62, "rgba(120,190,105,0.30)");
        g.addColorStop(1, "rgba(90,160,80,0.05)");
      } else {
        g.addColorStop(0, "rgba(168,216,238,0.40)");
        g.addColorStop(0.62, "rgba(120,180,215,0.28)");
        g.addColorStop(1, "rgba(90,150,190,0.05)");
      }
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, z.radius, 0, TAU); c.fill();
      // 旋轉虛線外圈 + 內圈
      c.strokeStyle = fire ? "rgba(220,100,50,0.78)" : poison ? "rgba(90,160,80,0.72)" : storm ? "rgba(150,120,210,0.8)" : "rgba(90,170,215,0.8)";
      c.lineWidth = 3; c.setLineDash([13, 9]); c.lineDashOffset = -this.time * 36;
      c.beginPath(); c.arc(x, y, z.radius, 0, TAU); c.stroke();
      c.setLineDash([5, 11]); c.lineDashOffset = this.time * 24;
      c.lineWidth = 2;
      c.beginPath(); c.arc(x, y, z.radius * 0.78, 0, TAU); c.stroke();
      c.setLineDash([]);
      // 毒泡 / 水紋（確定性位置，隨時間浮動）
      for (let i = 0; i < 9; i++) {
        const a = hash2(i * 17, Math.round(z.x) + Math.round(z.y)) * TAU + this.time * (0.25 + i * 0.03);
        const rr2 = z.radius * (0.22 + hash2(i * 31, 7) * 0.62);
        const bx = x + Math.cos(a) * rr2;
        const by = y + Math.sin(a) * rr2 * 0.92 - Math.sin(this.time * 2.6 + i * 1.7) * 3;
        const br = 3.5 + hash2(i * 13, 3) * 6.5;
        c.fillStyle = fire ? "rgba(255,230,180,0.55)" : poison ? "rgba(214,244,190,0.50)" : "rgba(220,244,252,0.50)";
        c.beginPath(); c.arc(bx, by, br, 0, TAU); c.fill();
        c.fillStyle = "rgba(255,255,255,0.75)";
        c.beginPath(); c.arc(bx - br * 0.32, by - br * 0.34, br * 0.30, 0, TAU); c.fill();
      }
      if (poison || fire || storm || frost) {
        c.font = "19px serif"; c.textAlign = "center"; c.textBaseline = "middle";
        c.globalAlpha = 0.72;
        c.fillText(fire ? "🔥" : poison ? "☠️" : storm ? "🌩️" : "❄️", x, y - z.radius * 0.52 + Math.sin(this.time * 2.2) * 3);
        c.globalAlpha = 1;
      }
    }
  }

  private drawTelegraphs(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number) {
    for (const t of this.telegraphs) {
      const x = sx(t.x), y = sy(t.y);
      const prog = Math.min(1, t.t / t.maxT);
      const pulse = 0.5 + Math.sin(this.time * 14) * 0.5;
      // 地面警告：漸層填充 + 進度收縮圈 + 旋轉虛線
      const g = c.createRadialGradient(x, y, 4, x, y, t.radius);
      g.addColorStop(0, `rgba(232,93,78,${0.13 + prog * 0.16})`);
      g.addColorStop(0.78, `rgba(198,93,78,${0.18 + prog * 0.14})`);
      g.addColorStop(1, "rgba(198,93,78,0.04)");
      c.fillStyle = g;
      c.beginPath(); c.arc(x, y, t.radius, 0, TAU); c.fill();
      c.fillStyle = `rgba(198,60,45,${0.20 + prog * 0.22})`;
      c.beginPath(); c.arc(x, y, t.radius * prog, 0, TAU); c.fill();
      c.strokeStyle = `rgba(198,60,45,${0.72 + pulse * 0.28})`;
      c.lineWidth = 3.4;
      c.beginPath(); c.arc(x, y, t.radius, 0, TAU); c.stroke();
      c.strokeStyle = "rgba(255,220,200,0.85)";
      c.lineWidth = 2.2; c.setLineDash([11, 9]); c.lineDashOffset = -this.time * 52;
      c.beginPath(); c.arc(x, y, t.radius - 5, 0, TAU); c.stroke();
      c.setLineDash([]);
      // 十字準星刻痕
      c.strokeStyle = `rgba(198,60,45,${0.55 + pulse * 0.35})`;
      c.lineWidth = 3; c.lineCap = "round";
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU + this.time * 0.8;
        c.beginPath();
        c.moveTo(x + Math.cos(a) * (t.radius - 13), y + Math.sin(a) * (t.radius - 13));
        c.lineTo(x + Math.cos(a) * (t.radius + 3), y + Math.sin(a) * (t.radius + 3));
        c.stroke();
      }
      if (t.kind === "rock") {
        // 落點影子 + 墜落石塊（帶速度線）
        const shadowR = 9 + prog * 17;
        c.fillStyle = `rgba(51,45,38,${0.18 + prog * 0.30})`;
        c.beginPath(); c.ellipse(x, y + 4, shadowR, shadowR * 0.36, 0, 0, TAU); c.fill();
        const ry = y - (1 - prog) * 280;
        const rr2 = 13 + prog * 9;
        c.strokeStyle = "rgba(255,246,230,0.55)"; c.lineWidth = 2.4; c.lineCap = "round";
        for (let i = -1; i <= 1; i++) {
          c.beginPath(); c.moveTo(x + i * rr2 * 0.62, ry - rr2 - 26 - prog * 18); c.lineTo(x + i * rr2 * 0.62, ry - rr2 - 4); c.stroke();
        }
        const rockG = c.createLinearGradient(x, ry - rr2, x, ry + rr2);
        rockG.addColorStop(0, "#C4BCA8"); rockG.addColorStop(1, "#7E786C");
        c.fillStyle = rockG;
        c.beginPath();
        c.moveTo(x - rr2, ry + rr2 * 0.35); c.lineTo(x - rr2 * 0.55, ry - rr2 * 0.75);
        c.lineTo(x + rr2 * 0.35, ry - rr2); c.lineTo(x + rr2, ry - rr2 * 0.3);
        c.lineTo(x + rr2 * 0.72, ry + rr2 * 0.72); c.lineTo(x - rr2 * 0.25, ry + rr2);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(58,48,42,0.4)"; c.lineWidth = 1.4; c.stroke();
        c.strokeStyle = "rgba(255,255,255,0.55)"; c.lineWidth = 2;
        c.beginPath(); c.moveTo(x - rr2 * 0.5, ry - rr2 * 0.62); c.lineTo(x + rr2 * 0.3, ry - rr2 * 0.86); c.stroke();
      } else {
        // 重擊：中心警告符號 + 地裂預兆
        const warnS = 15 + pulse * 3.5;
        c.fillStyle = `rgba(255,243,214,${0.82 + pulse * 0.18})`;
        c.beginPath();
        c.moveTo(x, y - warnS); c.lineTo(x + warnS * 0.92, y + warnS * 0.72); c.lineTo(x - warnS * 0.92, y + warnS * 0.72);
        c.closePath(); c.fill();
        c.strokeStyle = "#C65D4E"; c.lineWidth = 2.6; c.lineJoin = "round"; c.stroke();
        c.fillStyle = "#C65D4E";
        c.font = `900 ${Math.round(warnS * 1.05)}px "Zen Maru Gothic", sans-serif`;
        c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText("!", x, y + warnS * 0.18);
        if (prog > 0.45) {
          c.strokeStyle = `rgba(90,64,48,${(prog - 0.45) * 1.1})`;
          c.lineWidth = 2.2; c.lineCap = "round";
          for (let i = 0; i < 6; i++) {
            const a = (i / 6) * TAU + 0.4;
            const len = t.radius * (0.35 + hash2(i * 19, 5) * 0.5) * prog;
            c.beginPath();
            c.moveTo(x + Math.cos(a) * 14, y + Math.sin(a) * 14);
            c.lineTo(x + Math.cos(a + 0.16) * len * 0.55, y + Math.sin(a + 0.16) * len * 0.55);
            c.lineTo(x + Math.cos(a - 0.1) * len, y + Math.sin(a - 0.1) * len);
            c.stroke();
          }
        }
      }
    }
  }

  private drawPickups(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number, W: number, H: number) {
    for (const p of this.pickups) {
      const x = sx(p.x), y = sy(p.y) + Math.sin(p.phase) * 2.6;
      if (x < -52 || y < -52 || x > W + 52 || y > H + 52) continue;
      // 地面投影
      c.fillStyle = "rgba(43,54,45,0.20)";
      c.beginPath(); c.ellipse(x, sy(p.y) + 11, p.kind === "chest" ? 19 : 10, p.kind === "chest" ? 6 : 3.6, 0, 0, TAU); c.fill();
      if (p.kind === "gem") {
        const big = p.value >= 20, mid = p.value >= 5;
        const r = big ? 12.5 : mid ? 9.5 : 7.2;
        const colA = big ? "#F8B8D4" : mid ? "#A8D4F8" : "#8FE8D8";
        const colB = big ? "#E86A92" : mid ? "#5B8FB8" : "#2FA898";
        const glow = c.createRadialGradient(x, y, 1, x, y, r * 2.5);
        glow.addColorStop(0, big ? "rgba(242,160,192,0.42)" : mid ? "rgba(143,196,232,0.40)" : "rgba(95,216,196,0.40)");
        glow.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = glow;
        c.beginPath(); c.arc(x, y, r * 2.5, 0, TAU); c.fill();
        c.save(); c.translate(x, y); c.rotate(Math.sin(p.phase * 0.7) * 0.16);
        // 切面寶石
        const gemG = c.createLinearGradient(0, -r, 0, r);
        gemG.addColorStop(0, colA); gemG.addColorStop(0.52, colB); gemG.addColorStop(1, colB);
        c.fillStyle = gemG;
        c.beginPath();
        c.moveTo(0, -r); c.lineTo(r * 0.78, -r * 0.28); c.lineTo(r * 0.52, r * 0.82);
        c.lineTo(0, r); c.lineTo(-r * 0.52, r * 0.82); c.lineTo(-r * 0.78, -r * 0.28);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(255,255,255,0.85)"; c.lineWidth = 1.4; c.lineJoin = "round"; c.stroke();
        c.fillStyle = "rgba(255,255,255,0.62)";
        c.beginPath();
        c.moveTo(0, -r); c.lineTo(r * 0.78, -r * 0.28); c.lineTo(0, -r * 0.05); c.lineTo(-r * 0.78, -r * 0.28);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(255,255,255,0.55)"; c.lineWidth = 1.1;
        c.beginPath(); c.moveTo(0, -r * 0.05); c.lineTo(0, r); c.moveTo(-r * 0.78, -r * 0.28); c.lineTo(r * 0.78, -r * 0.28); c.stroke();
        c.restore();
        const tw = Math.max(0, Math.sin(p.phase * 1.7));
        if (tw > 0.72) {
          c.fillStyle = `rgba(255,255,255,${(tw - 0.72) * 3})`;
          c.beginPath();
          const sr = r * 0.72;
          c.moveTo(x + r * 0.55, y - r * 0.75 - sr); c.quadraticCurveTo(x + r * 0.55, y - r * 0.75, x + r * 0.55 + sr, y - r * 0.75);
          c.quadraticCurveTo(x + r * 0.55, y - r * 0.75, x + r * 0.55, y - r * 0.75 + sr);
          c.quadraticCurveTo(x + r * 0.55, y - r * 0.75, x + r * 0.55 - sr, y - r * 0.75);
          c.quadraticCurveTo(x + r * 0.55, y - r * 0.75, x + r * 0.55, y - r * 0.75 - sr);
          c.fill();
        }
      } else if (p.kind === "coin") {
        const squash = Math.abs(Math.cos(p.phase * 1.35)) * 0.72 + 0.28;
        const glow = c.createRadialGradient(x, y, 1, x, y, 24);
        glow.addColorStop(0, "rgba(242,200,75,0.40)"); glow.addColorStop(1, "rgba(242,200,75,0)");
        c.fillStyle = glow; c.beginPath(); c.arc(x, y, 24, 0, TAU); c.fill();
        c.save(); c.translate(x, y); c.scale(squash, 1);
        const coinG = c.createLinearGradient(0, -11, 0, 11);
        coinG.addColorStop(0, "#F8E08C"); coinG.addColorStop(0.55, "#F2C84B"); coinG.addColorStop(1, "#C9973F");
        c.fillStyle = coinG;
        c.beginPath(); c.arc(0, 0, 10.5, 0, TAU); c.fill();
        c.strokeStyle = "#A87A2E"; c.lineWidth = 1.6; c.stroke();
        c.strokeStyle = "rgba(255,246,214,0.9)"; c.lineWidth = 1.4;
        c.beginPath(); c.arc(0, 0, 7.8, 0, TAU); c.stroke();
        c.fillStyle = "#FFF3D6"; c.beginPath(); c.roundRect(-3.1, -3.1, 6.2, 6.2, 1.2); c.fill();
        c.strokeStyle = "#A87A2E"; c.lineWidth = 1.2;
        c.beginPath(); c.roundRect(-3.1, -3.1, 6.2, 6.2, 1.2); c.stroke();
        c.restore();
      } else if (p.kind === "chest") {
        const pulse = 0.5 + Math.sin(p.phase * 1.6) * 0.5;
        const glow = c.createRadialGradient(x, y, 2, x, y, 44 + pulse * 8);
        glow.addColorStop(0, `rgba(242,200,75,${0.42 + pulse * 0.18})`);
        glow.addColorStop(1, "rgba(242,200,75,0)");
        c.fillStyle = glow; c.beginPath(); c.arc(x, y, 44 + pulse * 8, 0, TAU); c.fill();
        // 放射光芒
        c.save(); c.translate(x, y); c.rotate(this.time * 0.55);
        c.fillStyle = `rgba(248,224,140,${0.16 + pulse * 0.10})`;
        for (let i = 0; i < 8; i++) {
          c.rotate(TAU / 8);
          c.beginPath(); c.moveTo(0, 0); c.lineTo(38, -5); c.lineTo(38, 5); c.closePath(); c.fill();
        }
        c.restore();
        // 木箱本體
        const bounce = Math.abs(Math.sin(p.phase * 1.15)) * 2.2;
        c.save(); c.translate(x, y - bounce);
        const wood = c.createLinearGradient(0, -15, 0, 15);
        wood.addColorStop(0, "#B8845A"); wood.addColorStop(1, "#7A5638");
        c.fillStyle = wood;
        c.beginPath(); c.roundRect(-17, -6, 34, 20, 3.5); c.fill();
        c.strokeStyle = "rgba(74,52,34,0.65)"; c.lineWidth = 1.5; c.stroke();
        const lid = c.createLinearGradient(0, -17, 0, -4);
        lid.addColorStop(0, "#C99768"); lid.addColorStop(1, "#8A6544");
        c.fillStyle = lid;
        c.beginPath();
        c.moveTo(-17, -5); c.quadraticCurveTo(-17, -17, 0, -17.5);
        c.quadraticCurveTo(17, -17, 17, -5); c.closePath(); c.fill(); c.stroke();
        c.strokeStyle = "rgba(90,62,38,0.55)"; c.lineWidth = 1.3;
        for (const lx of [-10.5, 10.5]) { c.beginPath(); c.moveTo(lx, -14.5); c.lineTo(lx, 13); c.stroke(); }
        c.beginPath(); c.moveTo(-17, 4.5); c.lineTo(17, 4.5); c.stroke();
        // 金屬包邊與鎖
        c.fillStyle = "#D9A441";
        c.fillRect(-17, -7.5, 34, 3.4);
        c.fillRect(-17, 11, 34, 3.2);
        c.fillStyle = "#F2C84B"; c.beginPath(); c.roundRect(-4.6, -8.5, 9.2, 11, 2.2); c.fill();
        c.strokeStyle = "#A87A2E"; c.lineWidth = 1.4;
        c.beginPath(); c.roundRect(-4.6, -8.5, 9.2, 11, 2.2); c.stroke();
        c.fillStyle = "#7A5A14";
        c.beginPath(); c.arc(0, -4.2, 2.1, 0, TAU); c.fill();
        c.fillRect(-1.1, -4.2, 2.2, 4.6);
        c.restore();
        if (pulse > 0.78) {
          c.fillStyle = "rgba(255,255,255,0.92)";
          c.beginPath(); c.arc(x + 13, y - 17 - bounce, 2.2, 0, TAU); c.fill();
        }
      } else {
        // 肉 / 磁鐵 / 炸彈：光暈 + 圖示 + 閃光
        const glowCol = p.kind === "meat" ? "rgba(248,184,140,0.42)" : p.kind === "magnet" ? "rgba(143,216,232,0.42)" : "rgba(242,140,75,0.46)";
        const glow = c.createRadialGradient(x, y, 1, x, y, 27);
        glow.addColorStop(0, glowCol); glow.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = glow; c.beginPath(); c.arc(x, y, 27, 0, TAU); c.fill();
        c.strokeStyle = "rgba(255,255,255,0.55)"; c.lineWidth = 1.6;
        c.setLineDash([5, 6]); c.lineDashOffset = -this.time * 30;
        c.beginPath(); c.arc(x, y, 17.5, 0, TAU); c.stroke();
        c.setLineDash([]);
        c.font = "25px serif"; c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText(p.kind === "meat" ? "🍗" : p.kind === "magnet" ? "🧲" : "💣", x, y + 1);
      }
    }
  }

  private drawEntities(
    c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number,
    W: number, H: number, tallDecor: Obstacle[],
  ) {
    const sorted = this.sortScratch;
    sorted.length = 0;
    for (const e of this.enemies) sorted.push(e);
    sorted.sort((a, b) => a.y - b.y);
    const tall = this.tallScratch;
    tall.length = 0;
    for (const d of tallDecor) tall.push(d);
    tall.sort((a, b) => a.y - b.y);
    let ei = 0, ti = 0, playerDrawn = false;
    const companionsSorted = [...this.companions].sort((a, b) => a.y - b.y);
    let ci = 0;
    const drawCompanion = (comp: Companion) => {
      const x = sx(comp.x), y = sy(comp.y);
      if (x < -110 || y < -150 || x > W + 110 || y > H + 110) return;
      const blink = comp.iframes > 0 && comp.iframes < 2 && Math.floor(this.time * 14) % 2 === 0 && !comp.down;
      c.save();
      if (blink) c.globalAlpha = 0.5;
      if (comp.down) c.globalAlpha = 0.72;
      drawHero(c, comp.hero, x, y, comp.facing,
        comp.moving ? comp.walkPhase : this.time * 2.2 + comp.slot, comp.hurtFlash > 0.55, 1.08,
        { time: this.time, attack: comp.attack, hurt: comp.hurtFlash, moving: comp.moving });
      c.restore();
      // 名字＋血條（組隊辨識；倒下顯示救援進度）
      const label = comp.nickname ?? comp.hero.name;
      c.font = '900 13px "Zen Maru Gothic", "Noto Sans TC", sans-serif';
      c.textAlign = "center"; c.textBaseline = "middle";
      const labelW = Math.max(46, c.measureText(label).width + 16);
      c.fillStyle = comp.down ? "rgba(140,44,34,0.88)" : "rgba(43,38,32,0.72)";
      c.beginPath(); c.roundRect(x - labelW / 2, y - 86, labelW, 19, 9.5); c.fill();
      c.fillStyle = "#FBF3E0";
      c.fillText(comp.down ? `🆘 ${label}` : label, x, y - 76);
      const bw = 54;
      c.fillStyle = "rgba(43,38,32,0.62)";
      c.beginPath(); c.roundRect(x - bw / 2 - 1.5, y - 65, bw + 3, 10, 5); c.fill();
      const pct = comp.down ? comp.reviveProg : Math.max(0, comp.hp / comp.maxHp);
      c.fillStyle = comp.down ? "#F2C84B" : pct < 0.3 ? "#E85D4E" : "#7FBF8A";
      if (pct > 0.02) { c.beginPath(); c.roundRect(x - bw / 2, y - 63.5, Math.max(5, bw * Math.min(1, pct)), 7, 3.5); c.fill(); }
      if (comp.down) {
        c.font = "20px serif";
        c.fillText("💤", x + 24, y - 44 + Math.sin(this.time * 3 + comp.slot) * 2.5);
        c.strokeStyle = "rgba(232,93,78,0.85)"; c.lineWidth = 3;
        c.setLineDash([8, 7]); c.lineDashOffset = -this.time * 34;
        c.beginPath(); c.arc(x, y + 8, 44, 0, TAU); c.stroke();
        c.setLineDash([]);
      }
    };
    const drawPlayer = () => {
      const blink = this.iframes > 0 && Math.floor(this.time * 14) % 2 === 0 && !this.over;
      c.save();
      if (blink) c.globalAlpha = 0.45;
      // 磁力圈（雙層虛線旋轉）
      c.strokeStyle = "rgba(255,255,255,0.20)"; c.lineWidth = 2;
      c.setLineDash([9, 11]); c.lineDashOffset = -this.time * 26;
      c.beginPath(); c.arc(sx(this.px), sy(this.py), this.magnetR, 0, TAU); c.stroke();
      c.setLineDash([]);
      if (this.playerDown) c.globalAlpha = 0.72;
      drawHero(c, this.hero, sx(this.px), sy(this.py), this.facing,
        this.moving ? this.walkPhase : this.time * 2.2, this.hurtFlash > 0.55, 1.14,
        { time: this.time, attack: this.heroAttack, hurt: this.hurtFlash, moving: this.moving });
      c.restore();
      if (this.teamMode) {
        const x = sx(this.px), y = sy(this.py);
        const label = this.playerDown ? `🆘 ${this.hero.name}（你）` : `${this.hero.name}（你）`;
        c.font = '900 13px "Zen Maru Gothic", "Noto Sans TC", sans-serif';
        c.textAlign = "center"; c.textBaseline = "middle";
        const labelW = Math.max(58, c.measureText(label).width + 16);
        c.fillStyle = this.playerDown ? "rgba(140,44,34,0.9)" : "rgba(176,58,46,0.82)";
        c.beginPath(); c.roundRect(x - labelW / 2, y - 90, labelW, 19, 9.5); c.fill();
        c.fillStyle = "#FFF6E0";
        c.fillText(label, x, y - 80);
        if (this.playerDown) {
          const bw = 60;
          c.fillStyle = "rgba(43,38,32,0.62)";
          c.beginPath(); c.roundRect(x - bw / 2 - 1.5, y - 69, bw + 3, 10, 5); c.fill();
          c.fillStyle = "#F2C84B";
          if (this.playerReviveProg > 0.02) { c.beginPath(); c.roundRect(x - bw / 2, y - 67.5, Math.max(5, bw * Math.min(1, this.playerReviveProg)), 7, 3.5); c.fill(); }
          c.strokeStyle = "rgba(232,93,78,0.9)"; c.lineWidth = 3;
          c.setLineDash([8, 7]); c.lineDashOffset = -this.time * 34;
          c.beginPath(); c.arc(x, y + 8, 46, 0, TAU); c.stroke();
          c.setLineDash([]);
        }
      }
      playerDrawn = true;
    };
    const drawOneEnemy = (e: Enemy) => {
      const x = sx(e.x), y = sy(e.y);
      if (x < -110 || y < -130 || x > W + 110 || y > H + 110) return;
      const facing = e.x < this.px ? 1 : -1;
      const motion = {
        time: this.time,
        attack: e.attackT,
        hurt: e.flash > 0 ? Math.min(1, e.flash / 0.09) : 0,
        enraged: e.boss ? e.hp < e.maxHp * 0.35 : false,
      };
      if (e.boss) drawBoss(c, e.boss, x, y, facing, e.phase, e.flash > 0, motion);
      else drawEnemy(c, e.def, x, y, facing, e.phase, e.flash > 0, e.elite, e.charmedT > 0, e.elite ? 1.52 : 1, motion);
      // 狀態小圖示（燃燒/中毒/遲緩）
      const statuses: string[] = [];
      if (e.burnT > 0) statuses.push("🔥");
      if (e.poisonT > 0) statuses.push("☠️");
      if (e.slowT > 0) statuses.push("❄️");
      if (statuses.length && !e.boss) {
        c.font = "13px serif"; c.textAlign = "center"; c.textBaseline = "middle";
        statuses.forEach((icon, i) => {
          c.fillText(icon, x + (i - (statuses.length - 1) / 2) * 16, y - e.radius - 30 + Math.sin(this.time * 5 + i) * 1.6);
        });
      }
      if ((e.elite || e.hp < e.maxHp * 0.999) && !e.boss && e.maxHp > 60) {
        const w = Math.max(38, e.radius * 1.8);
        const pct = Math.max(0, e.hp / e.maxHp);
        const by = y - e.radius - 21;
        c.fillStyle = "rgba(51,65,59,0.62)";
        c.beginPath(); c.roundRect(x - w / 2 - 1.5, by - 1.5, w + 3, 9, 4.5); c.fill();
        const barG = c.createLinearGradient(x - w / 2, by, x + w / 2, by);
        if (e.elite) { barG.addColorStop(0, "#F8E08C"); barG.addColorStop(1, "#E8A23E"); }
        else { barG.addColorStop(0, "#F28C7A"); barG.addColorStop(1, "#D94F3E"); }
        c.fillStyle = barG;
        if (pct > 0.015) { c.beginPath(); c.roundRect(x - w / 2, by, Math.max(6, w * pct), 6, 3); c.fill(); }
        c.fillStyle = "rgba(255,255,255,0.55)";
        if (pct > 0.015) { c.beginPath(); c.roundRect(x - w / 2 + 1.5, by + 1, Math.max(3, w * pct - 3), 2, 1); c.fill(); }
      }
    };
    // 依 y 合併排序：敵人、玩家、隊友、高裝飾物（樹/營帳/城牆）互相遮擋，營造景深
    while (ei < sorted.length || ti < tall.length || !playerDrawn || ci < companionsSorted.length) {
      const nextEnemyY = ei < sorted.length ? sorted[ei]!.y : Infinity;
      const nextTallY = ti < tall.length ? tall[ti]!.y : Infinity;
      const playerY = playerDrawn ? Infinity : this.py;
      const nextCompY = ci < companionsSorted.length ? companionsSorted[ci]!.y : Infinity;
      const minY = Math.min(nextEnemyY, nextTallY, playerY, nextCompY);
      if (playerY === minY) drawPlayer();
      else if (nextCompY === minY) { drawCompanion(companionsSorted[ci]!); ci++; }
      else if (nextTallY === minY) { this.drawObstacle(c, tall[ti]!, sx, sy); ti++; }
      else { drawOneEnemy(sorted[ei]!); ei++; }
    }
  }

  private drawSlashes(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number) {
    for (const s of this.slashes) {
      const a = s.life / s.maxLife;
      const prog = 1 - a;
      c.save();
      c.translate(sx(s.x), sy(s.y));
      c.rotate(s.angle - (1 - prog) * 0.35);
      // 主斬擊面（徑向漸層）
      const grad = c.createRadialGradient(0, 0, s.radius * 0.18, 0, 0, s.radius);
      grad.addColorStop(0, "rgba(255,255,255,0)");
      grad.addColorStop(0.58, s.color + Math.round(a * 92).toString(16).padStart(2, "0"));
      grad.addColorStop(0.86, s.color + Math.round(a * 168).toString(16).padStart(2, "0"));
      grad.addColorStop(1, "rgba(255,255,255,0)");
      c.fillStyle = grad;
      c.beginPath();
      c.moveTo(0, 0);
      c.arc(0, 0, s.radius, -s.arc / 2, s.arc / 2);
      c.closePath(); c.fill();
      // 墨芯筆觸（濃墨弧，飛白感）
      c.strokeStyle = `rgba(43,38,32,${0.30 * a})`;
      c.lineWidth = 10; c.lineCap = "round";
      c.beginPath(); c.arc(0, 0, s.radius * 0.90, -s.arc / 2 + 0.10, s.arc / 2 - 0.16); c.stroke();
      // 明亮刃口弧線
      c.strokeStyle = `rgba(255,252,240,${0.82 * a})`;
      c.lineWidth = 3.4; c.lineCap = "round";
      c.beginPath(); c.arc(0, 0, s.radius * 0.94, -s.arc / 2 + 0.06, s.arc / 2 - 0.06); c.stroke();
      c.strokeStyle = s.color + Math.round(a * 190).toString(16).padStart(2, "0");
      c.lineWidth = 6.5;
      c.beginPath(); c.arc(0, 0, s.radius * 0.84, -s.arc / 2 + 0.12, s.arc / 2 - 0.12); c.stroke();
      // 殘影弧（拖尾）
      c.strokeStyle = s.color + Math.round(a * 80).toString(16).padStart(2, "0");
      c.lineWidth = 9;
      c.beginPath(); c.arc(0, 0, s.radius * 0.72, -s.arc / 2 - 0.28, s.arc / 2 - 0.28); c.stroke();
      // 刃口火花
      for (let i = 0; i < 5; i++) {
        const ang = -s.arc / 2 + (i / 4) * s.arc;
        const px2 = Math.cos(ang) * s.radius * (0.82 + hash2(i * 23, Math.round(s.radius)) * 0.16);
        const py2 = Math.sin(ang) * s.radius * (0.82 + hash2(i * 23, Math.round(s.radius)) * 0.16);
        c.fillStyle = `rgba(255,246,224,${0.75 * a})`;
        c.beginPath(); c.arc(px2, py2, 2.4 + hash2(i * 7, 3) * 2.2, 0, TAU); c.fill();
      }
      c.restore();
    }
  }

  private drawProjectiles(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number, W: number, H: number) {
    for (const list of [this.projectiles, this.eProjectiles]) for (const p of list) {
      const x = sx(p.x), y = sy(p.y);
      if (x < -70 || y < -70 || x > W + 70 || y > H + 70) continue;
      // 運動拖尾（速度反方向漸層線）
      const sp = Math.hypot(p.vx, p.vy) || 1;
      const hostile = !p.friendly;
      const trailLen = hostile ? Math.min(86, sp * 0.34) : Math.min(52, sp * 0.075);
      const tx = x - (p.vx / sp) * trailLen;
      const ty = y - (p.vy / sp) * trailLen;
      const trailG = c.createLinearGradient(tx, ty, x, y);
      trailG.addColorStop(0, "rgba(255,255,255,0)");
      trailG.addColorStop(1, p.color + (hostile ? "D9" : "88"));
      c.lineCap = "round";
      if (hostile) { // 敵方拖尾光暈（外圈柔光 + 內圈亮芯）
        c.strokeStyle = "rgba(255,106,42,0.20)";
        c.lineWidth = 17;
        c.beginPath(); c.moveTo(tx, ty); c.lineTo(x, y); c.stroke();
      }
      c.strokeStyle = trailG;
      c.lineWidth = hostile ? 9 : p.kind === "horse" ? 9 : 5.5;
      c.beginPath(); c.moveTo(tx, ty); c.lineTo(x, y); c.stroke();
      if (hostile) {
        c.strokeStyle = "rgba(255,240,214,0.85)";
        c.lineWidth = 2.6;
        c.beginPath(); c.moveTo(tx + (x - tx) * 0.35, ty + (y - ty) * 0.35); c.lineTo(x, y); c.stroke();
      }
      c.save(); c.translate(x, y); c.rotate(p.angle);
      if (p.kind === "spear") {
        const glow = c.createRadialGradient(8, 0, 1, 8, 0, 30);
        glow.addColorStop(0, "rgba(190,228,248,0.55)"); glow.addColorStop(1, "rgba(190,228,248,0)");
        c.fillStyle = glow; c.beginPath(); c.arc(8, 0, 30, 0, TAU); c.fill();
        c.strokeStyle = "#5B7FA6"; c.lineWidth = 5.2; c.lineCap = "round";
        c.beginPath(); c.moveTo(-19, 0); c.lineTo(13, 0); c.stroke();
        c.strokeStyle = "#B8D4E8"; c.lineWidth = 2;
        c.beginPath(); c.moveTo(-18, -1.4); c.lineTo(12, -1.4); c.stroke();
        const tipG = c.createLinearGradient(10, 0, 27, 0);
        tipG.addColorStop(0, "#B8D4E8"); tipG.addColorStop(1, "#FFFFFF");
        c.fillStyle = tipG;
        c.beginPath(); c.moveTo(27, 0); c.lineTo(11, -5.6); c.lineTo(13.5, 0); c.lineTo(11, 5.6); c.closePath(); c.fill();
        c.strokeStyle = "rgba(90,120,145,0.55)"; c.lineWidth = 1.1; c.stroke();
        c.fillStyle = "#C65D4E"; c.beginPath(); c.arc(8, 0, 4.4, 0, TAU); c.fill();
        c.strokeStyle = "#E88C7A"; c.lineWidth = 2.2;
        for (let i = -1; i <= 1; i++) {
          c.beginPath(); c.moveTo(6, i * 2.2);
          c.quadraticCurveTo(-2, i * 4.6 + Math.sin(this.time * 18 + i) * 1.6, -8, i * 5.6);
          c.stroke();
        }
      } else if (p.kind === "arrow" && !p.friendly) {
        // 敵方箭矢：放大 1.6 倍、朱紅亮橘 + 深色描邊 + 脈衝光暈，混戰中一眼可見
        const pulse = 1 + Math.sin(this.time * 14 + p.x * 0.05 + p.y * 0.03) * 0.10;
        const glow = c.createRadialGradient(0, 0, 2, 0, 0, 30 * pulse);
        glow.addColorStop(0, "rgba(255,122,45,0.50)");
        glow.addColorStop(0.55, "rgba(255,90,42,0.22)");
        glow.addColorStop(1, "rgba(255,90,42,0)");
        c.fillStyle = glow;
        c.beginPath(); c.arc(0, 0, 30 * pulse, 0, TAU); c.fill();
        c.scale(1.6, 1.6);
        c.lineCap = "round"; c.lineJoin = "round";
        // 箭桿：深描邊 → 朱紅芯 → 白高光
        c.strokeStyle = "#7A1E0E"; c.lineWidth = 6.4;
        c.beginPath(); c.moveTo(-13, 0); c.lineTo(10, 0); c.stroke();
        c.strokeStyle = "#FF5A2A"; c.lineWidth = 3.9;
        c.beginPath(); c.moveTo(-13, 0); c.lineTo(10, 0); c.stroke();
        c.strokeStyle = "rgba(255,240,214,0.95)"; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(-12, -1.2); c.lineTo(9, -1.2); c.stroke();
        // 箭鏃：亮黃白 + 深描邊
        const tipG = c.createLinearGradient(8, 0, 20, 0);
        tipG.addColorStop(0, "#FFD23D"); tipG.addColorStop(1, "#FFF6D6");
        c.fillStyle = tipG;
        c.beginPath(); c.moveTo(20.5, 0); c.lineTo(8.5, -5.4); c.lineTo(11, 0); c.lineTo(8.5, 5.4); c.closePath(); c.fill();
        c.strokeStyle = "#7A1E0E"; c.lineWidth = 1.7; c.stroke();
        // 箭羽：鮮紅大羽 + 描邊
        c.fillStyle = "#E83A1E";
        c.beginPath(); c.moveTo(-11.5, 0); c.lineTo(-20, -7); c.lineTo(-16.8, 0); c.lineTo(-20, 7); c.closePath(); c.fill();
        c.strokeStyle = "#7A1E0E"; c.lineWidth = 1.5; c.stroke();
        c.fillStyle = "rgba(255,214,170,0.9)";
        c.beginPath(); c.moveTo(-11.5, 0); c.lineTo(-18.6, -4.8); c.lineTo(-16.2, 0); c.closePath(); c.fill();
      } else if (p.kind === "arrow") {
        c.strokeStyle = "#8A6D4A"; c.lineWidth = 3.4; c.lineCap = "round";
        c.beginPath(); c.moveTo(-12, 0); c.lineTo(9, 0); c.stroke();
        c.strokeStyle = "#C9A86A"; c.lineWidth = 1.4;
        c.beginPath(); c.moveTo(-11, -1.1); c.lineTo(8, -1.1); c.stroke();
        const tipG = c.createLinearGradient(7, 0, 17, 0);
        tipG.addColorStop(0, "#C9D4DC"); tipG.addColorStop(1, "#FFFFFF");
        c.fillStyle = tipG;
        c.beginPath(); c.moveTo(17.5, 0); c.lineTo(7.5, -4); c.lineTo(9.5, 0); c.lineTo(7.5, 4); c.closePath(); c.fill();
        c.fillStyle = "#7FB88E";
        c.beginPath(); c.moveTo(-11, 0); c.lineTo(-17.5, -5.2); c.lineTo(-15, 0); c.lineTo(-17.5, 5.2); c.closePath(); c.fill();
        c.fillStyle = "rgba(255,255,255,0.65)";
        c.beginPath(); c.moveTo(-11, 0); c.lineTo(-16.5, -3.6); c.lineTo(-14.6, 0); c.closePath(); c.fill();
      } else if (p.kind === "wind") {
        for (let i = -1; i <= 1; i++) {
          c.strokeStyle = p.color; c.globalAlpha = 0.92 - Math.abs(i) * 0.22;
          c.lineWidth = 4.6 - Math.abs(i) * 0.9; c.lineCap = "round";
          c.beginPath(); c.arc(-2, i * 8, 11.5, -1.05, 1.05); c.stroke();
          c.strokeStyle = "rgba(255,255,255,0.75)"; c.lineWidth = 1.7;
          c.beginPath(); c.arc(-2, i * 8, 13.2, -0.85, 0.85); c.stroke();
        }
        c.globalAlpha = 1;
      } else if (p.kind === "heart") {
        const pulse = 1 + Math.sin(this.time * 10 + p.x * 0.05) * 0.13;
        c.scale(pulse, pulse);
        const glow = c.createRadialGradient(0, 0, 1, 0, 0, 24);
        glow.addColorStop(0, "rgba(242,160,192,0.55)"); glow.addColorStop(1, "rgba(242,160,192,0)");
        c.fillStyle = glow; c.beginPath(); c.arc(0, 0, 24, 0, TAU); c.fill();
        c.fillStyle = "#F28CB8";
        c.beginPath();
        c.moveTo(0, 10.5);
        c.bezierCurveTo(-15, 1.5, -9, -12, 0, -3.6);
        c.bezierCurveTo(9, -12, 15, 1.5, 0, 10.5);
        c.fill();
        c.strokeStyle = "rgba(198,93,126,0.65)"; c.lineWidth = 1.4; c.stroke();
        c.fillStyle = "rgba(255,255,255,0.88)";
        c.beginPath(); c.ellipse(-4.6, -4.8, 3.4, 2.2, -0.6, 0, TAU); c.fill();
      } else if (p.kind === "bomb") {
        // 煙霧拖尾
        for (let i = 1; i <= 3; i++) {
          c.fillStyle = `rgba(220,214,200,${0.30 - i * 0.08})`;
          c.beginPath(); c.arc(-i * 11, Math.sin(this.time * 9 + i * 2) * 2.4, 5 + i * 2.2, 0, TAU); c.fill();
        }
        const bombG = c.createRadialGradient(-3.5, -4, 1, 0, 0, 12);
        bombG.addColorStop(0, "#8A7A68"); bombG.addColorStop(0.55, "#4A4038"); bombG.addColorStop(1, "#2E2822");
        c.fillStyle = bombG; c.beginPath(); c.arc(0, 0, 11, 0, TAU); c.fill();
        c.strokeStyle = "rgba(40,34,28,0.6)"; c.lineWidth = 1.3; c.stroke();
        c.fillStyle = "rgba(255,255,255,0.55)";
        c.beginPath(); c.ellipse(-4, -4.6, 3.8, 2.5, -0.6, 0, TAU); c.fill();
        c.strokeStyle = "#8A6D4A"; c.lineWidth = 2.4; c.lineCap = "round";
        c.beginPath(); c.moveTo(4, -9); c.quadraticCurveTo(8, -14, 11.5, -12.5); c.stroke();
        const flick = 0.6 + Math.sin(this.time * 26 + p.x) * 0.4;
        c.fillStyle = `rgba(248,190,90,${flick})`;
        c.beginPath(); c.arc(12.5, -12.5, 4.4, 0, TAU); c.fill();
        c.fillStyle = "rgba(255,246,214,0.95)";
        c.beginPath(); c.arc(12.5, -12.5, 2.1, 0, TAU); c.fill();
      } else if (p.kind === "fireball" || p.kind === "meteor") {
        // Boss 萬箭齊發火球：放大 + 紅色光暈圈，同樣一眼可見
        const pulse = 1 + Math.sin(this.time * 12 + p.x * 0.06) * 0.10;
        const halo = c.createRadialGradient(0, 0, 2, 0, 0, 34 * pulse);
        halo.addColorStop(0, "rgba(255,106,42,0.45)");
        halo.addColorStop(1, "rgba(255,106,42,0)");
        c.fillStyle = halo;
        c.beginPath(); c.arc(0, 0, 34 * pulse, 0, TAU); c.fill();
        c.strokeStyle = "rgba(232,58,30,0.75)"; c.lineWidth = 2.6;
        c.beginPath(); c.arc(0, 0, 19 * pulse, 0, TAU); c.stroke();
        c.scale(p.kind === "meteor" ? 1.85 : 1.38, p.kind === "meteor" ? 1.85 : 1.38);
        const flick = Math.sin(this.time * 22 + p.x * 0.1) * 2.2;
        const flame = c.createRadialGradient(3, 0, 1, 0, 0, 17 + flick);
        flame.addColorStop(0, "#FFF3D6"); flame.addColorStop(0.38, "#F8C86A");
        flame.addColorStop(0.72, "#F28C4B"); flame.addColorStop(1, "rgba(198,93,78,0)");
        c.fillStyle = flame;
        c.beginPath();
        c.moveTo(15, 0);
        c.quadraticCurveTo(4, -12 - flick, -8, -8);
        c.quadraticCurveTo(-19 - flick, 0, -8, 8);
        c.quadraticCurveTo(4, 12 + flick, 15, 0);
        c.fill();
        c.fillStyle = "rgba(255,255,255,0.85)";
        c.beginPath(); c.ellipse(5, -2.5, 4.6, 3, -0.4, 0, TAU); c.fill();
      } else if (p.kind === "lance") {
        // 馬超衝鋒槍影：放大金槍 + 白色衝擊錐
        const glow = c.createRadialGradient(10, 0, 1, 10, 0, 42);
        glow.addColorStop(0, "rgba(248,217,140,0.6)"); glow.addColorStop(1, "rgba(248,217,140,0)");
        c.fillStyle = glow; c.beginPath(); c.arc(10, 0, 42, 0, TAU); c.fill();
        c.fillStyle = "rgba(255,253,244,0.35)";
        c.beginPath(); c.moveTo(34, 0); c.lineTo(-16, -17); c.lineTo(-9, 0); c.lineTo(-16, 17); c.closePath(); c.fill();
        c.strokeStyle = "#8A6D3E"; c.lineWidth = 7; c.lineCap = "round";
        c.beginPath(); c.moveTo(-26, 0); c.lineTo(16, 0); c.stroke();
        c.strokeStyle = "#F2D98C"; c.lineWidth = 2.6;
        c.beginPath(); c.moveTo(-25, -1.8); c.lineTo(15, -1.8); c.stroke();
        const tipG = c.createLinearGradient(13, 0, 38, 0);
        tipG.addColorStop(0, "#E8C84A"); tipG.addColorStop(1, "#FFFDF4");
        c.fillStyle = tipG;
        c.beginPath(); c.moveTo(38, 0); c.lineTo(14, -7.5); c.lineTo(18, 0); c.lineTo(14, 7.5); c.closePath(); c.fill();
        c.strokeStyle = "rgba(138,109,62,0.6)"; c.lineWidth = 1.3; c.stroke();
        c.fillStyle = "#C65D4E"; c.beginPath(); c.arc(11, 0, 5.6, 0, TAU); c.fill();
        c.strokeStyle = "#E88C7A"; c.lineWidth = 2.8;
        for (let i = -1; i <= 1; i++) {
          c.beginPath(); c.moveTo(8, i * 2.8);
          c.quadraticCurveTo(-4, i * 6 + Math.sin(this.time * 18 + i) * 2, -13, i * 7.5);
          c.stroke();
        }
      } else if (p.kind === "ring") {
        const spin = this.time * 16 + p.x * 0.05;
        const glow = c.createRadialGradient(0, 0, 1, 0, 0, 24);
        glow.addColorStop(0, p.color + "66"); glow.addColorStop(1, p.color + "00");
        c.fillStyle = glow; c.beginPath(); c.arc(0, 0, 24, 0, TAU); c.fill();
        c.save(); c.rotate(spin);
        c.strokeStyle = p.color; c.lineWidth = 4.6;
        c.beginPath(); c.arc(0, 0, 10.5, 0, TAU); c.stroke();
        c.strokeStyle = "rgba(122,90,58,0.8)"; c.lineWidth = 1.4;
        c.beginPath(); c.arc(0, 0, 13.2, 0, TAU); c.stroke();
        c.beginPath(); c.arc(0, 0, 7.9, 0, TAU); c.stroke();
        c.fillStyle = "#C65D4E"; c.beginPath(); c.arc(10.5, 0, 2.5, 0, TAU); c.fill();
        c.fillStyle = "#FFF3D6"; c.beginPath(); c.arc(-10.5, 0, 2.1, 0, TAU); c.fill();
        c.restore();
      } else if (p.kind === "horse") {
        if (p.vx < 0) c.scale(-1, 1);
        const gallop = Math.sin(this.time * 13 + p.y * 0.05);
        // 塵土
        c.fillStyle = "rgba(210,190,160,0.45)";
        for (let i = 0; i < 4; i++) {
          c.beginPath(); c.ellipse(-24 - i * 9, 13 + Math.sin(this.time * 11 + i * 2) * 2.4, 7 + i * 2.4, 3.6 + i, 0, 0, TAU); c.fill();
        }
        // 馬腿
        c.strokeStyle = "#75573F"; c.lineWidth = 4.6; c.lineCap = "round";
        for (const [lx, ph] of [[-13, 0], [-7, Math.PI], [11, Math.PI], [16, 0]] as const) {
          const swing = Math.sin(this.time * 13 + ph) * 7;
          c.beginPath(); c.moveTo(lx, 6); c.lineTo(lx + swing * 0.55, 12); c.lineTo(lx + swing, 17.5); c.stroke();
        }
        // 馬尾與鬃毛
        c.strokeStyle = "#5C4230"; c.lineWidth = 5;
        c.beginPath(); c.moveTo(-21, -3); c.quadraticCurveTo(-31, 1 + gallop * 2.5, -28, 12 + gallop * 2); c.stroke();
        // 馬身
        const bodyG = c.createLinearGradient(0, -12, 0, 11);
        bodyG.addColorStop(0, "#B08A64"); bodyG.addColorStop(1, "#7A5A3E");
        c.fillStyle = bodyG;
        c.beginPath(); c.ellipse(0, 0, 23.5, 10.8, 0, 0, TAU); c.fill();
        c.strokeStyle = "rgba(74,52,34,0.45)"; c.lineWidth = 1.2; c.stroke();
        c.fillStyle = "rgba(255,255,255,0.20)";
        c.beginPath(); c.ellipse(-7, -5, 11, 4.2, -0.12, 0, TAU); c.fill();
        // 馬頸頭
        c.fillStyle = bodyG;
        c.beginPath();
        c.moveTo(12, -6); c.quadraticCurveTo(19, -17, 27, -18.5);
        c.quadraticCurveTo(34, -17.5, 35.5, -11.5);
        c.quadraticCurveTo(36, -6.5, 30, -5);
        c.quadraticCurveTo(22, -3.5, 18, 4); c.quadraticCurveTo(13.5, 2, 12, -6);
        c.closePath(); c.fill(); c.stroke();
        c.strokeStyle = "#5C4230"; c.lineWidth = 3.4;
        for (let i = 0; i < 4; i++) {
          const t = i / 3;
          c.beginPath(); c.moveTo(14 + t * 10, -8 - t * 9);
          c.quadraticCurveTo(10 + t * 9, -4 - t * 7 + gallop * 1.5, 13 + t * 9.5, 0 - t * 6.5);
          c.stroke();
        }
        c.fillStyle = "#2B2622"; c.beginPath(); c.arc(29.5, -13.5, 1.8, 0, TAU); c.fill();
        c.fillStyle = "#FFF"; c.beginPath(); c.arc(28.9, -14.2, 0.65, 0, TAU); c.fill();
        // 鞍具與騎手
        c.fillStyle = "#C65D4E";
        c.beginPath(); c.roundRect(-11, -9, 20, 10, 3.4); c.fill();
        c.fillStyle = "#8A6B52";
        c.beginPath(); c.roundRect(-7, -13, 14, 6, 2.8); c.fill();
        c.fillStyle = "#5B7FA6";
        c.beginPath(); c.ellipse(-1, -19, 8.6, 9.6, 0, 0, TAU); c.fill();
        c.strokeStyle = "rgba(51,65,59,0.4)"; c.lineWidth = 1.2; c.stroke();
        c.fillStyle = "#F2C49B"; c.beginPath(); c.arc(-1, -31, 7.6, 0, TAU); c.fill(); c.stroke();
        c.fillStyle = "#C9D8E4";
        c.beginPath(); c.arc(-1, -33.2, 8, Math.PI, TAU); c.fill();
        c.fillStyle = "#C65D4E"; c.beginPath(); c.arc(-1, -41.5, 2.6, 0, TAU); c.fill();
        c.strokeStyle = "#7E97AC"; c.lineWidth = 3.6; c.lineCap = "round";
        c.beginPath(); c.moveTo(5, -16); c.lineTo(24, -27); c.stroke();
        c.fillStyle = "#F4FAFF";
        c.beginPath(); c.moveTo(31, -30.5); c.lineTo(22, -30); c.lineTo(24.5, -24.5); c.closePath(); c.fill();
      } else {
        const orbG = c.createRadialGradient(-2.5, -3, 1, 0, 0, p.radius * 0.85);
        orbG.addColorStop(0, "#FFFFFF"); orbG.addColorStop(0.35, p.color); orbG.addColorStop(1, p.color + "55");
        c.fillStyle = orbG; c.beginPath(); c.arc(0, 0, p.radius * 0.72, 0, TAU); c.fill();
        c.strokeStyle = "rgba(255,255,255,0.75)"; c.lineWidth = 1.6;
        c.beginPath(); c.arc(0, 0, p.radius * 0.72, -2.4, -0.7); c.stroke();
      }
      c.restore();
    }
  }

  private drawPillars(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number, front: boolean) {
    for (const p of this.pillars) {
      const x = sx(p.x), y = sy(p.y);
      const t = Math.max(0, p.life / p.maxLife);
      const grow = Math.min(1, (1 - t) * 4.5);
      const alpha = Math.min(1, t * 2.2) * grow;
      if (alpha <= 0.01) continue;
      if (!front) {
        // 地面法陣
        c.strokeStyle = p.color + Math.round(alpha * 190).toString(16).padStart(2, "0");
        c.lineWidth = 3;
        c.setLineDash([12, 8]); c.lineDashOffset = -this.time * 44;
        c.beginPath(); c.ellipse(x, y + 14, p.width * 0.92, p.width * 0.34, 0, 0, TAU); c.stroke();
        c.setLineDash([]);
        c.strokeStyle = p.color + Math.round(alpha * 110).toString(16).padStart(2, "0");
        c.lineWidth = 2;
        c.beginPath(); c.ellipse(x, y + 14, p.width * 0.64, p.width * 0.23, 0, 0, TAU); c.stroke();
        // 光柱本體
        const topY = y + 12 - p.height * grow;
        const pillarG = c.createLinearGradient(x - p.width / 2, 0, x + p.width / 2, 0);
        pillarG.addColorStop(0, p.color + "00");
        pillarG.addColorStop(0.28, p.color + Math.round(alpha * 74).toString(16).padStart(2, "0"));
        pillarG.addColorStop(0.5, `rgba(255,250,232,${alpha * 0.52})`);
        pillarG.addColorStop(0.72, p.color + Math.round(alpha * 74).toString(16).padStart(2, "0"));
        pillarG.addColorStop(1, p.color + "00");
        c.fillStyle = pillarG;
        c.beginPath();
        c.moveTo(x - p.width / 2, y + 14);
        c.lineTo(x - p.width * 0.30, topY);
        c.quadraticCurveTo(x, topY - 18, x + p.width * 0.30, topY);
        c.lineTo(x + p.width / 2, y + 14);
        c.closePath(); c.fill();
        // 上升光塵
        for (let i = 0; i < 10; i++) {
          const seed = hash2(i * 29, Math.round(p.x));
          const yy = y + 8 - ((this.time * (90 + seed * 90) + seed * p.height) % (p.height * grow + 1));
          const xx = x + (seed - 0.5) * p.width * 0.72 + Math.sin(this.time * 3 + i * 2.1) * 4;
          c.fillStyle = `rgba(255,246,214,${alpha * (0.35 + seed * 0.5)})`;
          c.beginPath(); c.arc(xx, yy, 1.8 + seed * 2.6, 0, TAU); c.fill();
        }
      } else {
        // 前景底部輝光
        const g = c.createRadialGradient(x, y + 12, 2, x, y + 12, p.width * 1.25);
        g.addColorStop(0, p.color + Math.round(alpha * 96).toString(16).padStart(2, "0"));
        g.addColorStop(1, p.color + "00");
        c.fillStyle = g;
        c.beginPath(); c.ellipse(x, y + 12, p.width * 1.25, p.width * 0.46, 0, 0, TAU); c.fill();
      }
    }
  }

  private drawBoltsAndRings(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number) {
    for (const b of this.bolts) {
      const alpha = Math.min(1, b.life * 5.5);
      const pts: [number, number][] = [];
      const segs = 7;
      for (let i = 0; i <= segs; i++) {
        const t = i / segs;
        const jitter = i > 0 && i < segs ? (hash2(i * 41, Math.round(b.x2 + b.y2)) - 0.5) * 30 : 0;
        pts.push([
          sx(b.x1 + (b.x2 - b.x1) * t) + jitter,
          sy(b.y1 + (b.y2 - b.y1) * t) + (i > 0 && i < segs ? (hash2(i * 53, 9) - 0.5) * 16 : 0),
        ]);
      }
      // 外輝光
      c.strokeStyle = `rgba(248,214,110,${alpha * 0.42})`;
      c.lineWidth = 9; c.lineJoin = "round"; c.lineCap = "round";
      c.beginPath(); pts.forEach(([px2, py2], i) => (i === 0 ? c.moveTo(px2, py2) : c.lineTo(px2, py2))); c.stroke();
      c.strokeStyle = `rgba(255,240,170,${alpha})`;
      c.lineWidth = 3.8;
      c.beginPath(); pts.forEach(([px2, py2], i) => (i === 0 ? c.moveTo(px2, py2) : c.lineTo(px2, py2))); c.stroke();
      c.strokeStyle = `rgba(255,255,255,${alpha})`;
      c.lineWidth = 1.7;
      c.beginPath(); pts.forEach(([px2, py2], i) => (i === 0 ? c.moveTo(px2, py2) : c.lineTo(px2, py2))); c.stroke();
      // 分叉
      const mid = pts[3]!;
      c.strokeStyle = `rgba(255,240,170,${alpha * 0.75})`;
      c.lineWidth = 2;
      c.beginPath(); c.moveTo(mid[0], mid[1]); c.lineTo(mid[0] + 22, mid[1] + 30); c.lineTo(mid[0] + 14, mid[1] + 52); c.stroke();
      c.beginPath(); c.moveTo(mid[0], mid[1]); c.lineTo(mid[0] - 26, mid[1] + 24); c.stroke();
      // 落點閃光
      const end = pts[segs]!;
      const g = c.createRadialGradient(end[0], end[1], 1, end[0], end[1], 34);
      g.addColorStop(0, `rgba(255,246,200,${alpha * 0.85})`);
      g.addColorStop(1, "rgba(248,214,110,0)");
      c.fillStyle = g; c.beginPath(); c.arc(end[0], end[1], 34, 0, TAU); c.fill();
    }
    for (const r of this.rings) {
      const alpha = Math.max(0, Math.min(0.88, r.life * 2.0));
      const x = sx(r.x), y = sy(r.y);
      c.strokeStyle = r.color;
      c.globalAlpha = alpha * 0.38;
      c.lineWidth = r.width * 2.1;
      c.beginPath(); c.arc(x, y, r.radius, 0, TAU); c.stroke();
      c.globalAlpha = alpha;
      c.lineWidth = r.width;
      c.beginPath(); c.arc(x, y, r.radius, 0, TAU); c.stroke();
      c.globalAlpha = alpha * 0.85;
      c.strokeStyle = "#FFFDF4";
      c.lineWidth = Math.max(1.4, r.width * 0.34);
      c.beginPath(); c.arc(x, y, r.radius + r.width * 0.42, 0, TAU); c.stroke();
      c.globalAlpha = 1;
    }
  }

  private drawParticles(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number) {
    for (const p of this.particles) {
      const a = Math.max(0, p.life / p.maxLife);
      const x = sx(p.x), y = sy(p.y);
      if (p.shape === "smoke") {
        const grow = 1 + (1 - a) * 1.5;
        c.globalAlpha = a * 0.34;
        c.fillStyle = p.color;
        c.beginPath(); c.arc(x, y, p.size * grow, 0, TAU); c.fill();
        c.globalAlpha = a * 0.20;
        c.beginPath(); c.arc(x + p.size * 0.55, y - p.size * 0.3, p.size * grow * 0.72, 0, TAU); c.fill();
      } else if (p.shape === "soul") {
        c.globalAlpha = a * 0.82;
        const sway = Math.sin(this.time * 6 + p.x * 0.08) * 2.4;
        const g = c.createRadialGradient(x + sway, y, 0.5, x + sway, y, p.size * 1.7);
        g.addColorStop(0, "rgba(255,255,255,0.92)");
        g.addColorStop(0.38, p.color);
        g.addColorStop(1, "rgba(255,255,255,0)");
        c.fillStyle = g;
        c.beginPath();
        c.moveTo(x + sway, y - p.size * 1.75);
        c.quadraticCurveTo(x + sway + p.size * 1.05, y - p.size * 0.2, x + sway + p.size * 0.62, y + p.size * 0.9);
        c.quadraticCurveTo(x + sway, y + p.size * 0.45, x + sway - p.size * 0.62, y + p.size * 0.9);
        c.quadraticCurveTo(x + sway - p.size * 1.05, y - p.size * 0.2, x + sway, y - p.size * 1.75);
        c.fill();
      } else if (p.shape === "spark") {
        c.globalAlpha = a;
        const sp = Math.hypot(p.vx, p.vy) || 1;
        const len = p.size * 4.6;
        c.strokeStyle = p.color; c.lineWidth = Math.max(1.2, p.size * 0.62); c.lineCap = "round";
        c.beginPath();
        c.moveTo(x - (p.vx / sp) * len, y - (p.vy / sp) * len);
        c.lineTo(x, y);
        c.stroke();
        c.fillStyle = "rgba(255,255,255,0.92)";
        c.beginPath(); c.arc(x, y, Math.max(1, p.size * 0.42), 0, TAU); c.fill();
      } else if (p.shape === "leaf") {
        c.globalAlpha = a * 0.82;
        c.save(); c.translate(x, y); c.rotate(this.time * 2.4 + p.x * 0.04 + p.y * 0.03);
        c.fillStyle = p.color;
        c.beginPath();
        c.moveTo(0, -p.size);
        c.quadraticCurveTo(p.size * 0.95, -p.size * 0.25, 0, p.size);
        c.quadraticCurveTo(-p.size * 0.95, -p.size * 0.25, 0, -p.size);
        c.fill();
        c.strokeStyle = "rgba(255,255,255,0.5)"; c.lineWidth = 0.9;
        c.beginPath(); c.moveTo(0, -p.size * 0.8); c.lineTo(0, p.size * 0.8); c.stroke();
        c.restore();
      } else if (p.shape === "rect") {
        c.globalAlpha = a;
        c.fillStyle = p.color;
        c.save(); c.translate(x, y); c.rotate(p.x * 0.05 + p.life * 6);
        c.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
        c.fillStyle = "rgba(255,255,255,0.38)";
        c.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.2);
        c.restore();
      } else if (p.shape === "heart") {
        c.globalAlpha = a;
        c.save(); c.translate(x, y); c.scale(p.size / 6, p.size / 6);
        c.fillStyle = p.color;
        c.beginPath();
        c.moveTo(0, 7);
        c.bezierCurveTo(-10, 1, -6, -8, 0, -2.4);
        c.bezierCurveTo(6, -8, 10, 1, 0, 7);
        c.fill();
        c.fillStyle = "rgba(255,255,255,0.85)";
        c.beginPath(); c.ellipse(-3.1, -3.2, 2.3, 1.5, -0.6, 0, TAU); c.fill();
        c.restore();
      } else if (p.shape === "star") {
        c.globalAlpha = a;
        c.fillStyle = p.color;
        c.save(); c.translate(x, y); c.rotate(p.life * 5);
        c.beginPath();
        c.moveTo(0, -p.size);
        c.quadraticCurveTo(p.size * 0.2, -p.size * 0.2, p.size, 0);
        c.quadraticCurveTo(p.size * 0.2, p.size * 0.2, 0, p.size);
        c.quadraticCurveTo(-p.size * 0.2, p.size * 0.2, -p.size, 0);
        c.quadraticCurveTo(-p.size * 0.2, -p.size * 0.2, 0, -p.size);
        c.fill();
        c.restore();
      } else {
        c.globalAlpha = a;
        c.fillStyle = p.color;
        c.beginPath(); c.arc(x, y, p.size, 0, TAU); c.fill();
        c.fillStyle = "rgba(255,255,255,0.55)";
        c.beginPath(); c.arc(x - p.size * 0.32, y - p.size * 0.34, p.size * 0.38, 0, TAU); c.fill();
      }
    }
    c.globalAlpha = 1;
  }

  private drawDamageTexts(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number) {
    c.textAlign = "center"; c.textBaseline = "middle";
    for (const t of this.texts) {
      const crit = t.text.endsWith("!");
      const age = 1 - t.life / t.maxLife;
      const pop = 1 + Math.max(0, 0.34 - age) * (crit ? 2.6 : 1.9);
      c.globalAlpha = Math.min(1, t.life * 2.8);
      c.font = `900 ${Math.round(t.size * pop)}px "Zen Maru Gothic", "Noto Sans TC", sans-serif`;
      c.strokeStyle = crit ? "rgba(122,66,20,0.88)" : "rgba(51,65,59,0.78)";
      c.lineWidth = crit ? 5 : 3.8;
      c.lineJoin = "round";
      const x = sx(t.x), y = sy(t.y);
      c.strokeText(t.text, x, y);
      c.fillStyle = t.color;
      c.fillText(t.text, x, y);
      if (crit) {
        c.fillStyle = "rgba(248,217,140,0.95)";
        const sr = 6.5 * pop;
        c.beginPath();
        c.moveTo(x - t.size * 1.15, y - sr); c.quadraticCurveTo(x - t.size * 1.15, y, x - t.size * 1.15 + sr, y);
        c.quadraticCurveTo(x - t.size * 1.15, y, x - t.size * 1.15, y + sr);
        c.quadraticCurveTo(x - t.size * 1.15, y, x - t.size * 1.15 - sr, y);
        c.quadraticCurveTo(x - t.size * 1.15, y, x - t.size * 1.15, y - sr);
        c.fill();
      }
    }
    c.globalAlpha = 1;
  }

  private drawOrbitals(c: CanvasRenderingContext2D, sx: (x: number) => number, sy: (y: number) => number) {
    const actors: { x: number; y: number; weapons: OwnedWeapon[]; areaMul: number }[] = [
      ...(this.playerDown ? [] : [{ x: this.px, y: this.py, weapons: this.weapons, areaMul: this.areaMul }]),
      ...this.companions.filter((comp) => !comp.down).map((comp) => ({ x: comp.x, y: comp.y, weapons: comp.weapons, areaMul: comp.areaMul })),
    ];
    for (const actor of actors) {
    const cx = sx(actor.x), cy = sy(actor.y);
    const areaMul = actor.areaMul;
    for (const w of actor.weapons) {
      if (w.id === "bagua") {
        const r = (88 + w.level * 10) * areaMul * (w.evolved ? 1.35 : 1);
        // 陣面輝光
        const g = c.createRadialGradient(cx, cy, 6, cx, cy, r);
        g.addColorStop(0, "rgba(168,216,232,0.10)");
        g.addColorStop(0.78, "rgba(120,180,215,0.07)");
        g.addColorStop(1, "rgba(120,180,215,0)");
        c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill();
        c.strokeStyle = "rgba(90,140,170,0.62)"; c.lineWidth = 3;
        c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.stroke();
        c.strokeStyle = "rgba(255,255,255,0.5)"; c.lineWidth = 1.6;
        c.setLineDash([8, 10]); c.lineDashOffset = this.time * 30;
        c.beginPath(); c.arc(cx, cy, r - 7, 0, TAU); c.stroke();
        c.setLineDash([]);
        // 八卦爻線（每卦三爻，陰陽斷續）
        for (let i = 0; i < 8; i++) {
          const a = w.angle + (i / 8) * TAU;
          const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
          c.save(); c.translate(x, y); c.rotate(a + Math.PI / 2);
          c.fillStyle = "rgba(246,241,231,0.94)";
          c.beginPath(); c.arc(0, 0, 10.5, 0, TAU); c.fill();
          c.strokeStyle = "rgba(90,140,170,0.75)"; c.lineWidth = 1.6; c.stroke();
          c.fillStyle = "#33413B";
          for (let row = 0; row < 3; row++) {
            const yy = -5 + row * 5;
            const broken = ((i >> row) & 1) === 0;
            if (broken) {
              c.fillRect(-6.4, yy - 1.25, 5.2, 2.5);
              c.fillRect(1.2, yy - 1.25, 5.2, 2.5);
            } else {
              c.fillRect(-6.4, yy - 1.25, 12.8, 2.5);
            }
          }
          c.restore();
        }
        // 中央太極（淡）
        c.save(); c.translate(cx, cy + 16); c.rotate(-w.angle * 0.7);
        c.globalAlpha = 0.30;
        c.fillStyle = "#33413B";
        c.beginPath(); c.arc(0, 0, 15, Math.PI / 2, Math.PI * 1.5); c.fill();
        c.fillStyle = "#F6F1E7";
        c.beginPath(); c.arc(0, 0, 15, -Math.PI / 2, Math.PI / 2); c.fill();
        c.fillStyle = "#33413B"; c.beginPath(); c.arc(0, -7.5, 7.5, 0, TAU); c.fill();
        c.fillStyle = "#F6F1E7"; c.beginPath(); c.arc(0, 7.5, 7.5, 0, TAU); c.fill();
        c.fillStyle = "#F6F1E7"; c.beginPath(); c.arc(0, -7.5, 2.7, 0, TAU); c.fill();
        c.fillStyle = "#33413B"; c.beginPath(); c.arc(0, 7.5, 2.7, 0, TAU); c.fill();
        c.restore();
        c.globalAlpha = 1;
      }
      if (w.id === "twin_swords") {
        const count = w.evolved ? 4 : 2;
        const r = (66 + w.level * 6) * areaMul;
        c.strokeStyle = "rgba(190,220,240,0.34)"; c.lineWidth = 2.4;
        c.setLineDash([7, 11]); c.lineDashOffset = -this.time * 42;
        c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.stroke();
        c.setLineDash([]);
        for (let i = 0; i < count; i++) {
          const a = w.angle + (i / count) * TAU;
          // 劍光拖尾
          c.strokeStyle = "rgba(190,228,248,0.42)"; c.lineWidth = 6; c.lineCap = "round";
          c.beginPath(); c.arc(cx, cy, r, a - 0.62, a - 0.08); c.stroke();
          c.strokeStyle = "rgba(255,255,255,0.62)"; c.lineWidth = 2.2;
          c.beginPath(); c.arc(cx, cy, r, a - 0.48, a - 0.05); c.stroke();
          const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
          c.save(); c.translate(x, y); c.rotate(a + Math.PI / 2);
          const bladeG = c.createLinearGradient(0, -20, 0, 8);
          bladeG.addColorStop(0, "#FFFFFF"); bladeG.addColorStop(0.55, "#D8E8F2"); bladeG.addColorStop(1, "#9FB8C9");
          c.fillStyle = bladeG;
          c.beginPath(); c.moveTo(0, -20); c.lineTo(4.8, 5); c.lineTo(1.6, 7.5); c.lineTo(-1.6, 7.5); c.lineTo(-4.8, 5); c.closePath(); c.fill();
          c.strokeStyle = "rgba(90,120,145,0.55)"; c.lineWidth = 1.1; c.stroke();
          c.strokeStyle = "rgba(140,170,195,0.8)"; c.lineWidth = 1.3;
          c.beginPath(); c.moveTo(0, -18); c.lineTo(0, 6); c.stroke();
          c.fillStyle = "#D9A441";
          c.beginPath(); c.roundRect(-7, 7, 14, 3.8, 1.9); c.fill();
          c.fillStyle = "#6E5640"; c.fillRect(-2.1, 10.5, 4.2, 8.5);
          c.strokeStyle = "#C65D4E"; c.lineWidth = 1.8;
          c.beginPath(); c.moveTo(0, 19); c.quadraticCurveTo(4.5, 23.5, 3.2, 28); c.stroke();
          c.restore();
        }
      }
      if (w.id === "halberd" && w.evolved) {
        const r = 118 * areaMul;
        c.strokeStyle = "rgba(198,93,78,0.34)"; c.lineWidth = 11; c.lineCap = "round";
        c.beginPath(); c.arc(cx, cy, r, w.angle - 0.5, w.angle + Math.PI * 1.15); c.stroke();
        c.strokeStyle = "rgba(255,220,190,0.55)"; c.lineWidth = 3.4;
        c.beginPath(); c.arc(cx, cy, r + 4, w.angle - 0.35, w.angle + Math.PI * 1.1); c.stroke();
      }
    }
    }
  }

  private drawAtmosphere(c: CanvasRenderingContext2D, W: number, H: number) {
    // 場景清爽化：不再疊色調/霧氣/光束/暗角，只保留玩法回饋
    // 受傷 / 低血量暈影
    const lowHp = this.hp < this.maxHp * 0.3 && !this.over;
    const vig = Math.max(this.hurtFlash * 0.42, lowHp ? 0.26 + Math.sin(this.time * 5) * 0.09 : 0);
    if (vig > 0.02) {
      const g = c.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.34, W / 2, H / 2, Math.max(W, H) * 0.72);
      g.addColorStop(0, "rgba(198,60,45,0)");
      g.addColorStop(1, `rgba(198,60,45,${vig})`);
      c.fillStyle = g; c.fillRect(0, 0, W, H);
    }
    // Boss 登場電影黑邊
    if (this.bossIntroT > 0) {
      const t = this.bossIntroT / 2.4;
      const barH = Math.sin(Math.min(1, (1 - t) * 3.2) * Math.PI * 0.5) * Math.min(1, t * 3.2) * 54;
      if (barH > 1) {
        c.fillStyle = "rgba(28,30,34,0.92)";
        c.fillRect(0, 0, W, barH);
        c.fillRect(0, H - barH, W, barH);
        c.fillStyle = "rgba(198,93,78,0.9)";
        c.fillRect(0, barH - 2, W, 2);
        c.fillRect(0, H - barH, W, 2);
      }
    }
  }

  private drawGround(c: CanvasRenderingContext2D, camX: number, camY: number, W: number, H: number): Obstacle[] {
    const theme = this.map.theme ?? "field";
    const fortress = theme === "fortress";
    const accent = this.map.accent ?? "#E8C84A";
    const pathCol = this.map.path ?? "#CBB98F";
    // 底色漸層（光感）
    const base = c.createLinearGradient(0, 0, W * 0.25, H);
    base.addColorStop(0, this.map.ground);
    base.addColorStop(0.55, this.map.ground2);
    base.addColorStop(1, this.map.ground);
    c.fillStyle = base;
    c.fillRect(0, 0, W, H);
    // 大面積色斑（草地深淺 / 土色變化）
    const patch = [460, 560, 720][this.quality]!;
    const px0 = Math.floor(camX / patch), px1 = Math.floor((camX + W) / patch);
    const py0 = Math.floor(camY / patch), py1 = Math.floor((camY + H) / patch);
    for (let gx = px0; gx <= px1; gx++) {
      for (let gy = py0; gy <= py1; gy++) {
        const h = hash2(gx * 3 + 19, gy * 5 - 7);
        const cx = gx * patch - camX + h * 170;
        const cy = gy * patch - camY + hash2(gy, gx) * 170;
        const r = 130 + h * 150;
        const g = c.createRadialGradient(cx, cy, 6, cx, cy, r);
        const col = h > 0.5 ? this.map.decor : accent;
        g.addColorStop(0, col + "14");
        g.addColorStop(1, col + "00");
        c.save(); c.translate(cx, cy); c.scale(1, 0.62); c.translate(-cx, -cy);
        c.fillStyle = g; c.beginPath(); c.arc(cx, cy, r, 0, TAU); c.fill();
        c.restore();
      }
    }
    // 道路（世界座標固定間距，捲動時形成地標感）
    const roadGap = 1296, roadW = 84;
    const drawRoad = (vertical: boolean, at: number) => {
      const g = vertical
        ? c.createLinearGradient(at - roadW / 2, 0, at + roadW / 2, 0)
        : c.createLinearGradient(0, at - roadW / 2, 0, at + roadW / 2);
      g.addColorStop(0, pathCol + "00");
      g.addColorStop(0.2, pathCol + "59");
      g.addColorStop(0.5, pathCol + "80");
      g.addColorStop(0.8, pathCol + "59");
      g.addColorStop(1, pathCol + "00");
      c.fillStyle = g;
      if (vertical) c.fillRect(at - roadW / 2, 0, roadW, H);
      else c.fillRect(0, at - roadW / 2, W, roadW);
    };
    for (let wx = Math.floor((camX - 648) / roadGap) * roadGap + 648; wx < camX + W + roadGap; wx += roadGap) drawRoad(true, wx - camX);
    for (let wy = Math.floor((camY - 648) / roadGap) * roadGap + 648; wy < camY + H + roadGap; wy += roadGap) drawRoad(false, wy - camY);

    const tile = 128;
    const x0 = Math.floor(camX / tile), x1 = Math.floor((camX + W) / tile);
    const y0 = Math.floor(camY / tile), y1 = Math.floor((camY + H) / tile);
    for (let gx = x0; gx <= x1; gx++) {
      for (let gy = y0; gy <= y1; gy++) {
        const x = gx * tile - camX, y = gy * tile - camY;
        if ((gx + gy) % 2 === 0) {
          c.fillStyle = this.map.ground2 + "12";
          c.fillRect(x, y, tile, tile);
        }
        if (fortress) {
          c.strokeStyle = "rgba(120,102,78,0.05)"; c.lineWidth = 1.2;
          c.strokeRect(x + 2, y + 2, tile - 4, tile - 4);
        }
        const h1 = hash2(gx, gy), h2 = hash2(gy * 3 + 7, gx * 5 - 2), h3 = hash2(gx - 11, gy + 23);
        // 細紋理：草葉 / 碎石 / 裂紋（確定性 hash；低畫質減少筆觸）
        for (let i = 0; i < [2, 1, 0][this.quality]!; i++) {
          const hx = hash2(gx * 31 + i * 7, gy * 17 - i * 3);
          const hy = hash2(gx * 13 - i * 5, gy * 29 + i * 11);
          const tx = x + 8 + hx * (tile - 16), ty = y + 8 + hy * (tile - 16);
          if (fortress) {
            if (hx > 0.72) { // 裂紋
              c.strokeStyle = "rgba(110,94,72,0.34)"; c.lineWidth = 1.4; c.lineCap = "round";
              c.beginPath(); c.moveTo(tx, ty);
              c.lineTo(tx + (hy - 0.5) * 22, ty + 7 + hx * 8);
              c.lineTo(tx + (hx - 0.5) * 26, ty + 15 + hy * 8);
              c.stroke();
            } else {
              c.fillStyle = hx > 0.4 ? "rgba(96,84,66,0.36)" : "rgba(232,220,200,0.22)";
              c.beginPath(); c.ellipse(tx, ty, 2.4 + hx * 3.4, 1.7 + hy * 2.2, hx * 3, 0, TAU); c.fill();
            }
          } else {
            c.strokeStyle = theme === "autumn" ? (hx > 0.45 ? "rgba(184,110,62,0.36)" : "rgba(212,154,92,0.30)")
              : theme === "river" ? (hx > 0.45 ? "rgba(84,140,140,0.34)" : "rgba(120,168,160,0.28)")
              : theme === "road" ? (hx > 0.45 ? "rgba(160,140,100,0.34)" : "rgba(190,170,130,0.28)")
              : hx > 0.45 ? "rgba(74,102,72,0.34)" : "rgba(110,140,104,0.28)";
            c.lineWidth = 1.7; c.lineCap = "round";
            const sway = Math.sin(this.time * 2.1 + gx * 1.7 + gy + i) * 1.3;
            c.beginPath(); c.moveTo(tx, ty);
            c.quadraticCurveTo(tx + sway, ty - 5, tx + sway * 1.6 + (hx - 0.5) * 4, ty - 8.5 - hy * 4);
            c.stroke();
            if (hx > 0.86) {
              c.fillStyle = "rgba(248,230,160,0.75)";
              c.beginPath(); c.arc(tx + 3, ty - 3, 1.7, 0, TAU); c.fill();
            }
          }
        }
        // 小裝飾（地面層）
        const dx = x + 24 + h2 * 80, dy = y + 34 + h3 * 62;
        if (!fortress) {
          if (h1 >= 0.30 && h1 < 0.335) { // 草叢
            c.strokeStyle = this.map.decor; c.lineWidth = 2.7; c.lineCap = "round";
            for (let i = -3; i <= 3; i++) {
              const sway = Math.sin(this.time * 2.3 + gx * 2 + i * 0.9) * 2;
              c.beginPath(); c.moveTo(dx + i * 4.4, dy);
              c.quadraticCurveTo(dx + i * 5.2 + sway, dy - 11, dx + i * 7 + sway * 1.5, dy - 17 - (3 - Math.abs(i)) * 2.4);
              c.stroke();
            }
            c.strokeStyle = "rgba(169,199,162,0.8)"; c.lineWidth = 1.7;
            for (let i = -2; i <= 2; i++) {
              c.beginPath(); c.moveTo(dx + i * 5, dy);
              c.quadraticCurveTo(dx + i * 6, dy - 8, dx + i * 7.5, dy - 12 - (2 - Math.abs(i)) * 2);
              c.stroke();
            }
          } else if (h1 >= 0.335 && h1 < 0.355) { // 花叢
            for (let f = 0; f < 4; f++) {
              const fx = dx + (hash2(gx + f * 7, gy) - 0.5) * 30;
              const fy = dy + (hash2(gx, gy + f * 11) - 0.5) * 18;
              c.strokeStyle = "#7E9470"; c.lineWidth = 1.8; c.lineCap = "round";
              c.beginPath(); c.moveTo(fx, fy + 7); c.quadraticCurveTo(fx + Math.sin(this.time * 2.4 + f) * 1.6, fy + 2, fx, fy - 2); c.stroke();
              for (let i = 0; i < 5; i++) {
                const a = (i / 5) * TAU;
                c.fillStyle = f % 2 ? "#F2B8CC" : "#F8E6A0";
                c.beginPath(); c.arc(fx + Math.cos(a) * 4.6, fy - 4 + Math.sin(a) * 4.6, 3.7, 0, TAU); c.fill();
              }
              c.fillStyle = "#E8A23E"; c.beginPath(); c.arc(fx, fy - 4, 3.1, 0, TAU); c.fill();
              c.fillStyle = "rgba(255,255,255,0.75)"; c.beginPath(); c.arc(fx - 1, fy - 5, 1.1, 0, TAU); c.fill();
            }
          } else if (h1 >= 0.355 && h1 < 0.367) { // 水窪（反光）
            const g = c.createRadialGradient(dx - 6, dy - 3, 2, dx, dy, 24);
            g.addColorStop(0, "rgba(220,242,248,0.72)");
            g.addColorStop(0.62, "rgba(168,212,232,0.48)");
            g.addColorStop(1, "rgba(168,212,232,0.08)");
            c.fillStyle = g;
            c.beginPath(); c.ellipse(dx, dy, 25, 10.5, 0.12, 0, TAU); c.fill();
            c.strokeStyle = "rgba(255,255,255,0.65)"; c.lineWidth = 1.7;
            c.beginPath(); c.ellipse(dx, dy, 15 + Math.sin(this.time * 2.2 + gx) * 2.4, 5.6, 0.12, Math.PI * 1.08, Math.PI * 1.72); c.stroke();
          } else if (h1 >= 0.367 && h1 < 0.38) { // 石頭群
            for (let i = 0; i < 3; i++) {
              const rx = dx + (i - 1) * 13 + hash2(gx + i, gy) * 6;
              const ry = dy + (i % 2) * 6;
              const rs = 8.5 - i * 1.7;
              const g = c.createLinearGradient(rx, ry - rs, rx, ry + rs);
              g.addColorStop(0, "#C4BCA8"); g.addColorStop(1, "#8A8474");
              c.fillStyle = g;
              c.beginPath(); c.ellipse(rx, ry, rs + 3.5, rs * 0.72, 0, 0, TAU); c.fill();
              c.fillStyle = "rgba(255,255,255,0.42)";
              c.beginPath(); c.ellipse(rx - rs * 0.34, ry - rs * 0.34, rs * 0.48, rs * 0.26, -0.4, 0, TAU); c.fill();
            }
          }
        } else {
          if (h1 >= 0.30 && h1 < 0.332) { // 碎石堆
            for (let i = 0; i < 5; i++) {
              const rx = dx + (hash2(gx + i * 9, gy) - 0.5) * 38;
              const ry = dy + (hash2(gx, gy + i * 7) - 0.5) * 20;
              const rs = 4.5 + hash2(i * 13, gx + gy) * 6;
              const g = c.createLinearGradient(rx, ry - rs, rx, ry + rs);
              g.addColorStop(0, "#C9B896"); g.addColorStop(1, "#8A7A5F");
              c.fillStyle = g;
              c.beginPath();
              c.moveTo(rx - rs, ry + rs * 0.5); c.lineTo(rx - rs * 0.4, ry - rs * 0.7);
              c.lineTo(rx + rs * 0.55, ry - rs * 0.9); c.lineTo(rx + rs, ry + rs * 0.25);
              c.lineTo(rx + rs * 0.3, ry + rs * 0.75);
              c.closePath(); c.fill();
              c.strokeStyle = "rgba(110,94,72,0.4)"; c.lineWidth = 1.1; c.stroke();
            }
          } else if (h1 >= 0.332 && h1 < 0.352) { // 枯草
            c.strokeStyle = "rgba(190,168,116,0.85)"; c.lineWidth = 2.2; c.lineCap = "round";
            for (let i = -3; i <= 3; i++) {
              const sway = Math.sin(this.time * 2.6 + gx + i) * 2.2;
              c.beginPath(); c.moveTo(dx + i * 4.2, dy);
              c.quadraticCurveTo(dx + i * 5 + sway, dy - 9, dx + i * 7.5 + sway * 1.6, dy - 13 - (3 - Math.abs(i)) * 1.8);
              c.stroke();
            }
          } else if (h1 >= 0.352 && h1 < 0.368) { // 地磚破損 + 青苔
            c.fillStyle = "rgba(110,94,72,0.30)";
            c.beginPath(); c.ellipse(dx, dy, 21, 9.5, 0.2, 0, TAU); c.fill();
            c.fillStyle = "rgba(126,148,112,0.50)";
            for (let i = 0; i < 4; i++) {
              c.beginPath();
              c.ellipse(dx + (hash2(gx + i * 3, gy) - 0.5) * 30, dy + (hash2(gx, gy + i * 5) - 0.5) * 12, 5.5, 2.8, hash2(i, gx) * 3, 0, TAU);
              c.fill();
            }
          }
        }
      }
    }
    // 實體地圖物件（樹/巨石/山丘/城堡…）：由障礙系統確定性散布，進 y 排序與角色互相遮擋
    return obstaclesInRect(theme, camX, camY, camX + W, camY + H, this.obstacleScratch);
  }

  private drawObstacle(c: CanvasRenderingContext2D, ob: Obstacle, sx: (x: number) => number, sy: (y: number) => number) {
    const x = sx(ob.x), y = sy(ob.y);
    const seed = ob.seed;
    const s = ob.scale;
    const accent = this.map.accent ?? "#E8C84A";
    // 玩家在高物後方被遮擋時，物件半透明（看得見自己，不會被樹冠/城堡吞掉）
    let alpha = 1;
    const behind = (ax: number, ay: number) =>
      ay < ob.y + 6 && ay > ob.y - ob.drawH && Math.abs(ax - ob.x) < ob.drawW * 0.52;
    if ((ob.height === "high" || ob.height === "mid") &&
        (behind(this.px, this.py) || this.companions.some((comp) => behind(comp.x, comp.y)))) {
      alpha = 0.46;
    }
    // 足跡底影：標示實體範圍（不可穿越區一目了然，又不搶眼）
    if (ob.colliders.length) {
      c.save();
      c.globalAlpha = alpha;
      for (const col of ob.colliders) {
        const cxp = sx(col.cx), cyp = sy(col.cy);
        const g = c.createRadialGradient(cxp, cyp, 2, cxp, cyp, col.rx * 1.18);
        g.addColorStop(0, "rgba(43,54,45,0.20)");
        g.addColorStop(0.78, "rgba(43,54,45,0.13)");
        g.addColorStop(1, "rgba(43,54,45,0)");
        c.save(); c.translate(cxp, cyp); c.scale(1, Math.max(0.3, col.ry / col.rx)); c.translate(-cxp, -cyp);
        c.fillStyle = g; c.beginPath(); c.arc(cxp, cyp, col.rx * 1.18, 0, TAU); c.fill();
        c.restore();
      }
      c.restore();
    }
    const shadow = (rx: number, strength = 0.22) => {
      const g = c.createRadialGradient(x, y + 4 * s, 2, x, y + 4 * s, rx * s);
      g.addColorStop(0, `rgba(43,54,45,${strength})`);
      g.addColorStop(1, "rgba(43,54,45,0)");
      c.save(); c.translate(x, y + 4 * s); c.scale(1, 0.34); c.translate(-x, -(y + 4 * s));
      c.fillStyle = g; c.beginPath(); c.arc(x, y + 4 * s, rx * s, 0, TAU); c.fill();
      c.restore();
    };
    c.save();
    c.globalAlpha = alpha;
    c.translate(x, y);
    c.scale(s, s);
    switch (ob.kind) {
      case "tree": {
        shadow(30, 0.24);
        // 樹幹與枝椏
        const trunkG = c.createLinearGradient(-6, -34, 6, 4);
        trunkG.addColorStop(0, "#9A7350"); trunkG.addColorStop(1, "#634832");
        c.fillStyle = trunkG;
        c.beginPath();
        c.moveTo(-5.5, 4); c.quadraticCurveTo(-4, -16, -2.6, -30);
        c.lineTo(2.8, -30); c.quadraticCurveTo(4.2, -14, 6, 4);
        c.quadraticCurveTo(0, 7, -5.5, 4);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(74,52,34,0.55)"; c.lineWidth = 1.2; c.stroke();
        // 樹根（實體感：根盤抓住地面，標示不可穿越的樹幹足跡）
        c.strokeStyle = "#6E4E34"; c.lineWidth = 3.2; c.lineCap = "round";
        c.beginPath(); c.moveTo(-3.5, 2); c.quadraticCurveTo(-10, 5, -15, 8); c.stroke();
        c.beginPath(); c.moveTo(3.5, 2); c.quadraticCurveTo(10, 5, 15, 8); c.stroke();
        c.lineWidth = 2.4;
        c.beginPath(); c.moveTo(0, 4); c.quadraticCurveTo(-2, 8, -6, 10.5); c.stroke();
        c.beginPath(); c.moveTo(1.5, 4); c.quadraticCurveTo(4, 8, 8, 10); c.stroke();
        c.strokeStyle = "rgba(96,132,88,0.8)"; c.lineWidth = 1.8;
        for (let i = 0; i < 5; i++) {
          const gx2 = -17 + i * 8.5;
          const sway2 = Math.sin(this.time * 2.4 + seed + i * 1.2) * 1.5;
          c.beginPath(); c.moveTo(gx2, 9);
          c.quadraticCurveTo(gx2 + sway2, 3, gx2 + sway2 * 1.7, -2 - (i % 3) * 2);
          c.stroke();
        }
        c.strokeStyle = "#7A5A3E"; c.lineWidth = 3.6; c.lineCap = "round";
        c.beginPath(); c.moveTo(-1, -24); c.quadraticCurveTo(-11, -31, -16, -38); c.stroke();
        c.beginPath(); c.moveTo(1.5, -26); c.quadraticCurveTo(10, -33, 15, -40); c.stroke();
        c.strokeStyle = "rgba(99,72,50,0.65)"; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(-2.2, -4); c.quadraticCurveTo(-1.2, -16, -0.6, -27); c.stroke();
        // 樹冠（多層圓 + 高光 + 果實）
        const sway = Math.sin(this.time * 1.35 + seed) * 1.5;
        const blobs: [number, number, number, string][] = [
          [0, -52, 27, "#5E7A62"], [-19, -40, 19, "#6E8A6A"], [19, -41, 20, "#6E8A6A"],
          [-9, -60, 19, "#7E9A7A"], [11, -59, 18, "#75926E"], [0, -44, 21, "#68826A"],
        ];
        for (const [bx, by, br, col] of blobs) {
          const g = c.createRadialGradient(bx + sway - br * 0.32, by - br * 0.36, 2, bx + sway, by, br);
          g.addColorStop(0, col);
          g.addColorStop(1, "#42584A");
          c.fillStyle = g;
          c.beginPath(); c.arc(bx + sway, by, br, 0, TAU); c.fill();
        }
        // 樹冠墨線：點葉皴弧
        c.strokeStyle = "rgba(43,54,46,0.45)"; c.lineWidth = 1.6; c.lineCap = "round";
        for (const [bx, by, br] of blobs) {
          for (let i = 0; i < 3; i++) {
            const aa = hash2(Math.round(seed * 10) + i * 7, Math.round(bx)) * TAU;
            c.beginPath();
            c.arc(bx + sway + Math.cos(aa) * br * 0.45, by + Math.sin(aa) * br * 0.4, br * 0.34, aa, aa + 2.1);
            c.stroke();
          }
        }
        c.fillStyle = "rgba(240,238,214,0.42)";
        for (const [bx, by, br] of [[-12, -62, 9], [8, -66, 7.5], [-22, -48, 6.5]] as const) {
          c.beginPath(); c.ellipse(bx + sway, by, br, br * 0.55, -0.5, 0, TAU); c.fill();
        }
        for (let i = 0; i < 7; i++) {
          const fx = (hash2(Math.round(seed * 10) + i * 7, 3) - 0.5) * 46 + sway;
          const fy = -62 + hash2(i * 11, Math.round(seed * 10)) * 34;
          c.fillStyle = i % 2 ? "#E86A7A" : "#F2A65A";
          c.beginPath(); c.arc(fx, fy, 2.7, 0, TAU); c.fill();
          c.fillStyle = "rgba(255,255,255,0.8)";
          c.beginPath(); c.arc(fx - 0.9, fy - 0.9, 0.95, 0, TAU); c.fill();
        }
        break;
      }
      case "tent": {
        shadow(38, 0.22);
        // 營帳兩側布面
        const leftG = c.createLinearGradient(-34, -38, 0, 8);
        leftG.addColorStop(0, "#F2E6CC"); leftG.addColorStop(1, "#D8C49E");
        const rightG = c.createLinearGradient(0, -38, 34, 8);
        rightG.addColorStop(0, "#E4D2AE"); rightG.addColorStop(1, "#BFA87E");
        c.fillStyle = leftG;
        c.beginPath(); c.moveTo(-35, 7); c.lineTo(0, -39); c.lineTo(0, 7); c.closePath(); c.fill();
        c.fillStyle = rightG;
        c.beginPath(); c.moveTo(35, 7); c.lineTo(0, -39); c.lineTo(0, 7); c.closePath(); c.fill();
        c.strokeStyle = "rgba(122,98,66,0.55)"; c.lineWidth = 1.4; c.lineJoin = "round";
        c.beginPath(); c.moveTo(-35, 7); c.lineTo(0, -39); c.lineTo(35, 7); c.stroke();
        // 布紋縫線
        c.strokeStyle = "rgba(150,126,88,0.42)"; c.lineWidth = 1.2;
        for (const t of [0.3, 0.58, 0.82]) {
          c.beginPath();
          c.moveTo(-35 + 35 * t, 7 - 46 * t);
          c.lineTo(35 - 35 * t, 7 - 46 * t);
          c.stroke();
        }
        // 帳門（透出暖光）
        const doorG = c.createLinearGradient(0, -16, 0, 8);
        doorG.addColorStop(0, "#8A6544"); doorG.addColorStop(1, "#5C4230");
        c.fillStyle = doorG;
        c.beginPath(); c.moveTo(-10.5, 7.5); c.lineTo(0, -17); c.lineTo(10.5, 7.5); c.closePath(); c.fill();
        c.fillStyle = `rgba(248,205,120,${0.55 + Math.sin(this.time * 5.5 + seed) * 0.13})`;
        c.beginPath(); c.moveTo(-4.6, 7.5); c.lineTo(0, -11); c.lineTo(4.6, 7.5); c.closePath(); c.fill();
        // 頂桿與小旗
        c.strokeStyle = "#7A5A3E"; c.lineWidth = 3; c.lineCap = "round";
        c.beginPath(); c.moveTo(0, -38); c.lineTo(0, -50); c.stroke();
        const wave = Math.sin(this.time * 4.2 + seed) * 2.2;
        c.fillStyle = accent;
        c.beginPath();
        c.moveTo(0, -50);
        c.quadraticCurveTo(9, -48.5 + wave, 17, -45.5 + wave);
        c.quadraticCurveTo(9, -43 + wave * 0.5, 0, -42.5);
        c.closePath(); c.fill();
        // 營繩與地釘
        c.strokeStyle = "rgba(122,98,66,0.65)"; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(-27, -8); c.lineTo(-42, 9); c.stroke();
        c.beginPath(); c.moveTo(27, -8); c.lineTo(42, 9); c.stroke();
        c.fillStyle = "#7A5A3E";
        c.beginPath(); c.arc(-42, 9, 2.4, 0, TAU); c.fill();
        c.beginPath(); c.arc(42, 9, 2.4, 0, TAU); c.fill();
        break;
      }
      case "hay": {
        shadow(27, 0.20);
        const hayG = c.createLinearGradient(0, -34, 0, 6);
        hayG.addColorStop(0, "#F2D98C"); hayG.addColorStop(0.6, "#E0BE6E"); hayG.addColorStop(1, "#B8944E");
        c.fillStyle = hayG;
        c.beginPath();
        c.moveTo(-25, 6);
        c.quadraticCurveTo(-24, -22, 0, -33);
        c.quadraticCurveTo(24, -22, 25, 6);
        c.quadraticCurveTo(0, 11, -25, 6);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(150,116,52,0.5)"; c.lineWidth = 1.3; c.stroke();
        c.strokeStyle = "rgba(184,148,78,0.75)"; c.lineWidth = 1.7; c.lineCap = "round";
        for (let i = 0; i < 11; i++) {
          const hx = -19 + i * 3.8;
          const top = -30 + Math.abs(i - 5) * 2.6;
          c.beginPath(); c.moveTo(hx, top);
          c.quadraticCurveTo(hx + Math.sin(seed + i) * 3.4, -12, hx + (i - 5) * 1.15, 5);
          c.stroke();
        }
        c.strokeStyle = "#7A5A3E"; c.lineWidth = 3;
        c.beginPath(); c.moveTo(0, -31); c.lineTo(0, -42); c.stroke();
        c.fillStyle = accent;
        c.beginPath(); c.moveTo(0, -42); c.lineTo(12, -38.5); c.lineTo(0, -35); c.closePath(); c.fill();
        break;
      }
      case "fence": {
        shadow(34, 0.16);
        c.strokeStyle = "#8A6B52"; c.lineWidth = 4.4; c.lineCap = "round";
        c.beginPath(); c.moveTo(-34, -13); c.lineTo(34, -16); c.stroke();
        c.beginPath(); c.moveTo(-34, -3); c.lineTo(34, -6); c.stroke();
        c.strokeStyle = "rgba(255,240,214,0.42)"; c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(-34, -14.6); c.lineTo(34, -17.6); c.stroke();
        for (let i = 0; i < 5; i++) {
          const fx = -30 + i * 15;
          const fy = -14.5 - i * 0.75;
          const postG = c.createLinearGradient(fx - 3, fy - 12, fx + 3, fy + 12);
          postG.addColorStop(0, "#A8845F"); postG.addColorStop(1, "#75573F");
          c.fillStyle = postG;
          c.beginPath();
          c.moveTo(fx - 3.2, fy + 13); c.lineTo(fx - 3.2, fy - 9);
          c.lineTo(fx, fy - 13.5); c.lineTo(fx + 3.2, fy - 9);
          c.lineTo(fx + 3.2, fy + 13);
          c.closePath(); c.fill();
          c.strokeStyle = "rgba(90,64,42,0.5)"; c.lineWidth = 1.1; c.stroke();
        }
        break;
      }
      case "banner": case "flag": {
        shadow(20, 0.18);
        c.strokeStyle = "#6E5640"; c.lineWidth = 4.2; c.lineCap = "round";
        c.beginPath(); c.moveTo(0, 6); c.lineTo(0, -56); c.stroke();
        c.strokeStyle = "#9A7A58"; c.lineWidth = 1.7;
        c.beginPath(); c.moveTo(-1.2, 4); c.lineTo(-1.2, -54); c.stroke();
        c.fillStyle = "#D9A441"; c.beginPath(); c.arc(0, -58.5, 3.6, 0, TAU); c.fill();
        c.fillStyle = "rgba(255,255,255,0.8)"; c.beginPath(); c.arc(-1.2, -59.8, 1.25, 0, TAU); c.fill();
        const wave = Math.sin(this.time * 3.8 + seed) * 3;
        const wave2 = Math.cos(this.time * 3.1 + seed) * 2.2;
        const flagCol = ob.kind === "banner" ? accent : "#C65D4E";
        const flagG = c.createLinearGradient(0, -56, 34, -34);
        flagG.addColorStop(0, flagCol); flagG.addColorStop(1, flagCol + "CC");
        c.fillStyle = flagG;
        c.beginPath();
        c.moveTo(1.5, -55.5);
        c.quadraticCurveTo(17, -54 + wave, 33, -49 + wave);
        c.quadraticCurveTo(24, -43.5 + wave2, 33, -37.5 + wave2);
        c.quadraticCurveTo(17, -35.5 + wave * 0.5, 1.5, -36.5);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(90,64,42,0.4)"; c.lineWidth = 1.2; c.stroke();
        c.fillStyle = "rgba(255,246,224,0.94)";
        c.font = "900 14px \"Zen Maru Gothic\", sans-serif";
        c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText(this.map.flagChar, 15.5, -45.8 + wave * 0.55);
        // 底座石
        c.fillStyle = "#9A8B72";
        c.beginPath(); c.ellipse(0, 6.5, 11, 4.6, 0, 0, TAU); c.fill();
        c.fillStyle = "#B2A184";
        c.beginPath(); c.ellipse(-3, 4.8, 6, 2.8, -0.2, 0, TAU); c.fill();
        break;
      }
      case "wall": {
        shadow(46, 0.24);
        const wallG = c.createLinearGradient(0, -42, 0, 8);
        wallG.addColorStop(0, "#C9B896"); wallG.addColorStop(0.6, "#AB9A7E"); wallG.addColorStop(1, "#8A7A5F");
        c.fillStyle = wallG;
        c.beginPath();
        c.moveTo(-44, 7); c.lineTo(-40, -30); c.lineTo(40, -30); c.lineTo(44, 7);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(100,84,62,0.55)"; c.lineWidth = 1.5; c.stroke();
        // 磚縫
        c.strokeStyle = "rgba(110,94,72,0.42)"; c.lineWidth = 1.5;
        for (let row = 0; row < 3; row++) {
          const ry = -19 + row * 10.5;
          c.beginPath(); c.moveTo(-41 + row, ry); c.lineTo(41 - row, ry); c.stroke();
          for (let i = 0; i < 5; i++) {
            const bx = -32 + i * 16 + (row % 2) * 8;
            c.beginPath(); c.moveTo(bx, ry); c.lineTo(bx, ry + 10.5); c.stroke();
          }
        }
        // 雉堞
        for (let i = 0; i < 5; i++) {
          const bx = -40 + i * 16.5;
          const merlonG = c.createLinearGradient(bx, -44, bx, -29);
          merlonG.addColorStop(0, "#D8C6A4"); merlonG.addColorStop(1, "#A08B66");
          c.fillStyle = merlonG;
          c.beginPath(); c.roundRect(bx, -43.5, 11.5, 14.5, 2); c.fill();
          c.strokeStyle = "rgba(100,84,62,0.55)"; c.lineWidth = 1.2; c.stroke();
        }
        c.fillStyle = "#B8A88F";
        c.fillRect(-42, -31.5, 84, 4);
        // 牆面旗幟
        const wave = Math.sin(this.time * 3.6 + seed) * 2;
        c.fillStyle = "#C65D4E";
        c.beginPath();
        c.moveTo(-7, -29); c.lineTo(7, -29); c.lineTo(7 + wave * 0.4, -8);
        c.lineTo(0, -13.5); c.lineTo(-7 + wave * 0.4, -8);
        c.closePath(); c.fill();
        c.fillStyle = "rgba(255,246,224,0.95)";
        c.font = "900 11px \"Zen Maru Gothic\", sans-serif";
        c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText("關", 0, -21);
        // 青苔
        c.fillStyle = "rgba(126,148,112,0.45)";
        for (let i = 0; i < 4; i++) {
          c.beginPath();
          c.ellipse(-32 + hash2(Math.round(seed * 10) + i * 7, 5) * 64, -4 + hash2(i * 9, 2) * 9, 6.5, 3, hash2(i, 8) * 3, 0, TAU);
          c.fill();
        }
        break;
      }
      case "tower": {
        shadow(34, 0.26);
        const towerG = c.createLinearGradient(-24, -58, 24, 8);
        towerG.addColorStop(0, "#C9B896"); towerG.addColorStop(0.6, "#AB9A7E"); towerG.addColorStop(1, "#857355");
        c.fillStyle = towerG;
        c.beginPath();
        c.moveTo(-25, 7); c.lineTo(-20, -46); c.lineTo(20, -46); c.lineTo(25, 7);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(100,84,62,0.55)"; c.lineWidth = 1.5; c.stroke();
        c.strokeStyle = "rgba(110,94,72,0.40)"; c.lineWidth = 1.5;
        for (let row = 0; row < 4; row++) {
          const ry = -35 + row * 11.5;
          c.beginPath(); c.moveTo(-22 + row * 0.7, ry); c.lineTo(22 - row * 0.7, ry); c.stroke();
        }
        // 箭窗（暖光）
        const winG = c.createLinearGradient(0, -34, 0, -16);
        winG.addColorStop(0, "#FFE8B8"); winG.addColorStop(1, "#E8A23E");
        c.fillStyle = winG;
        c.beginPath(); c.roundRect(-4.6, -34, 9.2, 17, 4.6); c.fill();
        c.strokeStyle = "rgba(100,74,44,0.7)"; c.lineWidth = 1.6; c.stroke();
        c.strokeStyle = "rgba(100,74,44,0.55)"; c.lineWidth = 1.4;
        c.beginPath(); c.moveTo(0, -34); c.lineTo(0, -17); c.stroke();
        const glow = c.createRadialGradient(0, -25.5, 2, 0, -25.5, 30);
        glow.addColorStop(0, `rgba(248,205,120,${0.30 + Math.sin(this.time * 4.6 + seed) * 0.07})`);
        glow.addColorStop(1, "rgba(248,205,120,0)");
        c.fillStyle = glow; c.beginPath(); c.arc(0, -25.5, 30, 0, TAU); c.fill();
        // 塔頂雉堞 + 旗
        for (let i = 0; i < 4; i++) {
          const bx = -21 + i * 11.5;
          c.fillStyle = "#D8C6A4";
          c.beginPath(); c.roundRect(bx, -59, 9, 13.5, 1.8); c.fill();
          c.strokeStyle = "rgba(100,84,62,0.55)"; c.lineWidth = 1.1; c.stroke();
        }
        c.fillStyle = "#B8A88F"; c.fillRect(-22.5, -47.5, 45, 4);
        c.strokeStyle = "#6E5640"; c.lineWidth = 3; c.lineCap = "round";
        c.beginPath(); c.moveTo(0, -47); c.lineTo(0, -72); c.stroke();
        const wave = Math.sin(this.time * 4 + seed) * 2.4;
        c.fillStyle = "#C65D4E";
        c.beginPath();
        c.moveTo(1, -71.5);
        c.quadraticCurveTo(12, -70 + wave, 22, -66.5 + wave);
        c.quadraticCurveTo(12, -63.5 + wave * 0.5, 1, -62.5);
        c.closePath(); c.fill();
        c.fillStyle = "rgba(255,246,224,0.95)";
        c.font = "900 10px \"Zen Maru Gothic\", sans-serif";
        c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText("虎", 10.5, -66.8 + wave * 0.6);
        break;
      }
      case "brazier": {
        shadow(20, 0.20);
        const flick = Math.sin(this.time * 9.5 + seed * 3) * 1.8;
        const glow = c.createRadialGradient(0, -18, 2, 0, -18, 46);
        glow.addColorStop(0, `rgba(248,180,100,${0.42 + flick * 0.035})`);
        glow.addColorStop(1, "rgba(248,180,100,0)");
        c.fillStyle = glow; c.beginPath(); c.arc(0, -18, 46, 0, TAU); c.fill();
        // 三腳架
        c.strokeStyle = "#4A4038"; c.lineWidth = 3.6; c.lineCap = "round";
        c.beginPath(); c.moveTo(-7, -4); c.lineTo(-11, 8); c.stroke();
        c.beginPath(); c.moveTo(7, -4); c.lineTo(11, 8); c.stroke();
        c.beginPath(); c.moveTo(0, -3); c.lineTo(0, 9); c.stroke();
        // 火盆
        const bowlG = c.createLinearGradient(0, -14, 0, 2);
        bowlG.addColorStop(0, "#8A7350"); bowlG.addColorStop(1, "#4E4234");
        c.fillStyle = bowlG;
        c.beginPath();
        c.moveTo(-15, -13); c.quadraticCurveTo(0, -8.5, 15, -13);
        c.quadraticCurveTo(12, -1, 0, 0.5);
        c.quadraticCurveTo(-12, -1, -15, -13);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(58,48,42,0.55)"; c.lineWidth = 1.3; c.stroke();
        c.fillStyle = "#3A3230";
        c.beginPath(); c.ellipse(0, -12.4, 13.5, 3.6, 0, 0, TAU); c.fill();
        // 木炭
        for (let i = 0; i < 5; i++) {
          c.fillStyle = i % 2 ? "#5C4230" : "#7A4A3A";
          c.beginPath(); c.ellipse(-8 + i * 4, -12.6 + (i % 2) * 1.4, 3.2, 2, i * 0.5, 0, TAU); c.fill();
        }
        // 火焰三層
        const flameH = 19 + flick * 2.2;
        c.fillStyle = "rgba(242,120,62,0.88)";
        c.beginPath();
        c.moveTo(-8.5, -12);
        c.quadraticCurveTo(-7, -12 - flameH * 0.62, flick * 0.7, -12 - flameH);
        c.quadraticCurveTo(7, -12 - flameH * 0.62, 8.5, -12);
        c.quadraticCurveTo(0, -8.8, -8.5, -12);
        c.fill();
        c.fillStyle = "rgba(248,190,90,0.94)";
        c.beginPath();
        c.moveTo(-5.4, -11.6);
        c.quadraticCurveTo(-4.2, -11.6 - flameH * 0.45, flick * 0.5, -11.6 - flameH * 0.72);
        c.quadraticCurveTo(4.2, -11.6 - flameH * 0.45, 5.4, -11.6);
        c.quadraticCurveTo(0, -9.2, -5.4, -11.6);
        c.fill();
        c.fillStyle = "rgba(255,243,200,0.96)";
        c.beginPath(); c.ellipse(flick * 0.3, -14.5, 2.7, 5.2 + flick * 0.5, 0, 0, TAU); c.fill();
        // 火星
        for (let i = 0; i < 4; i++) {
          const t = (this.time * (0.55 + i * 0.13) + hash2(Math.round(seed * 10) + i * 7, 4)) % 1;
          c.fillStyle = `rgba(248,205,120,${0.9 - t * 0.85})`;
          c.beginPath();
          c.arc(Math.sin(this.time * 3 + i * 2.4 + seed) * (3 + t * 7), -16 - t * 30, 1.7 - t * 0.8, 0, TAU);
          c.fill();
        }
        break;
      }
      case "barrel": {
        shadow(19, 0.20);
        const barrelG = c.createLinearGradient(-14, -24, 14, 6);
        barrelG.addColorStop(0, "#B8845A"); barrelG.addColorStop(0.55, "#96683F"); barrelG.addColorStop(1, "#75502E");
        c.fillStyle = barrelG;
        c.beginPath();
        c.moveTo(-11.5, -21);
        c.quadraticCurveTo(-15.5, -8, -12.5, 6);
        c.quadraticCurveTo(0, 9.5, 12.5, 6);
        c.quadraticCurveTo(15.5, -8, 11.5, -21);
        c.quadraticCurveTo(0, -24.5, -11.5, -21);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(90,62,38,0.55)"; c.lineWidth = 1.3; c.stroke();
        c.fillStyle = "#C99768";
        c.beginPath(); c.ellipse(0, -21.5, 11.5, 3.8, 0, 0, TAU); c.fill();
        c.strokeStyle = "rgba(90,62,38,0.5)"; c.stroke();
        c.strokeStyle = "rgba(90,62,38,0.42)"; c.lineWidth = 1.4;
        for (const lx of [-7, 0, 7]) {
          c.beginPath(); c.moveTo(lx, -20.5);
          c.quadraticCurveTo(lx * 1.28, -7, lx * 1.08, 6.5);
          c.stroke();
        }
        c.strokeStyle = "#5C4F38"; c.lineWidth = 3.4;
        c.beginPath(); c.moveTo(-14.2, -13.5); c.quadraticCurveTo(0, -10.8, 14.2, -13.5); c.stroke();
        c.beginPath(); c.moveTo(-13.6, 1.5); c.quadraticCurveTo(0, 4.4, 13.6, 1.5); c.stroke();
        c.strokeStyle = "rgba(255,240,214,0.5)"; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(-14.2, -14.8); c.quadraticCurveTo(0, -12.1, 14.2, -14.8); c.stroke();
        break;
      }
      case "crate": {
        shadow(24, 0.20);
        const crateG = c.createLinearGradient(-18, -26, 18, 7);
        crateG.addColorStop(0, "#C09A6B"); crateG.addColorStop(1, "#8A6544");
        c.fillStyle = crateG;
        c.beginPath(); c.roundRect(-18, -25, 36, 32, 3); c.fill();
        c.strokeStyle = "rgba(90,62,38,0.6)"; c.lineWidth = 1.5; c.stroke();
        c.strokeStyle = "rgba(122,90,58,0.65)"; c.lineWidth = 2.2;
        c.beginPath(); c.moveTo(-18, -14.5); c.lineTo(18, -14.5); c.stroke();
        c.beginPath(); c.moveTo(-18, -4); c.lineTo(18, -4); c.stroke();
        c.strokeStyle = "#7A5638"; c.lineWidth = 4;
        c.beginPath(); c.moveTo(-17, -24); c.lineTo(17, 6); c.stroke();
        c.beginPath(); c.moveTo(17, -24); c.lineTo(-17, 6); c.stroke();
        c.strokeStyle = "rgba(255,240,214,0.4)"; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(-17, -25.2); c.lineTo(17, 4.8); c.stroke();
        c.fillStyle = "#5C4633";
        for (const [nx, ny] of [[-15, -22], [15, -22], [-15, 4], [15, 4]] as const) {
          c.beginPath(); c.arc(nx, ny, 1.7, 0, TAU); c.fill();
        }
        // 糧草標記
        c.fillStyle = "rgba(255,246,224,0.92)";
        c.font = "900 13px \"Zen Maru Gothic\", sans-serif";
        c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText("糧", 0, -9.2);
        break;
      }
      case "sail": { // 赤壁：火船帆影（船身 + 白帆 + 火光）
        shadow(40, 0.20);
        const hullG = c.createLinearGradient(0, -8, 0, 10);
        hullG.addColorStop(0, "#9A7350"); hullG.addColorStop(1, "#5C4230");
        c.fillStyle = hullG;
        c.beginPath();
        c.moveTo(-38, -2); c.quadraticCurveTo(-30, 9, -12, 10.5);
        c.lineTo(24, 10.5); c.quadraticCurveTo(36, 8, 40, -4);
        c.quadraticCurveTo(20, 1.5, 0, 1.5); c.quadraticCurveTo(-24, 1.5, -38, -2);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(74,52,34,0.55)"; c.lineWidth = 1.3; c.stroke();
        c.strokeStyle = "#6E5640"; c.lineWidth = 3.4; c.lineCap = "round";
        c.beginPath(); c.moveTo(0, 4); c.lineTo(0, -52); c.stroke();
        const wave = Math.sin(this.time * 2.6 + seed) * 2.4;
        const sailG = c.createLinearGradient(-4, -50, 30, -8);
        sailG.addColorStop(0, "#FFF8E8"); sailG.addColorStop(1, "#E4D2AE");
        c.fillStyle = sailG;
        c.beginPath();
        c.moveTo(2, -50);
        c.quadraticCurveTo(24 + wave, -38, 27 + wave, -12);
        c.quadraticCurveTo(14, -16, 2, -14);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(150,126,88,0.55)"; c.lineWidth = 1.2; c.stroke();
        c.fillStyle = accent;
        c.beginPath();
        c.moveTo(0, -52); c.quadraticCurveTo(10, -51 + wave * 0.5, 18, -47.5 + wave * 0.5);
        c.quadraticCurveTo(9, -45, 0, -44.5); c.closePath(); c.fill();
        // 船頭火盆
        const flick = Math.sin(this.time * 9 + seed * 3) * 1.6;
        c.fillStyle = "rgba(242,120,62,0.9)";
        c.beginPath();
        c.moveTo(28, -4); c.quadraticCurveTo(31, -14 - flick, 34.5, -4);
        c.quadraticCurveTo(31.5, -1, 28, -4); c.fill();
        c.fillStyle = "rgba(255,243,200,0.95)";
        c.beginPath(); c.ellipse(31.4, -6.5, 1.9, 3.6, 0, 0, TAU); c.fill();
        break;
      }
      case "reed": { // 江岸蘆葦
        shadow(22, 0.14);
        for (let i = -4; i <= 4; i++) {
          const sway = Math.sin(this.time * 2.2 + seed + i * 0.8) * 2.6;
          const hgt = 34 - Math.abs(i) * 2.6;
          c.strokeStyle = i % 2 ? "#7FA88C" : "#5E8A72"; c.lineWidth = 2.4; c.lineCap = "round";
          c.beginPath(); c.moveTo(i * 4.6, 6);
          c.quadraticCurveTo(i * 5.4 + sway * 0.5, 6 - hgt * 0.6, i * 6.4 + sway, 6 - hgt);
          c.stroke();
          c.fillStyle = "#E8DCC0";
          c.beginPath(); c.ellipse(i * 6.4 + sway, 4 - hgt, 2.3, 5.2, sway * 0.04, 0, TAU); c.fill();
        }
        break;
      }
      case "signpost": { // 長坂坡路標
        shadow(18, 0.18);
        c.strokeStyle = "#7A5A3E"; c.lineWidth = 4.6; c.lineCap = "round";
        c.beginPath(); c.moveTo(0, 8); c.lineTo(0, -38); c.stroke();
        c.strokeStyle = "#9A7A58"; c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(-1.3, 6); c.lineTo(-1.3, -36); c.stroke();
        const board = (by: number, dir: number, text: string) => {
          const g = c.createLinearGradient(0, by - 7, 0, by + 7);
          g.addColorStop(0, "#C09A6B"); g.addColorStop(1, "#8A6544");
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(-2 * dir, by - 6.5); c.lineTo(24 * dir, by - 6.5);
          c.lineTo(30 * dir, by); c.lineTo(24 * dir, by + 6.5); c.lineTo(-2 * dir, by + 6.5);
          c.closePath(); c.fill();
          c.strokeStyle = "rgba(90,64,42,0.55)"; c.lineWidth = 1.2; c.stroke();
          c.fillStyle = "#FFF6E0";
          c.font = "900 10.5px \"Zen Maru Gothic\", sans-serif";
          c.textAlign = "center"; c.textBaseline = "middle";
          c.fillText(text, 11 * dir, by + 0.5);
        };
        board(-30, 1, "當陽");
        board(-15, -1, "長坂");
        c.fillStyle = "#9A8B72";
        c.beginPath(); c.ellipse(0, 8.5, 11, 4.4, 0, 0, TAU); c.fill();
        break;
      }
      case "maple": { // 五丈原秋楓
        shadow(30, 0.22);
        const trunkG = c.createLinearGradient(-6, -34, 6, 4);
        trunkG.addColorStop(0, "#8A6544"); trunkG.addColorStop(1, "#543E2A");
        c.fillStyle = trunkG;
        c.beginPath();
        c.moveTo(-5.5, 4); c.quadraticCurveTo(-4, -16, -2.6, -30);
        c.lineTo(2.8, -30); c.quadraticCurveTo(4.2, -14, 6, 4);
        c.quadraticCurveTo(0, 7, -5.5, 4);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(74,52,34,0.55)"; c.lineWidth = 1.2; c.stroke();
        // 樹根（實體感：根盤抓住地面，標示不可穿越的樹幹足跡）
        c.strokeStyle = "#6E4E34"; c.lineWidth = 3.2; c.lineCap = "round";
        c.beginPath(); c.moveTo(-3.5, 2); c.quadraticCurveTo(-10, 5, -15, 8); c.stroke();
        c.beginPath(); c.moveTo(3.5, 2); c.quadraticCurveTo(10, 5, 15, 8); c.stroke();
        c.lineWidth = 2.4;
        c.beginPath(); c.moveTo(0, 4); c.quadraticCurveTo(-2, 8, -6, 10.5); c.stroke();
        c.beginPath(); c.moveTo(1.5, 4); c.quadraticCurveTo(4, 8, 8, 10); c.stroke();
        c.strokeStyle = "rgba(96,132,88,0.8)"; c.lineWidth = 1.8;
        for (let i = 0; i < 5; i++) {
          const gx2 = -17 + i * 8.5;
          const sway2 = Math.sin(this.time * 2.4 + seed + i * 1.2) * 1.5;
          c.beginPath(); c.moveTo(gx2, 9);
          c.quadraticCurveTo(gx2 + sway2, 3, gx2 + sway2 * 1.7, -2 - (i % 3) * 2);
          c.stroke();
        }
        c.strokeStyle = "#6E4E34"; c.lineWidth = 3.6; c.lineCap = "round";
        c.beginPath(); c.moveTo(-1, -24); c.quadraticCurveTo(-11, -31, -16, -38); c.stroke();
        c.beginPath(); c.moveTo(1.5, -26); c.quadraticCurveTo(10, -33, 15, -40); c.stroke();
        const sway = Math.sin(this.time * 1.35 + seed) * 1.5;
        const blobs: [number, number, number, string][] = [
          [0, -52, 26, "#C65D3E"], [-18, -40, 18, "#D97A3C"], [18, -41, 19, "#D97A3C"],
          [-9, -60, 18, "#E8A23E"], [11, -59, 17, "#D98C4A"], [0, -44, 20, "#C96A44"],
        ];
        for (const [bx, by, br, col] of blobs) {
          const g = c.createRadialGradient(bx + sway - br * 0.32, by - br * 0.36, 2, bx + sway, by, br);
          g.addColorStop(0, col);
          g.addColorStop(1, "#8C4630");
          c.fillStyle = g;
          c.beginPath(); c.arc(bx + sway, by, br, 0, TAU); c.fill();
        }
        c.fillStyle = "rgba(255,240,214,0.4)";
        for (const [bx, by, br] of [[-12, -62, 8.5], [8, -66, 7], [-22, -48, 6]] as const) {
          c.beginPath(); c.ellipse(bx + sway, by, br, br * 0.55, -0.5, 0, TAU); c.fill();
        }
        // 落葉
        for (let i = 0; i < 5; i++) {
          const t = (this.time * (0.22 + i * 0.045) + hash2(Math.round(seed * 10) + i * 7, 6)) % 1;
          const lx = Math.sin(seed + i * 2.2) * 20 + t * -14 + sway;
          const ly = -48 + t * 52;
          c.save(); c.translate(lx, ly); c.rotate(this.time * 2.4 + i * 1.7);
          c.fillStyle = ["#D97A3C", "#E8B84A", "#C65D3E"][i % 3]!;
          c.globalAlpha = 0.9 - t * 0.35;
          c.beginPath();
          c.moveTo(0, -4.2); c.quadraticCurveTo(3.6, -1, 0, 4.2); c.quadraticCurveTo(-3.6, -1, 0, -4.2);
          c.fill(); c.restore();
          c.globalAlpha = alpha;
        }
        break;
      }
      case "rock": { // 巨石：多切面岩體 + 層理 + 青苔 + 裂紋（高物，擋箭）
        shadow(46, 0.26);
        const palettes: [string, string, string][] = [
          ["#CFC8B8", "#9A9484", "#6E685C"], // 灰岩
          ["#D8C4A8", "#AE9678", "#7E6A52"], // 砂岩
          ["#BCC8CC", "#8A9AA0", "#5E6E74"], // 青石
        ];
        const [hi, mid, dark] = palettes[ob.variant % 3]!;
        const sd = Math.round(seed * 10);
        // 側邊小岩（先畫，襯托主岩）
        for (const [ox, oy, os] of [[-40, 6, 0.52], [42, 8, 0.44]] as const) {
          const g = c.createLinearGradient(ox, oy - 34 * os, ox, oy + 10 * os);
          g.addColorStop(0, mid); g.addColorStop(1, dark);
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(ox - 30 * os, oy + 8 * os);
          c.lineTo(ox - 22 * os, oy - 18 * os);
          c.lineTo(ox - 4 * os, oy - 34 * os);
          c.lineTo(ox + 20 * os, oy - 26 * os);
          c.lineTo(ox + 30 * os, oy + 2 * os);
          c.lineTo(ox + 14 * os, oy + 10 * os);
          c.closePath(); c.fill();
          c.strokeStyle = "rgba(58,52,44,0.45)"; c.lineWidth = 1.3; c.lineJoin = "round"; c.stroke();
        }
        // 主岩體
        const bodyG = c.createLinearGradient(-38, -72, 34, 14);
        bodyG.addColorStop(0, hi); bodyG.addColorStop(0.55, mid); bodyG.addColorStop(1, dark);
        c.fillStyle = bodyG;
        c.beginPath();
        c.moveTo(-42, 12);
        c.lineTo(-38, -26); c.lineTo(-24, -56); c.lineTo(-6, -72);
        c.lineTo(18, -66); c.lineTo(36, -42); c.lineTo(42, -8);
        c.lineTo(30, 12); c.quadraticCurveTo(0, 18, -42, 12);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(58,52,44,0.55)"; c.lineWidth = 1.8; c.lineJoin = "round"; c.stroke();
        // 切面：左亮面 / 右暗面 / 頂面
        c.fillStyle = "rgba(255,250,235,0.38)";
        c.beginPath();
        c.moveTo(-24, -56); c.lineTo(-6, -72); c.lineTo(4, -40); c.lineTo(-12, -18); c.lineTo(-30, -30);
        c.closePath(); c.fill();
        c.fillStyle = "rgba(43,40,34,0.20)";
        c.beginPath();
        c.moveTo(18, -66); c.lineTo(36, -42); c.lineTo(42, -8); c.lineTo(30, 12); c.lineTo(14, -6); c.lineTo(8, -38);
        c.closePath(); c.fill();
        c.fillStyle = "rgba(255,252,240,0.5)";
        c.beginPath();
        c.moveTo(-6, -72); c.lineTo(18, -66); c.lineTo(8, -52); c.lineTo(-14, -56);
        c.closePath(); c.fill();
        // 層理線（沉積紋）
        c.strokeStyle = "rgba(70,62,50,0.35)"; c.lineWidth = 1.5; c.lineCap = "round";
        for (let i = 0; i < 4; i++) {
          const ly = -44 + i * 15 + hash2(sd + i * 7, 3) * 5;
          c.beginPath();
          c.moveTo(-34 + i * 2.5, ly + 6);
          c.quadraticCurveTo(-6, ly - 3, 30 - i * 3, ly + 4);
          c.stroke();
        }
        // 裂紋
        c.strokeStyle = "rgba(52,46,38,0.55)"; c.lineWidth = 1.6;
        c.beginPath();
        c.moveTo(2, -62); c.lineTo(-3, -44); c.lineTo(5, -30); c.lineTo(1, -14);
        c.stroke();
        c.lineWidth = 1.2;
        c.beginPath(); c.moveTo(-3, -44); c.lineTo(-15, -36); c.stroke();
        c.beginPath(); c.moveTo(5, -30); c.lineTo(17, -24); c.stroke();
        // 青苔與小草
        c.fillStyle = "rgba(110,146,100,0.55)";
        for (let i = 0; i < 5; i++) {
          const mx = -30 + hash2(sd + i * 11, 8) * 58;
          const my = -8 + hash2(i * 13, sd) * 16;
          c.beginPath(); c.ellipse(mx, my, 7 + hash2(i, sd) * 6, 3.4, hash2(sd, i) * 2, 0, TAU); c.fill();
        }
        c.strokeStyle = "rgba(96,132,88,0.85)"; c.lineWidth = 1.9; c.lineCap = "round";
        for (let i = 0; i < 6; i++) {
          const gx2 = -40 + i * 15 + hash2(sd + i * 5, 2) * 7;
          const sway = Math.sin(this.time * 2.3 + seed + i) * 1.6;
          c.beginPath(); c.moveTo(gx2, 13);
          c.quadraticCurveTo(gx2 + sway, 5, gx2 + sway * 1.7, -1 - hash2(i, sd + 4) * 5);
          c.stroke();
        }
        // 頂部小石與高光點
        c.fillStyle = hi;
        c.beginPath(); c.ellipse(14, -68, 8, 5, 0.3, 0, TAU); c.fill();
        c.fillStyle = "rgba(255,255,255,0.65)";
        c.beginPath(); c.ellipse(-16, -60, 6.5, 3.2, -0.5, 0, TAU); c.fill();
        break;
      }
      case "hill": { // 山丘：層疊等高線 + 草坡漸層 + 岩露頭 + 丘頂松（高物，需繞路）
        shadow(92, 0.24);
        const sd = Math.round(seed * 10);
        const autumn = this.theme() === "autumn";
        const river = this.theme() === "river";
        const grassHi = autumn ? "#DDBB7E" : river ? "#A8C8AC" : "#A9C49A";
        const grassMid = autumn ? "#C4A468" : river ? "#7FA98C" : "#84A878";
        const grassLo = autumn ? "#9A7E4E" : river ? "#5E8470" : "#5E7E5C";
        // 主丘體（多層等高線由外而內）
        const layers: [number, number, number, string][] = [
          [98, 14, 46, grassLo], [84, 4, 42, grassMid], [66, -8, 38, grassMid],
          [48, -20, 33, grassHi], [31, -31, 27, grassHi],
        ];
        for (const [rx, cy, ry, col] of layers) {
          const g = c.createLinearGradient(0, cy - ry, 0, cy + ry);
          g.addColorStop(0, col); g.addColorStop(1, grassLo);
          c.fillStyle = g;
          c.beginPath(); c.ellipse(0, cy, rx, ry, 0, Math.PI, TAU); // 上半弧
          c.quadraticCurveTo(rx * 0.92, cy + ry * 0.72, 0, cy + ry * 0.8);
          c.quadraticCurveTo(-rx * 0.92, cy + ry * 0.72, -rx, cy);
          c.closePath(); c.fill();
        }
        // 等高線墨弧
        c.strokeStyle = "rgba(58,74,56,0.34)"; c.lineWidth = 1.6; c.lineCap = "round";
        for (const [rx, cy, ry] of layers.slice(1)) {
          c.beginPath(); c.ellipse(0, cy, rx, ry, 0, Math.PI * 1.12, Math.PI * 1.88); c.stroke();
        }
        // 坡面光影：左上亮、右下暗
        c.fillStyle = "rgba(255,250,225,0.20)";
        c.beginPath(); c.ellipse(-30, -34, 38, 20, -0.45, 0, TAU); c.fill();
        c.fillStyle = "rgba(43,58,44,0.16)";
        c.beginPath(); c.ellipse(46, 8, 42, 22, 0.35, 0, TAU); c.fill();
        // 岩石露頭
        for (const [ox, oy, os] of [[-58, 16, 1], [62, 20, 0.8], [30, -16, 0.55]] as const) {
          const g = c.createLinearGradient(ox, oy - 16 * os, ox, oy + 8 * os);
          g.addColorStop(0, "#CFC8B8"); g.addColorStop(1, "#7E786C");
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(ox - 17 * os, oy + 7 * os);
          c.lineTo(ox - 11 * os, oy - 10 * os);
          c.lineTo(ox + 2 * os, oy - 17 * os);
          c.lineTo(ox + 15 * os, oy - 8 * os);
          c.lineTo(ox + 17 * os, oy + 6 * os);
          c.closePath(); c.fill();
          c.strokeStyle = "rgba(58,52,44,0.42)"; c.lineWidth = 1.2; c.lineJoin = "round"; c.stroke();
          c.fillStyle = "rgba(255,252,240,0.5)";
          c.beginPath(); c.ellipse(ox - 4 * os, oy - 12 * os, 6 * os, 3 * os, -0.4, 0, TAU); c.fill();
        }
        // 丘頂松樹（水墨松：彎幹 + 雲片樹冠）
        const sway = Math.sin(this.time * 1.2 + seed) * 1.3;
        c.strokeStyle = "#5C4633"; c.lineWidth = 4.4; c.lineCap = "round";
        c.beginPath(); c.moveTo(-14, -44);
        c.quadraticCurveTo(-18, -62, -10, -76);
        c.stroke();
        c.lineWidth = 2.8;
        c.beginPath(); c.moveTo(-13, -64); c.quadraticCurveTo(-26, -70, -34, -68); c.stroke();
        c.beginPath(); c.moveTo(-11, -72); c.quadraticCurveTo(2, -80, 12, -78); c.stroke();
        const pineCol = autumn ? "#B85C3E" : "#4E7260";
        const pineHi = autumn ? "#D97A3C" : "#6E9478";
        for (const [px2, py2, pr] of [[-34, -72, 15], [12, -82, 16], [-10, -88, 18], [-24, -82, 13]] as const) {
          const g = c.createRadialGradient(px2 + sway - pr * 0.3, py2 - pr * 0.35, 2, px2 + sway, py2, pr);
          g.addColorStop(0, pineHi); g.addColorStop(1, pineCol);
          c.fillStyle = g;
          c.save(); c.translate(px2 + sway, py2); c.scale(1, 0.52);
          c.beginPath(); c.arc(0, 0, pr, 0, TAU); c.fill();
          c.restore();
        }
        c.strokeStyle = "rgba(43,54,46,0.4)"; c.lineWidth = 1.4;
        for (let i = 0; i < 5; i++) {
          const px2 = -30 + hash2(sd + i * 7, 6) * 44 + sway;
          const py2 = -86 + hash2(i * 9, sd) * 14;
          c.beginPath(); c.arc(px2, py2, 6.5, 0.3, 2.4); c.stroke();
        }
        // 坡面草簇與野花
        c.strokeStyle = autumn ? "rgba(160,120,64,0.8)" : "rgba(84,118,80,0.85)";
        c.lineWidth = 1.8; c.lineCap = "round";
        for (let i = 0; i < 9; i++) {
          const gx2 = -76 + hash2(sd + i * 13, 4) * 152;
          const gy2 = 26 - Math.abs(gx2) * 0.34 + hash2(i * 7, sd + 2) * 12;
          const sw = Math.sin(this.time * 2.4 + seed + i * 1.3) * 1.8;
          c.beginPath(); c.moveTo(gx2, gy2);
          c.quadraticCurveTo(gx2 + sw, gy2 - 6, gx2 + sw * 1.7, gy2 - 10 - hash2(i, sd) * 4);
          c.stroke();
          if (i % 3 === 0) {
            c.fillStyle = i % 2 ? "#F2B8CC" : "#F8E6A0";
            c.beginPath(); c.arc(gx2 + sw * 1.7, gy2 - 12, 2.6, 0, TAU); c.fill();
          }
        }
        break;
      }
      case "castle": { // 城堡：雙塔 + 主樓 + 城門 + 瓦簷 + 旗幟（高物，擋箭擋衝鋒）
        shadow(104, 0.28);
        const sd = Math.round(seed * 10);
        const stoneHi = "#D8C6A4", stoneMid = "#B4A07E", stoneLo = "#8A7A5F";
        const roofHi = "#7E8CA0", roofLo = "#4E5E74";
        const tower = (tx: number, tw: number, th: number) => {
          const g = c.createLinearGradient(tx - tw / 2, -th, tx + tw / 2, 10);
          g.addColorStop(0, stoneHi); g.addColorStop(0.6, stoneMid); g.addColorStop(1, stoneLo);
          c.fillStyle = g;
          c.beginPath();
          c.moveTo(tx - tw / 2 - 3, 10); c.lineTo(tx - tw / 2, -th);
          c.lineTo(tx + tw / 2, -th); c.lineTo(tx + tw / 2 + 3, 10);
          c.closePath(); c.fill();
          c.strokeStyle = "rgba(100,84,62,0.55)"; c.lineWidth = 1.5; c.stroke();
          // 石磚縫
          c.strokeStyle = "rgba(110,94,72,0.38)"; c.lineWidth = 1.3;
          for (let row = 0; row < Math.floor(th / 15); row++) {
            const ry = -th + 14 + row * 15;
            c.beginPath(); c.moveTo(tx - tw / 2 + 1, ry); c.lineTo(tx + tw / 2 - 1, ry); c.stroke();
            const bx = tx + ((row % 2) * 2 - 1) * tw * 0.22;
            c.beginPath(); c.moveTo(bx, ry); c.lineTo(bx, ry + 15); c.stroke();
          }
          // 箭窗暖光
          const winG = c.createLinearGradient(0, -th + 24, 0, -th + 44);
          winG.addColorStop(0, "#FFE8B8"); winG.addColorStop(1, "#E8A23E");
          c.fillStyle = winG;
          c.beginPath(); c.roundRect(tx - 4.5, -th + 24, 9, 19, 4.5); c.fill();
          c.strokeStyle = "rgba(100,74,44,0.7)"; c.lineWidth = 1.4; c.stroke();
          const glow = c.createRadialGradient(tx, -th + 33, 2, tx, -th + 33, 26);
          glow.addColorStop(0, `rgba(248,205,120,${0.26 + Math.sin(this.time * 4.4 + seed + tx) * 0.06})`);
          glow.addColorStop(1, "rgba(248,205,120,0)");
          c.fillStyle = glow; c.beginPath(); c.arc(tx, -th + 33, 26, 0, TAU); c.fill();
          // 雉堞
          for (let i = 0; i < 3; i++) {
            const bx = tx - tw / 2 + 2 + i * (tw / 3);
            c.fillStyle = stoneHi;
            c.beginPath(); c.roundRect(bx, -th - 11, tw / 3 - 5, 12, 2); c.fill();
            c.strokeStyle = "rgba(100,84,62,0.5)"; c.lineWidth = 1.1; c.stroke();
          }
          c.fillStyle = stoneMid; c.fillRect(tx - tw / 2 - 2, -th - 2, tw + 4, 4.5);
          // 錐形瓦頂
          const roofG = c.createLinearGradient(tx, -th - 52, tx, -th - 8);
          roofG.addColorStop(0, roofHi); roofG.addColorStop(1, roofLo);
          c.fillStyle = roofG;
          c.beginPath();
          c.moveTo(tx - tw / 2 - 9, -th - 8);
          c.quadraticCurveTo(tx - tw * 0.18, -th - 34, tx, -th - 54);
          c.quadraticCurveTo(tx + tw * 0.18, -th - 34, tx + tw / 2 + 9, -th - 8);
          c.quadraticCurveTo(tx, -th - 1, tx - tw / 2 - 9, -th - 8);
          c.closePath(); c.fill();
          c.strokeStyle = "rgba(52,64,82,0.6)"; c.lineWidth = 1.5; c.lineJoin = "round"; c.stroke();
          // 瓦紋
          c.strokeStyle = "rgba(237,242,248,0.28)"; c.lineWidth = 1.3;
          for (const t of [0.32, 0.58, 0.82]) {
            c.beginPath();
            c.moveTo(tx - (tw / 2 + 9) * t, -th - 8 - (1 - t) * 30);
            c.quadraticCurveTo(tx, -th - 4 - (1 - t) * 34, tx + (tw / 2 + 9) * t, -th - 8 - (1 - t) * 30);
            c.stroke();
          }
          // 塔尖金珠
          c.fillStyle = "#D9A441"; c.beginPath(); c.arc(tx, -th - 56, 3.6, 0, TAU); c.fill();
          c.fillStyle = "rgba(255,255,255,0.85)"; c.beginPath(); c.arc(tx - 1.2, -th - 57.3, 1.2, 0, TAU); c.fill();
        };
        // 主樓（先畫，雙塔在前）
        const keepG = c.createLinearGradient(-56, -118, 56, 12);
        keepG.addColorStop(0, stoneHi); keepG.addColorStop(0.6, stoneMid); keepG.addColorStop(1, stoneLo);
        c.fillStyle = keepG;
        c.beginPath();
        c.moveTo(-58, 12); c.lineTo(-52, -104); c.lineTo(52, -104); c.lineTo(58, 12);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(100,84,62,0.55)"; c.lineWidth = 1.6; c.stroke();
        c.strokeStyle = "rgba(110,94,72,0.36)"; c.lineWidth = 1.4;
        for (let row = 0; row < 7; row++) {
          const ry = -90 + row * 15;
          c.beginPath(); c.moveTo(-53 + row * 0.6, ry); c.lineTo(53 - row * 0.6, ry); c.stroke();
          for (let i = 0; i < 4; i++) {
            const bx = -38 + i * 25 + (row % 2) * 12;
            c.beginPath(); c.moveTo(bx, ry); c.lineTo(bx, ry + 15); c.stroke();
          }
        }
        // 主樓雉堞 + 大瓦簷
        for (let i = 0; i < 6; i++) {
          const bx = -50 + i * 17.5;
          c.fillStyle = stoneHi;
          c.beginPath(); c.roundRect(bx, -117, 12.5, 14, 2); c.fill();
          c.strokeStyle = "rgba(100,84,62,0.5)"; c.lineWidth = 1.2; c.stroke();
        }
        c.fillStyle = stoneMid; c.fillRect(-54, -105, 108, 5);
        const eaveG = c.createLinearGradient(0, -152, 0, -112);
        eaveG.addColorStop(0, roofHi); eaveG.addColorStop(1, roofLo);
        c.fillStyle = eaveG;
        c.beginPath();
        c.moveTo(-66, -112);
        c.quadraticCurveTo(-34, -138, 0, -150);
        c.quadraticCurveTo(34, -138, 66, -112);
        c.quadraticCurveTo(34, -104, 0, -106);
        c.quadraticCurveTo(-34, -104, -66, -112);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(52,64,82,0.6)"; c.lineWidth = 1.6; c.lineJoin = "round"; c.stroke();
        c.strokeStyle = "rgba(237,242,248,0.26)"; c.lineWidth = 1.4;
        for (const t of [0.4, 0.68, 0.9]) {
          c.beginPath();
          c.moveTo(-66 * t, -112 - (1 - t) * 26);
          c.quadraticCurveTo(0, -104 - (1 - t) * 32, 66 * t, -112 - (1 - t) * 26);
          c.stroke();
        }
        // 屋脊獸與主旗
        c.fillStyle = "#D9A441";
        c.beginPath(); c.ellipse(0, -151, 10, 4.6, 0, 0, TAU); c.fill();
        c.strokeStyle = "#6E5640"; c.lineWidth = 3.4; c.lineCap = "round";
        c.beginPath(); c.moveTo(0, -150); c.lineTo(0, -178); c.stroke();
        const wave = Math.sin(this.time * 3.9 + seed) * 3;
        const flagG = c.createLinearGradient(0, -178, 38, -156);
        flagG.addColorStop(0, "#C65D4E"); flagG.addColorStop(1, "#A84A3C");
        c.fillStyle = flagG;
        c.beginPath();
        c.moveTo(1.5, -177.5);
        c.quadraticCurveTo(19, -176 + wave, 37, -170 + wave);
        c.quadraticCurveTo(27, -164, 37, -158 - wave * 0.5);
        c.quadraticCurveTo(19, -156 + wave * 0.4, 1.5, -157.5);
        c.closePath(); c.fill();
        c.strokeStyle = "rgba(90,50,40,0.45)"; c.lineWidth = 1.2; c.stroke();
        c.fillStyle = "rgba(255,246,224,0.96)";
        c.font = "900 15px \"Zen Maru Gothic\", sans-serif";
        c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText(this.map.flagChar, 17.5, -167 + wave * 0.55);
        // 主樓窗（雙窗暖光）
        for (const wx of [-26, 26]) {
          const winG = c.createLinearGradient(0, -88, 0, -62);
          winG.addColorStop(0, "#FFE8B8"); winG.addColorStop(1, "#E8A23E");
          c.fillStyle = winG;
          c.beginPath(); c.roundRect(wx - 6.5, -88, 13, 25, 6.5); c.fill();
          c.strokeStyle = "rgba(100,74,44,0.7)"; c.lineWidth = 1.6; c.stroke();
          c.strokeStyle = "rgba(100,74,44,0.55)"; c.lineWidth = 1.4;
          c.beginPath(); c.moveTo(wx, -88); c.lineTo(wx, -63); c.moveTo(wx - 6.5, -75.5); c.lineTo(wx + 6.5, -75.5); c.stroke();
        }
        // 城門（拱門 + 木門 + 門釘 + 匾額）
        const gateG = c.createLinearGradient(0, -52, 0, 12);
        gateG.addColorStop(0, "#8A6544"); gateG.addColorStop(1, "#5C4230");
        c.fillStyle = gateG;
        c.beginPath();
        c.moveTo(-19, 12); c.lineTo(-19, -30);
        c.quadraticCurveTo(-19, -52, 0, -52);
        c.quadraticCurveTo(19, -52, 19, -30);
        c.lineTo(19, 12); c.closePath(); c.fill();
        c.strokeStyle = "rgba(74,52,34,0.7)"; c.lineWidth = 2; c.stroke();
        c.strokeStyle = "rgba(58,40,26,0.6)"; c.lineWidth = 1.6;
        c.beginPath(); c.moveTo(0, -51); c.lineTo(0, 12); c.stroke();
        for (const gx2 of [-12.5, -6.2, 6.2, 12.5]) {
          c.beginPath(); c.moveTo(gx2, -44 + Math.abs(gx2) * 0.5); c.lineTo(gx2, 12); c.stroke();
        }
        c.fillStyle = "#D9A441";
        for (const gx2 of [-13, -6.5, 6.5, 13]) {
          for (const gy2 of [-26, -12, 2]) {
            c.beginPath(); c.arc(gx2, gy2, 1.9, 0, TAU); c.fill();
          }
        }
        c.fillStyle = "#3A3230";
        c.beginPath(); c.arc(-4.6, -8, 3.4, 0, TAU); c.fill();
        c.beginPath(); c.arc(4.6, -8, 3.4, 0, TAU); c.fill();
        // 門樓匾額
        c.fillStyle = "#33413B";
        c.beginPath(); c.roundRect(-17, -66, 34, 13, 3); c.fill();
        c.strokeStyle = "#D9A441"; c.lineWidth = 1.6;
        c.beginPath(); c.roundRect(-17, -66, 34, 13, 3); c.stroke();
        c.fillStyle = "#F8E6B8";
        c.font = "900 10.5px \"Zen Maru Gothic\", sans-serif";
        c.textAlign = "center"; c.textBaseline = "middle";
        c.fillText("關", 0, -59.2);
        // 雙塔（前景）
        tower(-72, 46, 104);
        tower(72, 46, 104);
        // 牆根青苔與碎石
        c.fillStyle = "rgba(126,148,112,0.45)";
        for (let i = 0; i < 6; i++) {
          c.beginPath();
          c.ellipse(-84 + hash2(sd + i * 9, 5) * 168, 4 + hash2(i * 7, sd) * 9, 8, 3.6, hash2(i, sd + 3) * 2, 0, TAU);
          c.fill();
        }
        c.fillStyle = "rgba(154,139,114,0.8)";
        for (let i = 0; i < 5; i++) {
          const rx = -88 + hash2(sd + i * 13, 9) * 176;
          c.beginPath(); c.ellipse(rx, 12 + hash2(i * 11, sd) * 5, 5.5, 3, hash2(sd, i) * 2, 0, TAU); c.fill();
        }
        break;
      }
      default:
        break;
    }
    c.restore();
  }

  // ---------- 真人連線：房主權威快照 / 客人端同步 ----------
  private weaponsStr(weapons: OwnedWeapon[]): string {
    return weapons.map((w) => `${w.id}:${w.level}:${w.evolved ? 1 : 0}`).join(",");
  }
  private passivesStr(map: Map<string, number>): string {
    return [...map.entries()].map(([id, lv]) => `${id}:${lv}`).join(",");
  }
  private parseWeapons(str: string, existing: OwnedWeapon[]): OwnedWeapon[] {
    if (!str) return existing;
    return str.split(",").filter(Boolean).map((part) => {
      const [id = "", lv = "1", ev = "0"] = part.split(":");
      const old = existing.find((w) => w.id === id);
      return { id, level: Math.min(5, Math.max(1, Number(lv) || 1)), evolved: ev === "1", timer: old?.timer ?? 0.3, angle: old?.angle ?? 0, side: old?.side ?? 1 };
    });
  }
  private parsePassives(str: string): Map<string, number> {
    const map = new Map<string, number>();
    if (str) for (const part of str.split(",")) {
      const [id = "", lv = "0"] = part.split(":");
      if (id) map.set(id, Number(lv) || 0);
    }
    return map;
  }
  /** 房主：產生緊湊快照（約 10Hz 廣播給客人） */
  makeSnapshot(): NetSnapshot {
    const r1 = (n: number) => Math.round(n * 10) / 10;
    const ri = (n: number) => Math.round(n);
    const kindIdx = (k: Pickup["kind"]) => ["gem", "coin", "meat", "magnet", "bomb", "chest"].indexOf(k);
    const players: NetSnapshot["pl"] = [
      [this.selfPlayerId, ri(this.px), ri(this.py), ri(Math.max(0, this.hp)), ri(this.maxHp), this.playerDown ? 1 : 0, r1(this.playerReviveProg), this.facing,
        this.weaponsStr(this.weapons), this.passivesStr(this.passives),
        this.playerStats.kills, ri(this.playerStats.damage), this.playerStats.rescues, this.playerStats.downCount, 1],
      ...this.companions.map((c): NetSnapshot["pl"][number] => [
        c.playerId ?? "", ri(c.x), ri(c.y), ri(Math.max(0, c.hp)), ri(c.maxHp), c.down ? 1 : 0, r1(c.reviveProg), c.facing,
        this.weaponsStr(c.weapons), this.passivesStr(c.ownPassives),
        c.stats.kills, ri(c.stats.damage), c.stats.rescues, c.stats.downCount, c.connected ? 1 : 0,
      ]),
    ];
    const enemies = this.enemies.filter((e) => !e.dead).slice(0, 220).map((e): NetSnapshot["en"][number] => [
      e.id, ENEMIES.indexOf(e.def), ri(e.x), ri(e.y), ri(Math.max(0, e.hp)), ri(e.maxHp), ri(e.radius),
      e.elite ? 1 : 0, e.boss ? e.boss.id : "", e.flash > 0 ? 1 : 0, e.charmedT > 0 ? 1 : 0,
    ]);
    const pickups = [...this.pickups]
      .sort((a, b) => dist2(a.x, a.y, this.px, this.py) - dist2(b.x, b.y, this.px, this.py))
      .slice(0, 160)
      .map((pk): NetSnapshot["pk"][number] => [pk.id, kindIdx(pk.kind), ri(pk.x), ri(pk.y)]);
    return {
      v: 1, t: r1(this.time), lv: this.level, exp: ri(this.exp), expNext: this.expNext,
      kills: this.kills, coins: this.coins, combo: r1(this.comboCharge),
      boss: this.boss && !this.boss.dead ? [`${this.boss.boss!.title}・${this.boss.boss!.name}`, ri(Math.max(0, this.boss.hp)), ri(this.boss.maxHp)] : null,
      pl: players, en: enemies, pk: pickups,
      pr: this.projectiles.slice(0, 150).map((pr): NetSnapshot["pr"][number] => [pr.kind, ri(pr.x), ri(pr.y), r1(pr.angle), ri(pr.radius), pr.color]),
      ep: this.eProjectiles.slice(0, 120).map((pr): NetSnapshot["ep"][number] => [pr.kind, ri(pr.x), ri(pr.y), r1(pr.angle)]),
      tg: this.telegraphs.map((t): NetSnapshot["tg"][number] => [ri(t.x), ri(t.y), ri(t.radius), r1(Math.min(1, t.t / t.maxT)), t.kind]),
      zn: this.zones.map((z): NetSnapshot["zn"][number] => [ri(z.x), ri(z.y), ri(z.radius), z.kind]),
      sl: this.slashes.map((sl): NetSnapshot["sl"][number] => [ri(sl.x), ri(sl.y), r1(sl.angle), r1(sl.arc), ri(sl.radius), sl.color, r1(Math.max(0, sl.life / sl.maxLife))]),
      rg: this.rings.map((rg): NetSnapshot["rg"][number] => [ri(rg.x), ri(rg.y), ri(rg.radius), rg.color, ri(rg.width)]),
      bo: this.bolts.map((bo): NetSnapshot["bo"][number] => [ri(bo.x1), ri(bo.y1), ri(bo.x2), ri(bo.y2)]),
      pi: this.pillars.map((pi): NetSnapshot["pi"][number] => [ri(pi.x), ri(pi.y), pi.color, ri(pi.width), ri(pi.height), r1(Math.max(0, pi.life / pi.maxLife))]),
    };
  }
  /** 客人：套用房主快照（實體化敵人/拾取/投射物，重用同一渲染器；位置插值平滑） */
  applySnapshot(snap: NetSnapshot) {
    if (!this.netGuest || !snap || snap.v !== 1) return;
    this.time = Math.max(this.time, snap.t);
    this.level = snap.lv;
    this.exp = snap.exp;
    this.expNext = snap.expNext;
    this.kills = snap.kills;
    this.coins = snap.coins;
    this.comboCharge = snap.combo;
    this.guestBoss = snap.boss ? { name: snap.boss[0], hp: snap.boss[1], maxHp: snap.boss[2] } : null;
    // 玩家
    for (const pl of snap.pl) {
      const [pid, x, y, hp, maxHp, down, revivePct, facing, weapons, passives, k, dmg, rescues, downCount, connected] = pl;
      if (pid === this.selfPlayerId) {
        const drift = Math.hypot(x - this.px, y - this.py);
        if (drift > 150) { this.px = x; this.py = y; }
        else if (drift > 26) { this.px += (x - this.px) * 0.35; this.py += (y - this.py) * 0.35; }
        this.hp = hp; this.maxHp = maxHp;
        this.playerDown = down === 1;
        this.playerReviveProg = revivePct;
        this.weapons = this.parseWeapons(weapons, this.weapons);
        this.passives = this.parsePassives(passives);
        this.playerStats = { kills: k, damage: dmg, rescues, downCount };
      } else {
        let comp = this.companions.find((c) => c.playerId === pid);
        if (!comp) continue;
        this.companionTargets.set(pid, { x, y });
        if (Math.hypot(x - comp.x, y - comp.y) > 220) { comp.x = x; comp.y = y; }
        comp.hp = hp; comp.maxHp = maxHp;
        comp.down = down === 1;
        comp.reviveProg = revivePct;
        comp.facing = facing;
        comp.weapons = this.parseWeapons(weapons, comp.weapons);
        comp.ownPassives = this.parsePassives(passives);
        comp.stats = { kills: k, damage: dmg, rescues, downCount };
        comp.connected = connected === 1;
        comp.moving = true;
        comp.walkPhase += 0.9;
      }
    }
    // 敵人（依 id 對照，消失 = 被擊殺，播消散粒子）
    const seen = new Set<number>();
    const byId = new Map(this.enemies.map((e) => [e.id, e]));
    const nextEnemies: Enemy[] = [];
    for (const en of snap.en) {
      const [id, defIdx, x, y, hp, maxHp, radius, elite, bossId, flash, charmed] = en;
      seen.add(id);
      this.enemyTargets.set(id, { x, y });
      let e = byId.get(id);
      if (!e) {
        const def = ENEMIES[defIdx] ?? ENEMIES[0]!;
        e = {
          id, def, x, y, vx: 0, vy: 0, hp, maxHp, speed: def.speed, damage: def.damage, radius,
          flash: 0, phase: (id % 17) / 3, touchCd: 0, shootCd: 9, dashCd: 9, dashT: 0,
          slowT: 0, burnT: 0, burnDps: 0, poisonT: 0, poisonDps: 0, charmedT: 0,
          elite: elite === 1, boss: bossId ? bossById(bossId) : null, skillCd: 9, skillT: 0, attackT: 0,
          knockX: 0, knockY: 0, dead: false, summonCd: 9, stunT: 0,
          anchorX: x, anchorY: y, stuckT: 0, escapeT: 0, escapeSide: 1,
        };
      }
      if (hp < e.hp - 1) e.flash = 0.12;
      e.hp = hp; e.maxHp = maxHp; e.radius = radius;
      e.elite = elite === 1;
      e.boss = bossId ? bossById(bossId) : null;
      if (flash === 1) e.flash = Math.max(e.flash, 0.1);
      e.charmedT = charmed === 1 ? 1 : 0;
      e.phase += 0.55;
      nextEnemies.push(e);
    }
    for (const e of this.enemies) {
      if (!seen.has(e.id) && !e.dead) {
        for (let i = 0; i < 9; i++) {
          const a = Math.random() * TAU, sp = rand(40, 190);
          this.spawnParticle(e.x, e.y, Math.cos(a) * sp, Math.sin(a) * sp - 40, rand(0.3, 0.65), rand(2.5, 5.5), [e.def.color, "#2B2620", "#FFF3D6"][i % 3]!, 300, "circle");
        }
        this.enemyTargets.delete(e.id);
      }
    }
    this.enemies = nextEnemies;
    this.boss = this.enemies.find((e) => e.boss && (e.boss.id === this.map.boss)) ?? null;
    // 拾取 / 投射物 / 區域 / 預警 / 特效（直接實體化）
    const kinds: Pickup["kind"][] = ["gem", "coin", "meat", "magnet", "bomb", "chest"];
    this.pickups = snap.pk.map(([id, kindIdx, x, y]) => ({
      id, x, y, vx: 0, vy: 0, kind: kinds[kindIdx] ?? "gem", value: kindIdx === 0 ? 5 : 1, magnet: false, phase: (id % 13) / 2,
    }));
    this.projectiles = snap.pr.map(([kind, x, y, angle, radius, color]) => ({
      x, y, vx: 0, vy: 0, dmg: 0, radius, pierce: 0, life: 0.2, kind, color, knock: 0,
      homing: 0, slow: 0, burn: 0, charm: false, hitSet: new Set<Enemy>(), angle, spin: 0,
      friendly: true, critBonus: 0, critMul: 2,
    }));
    this.eProjectiles = snap.ep.map(([kind, x, y, angle]) => ({
      x, y, vx: 0, vy: 0, dmg: 0, radius: 7, pierce: 0, life: 0.2, kind, color: "#FF5A2A", knock: 0,
      homing: 0, slow: 0, burn: 0, charm: false, hitSet: new Set<Enemy>(), angle, spin: 0,
      friendly: false, critBonus: 0, critMul: 2,
    }));
    this.telegraphs = snap.tg.map(([x, y, radius, prog, kind]) => ({ x, y, radius, t: prog, maxT: 1, dmg: 0, kind }));
    this.zones = snap.zn.map(([x, y, radius, kind]) => ({ x, y, radius, dps: 0, life: 0.2, kind, tick: 9 }));
    this.slashes = snap.sl.map(([x, y, angle, arc, radius, color, lifePct]) => ({
      x, y, angle, arc, radius, life: Math.max(0.05, lifePct * 0.3), maxLife: 0.3, color,
    }));
    this.rings = snap.rg.map(([x, y, radius, color, width]) => ({ x, y, radius, maxRadius: radius * 1.25, life: 0.16, color, width }));
    this.bolts = snap.bo.map(([x1, y1, x2, y2]) => ({ x1, y1, x2, y2, life: 0.16 }));
    this.pillars = snap.pi.map(([x, y, color, width, height, lifePct]) => ({
      x, y, life: Math.max(0.05, lifePct), maxLife: 1, color, width, height,
    }));
    // 共享升級：客人各自選卡（不暫停）；首份快照（中途加入/重連）只同步等級不補發選卡
    if (!this.guestSynced) {
      this.guestSynced = true;
      this.guestLastLevel = snap.lv;
    } else if (snap.lv > this.guestLastLevel) {
      const ups = snap.lv - this.guestLastLevel;
      this.guestLastLevel = snap.lv;
      audio.levelup();
      for (let i = 0; i < ups; i++) this.cb.onLevelUp(this.makeChoices());
    }
    this.pushHud();
  }
  private updateGuest(dt: number) {
    this.time += dt;
    this.heroAttack = Math.max(0, this.heroAttack - dt * 3.4);
    this.shake = Math.max(0, this.shake - dt * 26);
    this.movePlayer(dt);
    // 插值：敵人與隊友朝快照位置平滑移動
    const k = 1 - Math.exp(-dt * 13);
    for (const e of this.enemies) {
      const t = this.enemyTargets.get(e.id);
      if (t) { e.x += (t.x - e.x) * k; e.y += (t.y - e.y) * k; }
      e.flash = Math.max(0, e.flash - dt);
    }
    for (const c of this.companions) {
      const t = c.playerId ? this.companionTargets.get(c.playerId) : undefined;
      if (t) { c.x += (t.x - c.x) * k; c.y += (t.y - c.y) * k; }
      c.attack = Math.max(0, c.attack - dt * 3.4);
      c.hurtFlash = Math.max(0, c.hurtFlash - dt * 2.4);
    }
    for (const w of this.weapons) w.angle += dt * 2.6;
    for (const c of this.companions) for (const w of c.weapons) w.angle += dt * 2.6;
    this.updateFx(dt);
    this.hudTimer -= dt;
    if (this.hudTimer <= 0) { this.hudTimer = 0.15; this.pushHud(); }
  }
  /** 客人目前移動輸入方向（送給房主） */
  getInputDir(): { x: number; y: number } {
    let mx = this.joyX, my = this.joyY;
    if (this.keys.has("a") || this.keys.has("arrowleft")) mx -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) mx += 1;
    if (this.keys.has("w") || this.keys.has("arrowup")) my -= 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) my += 1;
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    return { x: Math.round(mx * 100) / 100, y: Math.round(my * 100) / 100 };
  }
  /** 房主：套用真人隊友移動輸入 */
  setRemoteInput(playerId: string, x: number, y: number) {
    const c = this.companions.find((comp) => comp.playerId === playerId);
    if (!c) return;
    c.inputX = Math.max(-1, Math.min(1, x));
    c.inputY = Math.max(-1, Math.min(1, y));
    c.inputAt = this.time;
    c.connected = true;
  }
  /** 房主：真人隊友斷線 → AI 接管；重連 → 恢復真人控制 */
  setRemoteConnected(playerId: string, connected: boolean) {
    const c = this.companions.find((comp) => comp.playerId === playerId);
    if (!c) return;
    c.connected = connected;
    if (!connected) {
      c.inputX = 0; c.inputY = 0; c.inputAt = 0;
      this.cb.onBanner(`🤖 ${c.nickname ?? c.hero.name} 斷線`, "AI 暫時接管他的武將");
    } else {
      this.cb.onBanner(`🔌 ${c.nickname ?? c.hero.name} 重新連線！`, "真人控制恢復");
    }
    this.pushHud();
  }
  /** 房主：中途加入 / 重連的真人玩家 */
  addRemotePlayer(info: RemotePlayerInfo) {
    const existing = this.companions.find((c) => c.playerId === info.playerId);
    if (existing) { this.setRemoteConnected(info.playerId, true); return; }
    if (this.companions.length >= 2) return;
    const hero = HEROES.find((h) => h.id === info.heroId) ?? HEROES[0]!;
    const pos = findClearPoint(this.theme(), this.px + 70, this.py + 54, 16);
    const comp: Companion = {
      hero, slot: this.companions.length, x: pos.x, y: pos.y, facing: 1, walkPhase: 0, moving: false,
      hp: hero.hp, maxHp: hero.hp, speed: hero.speed, dmgMul: hero.damage, crit: hero.crit,
      armor: hero.armor, magnetR: hero.magnet * 1.2, cdMul: 1, areaMul: 1,
      weapons: [{ id: hero.weapon, level: 1, evolved: false, timer: 0.4, angle: 0, side: 1 }],
      iframes: 2, hurtFlash: 0, attack: 0, down: false, reviveProg: 0,
      stats: { kills: 0, damage: 0, rescues: 0, downCount: 0 },
      anchorX: pos.x, anchorY: pos.y, stuckT: 0, escapeT: 0, escapeSide: 1,
      gemTarget: null, gemScanT: 0, remote: true, playerId: info.playerId, nickname: info.nickname,
      inputX: 0, inputY: 0, inputAt: 0, connected: true, ownPassives: new Map(),
    };
    this.companions.push(comp);
    this.bond = matchTeamBond([this.hero.id, ...this.companions.map((c) => c.hero.id)]).bond;
    this.recompute();
    comp.hp = comp.maxHp;
    // 中途加入補強：依目前等級自動配裝一半進度
    comp.connected = false;
    const catchUp = Math.floor(this.level / 2);
    for (let i = 0; i < catchUp; i++) this.companionAutoBuild(comp);
    comp.connected = true;
    this.cb.onBanner(`🤝 ${info.nickname} 加入戰場！`, `${hero.icon} ${hero.name} 中途參戰`);
    this.pushHud();
  }
  /** 客人：中途加入的新玩家（建立視覺隊友，狀態由快照同步） */
  addGuestPlayer(info: RemotePlayerInfo) {
    if (info.playerId === this.selfPlayerId) return;
    if (this.companions.some((c) => c.playerId === info.playerId)) return;
    if (this.companions.length >= 2) return;
    const hero = HEROES.find((h) => h.id === info.heroId) ?? HEROES[0]!;
    this.companions.push({
      hero, slot: this.companions.length, x: this.px + 70, y: this.py + 54, facing: 1, walkPhase: 0, moving: false,
      hp: hero.hp, maxHp: hero.hp, speed: hero.speed, dmgMul: hero.damage, crit: hero.crit,
      armor: hero.armor, magnetR: hero.magnet, cdMul: 1, areaMul: 1,
      weapons: [{ id: hero.weapon, level: 1, evolved: false, timer: 0.4, angle: 0, side: 1 }],
      iframes: 0, hurtFlash: 0, attack: 0, down: false, reviveProg: 0,
      stats: { kills: 0, damage: 0, rescues: 0, downCount: 0 },
      anchorX: this.px, anchorY: this.py, stuckT: 0, escapeT: 0, escapeSide: 1,
      gemTarget: null, gemScanT: 0, remote: true, playerId: info.playerId, nickname: info.nickname,
      inputX: 0, inputY: 0, inputAt: 0, connected: true, ownPassives: new Map(),
    });
    this.cb.onBanner(`🤝 ${info.nickname} 加入戰場！`, `${hero.icon} ${hero.name} 中途參戰`);
  }
  /** 房主：套用真人隊友的升級選卡 */
  applyRemoteChoice(playerId: string, choice: Choice) {
    const c = this.companions.find((comp) => comp.playerId === playerId);
    if (!c || !choice || typeof choice.id !== "string") return;
    if (choice.kind === "weapon") {
      const owned = c.weapons.find((w) => w.id === choice.id);
      if (owned) owned.level = Math.min(5, owned.level + 1);
      else if (c.weapons.length < 6 && WEAPONS.some((w) => w.id === choice.id)) {
        c.weapons.push({ id: choice.id, level: 1, evolved: false, timer: 0.2, angle: 0, side: 1 });
      }
    } else if (choice.kind === "evolve") {
      const owned = c.weapons.find((w) => w.id === choice.id);
      if (owned) { owned.evolved = true; owned.level = 5; }
      this.cb.onBanner(`🌟 ${c.nickname ?? c.hero.name} ${weaponById(choice.id).evolveName}！`, "武器進化完成");
    } else if (choice.kind === "passive") {
      if (PASSIVES.some((pp) => pp.id === choice.id)) {
        c.ownPassives.set(choice.id, Math.min(5, (c.ownPassives.get(choice.id) ?? 0) + 1));
        this.recompute();
      }
    } else if (choice.kind === "heal") {
      if (!c.down) c.hp = Math.min(c.maxHp, c.hp + c.maxHp * 0.45);
    } else if (choice.kind === "gold") {
      this.coins += Math.round(120 * this.goldMul);
    }
    this.pushHud();
  }
  /** 房主斷線遷移：客人接任房主，以目前快照狀態繼續模擬 */
  promoteToHost() {
    if (!this.netGuest) return;
    this.netGuest = false;
    this.guestBoss = null;
    // 已實體化的敵人/拾取直接接續；補齊生成事件標記避免重複觸發
    const timeline = this.timeline();
    for (let m = 1; m < timeline.length; m++) {
      if (this.time >= m * SEGMENT_SEC) this.firedEvents.add(`ev${m}`);
    }
    if (this.time >= MIDBOSS_AT_SEC) this.firedEvents.add("midboss");
    if (this.time >= BOSS_AT_SEC) this.firedEvents.add("boss");
    if (this.time >= BOSS_WARN_AT_SEC) this.firedEvents.add("warnBoss");
    if (this.time >= FINAL_WARN_AT_SEC) this.firedEvents.add("warnFinal");
    for (const e of this.enemies) {
      e.shootCd = rand(1, 2.4); e.dashCd = rand(1.5, 3); e.skillCd = 3.2;
      if (e.boss && e.boss.id === this.map.boss) this.boss = e;
    }
    this.enemySeq = this.enemies.reduce((mx, e) => Math.max(mx, e.id), 0);
    this.pickupSeq = this.pickups.reduce((mx, pk) => Math.max(mx, pk.id), 0);
    for (const pk of this.pickups) pk.value = pk.kind === "gem" ? 4 : pk.kind === "coin" ? 5 : pk.kind === "meat" ? 40 : 1;
    this.recompute();
    this.cb.onBanner("👑 你接任房主！", "房主斷線，由你繼續主持戰局");
    this.pushHud();
  }
  /** 客人：收到結算（房主廣播） */
  guestGameOver(r: RunResult) {
    if (this.over) return;
    this.over = true;
    this.victory = r.victory;
    this.cb.onGameOver(r);
  }

}

// ============================================================
// 武器行為註冊表（Weapon Behavior Registry）
// 新增武器：在 data.ts WEAPONS 加一筆定義，再在此註冊行為函式。
// 行為函式簽名：(engine, weapon, dt)；weapon.level 1-5、weapon.evolved 是否進化、
// weapon.timer 冷卻計時（自行重置）、weapon.angle / weapon.side 自由狀態。
// 可用引擎 API：fire / slashArc / explodeAt / nearestEnemy / enemiesNear /
// damageEnemy / spawnParticle / addText / rings / zones / bolts / px / py / facing
// ============================================================
type WeaponBehavior = (e: Engine, w: OwnedWeapon, dt: number) => void;
const aimAngle = (e: Engine, fallbackFacing = true): number => {
  const t = e.nearestEnemy(e.px, e.py, 760);
  if (t) return Math.atan2(t.y - e.py, t.x - e.px);
  return fallbackFacing ? (e.facing > 0 ? 0 : Math.PI) : Math.random() * TAU;
};

export const WEAPON_BEHAVIORS: Record<string, WeaponBehavior> = {
  dragon_spear(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 0.62 : 0.95) * e.cdMul;
    const count = (w.evolved ? 5 : 1 + Math.floor((w.level - 1) / 1.4)) + (w.evolved ? w.level : 0);
    const base = aimAngle(e);
    audio.shoot();
    for (let i = 0; i < count; i++) {
      const spread = count > 1 ? (i - (count - 1) / 2) * 0.13 : 0;
      e.fire({ x: e.px, y: e.py - 10, angle: base + spread, speed: 640, dmg: 15 + w.level * 6.5, kind: "spear", color: "#8FC4E8", pierce: 2 + w.level + (w.evolved ? 6 : 0), radius: 18, knock: 185, homing: w.evolved ? 3.4 : 0, life: 0.78, spin: w.evolved ? 44 : 0 });
    }
  },
  guan_dao(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 0.85 : 1.25) * e.cdMul;
    w.side *= -1;
    const radius = (144 + w.level * 17) * e.areaMul * (w.evolved ? 1.3 : 1);
    const dmg = 26 + w.level * 12;
    if (w.evolved) {
      e.slashArc(0, TAU, radius, dmg, 320, "#7FB88E");
      for (let i = 0; i < 8; i++) {
        e.fire({ x: e.px, y: e.py - 8, angle: (i / 8) * TAU + e.time, speed: 380, dmg: dmg * 0.55, kind: "wind", color: "#9AD8AE", pierce: 4, radius: 20, knock: 200, life: 0.85 });
      }
    } else {
      const base = aimAngle(e);
      e.slashArc(base + w.side * 0.5, 2.5, radius, dmg, 300, "#7FB88E");
    }
  },
  snake_spear(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 0.8 : 1.1) * e.cdMul;
    const base = aimAngle(e);
    const radius = (118 + w.level * 13) * e.areaMul * (w.evolved ? 1.35 : 1);
    const dmg = 24 + w.level * 11;
    e.slashArc(base, 0.85, radius, dmg, 560, "#D8B88C");
    e.slashArc(base + Math.PI, 0.85, radius, dmg, 560, "#D8B88C");
    if (w.level >= 3 || w.evolved) {
      e.slashArc(base + Math.PI / 2, 0.7, radius * 0.9, dmg * 0.8, 520, "#D8B88C");
      e.slashArc(base - Math.PI / 2, 0.7, radius * 0.9, dmg * 0.8, 520, "#D8B88C");
    }
    if (w.evolved) {
      e.rings.push({ x: e.px, y: e.py, radius: 16, maxRadius: radius * 1.15, life: 0.4, color: "#D8B88C", width: 8 });
      e.addShake(3);
    }
    audio.slash();
  },
  feather_fan(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 0.7 : 1.0) * e.cdMul;
    const count = 3 + w.level + (w.evolved ? 4 : 0);
    const base = aimAngle(e);
    audio.shoot();
    for (let i = 0; i < count; i++) {
      const spread = (i - (count - 1) / 2) * 0.16;
      e.fire({ x: e.px, y: e.py - 12, angle: base + spread, speed: 470, dmg: 13 + w.level * 6, kind: "wind", color: w.evolved ? "#F2A65A" : "#BFE3D8", pierce: 2 + Math.floor(w.level / 2), radius: 23 * e.areaMul, knock: 200, slow: 1.6, burn: w.evolved ? 16 + w.level * 5 : 0, life: 1.0 });
    }
  },
  charm(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.5 : 2.1) * e.cdMul;
    const count = 2 + Math.floor(w.level / 1.5) + (w.evolved ? 4 : 0);
    audio.charm();
    // 優先魅惑未被魅惑的強敵
    const targets = e.enemies.filter((en) => !en.dead && en.charmedT <= 0 && !en.boss)
      .sort((a, b) => (b.maxHp - a.maxHp))
      .slice(0, count);
    for (const t of targets) {
      const a = Math.atan2(t.y - e.py, t.x - e.px);
      e.fire({ x: e.px, y: e.py - 14, angle: a, speed: 400, dmg: 8 + w.level * 4, kind: "heart", color: "#F2A0C0", pierce: w.evolved ? 3 : 0, radius: 20, knock: 40, homing: 4.5, charm: true, life: 1.7 });
    }
    if (w.evolved) {
      e.rings.push({ x: e.px, y: e.py, radius: 14, maxRadius: 210 * e.areaMul, life: 0.6, color: "#F2A0C0", width: 7 });
      for (const en of e.enemiesNear(e.px, e.py, 210 * e.areaMul)) {
        if (!en.boss) e.damageEnemy(en, 20 + w.level * 8, 60, (en.x - e.px) / 90, (en.y - e.py) / 90, { charm: 3.6 });
      }
    }
  },
  halberd(e, w, dt) {
    w.angle += dt * (w.evolved ? 7.5 : 5.2);
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 0.55 : 0.95) * e.cdMul;
    const radius = (122 + w.level * 14) * e.areaMul * (w.evolved ? 1.28 : 1);
    const dmg = 34 + w.level * 15;
    if (w.evolved) {
      e.slashArc(w.angle, TAU, radius, dmg, 380, "#E88C7A");
    } else {
      const base = aimAngle(e);
      e.slashArc(base, 3.4, radius, dmg, 380, "#E88C7A");
      e.slashArc(base + Math.PI, 2.2, radius * 0.85, dmg * 0.75, 340, "#E88C7A");
    }
    e.addShake(2.4);
  },
  bagua(e, w, dt) {
    w.angle += dt * 2.4;
    if (w.timer > 0) return;
    w.timer = 0.34;
    const radius = (88 + w.level * 10) * e.areaMul * (w.evolved ? 1.35 : 1);
    const dps = (15 + w.level * 8) * (w.evolved ? 1.7 : 1);
    for (const en of e.enemiesNear(e.px, e.py, radius)) {
      if (en.charmedT > 0) continue;
      const d = Math.hypot(en.x - e.px, en.y - e.py) || 1;
      e.damageEnemy(en, dps * 0.34, 26, (en.x - e.px) / d, (en.y - e.py) / d, { slow: 0.5, noCrit: true });
    }
    if (w.evolved && Math.random() < 0.16) {
      const t = e.nearestEnemy(e.px, e.py, radius + 160);
      if (t) {
        e.bolts.push({ x1: t.x + rand(-30, 30), y1: t.y - 190, x2: t.x, y2: t.y, life: 0.22 });
        audio.thunder();
        e.damageEnemy(t, 46 + w.level * 14, 120, 0, -0.4);
      }
    }
  },
  crossbow(e, w) {
    if (w.timer > 0) return;
    const shots = w.evolved ? 5 : 1 + Math.floor(w.level / 2);
    w.timer = (w.evolved ? 0.42 : 0.52) * e.cdMul;
    audio.shoot();
    for (let i = 0; i < shots; i++) {
      const base = aimAngle(e) + rand(-0.09, 0.09) + (shots > 1 ? (i - (shots - 1) / 2) * 0.07 : 0);
      e.fire({ x: e.px, y: e.py - 12, angle: base, speed: 720, dmg: 11 + w.level * 5.5, kind: "arrow", color: "#C9A86A", pierce: w.evolved ? 3 : Math.floor(w.level / 3), radius: 12, knock: 85, life: 0.95, spin: w.evolved ? 48 : 0 });
    }
  },
  thunder(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.15 : 1.7) * e.cdMul;
    const strikes = 2 + w.level + (w.evolved ? 4 : 0);
    const pool = e.enemies.filter((en) => !en.dead && en.charmedT <= 0 && Math.hypot(en.x - e.px, en.y - e.py) < 640);
    if (!pool.length) { w.timer = 0.3; return; }
    audio.thunder();
    for (let i = 0; i < strikes; i++) {
      const t = pool[Math.floor(Math.random() * pool.length)]!;
      e.bolts.push({ x1: t.x + rand(-36, 36), y1: t.y - 230, x2: t.x, y2: t.y - 8, life: 0.26 });
      e.damageEnemy(t, 30 + w.level * 14, 90, 0, -0.3);
      // 連鎖
      const chainN = w.evolved ? 4 : 2;
      const near = e.enemiesNear(t.x, t.y, 178).filter((en) => en !== t && en.charmedT <= 0).slice(0, chainN);
      for (const n of near) {
        e.bolts.push({ x1: t.x, y1: t.y - 10, x2: n.x, y2: n.y - 8, life: 0.22 });
        e.damageEnemy(n, (30 + w.level * 14) * 0.55, 60, 0, -0.2);
      }
      for (let k = 0; k < 6; k++) e.spawnParticle(t.x, t.y - 8, rand(-110, 110), rand(-130, 10), 0.35, rand(2.5, 5), "#F8E68C", 260, "star");
    }
  },
  twin_swords(e, w, dt) {
    w.angle += dt * (w.evolved ? 4.6 : 3.6);
    if (w.timer > 0) return;
    w.timer = 0.16;
    const count = w.evolved ? 4 : 2;
    const r = (74 + w.level * 7) * e.areaMul;
    const dmg = (13 + w.level * 7) * (w.evolved ? 1.45 : 1);
    for (let i = 0; i < count; i++) {
      const a = w.angle + (i / count) * TAU;
      const x = e.px + Math.cos(a) * r, y = e.py + Math.sin(a) * r;
      for (const en of e.enemiesNear(x, y, 37)) {
        if (en.charmedT > 0) continue;
        const last = e.orbitHitCd.get(en) ?? 0;
        if (e.time - last < 0.34) continue;
        e.orbitHitCd.set(en, e.time);
        const d = Math.hypot(en.x - e.px, en.y - e.py) || 1;
        e.damageEnemy(en, dmg, 190, (en.x - e.px) / d, (en.y - e.py) / d);
      }
    }
  },
  catapult(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.25 : 1.8) * e.cdMul;
    const bombs = 1 + Math.floor(w.level / 2) + (w.evolved ? 2 : 0);
    for (let i = 0; i < bombs; i++) {
      const t = e.nearestEnemy(e.px, e.py, 620);
      const tx = t ? t.x + rand(-50, 50) : e.px + rand(-260, 260);
      const ty = t ? t.y + rand(-50, 50) : e.py + rand(-260, 260);
      const a = Math.atan2(ty - e.py, tx - e.px);
      const dist = Math.hypot(tx - e.px, ty - e.py);
      e.fire({ x: e.px, y: e.py - 16, angle: a, speed: Math.max(240, dist / 0.85), dmg: 30 + w.level * 14, kind: "bomb", color: "#4A4038", pierce: 0, radius: 17, knock: 300, life: 0.88 });
    }
    audio.shoot();
  },
  poison(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.5 : 2.2) * e.cdMul;
    const clouds = 1 + Math.floor(w.level / 2) + (w.evolved ? 1 : 0);
    for (let i = 0; i < clouds; i++) {
      const t = e.nearestEnemy(e.px, e.py, 560);
      const x = t ? t.x + rand(-60, 60) : e.px + rand(-200, 200);
      const y = t ? t.y + rand(-60, 60) : e.py + rand(-200, 200);
      e.zones.push({ owner: e.currentStats, x, y, radius: (84 + w.level * 12) * e.areaMul * (w.evolved ? 1.4 : 1), dps: (16 + w.level * 9) * (w.evolved ? 1.8 : 1), life: 3.6, kind: "poison", tick: 0 });
    }
    audio.charm();
  },
  cavalry(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 4.2 : 5.6) * e.cdMul;
    const lanes = 2 + Math.floor(w.level / 2) + (w.evolved ? 2 : 0);
    audio.boss();
    e.addText(e.px, e.py - 64, "🐎 鐵騎衝鋒！", "#FFF3D6", 20);
    for (let i = 0; i < lanes; i++) {
      const fromLeft = w.evolved ? i % 2 === 0 : true;
      const yOff = (i - (lanes - 1) / 2) * 92 + rand(-22, 22);
      e.fire({
        x: e.px + (fromLeft ? -560 : 560), y: e.py + yOff,
        angle: fromLeft ? 0 : Math.PI, speed: 560,
        dmg: 42 + w.level * 18, kind: "horse", color: "#8A6B52",
        pierce: 999, radius: 40, knock: 620, life: 2.3,
      });
    }
  },
  music(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.35 : 1.9) * e.cdMul;
    const waves = w.evolved ? 3 : 1 + Math.floor(w.level / 3);
    const radius = (166 + w.level * 24) * e.areaMul * (w.evolved ? 1.25 : 1);
    audio.charm();
    for (let i = 0; i < waves; i++) {
      const r = radius * (0.55 + i * 0.34);
      e.rings.push({ x: e.px, y: e.py, radius: 18, maxRadius: r, life: 0.55, color: ["#B8A2E8", "#F2A0C0", "#8FC4E8"][i % 3]!, width: 6 });
      for (const en of e.enemiesNear(e.px, e.py, r)) {
        if (en.charmedT > 0) continue;
        const d = Math.hypot(en.x - e.px, en.y - e.py) || 1;
        if (d > r - 95) e.damageEnemy(en, 20 + w.level * 10, 430, (en.x - e.px) / d, (en.y - e.py) / d, { slow: 0.8 });
      }
    }
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * TAU;
      e.spawnParticle(e.px + Math.cos(a) * 40, e.py - 14 + Math.sin(a) * 26, Math.cos(a) * 70, -46, 0.8, 5, "#D8C8F2", -30, "star");
    }
  },
  fire_qin(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.25 : 1.7) * e.cdMul;
    const waves = w.evolved ? 3 : 1 + Math.floor(w.level / 3);
    const radius = (182 + w.level * 26) * e.areaMul * (w.evolved ? 1.22 : 1);
    const dmg = 22 + w.level * 11;
    audio.charm();
    for (let i = 0; i < waves; i++) {
      const r = radius * (0.55 + i * 0.34);
      e.rings.push({ x: e.px, y: e.py, radius: 20, maxRadius: r, life: 0.55, color: ["#F28C4B", "#E86A3C", "#F8C86A"][i % 3]!, width: 7 });
      for (const en of e.enemiesNear(e.px, e.py, r)) {
        if (en.charmedT > 0) continue;
        const d = Math.hypot(en.x - e.px, en.y - e.py) || 1;
        if (d > r - 105) e.damageEnemy(en, dmg, 300, (en.x - e.px) / d, (en.y - e.py) / d, { burn: 14 + w.level * 5 });
      }
    }
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * TAU;
      e.spawnParticle(e.px + Math.cos(a) * 44, e.py - 14 + Math.sin(a) * 28, Math.cos(a) * 76, -58, 0.8, 5, "#F8B86A", -40, "spark");
    }
    if (w.evolved) {
      // 火海：落在最近敵群中心（無敵時落在腳下），受 zones 上限控管
      const t = e.nearestEnemy(e.px, e.py, 520);
      e.zones.push({ owner: e.currentStats, x: t ? t.x : e.px, y: t ? t.y : e.py, radius: (92 + w.level * 8) * e.areaMul, dps: 26 + w.level * 9, life: 3.2, kind: "fire", tick: 0 });
    }
  },
  blood_blade(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 0.7 : 1.0) * e.cdMul;
    w.side *= -1;
    const radius = (118 + w.level * 13) * e.areaMul * (w.evolved ? 1.3 : 1);
    const dmg = 26 + w.level * 12;
    let dealt = 0;
    if (w.evolved) {
      dealt += e.slashArc(0, TAU, radius, dmg, 340, "#C65D4E");
      dealt += e.slashArc(Math.PI / 4, TAU, radius * 0.72, dmg * 0.6, 300, "#E88C7A");
    } else {
      const base = aimAngle(e);
      dealt += e.slashArc(base + w.side * 0.45, 2.7, radius, dmg, 340, "#C65D4E");
      if (w.level >= 3) dealt += e.slashArc(base + Math.PI - w.side * 0.45, 2.0, radius * 0.85, dmg * 0.7, 300, "#E88C7A");
    }
    // 吸血：依實際傷害比例回復，單次封頂避免怪堆中無限回滿
    const leechRate = w.evolved ? 0.045 : 0.028;
    const cap = (w.evolved ? 10 : 5) + w.level * 1.1;
    if (dealt > 0) e.healPlayer(Math.min(dealt * leechRate, cap));
  },
  machao_spear(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.85 : 2.3) * e.cdMul;
    const base = aimAngle(e);
    const lanes = w.evolved ? 3 : w.level >= 4 ? 2 : 1;
    audio.shoot();
    e.addText(e.px, e.py - 62, "🦁 神威衝鋒！", "#FFF3D6", 19);
    for (let i = 0; i < lanes; i++) {
      const off = (i - (lanes - 1) / 2) * 64;
      const ox = Math.cos(base + Math.PI / 2) * off;
      const oy = Math.sin(base + Math.PI / 2) * off;
      e.fire({
        x: e.px + ox - Math.cos(base) * 30, y: e.py - 10 + oy - Math.sin(base) * 30,
        angle: base, speed: 920, dmg: 52 + w.level * 22, kind: "lance", color: "#F2D98C",
        pierce: 999, radius: 27 * e.areaMul, knock: 720, life: 0.72,
      });
    }
    if (w.evolved) {
      e.fire({
        x: e.px - Math.cos(base) * 560, y: e.py - Math.sin(base) * 560,
        angle: base, speed: 620, dmg: 46 + w.level * 18, kind: "horse", color: "#EDE8DC",
        pierce: 999, radius: 40, knock: 620, life: 2.1,
      });
    }
    e.addShake(2.6);
  },
  longbow(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.15 : 1.55) * e.cdMul;
    // 狙擊最強敵人（血量上限最高，Boss 優先自然浮現）
    const targets = e.enemies
      .filter((en) => !en.dead && en.charmedT <= 0 && Math.hypot(en.x - e.px, en.y - e.py) < 940)
      .sort((a, b) => b.maxHp - a.maxHp)
      .slice(0, w.evolved ? 3 : 1);
    if (!targets.length) { w.timer = 0.3; return; }
    audio.shoot();
    for (const t of targets) {
      const a = Math.atan2(t.y - (e.py - 12), t.x - e.px);
      e.rings.push({ x: t.x, y: t.y, radius: 30, maxRadius: 12, life: 0.32, color: "#E8C84A", width: 3.5 });
      e.fire({
        x: e.px, y: e.py - 12, angle: a, speed: 1050, dmg: 46 + w.level * 20,
        kind: "arrow", color: "#E8C84A", pierce: 1 + Math.floor(w.level / 2) + (w.evolved ? 3 : 0),
        radius: 14, knock: 300, life: 1.0, critBonus: 0.35, critMul: 2.6, spin: 54,
      });
    }
  },
  twin_rings(e, w) {
    if (w.timer > 0) return;
    const shots = w.evolved ? 4 : 2 + Math.floor(w.level / 3);
    w.timer = (w.evolved ? 0.34 : 0.44) * e.cdMul;
    w.side *= -1;
    audio.shoot();
    const base = aimAngle(e);
    for (let i = 0; i < shots; i++) {
      const spread = (i - (shots - 1) / 2) * 0.17 + w.side * 0.05;
      e.fire({
        x: e.px, y: e.py - 12, angle: base + spread, speed: 640,
        dmg: 13 + w.level * 6, kind: "ring", color: i % 2 ? "#E8E2D4" : "#F2C84B",
        pierce: 1 + Math.floor(w.level / 2) + (w.evolved ? 2 : 0), radius: 16 * e.areaMul,
        knock: 130, homing: 2.6, life: 0.92,
      });
    }
  },

  frost_nova(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.9 : 2.6) * e.cdMul;
    const radius = (152 + w.level * 23) * e.areaMul * (w.evolved ? 1.3 : 1);
    const dmg = 24 + w.level * 12;
    audio.charm();
    const nova = (r: number, d: number) => {
      e.rings.push({ x: e.px, y: e.py, radius: 16, maxRadius: r, life: 0.55, color: "#8FD8F2", width: 9 });
      e.rings.push({ x: e.px, y: e.py, radius: 8, maxRadius: r * 0.66, life: 0.45, color: "#E4F6FD", width: 6 });
      let hits = 0;
      for (const en of e.enemiesNear(e.px, e.py, r)) {
        if (en.charmedT > 0) continue;
        const dd = Math.hypot(en.x - e.px, en.y - e.py) || 1;
        e.damageEnemy(en, d, 300, (en.x - e.px) / dd, (en.y - e.py) / dd, { slow: 2.4 });
        hits++;
      }
      if (hits >= 8) e.addShake(3.5);
    };
    nova(radius, dmg);
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * TAU;
      e.spawnParticle(e.px + Math.cos(a) * radius * rand(0.4, 0.95), e.py + Math.sin(a) * radius * rand(0.4, 0.95),
        Math.cos(a) * rand(40, 130), rand(-70, -25), 0.6, rand(3, 5.5), "#D8F2FC", -36, "star");
    }
    if (w.evolved) {
      nova(radius * 0.62, dmg * 0.7);
      e.zones.push({ owner: e.currentStats, x: e.px, y: e.py, radius: radius * 0.78, dps: 20 + w.level * 8, life: 2.8, kind: "frost", tick: 0 });
    }
  },
  fire_rain(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.7 : 2.4) * e.cdMul;
    const meteors = 3 + w.level + (w.evolved ? 3 : 0);
    audio.shoot();
    // 目標：優先砸向敵群（隨機取附近敵人位置），無敵時砸向周圍
    const pool = e.enemies.filter((en) => !en.dead && en.charmedT <= 0 && Math.hypot(en.x - e.px, en.y - e.py) < 640);
    for (let i = 0; i < meteors; i++) {
      const t = pool.length ? pool[Math.floor(Math.random() * pool.length)]! : null;
      const tx = t ? t.x + rand(-70, 70) : e.px + rand(-300, 300);
      const ty = t ? t.y + rand(-60, 60) : e.py + rand(-240, 240);
      e.fire({
        x: tx + rand(-36, 36), y: ty - 330, angle: Math.PI / 2 + rand(-0.08, 0.08), speed: 640,
        dmg: 30 + w.level * 14, kind: "meteor", color: "#F28C4B", pierce: 0,
        radius: 18, knock: 320, life: 0.52, spin: (w.evolved ? 104 : 86) + w.level * 4,
        burn: w.evolved ? 22 + w.level * 7 : 0,
      });
    }
  },
  arrow_rain(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.5 : 2.2) * e.cdMul;
    const arrows = (w.evolved ? 22 : 10) + w.level * 3;
    const base = aimAngle(e);
    audio.shoot();
    e.addText(e.px, e.py - 62, "🏹 萬箭齊發！", "#FFF3D6", 19);
    for (let i = 0; i < arrows; i++) {
      const spread = w.evolved ? (i / arrows) * TAU : (i / Math.max(1, arrows - 1) - 0.5) * 1.65 + rand(-0.05, 0.05);
      e.fire({
        x: e.px + rand(-14, 14), y: e.py - 14 + rand(-8, 8), angle: base + spread, speed: rand(620, 740),
        dmg: 14 + w.level * 6.5, kind: "arrow", color: "#C9A86A",
        pierce: 1 + Math.floor(w.level / 2) + (w.evolved ? 2 : 0), radius: 13, knock: 110, life: 0.92,
      });
    }
    e.addShake(2.2);
  },
  whirlwind(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 1.1 : 1.6) * e.cdMul;
    const radius = (142 + w.level * 21) * e.areaMul * (w.evolved ? 1.3 : 1);
    const dmg = 22 + w.level * 11;
    e.slashArc(e.time * 2.2, TAU, radius, dmg, 540, "#A8D8B0");
    e.rings.push({ x: e.px, y: e.py, radius: 18, maxRadius: radius * 1.06, life: 0.5, color: "#A8D8B0", width: 8 });
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * TAU;
      e.spawnParticle(e.px + Math.cos(a) * radius * rand(0.5, 0.95), e.py + Math.sin(a) * radius * rand(0.5, 0.95),
        -Math.sin(a) * rand(120, 240), Math.cos(a) * rand(60, 140) - 30, 0.45, rand(3, 5), "#CDEBD2", 30, "leaf");
    }
    if (w.evolved) {
      e.slashArc(e.time * 2.2 + Math.PI / 3, TAU, radius * 0.64, dmg * 0.7, 480, "#D8F2DC");
      for (let i = 0; i < 8; i++) {
        e.fire({ x: e.px, y: e.py - 10, angle: (i / 8) * TAU + e.time, speed: 430, dmg: dmg * 0.55, kind: "wind", color: "#A8D8B0", pierce: 4, radius: 21, knock: 240, slow: 0.9, life: 0.85 });
      }
    }
  },
  lightning_field(e, w) {
    if (w.timer > 0) return;
    w.timer = (w.evolved ? 2.0 : 2.8) * e.cdMul;
    const t = e.nearestEnemy(e.px, e.py, 600);
    const x = t ? t.x : e.px + rand(-160, 160);
    const y = t ? t.y : e.py + rand(-140, 140);
    const radius = (132 + w.level * 19) * e.areaMul * (w.evolved ? 1.32 : 1);
    e.zones.push({ owner: e.currentStats,
      x, y, radius, dps: (w.evolved ? 62 : 42) + w.level * 11,
      life: w.evolved ? 4.2 : 3.4, kind: "storm", tick: 0,
    });
    e.rings.push({ x, y, radius: 14, maxRadius: radius, life: 0.55, color: "#F8D66E", width: 8 });
    audio.thunder();
    e.addText(x, y - radius * 0.55, "🌩️ 落雷陣！", "#F8E68C", 19);
  },
};
