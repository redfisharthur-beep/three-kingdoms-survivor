// 本地預覽 Cloudflare 靜態版：bun run preview:cf（先跑 bun run build:cf）
// 模擬靜態主機：只提供 dist/ 檔案，/actions 回 404，
// 讓存檔如正式部署般自動 fallback 到 localStorage。
const port = Number(process.env.PORT ?? 8788);

Bun.serve({
  port,
  async fetch(req) {
    const url = new URL(req.url);
    if (url.pathname === "/actions") {
      return new Response("Not Found", { status: 404 });
    }
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    const file = Bun.file(`dist${path}`);
    if (await file.exists()) return new Response(file);
    // SPA fallback
    return new Response(Bun.file("dist/index.html"), {
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  },
});

console.log(`🎮 三國倖存者（Cloudflare 靜態版預覽）http://localhost:${port}`);
