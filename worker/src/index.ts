// ============================================================
// 三國倖存者 — 真人連線伺服器（Cloudflare Workers + Durable Objects）
//
// 架構：
// - Lobby DO（單例）：房間清單 registry，大廳即時更新（WebSocket 訂閱）。
// - Room DO（每房一個）：等待室、準備狀態、房主權威快照轉發、
//   輸入/選卡/事件轉發、斷線通知與房主遷移（20 秒寬限）。
// - 遊戲模擬在房主瀏覽器進行，伺服器只做房間管理與訊息轉發，
//   不收集任何個人資料（只有玩家自填暱稱與隨機 playerId）。
//
// 安全：房間上限 3 人、訊息大小與頻率限制、欄位白名單驗證、
// 房號隨機 6 碼、同源 WebSocket（Origin 檢查）。
// ============================================================

interface DOStub {
  fetch(input: string, init?: { method?: string; body?: string; headers?: Record<string, string> }): Promise<Response>;
}
interface DONamespace {
  idFromName(name: string): unknown;
  get(id: unknown): DOStub;
}
interface Env {
  ROOMS: DONamespace;
  LOBBY: DONamespace;
  ASSETS: { fetch(request: Request): Promise<Response> };
}
interface DOStorage {
  get<T>(key: string): Promise<T | undefined>;
  put(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<boolean>;
  setAlarm(time: number): Promise<void>;
}
interface DOState {
  storage: DOStorage;
  acceptWebSocket(ws: unknown, tags?: string[]): void;
  getWebSockets(tag?: string): WsLike[];
}
interface WsLike {
  send(data: string): void;
  close(code?: number, reason?: string): void;
  serializeAttachment(value: unknown): void;
  deserializeAttachment(): unknown;
}
declare const WebSocketPair: new () => { 0: WsLike & { accept(): void }; 1: WsLike };

const MAX_PLAYERS = 3;
const CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const NAME_RE = /^[a-z][a-z0-9_]{1,23}$/;

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
function cleanNickname(v: unknown): string {
  const s = typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 16) : "";
  return s || "無名武將";
}
function cleanId(v: unknown): string | null {
  return typeof v === "string" && ID_RE.test(v) ? v : null;
}
function cleanName(v: unknown, fallback: string): string {
  return typeof v === "string" && NAME_RE.test(v) ? v : fallback;
}
function randomCode(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join("");
}

interface RoomPlayer {
  playerId: string; // 公開識別碼（會廣播給房內玩家，不可作身分憑證）
  nickname: string;
  heroId: string;
  ready: boolean;
  connected: boolean;
  joinedAt: number;
  tokenHash?: string; // 私密 session token 的 SHA-256（伺服器專用，永不廣播）
}
interface RoomMeta {
  code: string;
  hostId: string;
  mapId: string;
  status: "waiting" | "playing" | "finished";
  players: RoomPlayer[];
  createdAt: number;
  lastActivity: number;
  hostGraceUntil: number;
}
interface LobbyRoom {
  code: string;
  hostName: string;
  mapId: string;
  players: number;
  maxPlayers: number;
  status: string;
  updatedAt: number;
}

// ============================================================
// Lobby：房間清單 registry
// ============================================================
export class Lobby {
  private ctx: DOState;
  constructor(ctx: DOState) {
    this.ctx = ctx;
  }
  private async rooms(): Promise<Record<string, LobbyRoom>> {
    return (await this.ctx.storage.get<Record<string, LobbyRoom>>("rooms")) ?? {};
  }
  private async save(rooms: Record<string, LobbyRoom>): Promise<void> {
    await this.ctx.storage.put("rooms", rooms);
    const list = this.listOf(rooms);
    const msg = JSON.stringify({ type: "rooms", rooms: list });
    for (const ws of this.ctx.getWebSockets()) {
      try { ws.send(msg); } catch { /* 已斷線 */ }
    }
  }
  private listOf(rooms: Record<string, LobbyRoom>): LobbyRoom[] {
    const now = Date.now();
    return Object.values(rooms)
      .filter((r) => now - r.updatedAt < 150_000 && r.status !== "finished")
      .sort((a, b) => (a.status === b.status ? b.updatedAt - a.updatedAt : a.status === "waiting" ? -1 : 1));
  }
  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/ws") {
      if (request.headers.get("upgrade") !== "websocket") return json({ error: "需要 WebSocket" }, 426);
      const pair = new WebSocketPair();
      this.ctx.acceptWebSocket(pair[1]);
      const rooms = await this.rooms();
      pair[1].send(JSON.stringify({ type: "rooms", rooms: this.listOf(rooms) }));
      return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
    }
    if (url.pathname === "/list") {
      const rooms = await this.rooms();
      return json({ rooms: this.listOf(rooms) });
    }
    if (url.pathname === "/upsert" && request.method === "POST") {
      const body = (await request.json().catch(() => null)) as LobbyRoom | null;
      if (!body || typeof body.code !== "string") return json({ error: "bad request" }, 400);
      const rooms = await this.rooms();
      rooms[body.code] = {
        code: body.code.slice(0, 12),
        hostName: cleanNickname(body.hostName),
        mapId: cleanName(body.mapId, "yellow_turban"),
        players: Math.max(0, Math.min(MAX_PLAYERS, Number(body.players) || 0)),
        maxPlayers: MAX_PLAYERS,
        status: ["waiting", "playing"].includes(body.status) ? body.status : "waiting",
        updatedAt: Date.now(),
      };
      await this.save(rooms);
      return json({ ok: true });
    }
    if (url.pathname === "/remove" && request.method === "POST") {
      const body = (await request.json().catch(() => null)) as { code?: string } | null;
      if (body?.code) {
        const rooms = await this.rooms();
        delete rooms[body.code];
        await this.save(rooms);
      }
      return json({ ok: true });
    }
    return json({ error: "not found" }, 404);
  }
  webSocketMessage(): void { /* 大廳訂閱者不需送訊息 */ }
  webSocketClose(): void { /* 由 runtime 清理 */ }
  webSocketError(): void { /* 由 runtime 清理 */ }
}
// ============================================================
// Room：單一房間
// ============================================================
interface SessionInfo { playerId: string; windowStart: number; count: number; snapCount: number; inputCount: number }

export class Room {
  private ctx: DOState;
  private env: Env;
  constructor(ctx: DOState, env: Env) {
    this.ctx = ctx;
    this.env = env;
  }
  private async meta(): Promise<RoomMeta | null> {
    return (await this.ctx.storage.get<RoomMeta>("meta")) ?? null;
  }
  private async saveMeta(meta: RoomMeta): Promise<void> {
    meta.lastActivity = Date.now();
    await this.ctx.storage.put("meta", meta);
    await this.ctx.storage.setAlarm(Date.now() + 30_000);
    await this.syncLobby(meta);
  }
  private async syncLobby(meta: RoomMeta): Promise<void> {
    try {
      const host = meta.players.find((p) => p.playerId === meta.hostId);
      const stub = this.env.LOBBY.get(this.env.LOBBY.idFromName("lobby"));
      if (meta.status === "finished" || meta.players.length === 0) {
        await stub.fetch("https://lobby/remove", { method: "POST", body: JSON.stringify({ code: meta.code }) });
      } else {
        await stub.fetch("https://lobby/upsert", {
          method: "POST",
          body: JSON.stringify({
            code: meta.code,
            hostName: host?.nickname ?? "房主",
            mapId: meta.mapId,
            players: meta.players.filter((p) => p.connected).length,
            status: meta.status,
          }),
        });
      }
    } catch { /* 大廳同步失敗不影響房間 */ }
  }
  private sessions(): { ws: WsLike; info: SessionInfo }[] {
    const out: { ws: WsLike; info: SessionInfo }[] = [];
    for (const ws of this.ctx.getWebSockets()) {
      const info = ws.deserializeAttachment() as SessionInfo | null;
      if (info?.playerId) out.push({ ws, info });
    }
    return out;
  }
  private sendTo(playerId: string, msg: unknown): void {
    const data = JSON.stringify(msg);
    for (const { ws, info } of this.sessions()) {
      if (info.playerId === playerId) {
        try { ws.send(data); } catch { /* 已斷線 */ }
      }
    }
  }
  private broadcast(msg: unknown, exceptId?: string): void {
    const data = JSON.stringify(msg);
    for (const { ws, info } of this.sessions()) {
      if (exceptId && info.playerId === exceptId) continue;
      try { ws.send(data); } catch { /* 已斷線 */ }
    }
  }
  private publicPlayers(meta: RoomMeta): Omit<RoomPlayer, "tokenHash">[] {
    // 公開玩家清單剝除 tokenHash：playerId 只是公開識別碼，身分以私密 token 驗證
    return meta.players.map(({ tokenHash: _tokenHash, ...pub }) => pub);
  }
  private async hashToken(token: string): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  private lobbyMsg(meta: RoomMeta): unknown {
    return {
      type: "lobby", code: meta.code, hostId: meta.hostId, mapId: meta.mapId,
      status: meta.status, players: this.publicPlayers(meta),
    };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/init" && request.method === "POST") {
      const body = (await request.json().catch(() => null)) as { code?: string } | null;
      const code = typeof body?.code === "string" ? body.code.slice(0, 12) : "";
      if (!code) return json({ error: "bad request" }, 400);
      let meta = await this.meta();
      if (!meta || meta.status === "finished" || meta.players.length === 0) {
        meta = {
          code, hostId: "", mapId: "yellow_turban", status: "waiting",
          players: [], createdAt: Date.now(), lastActivity: Date.now(), hostGraceUntil: 0,
        };
        await this.saveMeta(meta);
      }
      return json({ ok: true, code, status: meta.status, players: meta.players.length });
    }
    if (url.pathname === "/ws") {
      if (request.headers.get("upgrade") !== "websocket") return json({ error: "需要 WebSocket" }, 426);
      const pair = new WebSocketPair();
      const info: SessionInfo = { playerId: "", windowStart: Date.now(), count: 0, snapCount: 0, inputCount: 0 };
      pair[1].serializeAttachment(info);
      this.ctx.acceptWebSocket(pair[1]);
      return new Response(null, { status: 101, webSocket: pair[0] } as ResponseInit);
    }
    return json({ error: "not found" }, 404);
  }

  async alarm(): Promise<void> {
    const meta = await this.meta();
    if (!meta) return;
    const now = Date.now();
    // 房主斷線寬限到期：遷移房主
    if (meta.status === "playing" && meta.hostGraceUntil > 0 && now >= meta.hostGraceUntil) {
      const host = meta.players.find((p) => p.playerId === meta.hostId);
      if (host && !host.connected) {
        const next = meta.players.find((p) => p.connected && p.playerId !== meta.hostId);
        if (next) {
          meta.hostId = next.playerId;
          meta.hostGraceUntil = 0;
          await this.saveMeta(meta);
          this.broadcast({ type: "hostChanged", hostId: meta.hostId });
          this.broadcast(this.lobbyMsg(meta));
          return;
        }
      }
      meta.hostGraceUntil = 0;
    }
    // 空房清理
    const anyConnected = meta.players.some((p) => p.connected);
    if (!anyConnected && now - meta.lastActivity > 10 * 60_000) {
      meta.status = "finished";
      meta.players = [];
      await this.ctx.storage.put("meta", meta);
      await this.syncLobby(meta);
      return;
    }
    // 心跳同步大廳清單
    if (meta.players.length > 0 && meta.status !== "finished") {
      await this.syncLobby(meta);
      await this.ctx.storage.setAlarm(now + 30_000);
    }
  }

  async webSocketMessage(ws: WsLike, raw: string | ArrayBuffer): Promise<void> {
    if (typeof raw !== "string") return;
    const info = ws.deserializeAttachment() as SessionInfo;
    // 頻率限制（每秒窗口）
    const now = Date.now();
    if (now - info.windowStart >= 1000) {
      info.windowStart = now; info.count = 0; info.snapCount = 0; info.inputCount = 0;
    }
    info.count++;
    if (info.count > 70) {
      if (info.count > 140) { try { ws.close(1008, "訊息過於頻繁"); } catch { /* ignore */ } }
      ws.serializeAttachment(info);
      return;
    }
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = typeof msg.type === "string" ? msg.type : "";
    const sizeLimit = type === "snapshot" ? 96_000 : 4_096;
    if (raw.length > sizeLimit) return;
    if (type === "snapshot") {
      info.snapCount++;
      if (info.snapCount > 25) { ws.serializeAttachment(info); return; }
    }
    if (type === "input") {
      info.inputCount++;
      if (info.inputCount > 40) { ws.serializeAttachment(info); return; }
    }
    ws.serializeAttachment(info);

    const meta = await this.meta();
    if (!meta) {
      ws.send(JSON.stringify({ type: "error", message: "房間不存在或已結束" }));
      return;
    }

    if (type === "join") {
      const playerId = cleanId(msg.playerId);
      if (!playerId) {
        ws.send(JSON.stringify({ type: "error", message: "玩家識別碼不正確" }));
        return;
      }
      const nickname = cleanNickname(msg.nickname);
      const heroId = cleanName(msg.heroId, "zhaoyun");
      if (meta.status === "finished") {
        // 房間已結算（大廳清單競態）：重置為新等待室，加入者成為房主，不卡在已結束房間
        meta.status = "waiting";
        meta.players = [];
        meta.hostId = "";
        meta.hostGraceUntil = 0;
      }
      let player = meta.players.find((p) => p.playerId === playerId);
      const isReconnect = !!player;
      if (player) {
        // 重連必須出示伺服器先前私下發給本人的 session token；
        // 只知道公開 playerId（房內廣播可見）不能冒充他人或房主
        const presented = typeof msg.token === "string" ? msg.token : "";
        const ok = !!player.tokenHash && presented.length >= 16
          && (await this.hashToken(presented)) === player.tokenHash;
        if (!ok) {
          ws.send(JSON.stringify({ type: "error", message: "此玩家身分驗證失敗，請重新整理後再加入" }));
          return;
        }
        player.connected = true;
        player.nickname = nickname;
        if (meta.status === "waiting") player.heroId = heroId;
      } else {
        if (meta.players.length >= MAX_PLAYERS) {
          ws.send(JSON.stringify({ type: "error", message: "房間已滿（3/3）" }));
          return;
        }
        player = { playerId, nickname, heroId, ready: false, connected: true, joinedAt: now };
        meta.players.push(player);
        if (!meta.hostId) meta.hostId = playerId;
      }
      // 發新 session token（每次加入輪替），只私下送給本人
      const sessionToken = crypto.randomUUID() + crypto.randomUUID().replace(/-/g, "");
      player.tokenHash = await this.hashToken(sessionToken);
      // 同一玩家舊連線關閉（重連取代）
      for (const s of this.sessions()) {
        if (s.info.playerId === playerId && s.ws !== ws) {
          try { s.ws.close(1000, "已在其他裝置重連"); } catch { /* ignore */ }
        }
      }
      info.playerId = playerId;
      ws.serializeAttachment(info);
      if (meta.hostId === playerId) meta.hostGraceUntil = 0;
      await this.saveMeta(meta);
      ws.send(JSON.stringify({
        type: "welcome", code: meta.code, you: playerId, hostId: meta.hostId,
        mapId: meta.mapId, status: meta.status, players: this.publicPlayers(meta),
        sessionToken, // 私密：僅送本人，客戶端保存供重連驗證
      }));
      const { tokenHash: _th, ...publicPlayer } = player;
      this.broadcast(
        { type: isReconnect ? "playerReconnected" : "playerJoined", player: publicPlayer },
        playerId,
      );
      this.broadcast(this.lobbyMsg(meta));
      return;
    }

    const playerId = info.playerId;
    const me = meta.players.find((p) => p.playerId === playerId);
    if (!playerId || !me) return;
    const isHost = meta.hostId === playerId;

    switch (type) {
      case "ping":
        ws.send(JSON.stringify({ type: "pong", t: msg.t ?? null }));
        break;
      case "ready":
        me.ready = msg.ready === true;
        await this.saveMeta(meta);
        this.broadcast(this.lobbyMsg(meta));
        break;
      case "hero":
        if (meta.status === "waiting") {
          me.heroId = cleanName(msg.heroId, me.heroId);
          await this.saveMeta(meta);
          this.broadcast(this.lobbyMsg(meta));
        }
        break;
      case "map":
        if (isHost && meta.status === "waiting") {
          meta.mapId = cleanName(msg.mapId, meta.mapId);
          await this.saveMeta(meta);
          this.broadcast(this.lobbyMsg(meta));
        }
        break;
      case "start": {
        if (!isHost || meta.status !== "waiting") break;
        const connected = meta.players.filter((p) => p.connected);
        if (connected.length < 2) {
          ws.send(JSON.stringify({ type: "error", message: "至少需要 2 名玩家才能開始" }));
          break;
        }
        const notReady = connected.filter((p) => p.playerId !== meta.hostId && !p.ready);
        if (notReady.length > 0) {
          ws.send(JSON.stringify({ type: "error", message: `等待 ${notReady.map((p) => p.nickname).join("、")} 準備` }));
          break;
        }
        meta.status = "playing";
        await this.saveMeta(meta);
        this.broadcast({
          type: "start", code: meta.code, mapId: meta.mapId, hostId: meta.hostId,
          players: this.publicPlayers(meta), seed: Math.floor(Math.random() * 1e9),
        });
        break;
      }
      case "snapshot":
        if (isHost && meta.status === "playing" && msg.snap && typeof msg.snap === "object") {
          this.broadcast({ type: "snapshot", from: playerId, snap: msg.snap }, playerId);
        }
        break;
      case "input": {
        // 客人移動輸入只轉給房主
        const x = Math.max(-1, Math.min(1, Number(msg.x) || 0));
        const y = Math.max(-1, Math.min(1, Number(msg.y) || 0));
        if (!isHost) this.sendTo(meta.hostId, { type: "input", from: playerId, x, y });
        break;
      }
      case "choice":
      case "combo":
        if (!isHost) this.sendTo(meta.hostId, { type, from: playerId, choice: msg.choice ?? null });
        break;
      case "event": {
        // 房主事件（橫幅/共享升級/結算）廣播給客人
        const kind = typeof msg.kind === "string" ? msg.kind : "";
        if (isHost && ["banner", "levelup", "gameover"].includes(kind)) {
          this.broadcast({ type: "event", from: playerId, kind, text: msg.text ?? null, sub: msg.sub ?? null, level: msg.level ?? null, result: msg.result ?? null }, playerId);
          if (kind === "gameover") {
            meta.status = "finished";
            await this.saveMeta(meta);
          }
        }
        break;
      }
      case "leave":
        await this.handleDisconnect(meta, playerId, true);
        try { ws.close(1000, "leave"); } catch { /* ignore */ }
        break;
      default:
        break;
    }
  }

  private async handleDisconnect(meta: RoomMeta, playerId: string, explicitLeave: boolean): Promise<void> {
    const player = meta.players.find((p) => p.playerId === playerId);
    if (!player) return;
    player.connected = false;
    player.ready = false;
    if (explicitLeave && meta.status === "waiting") {
      meta.players = meta.players.filter((p) => p.playerId !== playerId);
    }
    if (meta.hostId === playerId) {
      if (meta.status === "waiting" || explicitLeave) {
        // 等待室離開或戰鬥中主動離開：立即遷移房主，不讓隊友等寬限期
        const next = meta.players.find((p) => p.connected && p.playerId !== playerId);
        meta.hostId = next ? next.playerId : "";
        meta.hostGraceUntil = 0;
        if (next && meta.status === "playing") this.broadcast({ type: "hostChanged", hostId: meta.hostId });
      } else if (meta.status === "playing") {
        // 房主斷線寬限 20 秒，逾時遷移（alarm 處理）
        meta.hostGraceUntil = Date.now() + 20_000;
        await this.ctx.storage.setAlarm(meta.hostGraceUntil);
        this.broadcast({ type: "hostDisconnected", hostId: playerId, graceSec: 20 });
      }
    }
    if (meta.players.length === 0) meta.status = "finished";
    await this.saveMeta(meta);
    this.broadcast({ type: "playerDisconnected", playerId, nickname: player.nickname });
    this.broadcast(this.lobbyMsg(meta));
  }

  async webSocketClose(ws: WsLike): Promise<void> {
    const info = ws.deserializeAttachment() as SessionInfo | null;
    if (!info?.playerId) return;
    // 若已有新連線取代此玩家，不標記斷線
    const stillConnected = this.sessions().some((s) => s.info.playerId === info.playerId && s.ws !== ws);
    if (stillConnected) return;
    const meta = await this.meta();
    if (meta) await this.handleDisconnect(meta, info.playerId, false);
  }
  async webSocketError(ws: WsLike): Promise<void> {
    await this.webSocketClose(ws);
  }
}

// ============================================================
// Worker 入口
// ============================================================
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === "/api/rooms" && request.method === "GET") {
      const stub = env.LOBBY.get(env.LOBBY.idFromName("lobby"));
      return stub.fetch("https://lobby/list");
    }
    if (path === "/api/rooms" && request.method === "POST") {
      // 建立房間：隨機房號（避開清單中已存在的）
      const lobby = env.LOBBY.get(env.LOBBY.idFromName("lobby"));
      const listRes = await lobby.fetch("https://lobby/list");
      const list = (await listRes.json().catch(() => ({ rooms: [] }))) as { rooms: LobbyRoom[] };
      if (list.rooms.length >= 60) return json({ error: "大廳房間已滿，請稍後再試或加入現有房間" }, 429);
      const taken = new Set(list.rooms.map((r) => r.code));
      let code = randomCode();
      for (let i = 0; i < 8 && taken.has(code); i++) code = randomCode();
      const room = env.ROOMS.get(env.ROOMS.idFromName(code));
      const initRes = await room.fetch("https://room/init", {
        method: "POST",
        body: JSON.stringify({ code }),
      });
      if (!initRes.ok) return json({ error: "建立房間失敗，請再試一次" }, 500);
      return json({ code });
    }
    if (path === "/api/lobby/ws") {
      const origin = request.headers.get("origin");
      if (origin) {
        try {
          if (new URL(origin).host !== url.host) return json({ error: "forbidden origin" }, 403);
        } catch {
          return json({ error: "bad origin" }, 403);
        }
      }
      const stub = env.LOBBY.get(env.LOBBY.idFromName("lobby"));
      return stub.fetch("https://lobby/ws", { headers: { upgrade: request.headers.get("upgrade") ?? "" } });
    }
    const roomWs = path.match(/^\/api\/rooms\/([A-Z0-9]{4,12})\/ws$/);
    if (roomWs) {
      // 同源檢查（有 Origin 時必須同 host）
      const origin = request.headers.get("origin");
      if (origin) {
        try {
          if (new URL(origin).host !== url.host) return json({ error: "forbidden origin" }, 403);
        } catch {
          return json({ error: "bad origin" }, 403);
        }
      }
      const room = env.ROOMS.get(env.ROOMS.idFromName(roomWs[1]!));
      return room.fetch("https://room/ws", { headers: { upgrade: request.headers.get("upgrade") ?? "" } });
    }
    if (path.startsWith("/api/")) return json({ error: "not found" }, 404);
    // 靜態資產（遊戲本體）
    return env.ASSETS.fetch(request);
  },
};
