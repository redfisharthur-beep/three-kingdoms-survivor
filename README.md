# ⚔️ 三國倖存者（Three Kingdoms Survivor）

一款三國人物主題的倖存者類（Vampire Survivors-like）動作遊戲：操控水墨風武將在怪潮中走位、撿經驗寶石升級組流派，在 8 分鐘內撐過密集怪潮並擊敗最終 Boss。

同一份程式碼可跑在兩個地方：

| 版本 | 存檔位置 | 說明 |
| --- | --- | --- |
| Muse 空間版 | 空間後端 DB（`server/src/actions.ts`） | 跨裝置保留 |
| **Cloudflare 版** | 瀏覽器 `localStorage` | 靜態資產＋Durable Objects 房間伺服器（真人連線），存檔 `client/src/api.ts` 自動 fallback |

## 🎮 遊戲內容

- **12 名武將**：趙雲、關羽、張飛、劉備（雌雄雙股劍，初始），諸葛亮、貂蟬、呂布、周瑜（火焰琴音）、夏侯惇（獨眼吸血）、馬超（騎槍衝刺）、黃忠（長弓狙擊）、孫尚香（日月雙環）（金幣解鎖），各有專屬起始武器與能力值
- **24 種武器**（含冰霜新星、火雨流星、萬箭齊發、旋風斬環、落雷陣等範圍/群體技能，升級三選一保底出現範圍技）可升級至 Lv.5 並搭配對應被動進化（如龍膽槍 → 七進七出），11 種被動道具組流派（最多 6 武器＋6 被動）
- **5 張關卡**（難度遞增）：黃巾之亂（張寶）、虎牢關（董卓）、赤壁之戰（曹操）、長坂坡（曹純）、五丈原（司馬懿）；每關專屬怪潮時間表（每 30 秒一段、16 段）、敵人組成與 3:30 中 Boss（華雄／蔡瑁／夏侯恩／張郃），7:00 最終 Boss，8:00 前未擊敗判定敗北；敵方出場頻率與數量提高，經驗寶石、金幣與寶箱掉落同步提高
- **12 種敵人**（追擊／射擊／衝刺／坦克／投石／蛇行／召喚／重擊，含赤壁水師、長坂虎豹騎、五丈原魏軍鐵衛等關卡限定敵人）＋精英寶箱、磁鐵、炸彈拾取
- **組隊闖關**：🤖 AI 隊友（選主控＋2 隊友，推薦組合桃園三結義／五虎將先鋒／赤壁聯軍／臥龍出山；跟隨陣型、自動攻擊、撿寶石、避 Boss 大招、倒下救援、羈絆增益與合擊技、共享等級）與 🌐 真人連線（Cloudflare 版大廳點房加入、2–3 人、房主權威快照同步、各自選卡、斷線 AI 接管與重連、房主遷移）；組隊時敵人同步變強，經驗與金幣依三人火力平衡
- **局外系統**：金幣、永久強化商店、成就（含組隊成就）、戰績紀錄
- **操作**：WASD／方向鍵，手機拖曳虛擬搖桿；武器自動攻擊；CC0 中國風熱血 BGM（主選單／戰鬥／Boss）與取樣音效可靜音

## 🧩 擴充架構

資料驅動（registry）設計：核心引擎與內容定義分離，新增角色／武器／敵人／Boss／關卡／成就**只需在註冊表加一筆宣告式設定**，不需改引擎。詳見 **[EXTENDING.md](./EXTENDING.md)**，遊戲內也有「擴充指南」分頁。

主要模組：

- `client/src/game/data.ts` — 武將／武器／被動／關卡／強化／成就註冊表
- `client/src/game/content.ts` — 敵人／Boss／怪潮時間表註冊表
- `client/src/game/engine.ts` — 核心引擎＋武器行為註冊表 `WEAPON_BEHAVIORS`
- `client/src/game/sprites.ts` — Canvas 水墨工筆角色繪製（資料驅動美術）
- `client/src/game/audio.ts` — CC0 音樂音效播放（BGM 輪播/淡化、取樣音效、合成備援）
- `client/src/assets/audio/` — 本地打包的 CC0 MP3；來源與授權見 `CREDITS.md`
- `client/src/api.ts` — 存檔：有後端走 `./actions`，靜態部署自動改 `localStorage`
- `server/src/actions.ts` — Muse 空間版存檔後端（Cloudflare 版不需要）
- `client/src/game/net.ts` — 真人連線客戶端（大廳訂閱、房間 WebSocket、自動重連）
- `worker/src/index.ts` — Cloudflare Worker：Lobby／Room Durable Objects 房間伺服器（限流、房主遷移）

## 💻 本地開發

需要 [Bun](https://bun.sh)（建置工具鏈）。

```bash
bun install
bun run build:cf     # 打包靜態版到 dist/
bun run preview:cf   # 本地預覽 http://localhost:8788（存檔走 localStorage）
bun run typecheck    # TypeScript 型別檢查（client + server）
bun run prepare:cf   # 推送前正規化：產生 deploy/package.json + deploy/bun.lock（見下方註）
```

> 註：Muse 空間版後端用的 `@hatch/space-sdk` 是空間平台本機套件，**刻意不寫進 `package.json`**——寫成 `file:` 路徑（即使放 `optionalDependencies`）會讓 Cloudflare 的 `bun install --frozen-lockfile` 因找不到 tarball 而失敗。空間平台建置時會自行提供該 SDK；Cloudflare 版前端不依賴它，存檔走 localStorage。

> ⚠️ `bun.lock` 必須維持 `lockfileVersion: 1`（bun 1.3.x 產生），Cloudflare 建置環境的 bun 1.3.10 無法解析 bun 1.4+ 產生的 `lockfileVersion: 2`（`error: Unknown lockfile version`）。`package.json` 的 `packageManager` 已釘 `bun@1.3.10`；若在本機用較新 bun 更新依賴，請改用 bun 1.3.10 重新產生 lockfile 再推上 GitHub。
>
> ⚠️ Muse 空間平台建置會把根目錄 `package.json` / `bun.lock` 改寫成平台版（含 `file:` 路徑 SDK 與 lockfileVersion 2）。**推送 GitHub 前先跑 `bun run prepare:cf`**（`scripts/cf-prepare.ts`），它會產生正確的 `deploy/package.json` 與 `deploy/bun.lock`（lockfileVersion 1、無 `file:` 依賴、scripts 齊全）；推送時以這兩份檔案覆寫 repo 根目錄同名檔案，其餘檔案照常推送。加 `-- --write-root` 可同時寫回根目錄做本機驗證。

## ☁️ 部署到 Cloudflare（Workers 靜態資產＋Durable Objects 連線房間）

### 方法一：連接 GitHub repo（推薦，push 自動部署）

1. 把程式碼推到 GitHub repo（例如 `redfisharthur-beep/three-kingdoms-survivor`）。
2. 登入 [Cloudflare Dashboard](https://dash.cloudflare.com) → **Workers & Pages** → **Create** → 連接 GitHub repo。
3. 建置設定填：
   - **Build command**：`bun run build:cf`
   - **Deployment command**：`npx wrangler deploy`
   - **Root directory**：`/`
4. 按 **Save and Deploy**；之後每次 push 到 `main` 都會自動重新部署。部署失敗修正後，在專案的 deploy 頁按 **Retry deployment** 即可。

專案根目錄的 `wrangler.toml` 宣告：`[assets]` 靜態資產（`dist/` 遊戲本體）、`main = "worker/src/index.ts"`（`/api/*` 房間 API 與 WebSocket）、Durable Objects 綁定 `ROOMS`（Room）／`LOBBY`（Lobby）與 `new_sqlite_classes` migrations。`wrangler deploy` 一次部署網站＋連線伺服器。注意：真人連線需要 Workers + Durable Objects，**不能只用 Pages 靜態部署**（Pages 只能玩單人與 AI 組隊）。

### 音樂 MP3 缺失時

GitHub repo 目前沒有 `client/src/assets/audio/` 的 16 個 MP3（二進位檔無法經連結推送）。`bun run build:cf` 會自動偵測缺檔並以靜默模式建置：遊戲照常可玩、BGM 無聲、音效退回 WebAudio 合成音，建置不會失敗。把 MP3 上傳到 repo 的 `client/src/assets/audio/` 後重新部署，音樂即自動恢復。

### 方法二：本機用 Wrangler 直接部署

```bash
bun install
bunx wrangler login          # 第一次需登入 Cloudflare 帳號（免費）
bun run deploy:cf            # = build:cf + wrangler deploy
```

Cloudflare 免費方案即可部署本遊戲，不需要付費或綁定付款方式。

### 真人連線怎麼玩

1. 部署完成後開啟你的 Cloudflare 網址（例如 `https://three-kingdoms-survivor.<帳號>.workers.dev`），朋友也開同一網址。
2. 按「🤝 組隊闖關 → 🌐 真人連線」進入**大廳**：直接看見現有房間清單（房號、房主暱稱、關卡、人數 x/3、等待中／進行中），**點房間即可加入**，不用輸入或分享房號。
3. 或按「🏠 建立房間」一鍵開房，房間自動出現在大廳清單；房主選關卡、隊友按準備（2–3 人），房主按開始。進行中的房間可中途加入，滿房不可加入。
4. 同步方式：房主權威——房主瀏覽器模擬敵人／Boss／掉落，約 10Hz 廣播壓縮快照；其他玩家送移動輸入並各自選升級武器（不暫停全隊，12 秒倒數）。全隊共享經驗等級，倒下可救援；斷線由 AI 接管、可重連回房，房主斷線 20 秒後自動遷移房主。
5. 本機測試：`bun run dev:cf`（build:cf + `wrangler dev`），開兩個瀏覽器視窗進同一大廳即可雙人測試。
6. 免費額度注意：Workers／Durable Objects 免費方案有每日請求與運算額度，快照約 10Hz 轉發，朋友小規模遊玩通常足夠；額度政策可能調整，本專案不保證額度數字。達上限時連線暫時不可用，單人與 AI 組隊不受影響。伺服器不收集個資（只有自填暱稱與隨機 playerId），房間上限 3 人、訊息大小與頻率皆有限制。

### 存檔說明（靜態版）

- 存檔（金幣、解鎖武將、永久強化、成就、戰績）存在**該瀏覽器的 localStorage**，換瀏覽器／裝置或清除網站資料會重新開始。
- 若日後想做跨裝置雲端存檔，可加 Cloudflare Pages Functions 實作 `POST /actions`（`getSave`／`updateSave`，格式見 `client/src/api.ts`）並接 D1 資料庫，前端不需改程式碼——偵測到後端成功回應就會自動改走後端。
