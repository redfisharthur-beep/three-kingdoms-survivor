// 音樂與音效 — 全部使用 CC0（公有領域）素材，逐一查證授權後下載打包於本地，
// 不熱連結外部 URL。曲名／作者／來源／授權見專案根目錄 CREDITS.md。
//
// BGM（HTMLAudio 串流播放，淡入淡出切換，避免整首解碼佔記憶體）：
//   主選單 Oriental Somber（Tozan，箏／三味線／尺八）
//   戰鬥   Asianoriental1（Tozan，中國風）與 Swordfight（Kistol，熱血）輪播
//   Boss   Battle Theme A（cynicmusic，史詩管弦）
// 音效（WebAudio 取樣播放，節流＋同時發聲上限，避免節點累積）：
//   揮砍 swishes（artisticdude）／sword（StarNinjas）、命中 thwack（AntumDeluge）、
//   銅鑼・爆炸・寶箱・鈴・木魚等 100 CC0 SFX（rubberduck）
// 取樣載入失敗時自動退回 WebAudio 合成音，遊戲照常有聲。
import bgmMenuUrl from "../assets/audio/bgm-menu.mp3";
import bgmBattleUrl from "../assets/audio/bgm-battle.mp3";
import bgmBattle2Url from "../assets/audio/bgm-battle2.mp3";
import bgmBossUrl from "../assets/audio/bgm-boss.mp3";
import sfxSlash1Url from "../assets/audio/sfx-slash1.mp3";
import sfxSlash2Url from "../assets/audio/sfx-slash2.mp3";
import sfxSlash3Url from "../assets/audio/sfx-slash3.mp3";
import sfxHit1Url from "../assets/audio/sfx-hit1.mp3";
import sfxHit2Url from "../assets/audio/sfx-hit2.mp3";
import sfxHurtUrl from "../assets/audio/sfx-hurt.mp3";
import sfxExplosionUrl from "../assets/audio/sfx-explosion.mp3";
import sfxGongUrl from "../assets/audio/sfx-gong.mp3";
import sfxChestUrl from "../assets/audio/sfx-chest.mp3";
import sfxBellUrl from "../assets/audio/sfx-bell.mp3";
import sfxClickUrl from "../assets/audio/sfx-click.mp3";
import sfxCoinUrl from "../assets/audio/sfx-coin.mp3";

type BgmMode = "off" | "menu" | "battle" | "boss";
const BGM_TRACKS: Record<Exclude<BgmMode, "off">, string[]> = {
  menu: [bgmMenuUrl],
  battle: [bgmBattleUrl, bgmBattle2Url],
  boss: [bgmBossUrl],
};
const BGM_VOLUME: Record<Exclude<BgmMode, "off">, number> = { menu: 0.5, battle: 0.42, boss: 0.46 };

const SFX_URLS: Record<string, string> = {
  slash1: sfxSlash1Url, slash2: sfxSlash2Url, slash3: sfxSlash3Url,
  hit1: sfxHit1Url, hit2: sfxHit2Url, hurt: sfxHurtUrl,
  explosion: sfxExplosionUrl, gong: sfxGongUrl, chest: sfxChestUrl,
  bell: sfxBellUrl, click: sfxClickUrl, coin: sfxCoinUrl,
};
const MAX_VOICES = 14; // 同時發聲音效上限（手機保護）

class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private buffersLoading = false;
  private voices = 0;
  muted = false;
  private lastPlay: Record<string, number> = {};
  // BGM 雙播放器交叉淡化
  private bgmMode: BgmMode = "off";
  private bgmIndex = 0;
  private players: [HTMLAudioElement, HTMLAudioElement] | null = null;
  private activePlayer = 0;
  private fadeTimer: number | null = null;

  init() {
    if (this.ctx) { if (this.ctx.state === "suspended") void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
      this.loadSamples();
    } catch { /* 無音效裝置 */ }
  }
  private loadSamples() {
    if (this.buffersLoading || !this.ctx) return;
    this.buffersLoading = true;
    const ctx = this.ctx;
    for (const [name, url] of Object.entries(SFX_URLS)) {
      fetch(url)
        .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
        .then((buf) => ctx.decodeAudioData(buf))
        .then((decoded) => this.buffers.set(name, decoded))
        .catch(() => { /* 該音效退回合成音 */ });
    }
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setValueAtTime(m ? 0 : 0.55, this.ctx.currentTime);
    if (this.players) {
      for (const p of this.players) p.muted = m;
      if (!m && this.bgmMode !== "off") {
        const cur = this.players[this.activePlayer]!;
        if (cur.paused) void cur.play().catch(() => { /* 等下一次互動 */ });
      }
    }
  }
  /** 播放取樣音效；回傳 false 表示取樣未就緒（呼叫端可退回合成音） */
  private sample(name: string, vol: number, rate = 1, delay = 0): boolean {
    if (!this.ctx || !this.master || this.muted) return true; // 靜音時不退回合成音
    const buf = this.buffers.get(name);
    if (!buf) return false;
    if (this.voices >= MAX_VOICES) return true;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(g); g.connect(this.master);
    this.voices++;
    src.onended = () => { this.voices--; src.disconnect(); g.disconnect(); };
    src.start(this.ctx.currentTime + delay);
    return true;
  }
  private tone(freq: number, dur: number, type: OscillatorType, vol: number, slide = 0, delay = 0) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g); g.connect(this.master);
    o.onended = () => { o.disconnect(); g.disconnect(); };
    o.start(t); o.stop(t + dur + 0.02);
  }
  private noise(dur: number, vol: number, freq: number, delay = 0) {
    if (!this.ctx || !this.master || this.muted) return;
    const t = this.ctx.currentTime + delay;
    if (!this.noiseBuf) {
      const len = this.ctx.sampleRate;
      this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    const src = this.ctx.createBufferSource(); src.buffer = this.noiseBuf; src.loop = true;
    const f = this.ctx.createBiquadFilter(); f.type = "bandpass"; f.frequency.value = freq; f.Q.value = 0.8;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.onended = () => { src.disconnect(); f.disconnect(); g.disconnect(); };
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }
  private throttle(key: string, ms: number) {
    const now = performance.now();
    if (now - (this.lastPlay[key] ?? 0) < ms) return true;
    this.lastPlay[key] = now; return false;
  }
  private pick(names: string[]) { return names[Math.floor(Math.random() * names.length)]!; }

  shoot() {
    if (this.throttle("shoot", 80)) return;
    if (!this.sample(this.pick(["slash1", "slash2"]), 0.16, 1.7 + Math.random() * 0.3)) {
      this.tone(720 + Math.random() * 240, 0.08, "triangle", 0.05, -380);
    }
  }
  slash() {
    if (this.throttle("slash", 90)) return;
    if (!this.sample(this.pick(["slash1", "slash2", "slash3"]), 0.36, 0.92 + Math.random() * 0.22)) {
      this.noise(0.12, 0.09, 2400);
    }
    this.noise(0.1, 0.035, 3400); // 破空高頻層
  }
  hit() {
    if (this.throttle("hit", 55)) return;
    if (!this.sample(this.pick(["hit1", "hit2"]), 0.3, 0.94 + Math.random() * 0.18)) {
      this.noise(0.05, 0.05, 900);
    }
    this.tone(150 + Math.random() * 40, 0.07, "sine", 0.05, -70); // 低頻肉感層
  }
  /** 暴擊：金屬脆響 + 上揚音 + 重擊低頻，層次明顯高於普通命中 */
  crit() {
    if (this.throttle("crit", 70)) { this.hit(); return; }
    this.sample("hit2", 0.42, 1.35);
    this.noise(0.09, 0.09, 4200);
    this.tone(880, 0.14, "triangle", 0.09, 660);
    this.tone(110, 0.16, "sine", 0.13, -55);
  }
  kill() {
    if (this.throttle("kill", 70)) return;
    if (!this.sample("hit2", 0.38, 0.68)) {
      this.tone(320, 0.12, "square", 0.045, -200); this.noise(0.08, 0.05, 600);
    }
    this.tone(96, 0.18, "sine", 0.11, -48); // 擊殺悶響
    this.noise(0.1, 0.045, 500);
  }
  hurt() {
    if (this.throttle("hurt", 200)) return;
    if (!this.sample("hurt", 0.5, 0.8)) {
      this.tone(160, 0.18, "sawtooth", 0.1, -70); this.noise(0.1, 0.07, 400);
    }
  }
  gem(combo = 0) {
    if (this.throttle("gem", 45)) return;
    // 寶石音階爬升（合成）＋偶爾鈴聲點綴
    this.tone(880 + Math.min(combo, 12) * 55, 0.09, "sine", 0.05);
    if (combo > 0 && combo % 8 === 0) this.sample("bell", 0.14, 1.6);
  }
  coin() {
    if (this.throttle("coin", 90)) return;
    if (!this.sample("coin", 0.3, 1.15 + Math.random() * 0.2)) {
      this.tone(1320, 0.07, "sine", 0.05); this.tone(1760, 0.12, "sine", 0.045, 0, 0.06);
    }
  }
  levelup() {
    this.sample("bell", 0.32, 1.0);
    [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, "triangle", 0.1, 0, i * 0.09));
  }
  evolve() {
    this.sample("gong", 0.3, 1.35);
    [392, 523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.3, "triangle", 0.11, 0, i * 0.1));
    this.noise(0.5, 0.05, 3000);
  }
  explosion() {
    if (this.throttle("boom", 120)) return;
    if (!this.sample("explosion", 0.58, 0.9 + Math.random() * 0.15)) {
      this.noise(0.35, 0.16, 180);
    }
    this.tone(72, 0.34, "sine", 0.17, -38); // 爆炸次低頻
    this.noise(0.16, 0.06, 2600);
  }
  thunder() {
    if (this.throttle("thunder", 120)) return;
    this.noise(0.18, 0.11, 3500); this.tone(1200, 0.15, "sawtooth", 0.045, -900);
    this.sample("explosion", 0.22, 1.5);
  }
  charm() { if (!this.throttle("charm", 150)) { this.tone(1047, 0.2, "sine", 0.055, 500); this.sample("bell", 0.1, 1.9); } }
  boss() {
    // 銅鑼開場 + 切換 Boss BGM
    this.sample("gong", 0.62, 0.92);
    [196, 196, 262, 196, 330].forEach((f, i) => this.tone(f, 0.35, "sawtooth", 0.07, 0, 0.15 + i * 0.22));
    this.setBgm("boss");
  }
  chest() {
    if (!this.sample("chest", 0.5, 1.0)) { /* 合成備援在下方 */ }
    this.sample("bell", 0.2, 1.3, 0.12);
    [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.25, "triangle", 0.08, 0, 0.08 + i * 0.11));
  }
  click() {
    if (!this.sample("click", 0.4, 1.1)) this.tone(660, 0.06, "triangle", 0.06);
  }
  victory() {
    this.sample("gong", 0.45, 1.15);
    [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.4, "triangle", 0.11, 0, i * 0.16));
  }
  defeat() {
    this.sample("gong", 0.4, 0.7);
    [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.45, "triangle", 0.1, 0, i * 0.24));
  }

  // ---------- BGM ----------
  private ensurePlayers(): [HTMLAudioElement, HTMLAudioElement] {
    if (!this.players) {
      const make = () => {
        const el = new Audio();
        el.preload = "auto";
        el.muted = this.muted;
        el.addEventListener("ended", () => this.onTrackEnded(el));
        return el;
      };
      this.players = [make(), make()];
      document.addEventListener("visibilitychange", () => {
        if (!this.players || this.bgmMode === "off") return;
        const cur = this.players[this.activePlayer]!;
        if (document.hidden) cur.pause();
        else if (!this.muted) void cur.play().catch(() => { /* 等互動 */ });
      });
    }
    return this.players;
  }
  private onTrackEnded(el: HTMLAudioElement) {
    if (this.bgmMode === "off" || !this.players) return;
    if (el !== this.players[this.activePlayer]) return;
    const tracks = BGM_TRACKS[this.bgmMode];
    this.bgmIndex = (this.bgmIndex + 1) % tracks.length;
    this.playTrack(tracks[this.bgmIndex]!, BGM_VOLUME[this.bgmMode], 900);
  }
  private playTrack(url: string, volume: number, fadeMs: number) {
    const players = this.ensurePlayers();
    const next = players[1 - this.activePlayer]!;
    const prev = players[this.activePlayer]!;
    this.activePlayer = 1 - this.activePlayer;
    next.src = url;
    next.loop = false;
    next.volume = 0;
    next.muted = this.muted;
    void next.play().catch(() => { /* 瀏覽器自動播放限制：等下一次互動由 setBgm 重試 */ });
    if (this.fadeTimer !== null) clearInterval(this.fadeTimer);
    const prevVol = prev.volume;
    const t0 = performance.now();
    this.fadeTimer = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - t0) / fadeMs);
      next.volume = volume * t;
      prev.volume = prevVol * (1 - t);
      if (t >= 1) {
        if (this.fadeTimer !== null) clearInterval(this.fadeTimer);
        this.fadeTimer = null;
        prev.pause();
        prev.removeAttribute("src");
        prev.load();
      }
    }, 50);
  }
  private setBgm(mode: BgmMode) {
    if (mode === this.bgmMode && mode !== "off") {
      // 同模式：若被自動播放擋下，藉這次互動重試
      const players = this.ensurePlayers();
      const cur = players[this.activePlayer]!;
      if (cur.paused && !document.hidden) void cur.play().catch(() => { /* 靜默 */ });
      return;
    }
    this.bgmMode = mode;
    this.bgmIndex = 0;
    if (mode === "off") {
      if (this.players) for (const p of this.players) { p.pause(); p.removeAttribute("src"); p.load(); }
      if (this.fadeTimer !== null) { clearInterval(this.fadeTimer); this.fadeTimer = null; }
      return;
    }
    this.playTrack(BGM_TRACKS[mode][0]!, BGM_VOLUME[mode], 1100);
  }
  startMenuBgm() { this.init(); this.setBgm("menu"); }
  startBgm() { this.init(); this.setBgm("battle"); }
  /** 中 Boss 擊敗後回到戰鬥 BGM */
  resumeBattleBgm() { if (this.bgmMode === "boss") this.setBgm("battle"); }
  stopBgm() { this.setBgm("off"); }
}
export const audio = new GameAudio();
