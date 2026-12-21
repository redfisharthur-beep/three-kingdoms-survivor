// 存檔 API — 同一份程式碼、兩種部署：
//
// 1. Muse 空間版：POST ./actions 到空間後端（server/src/actions.ts），
//    存檔落空間 DB，跨裝置保留。
// 2. Cloudflare Pages 等靜態部署：沒有後端，./actions 會失敗，
//    自動 fallback 到瀏覽器 localStorage，語意與型別完全相同。
//
// 判定方式：第一次呼叫先試後端，成功就整段 session 鎖定後端
// （之後失敗會照常拋錯讓 UI 顯示，不會中途偷換儲存位置造成存檔分岔）；
// 第一次就失敗（404／非 JSON／網路錯誤）則鎖定 localStorage 模式。

import { defaultProfile, type Profile } from "./game/data";

export interface RunRecord {
  id: number;
  hero: string;
  mapId: string;
  timeSec: number;
  kills: number;
  level: number;
  victory: boolean;
  coins: number;
  createdAt: string;
}

export interface SaveData {
  profile: Profile;
  runs: RunRecord[];
}

export interface RunInput {
  hero: string;
  mapId: string;
  timeSec: number;
  kills: number;
  level: number;
  victory: boolean;
  coins: number;
}

export interface UpdateSaveArgs {
  profile: Profile;
  run?: RunInput;
}

const STORAGE_KEY = "three-kingdoms-survivor:save:v1";
const MAX_STORED_RUNS = 100;
const RETURNED_RUNS = 20;

type BackendMode = "unknown" | "server" | "local";
let mode: BackendMode = "unknown";

/** 目前存檔模式（供 UI／除錯顯示）：server = 空間後端，local = localStorage。 */
export function saveMode(): BackendMode {
  return mode;
}

async function callServer<T>(action: string, args: unknown): Promise<T> {
  const actionCallId =
    typeof crypto !== "undefined" && "randomUUID" in crypto
      ? crypto.randomUUID()
      : `call-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const response = await fetch("./actions", {
    method: "POST",
    headers: { "content-type": "application/json", "x-request-id": actionCallId },
    body: JSON.stringify({ action, args: args ?? {}, actionCallId }),
  });
  if (!response.ok) throw new Error(`actions ${action} failed: HTTP ${response.status}`);
  const body: unknown = await response.json();
  if (!body || typeof body !== "object" || !("data" in body)) {
    throw new Error(`actions ${action} failed: unexpected response`);
  }
  const data = (body as { data?: unknown; error?: unknown }).data;
  if ((body as { error?: unknown }).error) {
    throw new Error(`actions ${action} error: ${String((body as { error?: unknown }).error)}`);
  }
  return data as T;
}

async function withFallback<T>(serverCall: () => Promise<T>, localCall: () => T): Promise<T> {
  if (mode === "local") return localCall();
  try {
    const result = await serverCall();
    mode = "server";
    return result;
  } catch (error) {
    if (mode === "server") throw error; // 已確認有後端：不中途換儲存位置
    mode = "local";
    return localCall();
  }
}

// ---------- localStorage 實作（與 server/src/actions.ts 語意一致） ----------

function sanitizeProfile(raw: unknown): Profile {
  const base = defaultProfile();
  if (!raw || typeof raw !== "object") return base;
  const p = raw as Partial<Profile>;
  const num = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : fallback;
  const strArray = (v: unknown, fallback: string[]) =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : fallback;
  const upgrades: Record<string, number> = {};
  if (p.upgrades && typeof p.upgrades === "object") {
    for (const [k, v] of Object.entries(p.upgrades)) {
      if (typeof v === "number" && Number.isFinite(v) && v >= 0) upgrades[k] = Math.floor(v);
    }
  }
  return {
    coins: num(p.coins, base.coins),
    unlocked: strArray(p.unlocked, base.unlocked),
    upgrades,
    achievements: strArray(p.achievements, base.achievements),
    totalKills: num(p.totalKills, base.totalKills),
    totalRuns: num(p.totalRuns, base.totalRuns),
    wins: num(p.wins, base.wins),
    bestTime: num(p.bestTime, base.bestTime),
    bestKills: num(p.bestKills, base.bestKills),
    muted: typeof p.muted === "boolean" ? p.muted : base.muted,
    shake: typeof p.shake === "boolean" ? p.shake : base.shake,
  };
}

function readLocal(): SaveData {
  try {
    const text = localStorage.getItem(STORAGE_KEY);
    if (!text) return { profile: defaultProfile(), runs: [] };
    const parsed = JSON.parse(text) as { profile?: unknown; runs?: unknown };
    const runs = Array.isArray(parsed.runs)
      ? (parsed.runs.filter(
          (r): r is RunRecord =>
            !!r && typeof r === "object" && typeof (r as RunRecord).id === "number",
        ) as RunRecord[])
      : [];
    return { profile: sanitizeProfile(parsed.profile), runs };
  } catch {
    return { profile: defaultProfile(), runs: [] };
  }
}

function writeLocal(data: SaveData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // localStorage 不可用（無痕模式配額等）：遊戲照常進行，只是不保留存檔
  }
}

function localGetSave(): SaveData {
  const data = readLocal();
  return { profile: data.profile, runs: data.runs.slice(0, RETURNED_RUNS) };
}

function localUpdateSave(args: UpdateSaveArgs): { ok: boolean } {
  const data = readLocal();
  const runs = [...data.runs];
  if (args.run) {
    const nextId = runs.reduce((max, r) => Math.max(max, r.id), 0) + 1;
    runs.unshift({ id: nextId, ...args.run, createdAt: new Date().toISOString() });
  }
  writeLocal({
    profile: sanitizeProfile(args.profile),
    runs: runs.slice(0, MAX_STORED_RUNS),
  });
  return { ok: true };
}

// ---------- 對外 API（與原本 server actions 相同介面） ----------

export const api = {
  getSave: (_args: Record<string, never> = {}): Promise<SaveData> =>
    withFallback(() => callServer<SaveData>("getSave", {}), localGetSave),

  updateSave: (args: UpdateSaveArgs): Promise<{ ok: boolean }> =>
    withFallback(() => callServer<{ ok: boolean }>("updateSave", args), () =>
      localUpdateSave(args),
    ),
};
