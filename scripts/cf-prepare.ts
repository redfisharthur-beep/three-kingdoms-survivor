// Cloudflare 推送前正規化：bun run prepare:cf [-- --write-root]
//
// 背景：Muse 空間平台建置時會把根目錄 package.json / bun.lock 改寫成
// 平台版（含 file: 路徑的 @hatch/space-sdk、bun 1.4+ 的 lockfileVersion 2）。
// 這兩份檔案若原樣推上 GitHub，Cloudflare 的 bun 1.3.10 會在
// `bun install --frozen-lockfile` 直接失敗（Unknown lockfile version /
// 找不到 file: tarball），還沒進到 build。
//
// 本腳本產生「repo 版」正確檔案到 deploy/：
//   deploy/package.json — 移除 file:/link: 依賴、補齊 build:cf 等 scripts、
//                         packageManager 釘 bun@1.3.10、確保 bun-plugin-tailwind
//   deploy/bun.lock     — lockfileVersion 1（以 bun 1.3.x 重新產生）
// 推送 GitHub 時，把 deploy/package.json 與 deploy/bun.lock 的內容
// 覆寫到 repo 根目錄同名檔案即可；其餘檔案照常推送。
//
// 加 --write-root 會同時把正規化結果寫回根目錄（本機驗證 Cloudflare
// 建置時用；空間平台下次建置仍可能改回平台版，推送前請再跑一次本腳本）。
//
// bun.lock 重新產生需要 bun 1.3.x（lockfileVersion 1）；若目前 bun 不是
// 1.3.x，腳本會保留既有 deploy/bun.lock（若為 v1）並警告，不會產生 v2。
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const writeRoot = process.argv.includes("--write-root");
const REQUIRED_SCRIPTS: Record<string, string> = {
  "build:cf": "bun ./scripts/build-cf.ts",
  "preview:cf": "bun ./scripts/preview-cf.ts",
  "dev:cf": "bun run build:cf && bunx wrangler dev",
  "deploy:cf": "bun run build:cf && bunx wrangler deploy",
  "prepare:cf": "bun ./scripts/cf-prepare.ts",
};

type Pkg = {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  packageManager?: string;
  [key: string]: unknown;
};

function stripLocalDeps(deps: Record<string, string> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, version] of Object.entries(deps ?? {})) {
    if (/^(file|link|portal):/.test(version)) {
      console.log(`  移除本機依賴 ${name}: ${version}`);
      continue;
    }
    out[name] = version;
  }
  return out;
}

const pkg = JSON.parse(readFileSync("package.json", "utf8")) as Pkg;
pkg.name = "three-kingdoms-survivor";
pkg.packageManager = "bun@1.3.10";
pkg.scripts = { ...(pkg.scripts ?? {}), ...REQUIRED_SCRIPTS };
pkg.dependencies = stripLocalDeps(pkg.dependencies);
pkg.devDependencies = stripLocalDeps(pkg.devDependencies);
// build-cf.ts 需要 bun-plugin-tailwind（空間版由 SDK 帶入，repo 版必須自己宣告）
pkg.devDependencies["bun-plugin-tailwind"] ??= "0.0.15";
// 前端未使用的平台模板依賴不進 repo 版，縮小 Cloudflare 安裝量
for (const unused of ["@tanstack/react-query", "recharts"]) {
  delete pkg.dependencies[unused];
  delete pkg.devDependencies[unused];
}

mkdirSync("deploy", { recursive: true });
const pkgText = `${JSON.stringify(pkg, null, 2)}\n`;
writeFileSync("deploy/package.json", pkgText);
console.log("✅ deploy/package.json（無 file: 依賴、scripts 齊全、packageManager bun@1.3.10）");

// ---- bun.lock：必須 lockfileVersion 1 且不含 file: 條目 ----
function lockOk(path: string): boolean {
  if (!existsSync(path)) return false;
  const text = readFileSync(path, "utf8");
  return /"lockfileVersion":\s*1\b/.test(text) && !text.includes("file:/") && !text.includes("@hatch/space-sdk");
}

const bunVersion = process.versions.bun ?? "";
let lockReady = false;
if (bunVersion.startsWith("1.3.")) {
  // 以 bun 1.3.x 在暫存目錄依 deploy/package.json 重新產生 lockfile
  const dir = mkdtempSync(join(tmpdir(), "cf-prepare-"));
  try {
    writeFileSync(join(dir, "package.json"), pkgText);
    if (existsSync("bunfig.toml")) copyFileSync("bunfig.toml", join(dir, "bunfig.toml"));
    const proc = Bun.spawnSync([process.execPath, "install", "--lockfile-only"], { cwd: dir, stdout: "pipe", stderr: "pipe" });
    if (proc.exitCode === 0 && lockOk(join(dir, "bun.lock"))) {
      copyFileSync(join(dir, "bun.lock"), "deploy/bun.lock");
      lockReady = true;
      console.log(`✅ deploy/bun.lock（bun ${bunVersion} 重新產生，lockfileVersion 1）`);
    } else {
      console.warn(`⚠️ bun install --lockfile-only 失敗：${proc.stderr.toString().slice(0, 400)}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
if (!lockReady) {
  if (lockOk("deploy/bun.lock")) {
    lockReady = true;
    console.log("✅ deploy/bun.lock（沿用既有 lockfileVersion 1；目前 bun 非 1.3.x，未重新產生）");
  } else if (lockOk("bun.lock")) {
    copyFileSync("bun.lock", "deploy/bun.lock");
    lockReady = true;
    console.log("✅ deploy/bun.lock（複製根目錄 lockfileVersion 1）");
  } else {
    console.warn(
      `⚠️ 無法產生 lockfileVersion 1 的 bun.lock（目前 bun ${bunVersion || "未知"}）。\n` +
        "   請用 bun 1.3.10 執行：bunx bun@1.3.10 ./scripts/cf-prepare.ts\n" +
        "   在此之前不要把根目錄 bun.lock（lockfileVersion 2）推上 GitHub。",
    );
  }
}

if (writeRoot) {
  writeFileSync("package.json", pkgText);
  if (lockReady) copyFileSync("deploy/bun.lock", "bun.lock");
  console.log("✅ 已寫回根目錄 package.json" + (lockReady ? " 與 bun.lock" : "（bun.lock 未更新）"));
}
console.log("推送 GitHub 時：以 deploy/package.json、deploy/bun.lock 覆寫 repo 根目錄同名檔案。");
