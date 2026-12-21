// Cloudflare 靜態版建置：bun run build:cf
//
// 以 Bun bundler 打包 client/index.html（React + TypeScript + Tailwind），
// 輸出到 dist/，由 Cloudflare Workers 靜態資產（wrangler.toml [assets]）
// 或 Cloudflare Pages（output directory = dist）提供服務。
// 靜態版沒有後端，存檔由 client/src/api.ts 自動改走 localStorage。
//
// MP3 缺失容錯：GitHub repo 目前沒有 client/src/assets/audio/*.mp3
// （二進位檔無法經連結推送）。建置前檢查 16 個素材，缺檔時把
// client/src/game/audio-assets.ts 暫時改寫成缺檔項目為 null 的版本再打包、
// 建置後還原原檔 —— 遊戲照常可玩（BGM 靜默、音效退回合成音），
// 日後把 MP3 上傳到 repo 後音樂自動恢復，不需改程式。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { rm } from "node:fs/promises";
import tailwindPlugin from "bun-plugin-tailwind";

const OUTDIR = "dist";
const AUDIO_DIR = "client/src/assets/audio";
const REGISTRY = "client/src/game/audio-assets.ts";
const AUDIO_KEYS = [
  "bgm-menu", "bgm-battle", "bgm-battle2", "bgm-boss",
  "sfx-slash1", "sfx-slash2", "sfx-slash3", "sfx-hit1", "sfx-hit2",
  "sfx-hurt", "sfx-explosion", "sfx-gong", "sfx-chest", "sfx-bell",
  "sfx-click", "sfx-coin",
];

/** 缺檔時產生的註冊表內容：存在的照常 import，缺失的為 null。 */
function registrySource(missing: Set<string>): string {
  const lines = [
    "// 由 scripts/build-cf.ts 於建置時暫時產生（MP3 缺失容錯），建置後自動還原。",
    "// 請勿手動編輯此版本；正式註冊表見 git 中的 audio-assets.ts。",
  ];
  const entries: string[] = [];
  for (const key of AUDIO_KEYS) {
    if (missing.has(key)) {
      entries.push(`  ${JSON.stringify(key)}: null,`);
    } else {
      const varName = key.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase()) + "Url";
      lines.push(`import ${varName} from "../assets/audio/${key}.mp3";`);
      entries.push(`  ${JSON.stringify(key)}: ${varName},`);
    }
  }
  lines.push("", "export const AUDIO_URLS: Record<string, string | null> = {", ...entries, "};", "");
  return lines.join("\n");
}

const missing = new Set(AUDIO_KEYS.filter((k) => !existsSync(`${AUDIO_DIR}/${k}.mp3`)));
let originalRegistry: string | null = null;
if (missing.size > 0) {
  console.warn(
    `⚠️ 缺少 ${missing.size}/${AUDIO_KEYS.length} 個 MP3（${[...missing].join(", ")}）：` +
      "以靜默模式建置，遊戲可玩、BGM 無聲、音效退回合成音。" +
      "把 MP3 放回 client/src/assets/audio/ 後重新部署即可恢復音樂。",
  );
  originalRegistry = readFileSync(REGISTRY, "utf8");
  writeFileSync(REGISTRY, registrySource(missing));
}

try {
  await rm(OUTDIR, { force: true, recursive: true });

  const result = await Bun.build({
    entrypoints: ["client/index.html"],
    outdir: OUTDIR,
    target: "browser",
    minify: true,
    define: {
      "process.env.NODE_ENV": JSON.stringify("production"),
    },
    naming: {
      asset: "assets/[name]-[hash].[ext]",
      chunk: "assets/[name]-[hash].[ext]",
      entry: "[name].[ext]",
    },
    plugins: [tailwindPlugin],
  });

  if (!result.success) {
    for (const log of result.logs) console.error(log);
    throw new Error("Cloudflare 版建置失敗");
  }

  for (const output of result.outputs) {
    console.log(`  ${output.path}  (${(output.size / 1024).toFixed(1)} KB)`);
  }
  console.log("✅ Cloudflare 版建置完成：dist/（存檔走 localStorage）");
} finally {
  if (originalRegistry !== null) writeFileSync(REGISTRY, originalRegistry);
}
