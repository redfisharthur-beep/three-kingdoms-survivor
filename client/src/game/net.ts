// ============================================================
// 真人連線客戶端（Cloudflare Workers + Durable Objects）
// 只在 Cloudflare 版（同源 /api 可用）啟用；Muse 空間版偵測不到
// /api 時顯示說明，引導前往自己的 Cloudflare 網址。
// 流程：按「組隊」→ 大廳清單（即時更新）→ 點房間加入或一鍵建立房間。
// 不收集個資：只有自填暱稱與本機隨機 playerId（localStorage）。
// ============================================================
import type { Choice, NetSnapshot, RunResult } from "./engine";

export interface LobbyRoom {
  code: string;
  hostName: string;
  mapId: string;
  players: number;
  maxPlayers: number;
  status: "waiting" | "playing" | string;
  updatedAt: number;
}
export interface RoomPlayer {
  playerId: string;
  nickname: string;
  heroId: string;
  ready: boolean;
  connected: boolean;
  joinedAt: number;
}
export type NetMessage = { type: string; [key: string]: unknown };

const PLAYER_ID_KEY = "three-kingdoms-survivor:player-id";
const NICKNAME_KEY = "three-kingdoms-survivor:nickname";
const CF_URL_KEY = "three-kingdoms-survivor:cf-url";

export function getPlayerId(): string {
  try {
    let id = localStorage.getItem(PLAYER_ID_KEY);
    if (!id || !/^[A-Za-z0-9-]{8,64}$/.test(id)) {
      id = typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `p-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem(PLAYER_ID_KEY, id);
    }
    return id;
  } catch {
    return `p-${Math.random().toString(36).slice(2, 14)}`;
  }
}
export function getNickname(): string {
  try { return localStorage.getItem(NICKNAME_KEY) ?? ""; } catch { return ""; }
}
export function setNickname(name: string): void {
  try { localStorage.setItem(NICKNAME_KEY, name.slice(0, 16)); } catch { /* ignore */ }
}
export function getCfUrl(): string {
  try { return localStorage.getItem(CF_URL_KEY) ?? ""; } catch { return ""; }
}
export function setCfUrl(url: string): void {
  try { localStorage.setItem(CF_URL_KEY, url.slice(0, 300)); } catch { /* ignore */ }
}

function wsUrl(path: string): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${location.host}${path}`;
}

/** 偵測目前是否在 Cloudflare 版（同源 /api/rooms 可用） */
export async function probeOnline(): Promise<boolean> {
  try {
    const ctrl = new AbortController();
    const timer = window.setTimeout(() => ctrl.abort(), 2600);
    const res = await fetch("/api/rooms", { signal: ctrl.signal, headers: { accept: "application/json" } });
    window.clearTimeout(timer);
    if (!res.ok) return false;
    const data = (await res.json().catch(() => null)) as { rooms?: unknown } | null;
    return !!data && Array.isArray(data.rooms);
  } catch {
    return false;
  }
}

export async function fetchRooms(): Promise<LobbyRoom[]> {
  const res = await fetch("/api/rooms", { headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`大廳清單讀取失敗（HTTP ${res.status}）`);
  const data = (await res.json()) as { rooms: LobbyRoom[] };
  return Array.isArray(data.rooms) ? data.rooms : [];
}

export async function createRoom(): Promise<string> {
  const res = await fetch("/api/rooms", { method: "POST" });
  if (!res.ok) throw new Error(`建立房間失敗（HTTP ${res.status}）`);
  const data = (await res.json()) as { code?: string };
  if (!data.code) throw new Error("建立房間失敗：伺服器未回傳房號");
  return data.code;
}

/** 大廳清單即時訂閱（WebSocket；失敗自動改輪詢） */
export class LobbyClient {
  private ws: WebSocket | null = null;
  private pollTimer: number | null = null;
  private closed = false;
  constructor(private onRooms: (rooms: LobbyRoom[]) => void) {}
  start(): void {
    this.connect();
    // 輪詢備援：WS 斷線時仍每 5 秒更新
    this.pollTimer = window.setInterval(() => {
      if (this.closed) return;
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        fetchRooms().then((rooms) => { if (!this.closed) this.onRooms(rooms); }).catch(() => { /* 下次再試 */ });
      }
    }, 5000);
    fetchRooms().then((rooms) => { if (!this.closed) this.onRooms(rooms); }).catch(() => { /* WS 會補 */ });
  }
  private connect(): void {
    if (this.closed) return;
    try {
      this.ws = new WebSocket(wsUrl("/api/lobby/ws"));
    } catch {
      return;
    }
    this.ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as NetMessage;
        if (msg.type === "rooms" && Array.isArray(msg.rooms)) this.onRooms(msg.rooms as LobbyRoom[]);
      } catch { /* ignore */ }
    };
    this.ws.onclose = () => {
      if (!this.closed) window.setTimeout(() => this.connect(), 3000);
    };
    this.ws.onerror = () => { try { this.ws?.close(); } catch { /* ignore */ } };
  }
  close(): void {
    this.closed = true;
    if (this.pollTimer !== null) window.clearInterval(this.pollTimer);
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
  }
}

export interface RoomHandlers {
  onMessage: (msg: NetMessage) => void;
  onStatus: (status: "connecting" | "open" | "reconnecting" | "closed") => void;
}

/** 房間連線：自動重連（同 playerId 回房，武將由 AI 接管期間不中斷戰局） */
const TOKEN_KEY_PREFIX = "three-kingdoms-survivor:room-token:";
function storedToken(code: string): string {
  try { return localStorage.getItem(TOKEN_KEY_PREFIX + code) ?? ""; } catch { return ""; }
}
function storeToken(code: string, token: string): void {
  try { localStorage.setItem(TOKEN_KEY_PREFIX + code, token); } catch { /* ignore */ }
}

export class RoomClient {
  private ws: WebSocket | null = null;
  private closed = false;
  private reconnectTimer: number | null = null;
  private attempts = 0;
  private sessionToken = "";
  readonly code: string;
  private identity: { playerId: string; nickname: string; heroId: string };
  private handlers: RoomHandlers;

  constructor(code: string, identity: { playerId: string; nickname: string; heroId: string }, handlers: RoomHandlers) {
    this.code = code;
    this.identity = identity;
    this.handlers = handlers;
    this.sessionToken = storedToken(code); // 同房重連（刷新/斷線）出示私密 token 驗證身分
  }
  connect(): void {
    if (this.closed) return;
    this.handlers.onStatus(this.attempts === 0 ? "connecting" : "reconnecting");
    let ws: WebSocket;
    try {
      ws = new WebSocket(wsUrl(`/api/rooms/${encodeURIComponent(this.code)}/ws`));
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.ws = ws;
    ws.onopen = () => {
      this.attempts = 0;
      this.handlers.onStatus("open");
      this.send("join", { ...this.identity, token: this.sessionToken || undefined });
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(String(ev.data)) as NetMessage;
        if (msg.type === "welcome" && typeof msg.sessionToken === "string") {
          this.sessionToken = msg.sessionToken;
          storeToken(this.code, msg.sessionToken);
        }
        this.handlers.onMessage(msg);
      } catch { /* ignore */ }
    };
    ws.onclose = () => {
      if (this.closed) {
        this.handlers.onStatus("closed");
        return;
      }
      this.scheduleReconnect();
    };
    ws.onerror = () => { try { ws.close(); } catch { /* ignore */ } };
  }
  private scheduleReconnect(): void {
    if (this.closed) return;
    this.attempts++;
    this.handlers.onStatus("reconnecting");
    const delay = Math.min(8000, 900 * Math.pow(1.6, Math.min(5, this.attempts)));
    this.reconnectTimer = window.setTimeout(() => this.connect(), delay);
  }
  /** 切換訊息處理者（大廳階段 ↔ 遊戲階段） */
  setHandlers(handlers: Partial<RoomHandlers>): void {
    this.handlers = { ...this.handlers, ...handlers };
  }
  setHero(heroId: string): void {
    this.identity.heroId = heroId;
    this.send("hero", { heroId });
  }
  send(type: string, payload: Record<string, unknown> = {}): boolean {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    try {
      this.ws.send(JSON.stringify({ type, ...payload }));
      return true;
    } catch {
      return false;
    }
  }
  sendReady(ready: boolean): void { this.send("ready", { ready }); }
  sendMap(mapId: string): void { this.send("map", { mapId }); }
  sendStart(): void { this.send("start"); }
  sendInput(x: number, y: number): void { this.send("input", { x, y }); }
  sendSnapshot(snap: NetSnapshot): void { this.send("snapshot", { snap }); }
  sendChoice(choice: Choice): void { this.send("choice", { choice }); }
  sendCombo(): void { this.send("combo"); }
  sendBanner(text: string, sub?: string): void { this.send("event", { kind: "banner", text, sub: sub ?? null }); }
  sendLevelUp(level: number): void { this.send("event", { kind: "levelup", level }); }
  sendGameOver(result: RunResult): void { this.send("event", { kind: "gameover", result }); }
  leave(): void {
    this.send("leave");
    this.close();
  }
  close(): void {
    this.closed = true;
    if (this.reconnectTimer !== null) window.clearTimeout(this.reconnectTimer);
    try { this.ws?.close(); } catch { /* ignore */ }
    this.ws = null;
    this.handlers.onStatus("closed");
  }
}
