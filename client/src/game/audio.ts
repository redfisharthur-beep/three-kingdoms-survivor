// WebAudio 合成音效 + 五聲音階 BGM（無外部音檔）
class GameAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private bgmTimer: number | null = null;
  private step = 0;
  private noiseBuf: AudioBuffer | null = null; // 共用噪聲 buffer，避免每次配置
  muted = false;
  private lastPlay: Record<string, number> = {};

  init() {
    if (this.ctx) { if (this.ctx.state === "suspended") void this.ctx.resume(); return; }
    try {
      this.ctx = new AudioContext();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.5;
      this.master.connect(this.ctx.destination);
    } catch { /* 無音效裝置 */ }
  }
  setMuted(m: boolean) {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setValueAtTime(m ? 0 : 0.5, this.ctx.currentTime);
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
      const len = this.ctx.sampleRate; // 1 秒共用噪聲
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
  shoot() { if (!this.throttle("shoot", 70)) this.tone(720 + Math.random() * 240, 0.08, "triangle", 0.05, -380); }
  slash() { if (!this.throttle("slash", 90)) this.noise(0.12, 0.09, 2400); }
  hit() { if (!this.throttle("hit", 60)) this.noise(0.05, 0.05, 900); }
  kill() { if (!this.throttle("kill", 80)) { this.tone(320, 0.12, "square", 0.045, -200); this.noise(0.08, 0.05, 600); } }
  hurt() { if (!this.throttle("hurt", 200)) { this.tone(160, 0.18, "sawtooth", 0.1, -70); this.noise(0.1, 0.07, 400); } }
  gem(combo = 0) { if (!this.throttle("gem", 45)) this.tone(880 + Math.min(combo, 12) * 55, 0.09, "sine", 0.055); }
  coin() { if (!this.throttle("coin", 90)) { this.tone(1320, 0.07, "sine", 0.05); this.tone(1760, 0.12, "sine", 0.045, 0, 0.06); } }
  levelup() { [523, 659, 784, 1047].forEach((f, i) => this.tone(f, 0.22, "triangle", 0.11, 0, i * 0.09)); }
  evolve() { [392, 523, 659, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.3, "triangle", 0.12, 0, i * 0.1)); this.noise(0.5, 0.06, 3000); }
  explosion() { if (!this.throttle("boom", 120)) { this.noise(0.35, 0.16, 180); this.tone(90, 0.3, "sine", 0.16, -45); } }
  thunder() { if (!this.throttle("thunder", 120)) { this.noise(0.18, 0.12, 3500); this.tone(1200, 0.15, "sawtooth", 0.05, -900); } }
  charm() { if (!this.throttle("charm", 150)) this.tone(1047, 0.2, "sine", 0.06, 500); }
  boss() { [196, 196, 262, 196, 330].forEach((f, i) => this.tone(f, 0.35, "sawtooth", 0.09, 0, i * 0.22)); this.noise(0.8, 0.08, 120, 0.1); }
  chest() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, 0.25, "triangle", 0.1, 0, i * 0.11)); }
  click() { this.tone(660, 0.06, "triangle", 0.06); }
  victory() { [523, 659, 784, 1047, 784, 1047, 1319].forEach((f, i) => this.tone(f, 0.4, "triangle", 0.12, 0, i * 0.16)); }
  defeat() { [392, 330, 262, 196].forEach((f, i) => this.tone(f, 0.45, "triangle", 0.11, 0, i * 0.24)); }

  startBgm() {
    this.init();
    if (this.bgmTimer !== null) return;
    // 宮調五聲音階旋律 + 低音鼓點，中國風
    const scale = [262, 294, 330, 392, 440, 523, 587, 659];
    const melody = [0, 2, 4, 5, 4, 2, 1, 2, 0, 2, 4, 7, 5, 4, 2, 1, 0, 2, 4, 5, 4, 5, 7, 5, 4, 2, 1, 2, 0, -1, 0, -1];
    const tick = () => {
      if (!this.muted && this.ctx && !document.hidden) {
        const note = melody[this.step % melody.length] ?? -1;
        if (note >= 0) this.tone(scale[note] ?? 262, 0.34, "triangle", 0.045);
        if (this.step % 8 === 0) this.tone(131, 0.5, "sine", 0.06);
        if (this.step % 8 === 4) this.noise(0.09, 0.035, 220); // 鼓
        if (this.step % 16 === 8) this.tone(196, 0.5, "sine", 0.05);
      }
      this.step++;
    };
    tick();
    this.bgmTimer = window.setInterval(tick, 300);
  }
  stopBgm() {
    if (this.bgmTimer !== null) { clearInterval(this.bgmTimer); this.bgmTimer = null; }
  }
}
export const audio = new GameAudio();
