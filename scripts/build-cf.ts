// Cloudflare Pages 靜態版建置：bun run build:cf
//
// 以 Bun bundler 打包 client/index.html（React + TypeScript + Tailwind），
// 輸出到 dist/，可直接由 Cloudflare Pages 或任何靜態主機提供服務。
// 靜態版沒有後端，存檔由 client/src/api.ts 自動改走 localStorage。
import { rm } from "node:fs/promises";
import tailwindPlugin from "bun-plugin-tailwind";

const OUTDIR = "dist";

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
