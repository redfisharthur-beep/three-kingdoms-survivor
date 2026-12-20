import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./theme.css";

// 不依賴任何平台 SDK 的入口：同一份程式碼可部署到 Muse 空間或
// Cloudflare Pages 等靜態主機（存檔後端/localStorage 切換見 api.ts）。
const rootEl = document.querySelector<HTMLElement>("[data-generated-space-root]");
if (!rootEl) {
  throw new Error("missing generated space root element");
}

// 保留 hatch-space-root class 與 data-hatch-space-root 屬性：
// theme.css 以此套用安全區與宿主版面偏移（--header-height / --bottom-padding，
// 靜態部署時為 0），兩種部署版面一致。
createRoot(rootEl).render(
  <StrictMode>
    <div className="hatch-space-root" data-hatch-space-root>
      <App />
    </div>
  </StrictMode>,
);
