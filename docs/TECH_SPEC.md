# Paseo Google Docs 技术架构规格书（Technical SPEC）

| 字段 | 内容 |
| :--- | :--- |
| **架构版本** | v2.0（Native Electron `<webview>` Architecture） |
| **软件架构师** | Neon |
| **研发执行方** | DeepSeek 4.1 |
| **目标代码库** | `/root/paseo-google-docs` |
| **依赖 Paseo 版本** | `>=0.21.3`（已实测验证 Paseo Desktop Electron 运行时） |

---

## 1. 架构决策记录（ADR）

### ADR-001：为什么采用 Electron `<webview>` 而不是 `<iframe>` 或自研 Drive UI？
1. **客观事实核实**：
   - 实测 `https://drive.google.com/drive/my-drive` 返回 `x-frame-options: SAMEORIGIN`；
   - 实测 `https://accounts.google.com/` 返回 `x-frame-options: DENY`；
   - 因此任何 `<iframe>` 必然被内核阻断。
2. **Paseo Desktop 运行时核实**：
   - Paseo Desktop 为 Electron 应用，其内置 Browser 模块直接通过 `document.createElement("webview")` 创建原生 Chromium 视口，并配置：
     - `partition`（持久化会话分区）
     - `allowpopups="true"`
     - `autosize="on"`
     - `useragent = navigator.userAgent.replace(/\s+(?:Paseo|Electron)\/[\d.]+/g, "")`
3. **架构选型结论**：
   - **Paseo Desktop 主路径**：直接挂载原生 `<webview>` 嵌入真实 Google 认证页与 Google Drive，彻底消除 `X-Frame-Options` 阻断与 Google UA 登录风控，实现「Google Drive 里面是什么就是什么」。
   - **Web / Mobile 降级路径**：自动检测非 Electron 运行时，渲染优雅降级面板（外链打开 + 可选已配置的旧 API 工作台）。
   - **Server 端 Agent 工具链**：保留 `server/` 目录现有 100% 纯 Node.js 实现零破坏，继续为 Paseo 交互式 Agent 提供 6 个云端文档读写工具。

---

## 2. 系统总体架构图

```mermaid
flowchart TB
    subgraph PaseoDesktop["Paseo Desktop (Electron Renderer)"]
        Entry["index.client.tsx<br/>Panel / Screen / Sidebar / Command / /gdocs"]
        Router["GoogleDocsPanelContainer<br/>(Runtime Detection)"]

        subgraph DesktopPath["Desktop Path (Electron <webview>)"]
            NavBar["GoogleDriveNavBar (34px)<br/>Back / Reload / SubTabs / Immersive / SignOut"]
            TabMgr["SubTab State Manager<br/>(Drive Pinned + <=6 Doc WebViews Keep-Alive)"]
            WVDrive["<webview id='drive'><br/>src=drive.google.com<br/>partition=persist:paseo-google-docs"]
            WVDoc["<webview id='doc-N'><br/>src=docs/sheets/slides.google.com<br/>(same partition, zero re-login)"]
        end

        subgraph FallbackPath["Non-Desktop Path (Web / Mobile)"]
            Fallback["GoogleDriveFallbackView<br/>Open External + Optional Legacy API Workbench"]
        end

        SettingsUI["client/settings-screen.tsx<br/>Drive 浏览器设置 + Agent 工具配置"]
    end

    subgraph PaseoServer["Paseo Plugin Daemon (Node.js - Existing)"]
        ServerEntry["index.server.ts"]
        Auth["server/google-auth.ts<br/>Service Account / OAuth 2.0"]
        Api["server/google-api.ts<br/>Drive v3 / Docs v1 / Sheets v4"]
        AgentTools["server/agent-tools.ts<br/>6 Built-in Agent Tools"]
    end

    Entry --> Router
    Router -- "Electron Desktop" --> NavBar
    NavBar --> TabMgr
    TabMgr --> WVDrive
    TabMgr --> WVDoc
    Router -- "Web / Mobile" --> Fallback
    Entry --> SettingsUI
    SettingsUI <--> ServerEntry
    ServerEntry --> Auth --> Api --> AgentTools
```

---

## 3. 代码目录与文件变更清单（给 DeepSeek 4.1 的精确范围）

| 文件路径 | 变更类型 | 职责说明 |
| :--- | :--- | :--- |
| `shared/settings.ts` | **修改** | Schema 升级到 `version: 4`，新增桌面端 Drive WebView 配置项（全部带安全默认值，兼容旧配置） |
| `client/runtime-detect.ts` | **新增** | 纯函数运行时检测：`detectClientRuntime()` 区分 `"electron-desktop" | "web-browser" | "mobile-native"` 与 UA 清洗工具 `buildCleanChromeUserAgent()` |
| `client/google-url-utils.ts` | **新增** | 纯函数 URL 路由与安全判定工具（可独立单元测试）：判断 Google Auth 域、Drive 域、Docs/Sheets/Slides 文档链接、安全协议白名单、导航栏短域名格式化 |
| `client/google-drive-webview.tsx` | **新增** | 单个 Electron `<webview>` 封装组件（命令式挂载与生命周期清理、事件绑定、`dom-ready` 文档链接拦截桥接、加载进度与 `did-fail-load` 过滤） |
| `client/google-drive-panel.tsx` | **新增** | 右侧面板主容器：34px 极简导航条 + 子标签管理器（Drive 常驻 + 最多 6 个保活文档子标签）+ 沉浸全屏切换 + 退出登录清理 + 错误页 |
| `client/google-drive-fallback.tsx` | **新增** | 非桌面端（Web / Mobile）降级视图：外链打开 Google Drive + 可选展开原有 API Workbench |
| `client/settings-screen.tsx` | **修改** | 顶部新增「Google Drive 嵌入式面板设置」卡片；原有 Service Account / OAuth 配置归入「AI Agent 工具授权（可选高级）」分区 |
| `index.client.tsx` | **修改** | WorkspacePanel 与 Screen 主组件指向 `GoogleDrivePanel`（Desktop 自动走原生 WebView，非 Desktop 自动降级） |
| `client/google-docs-workbench.tsx` | **保留** | 不删除，作为非桌面端或用户在设置中显式切换「API 工作台模式」时的后备视图 |
| `server/*`, `index.server.ts`, `shared/rpc.ts` | **保持不动** | 后台 Agent 工具链与 RPC 保持零破坏兼容 |
| `tests/*.test.ts` | **新增** | Vitest 单元测试套件（覆盖 URL 判定、UA 清洗、子标签状态机、Settings Schema 兼容） |

---

## 4. 核心模块详细技术设计

### 4.1 Settings Schema 升级（`shared/settings.ts`）

```ts
export const pluginSettings = defineSettings({
  id: "google-docs",
  scope: "host",
  version: 4,
  schema: z.object({
    // ===== 新增：桌面端原生 Google Drive WebView 设置 =====
    driveHomeUrl: z
      .string()
      .default("https://drive.google.com/drive/my-drive"),
    webviewPartitionMode: z
      .enum(["isolated", "shared"])
      .default("isolated"), // isolated => "persist:paseo-google-docs", shared => "persist:paseo-browser"
    showNavBarByDefault: z.boolean().default(true),
    interceptDocPopups: z.boolean().default(true),

    // ===== 保留：后台 Agent 工具与 API 模式设置（向后兼容）=====
    serviceAccountPath: z.string().default("~/.config/google-docs-mcp/service-account.json"),
    oauthClientPath: z.string().default("~/.config/google-docs-mcp/oauth-client.json"),
    oauthTokenPath: z.string().default("~/.config/google-docs-mcp/oauth-token.json"),
    defaultFolderId: z.string().default(""),
    enableAgentTools: z.boolean().default(true),
    defaultViewMode: z.enum(["split", "preview", "edit", "native"]).default("split"),
  }),
});
```

> **架构要求**：
> - `driveHomeUrl` 必须经过安全白名单校验（仅允许 `https://drive.google.com/...` 或 `https://docs.google.com/...`），非法 URL 自动回退为 `https://drive.google.com/drive/my-drive`。
> - `webviewPartitionMode` 默认 `"isolated"`（`persist:paseo-google-docs`），若用户已在 Paseo 内置浏览器登录过 Google，切为 `"shared"`（`persist:paseo-browser`）即可零登录直接复用会话！

---

### 4.2 运行时检测与 UA 清洗（`client/runtime-detect.ts`）

```ts
export type ClientRuntime = "electron-desktop" | "web-browser" | "mobile-native";

export function detectClientRuntime(): ClientRuntime;
export function buildCleanChromeUserAgent(rawUa: string): string;
```

**实现规范**：
1. `Platform.OS !== "web"` → 返回 `"mobile-native"`；
2. 否则检测 `typeof navigator !== "undefined"` 且（`/Electron/i.test(navigator.userAgent)` 或 `typeof (globalThis as any).paseoDesktop !== "undefined"`）→ 返回 `"electron-desktop"`；
3. 其余 → 返回 `"web-browser"`；
4. `buildCleanChromeUserAgent(rawUa)`：
   - 精确复用 Paseo 桌面端同款规则：`rawUa.replace(/\s+(?:Paseo|Electron)\/[\d.]+/gi, "")`；
   - 若清洗后为空或不含 `Chrome/`，回退到标准桌面 Chrome UA 常量，确保 Google 登录页绝不触发「不安全的浏览器」拦截。

---

### 4.3 URL 分类与安全白名单（`client/google-url-utils.ts`）

必须为纯函数（无 DOM 依赖，便于 Vitest 单元测试）：

```ts
export type GooglePageKind =
  | "auth"     // accounts.google.com / accounts.youtube.com
  | "drive"    // drive.google.com
  | "doc"      // docs.google.com/document/*
  | "sheet"    // docs.google.com/spreadsheets/*
  | "slide"    // docs.google.com/presentation/*
  | "form"     // docs.google.com/forms/*
  | "other";

export function classifyGoogleUrl(url: string): GooglePageKind;
export function isInterceptableWorkspaceDocUrl(url: string): boolean;
export function isGoogleAuthUrl(url: string): boolean;
export function sanitizeDriveHomeUrl(raw: string): string;
export function formatCompactHostLabel(url: string): string;
```

**关键规则**：
- `isGoogleAuthUrl(url)`：匹配 `accounts.google.com`、`myaccount.google.com`、`gds.google.com`、`consent.google.com`、`workspace.google.com` 等认证相关域；
- `isInterceptableWorkspaceDocUrl(url)`：**仅**对以下 HTTPS 路径返回 `true`（用于在 Drive 中点击文件时转为右侧面板内子标签）：
  - `https://docs.google.com/document/d/...`
  - `https://docs.google.com/spreadsheets/d/...`
  - `https://docs.google.com/presentation/d/...`
  - `https://docs.google.com/forms/d/...`
  - `https://drive.google.com/file/d/...`
  - `https://drive.google.com/open?id=...`
- **绝对禁止**拦截 `accounts.google.com` 或任意非白名单 URL 的弹窗（否则会破坏 Google OAuth / 2FA / Passkey 流程）。

---

### 4.4 Electron `<webview>` 封装组件（`client/google-drive-webview.tsx`）

**关键技术难点与架构师强制规范**：

1. **挂载方式**：
   - 使用 React `useRef<HTMLDivElement>` 容器 + `useEffect` 命令式 `document.createElement("webview")` 挂载并管理生命周期（避免 React JSX 对非标准自定义元素属性大小写或 `partition` 变更处理异常）。
   - **属性设置顺序**（必须在 `appendChild` 之前设置 `partition`、`allowpopups`、`useragent`、`src`）：
     ```ts
     wv.setAttribute("partition", partition);
     wv.setAttribute("allowpopups", "true");
     wv.setAttribute("autosize", "on");
     wv.setAttribute("spellcheck", "false");
     wv.setAttribute("useragent", buildCleanChromeUserAgent(navigator.userAgent));
     wv.style.width = "100%";
     wv.style.height = "100%";
     wv.style.border = "none";
     wv.style.display = "flex";
     wv.setAttribute("src", initialUrl);
     ```
2. **事件监听与错误处理**：
   - `did-start-loading` → `onLoadingChange(true)`
   - `did-stop-loading` → `onLoadingChange(false)`，同步 `canGoBack()` / `canGoForward()`
   - `did-navigate` & `did-navigate-in-page` → `onNavigate({ url, canGoBack, canGoForward })`
   - `page-title-updated` → `onTitleChange(event.title)`
   - `did-fail-load`：
     - **必须忽略** `event.errorCode === -3`（`ERR_ABORTED`，Google 登录 302 跳转时高频触发，绝不能展示错误页！）
     - **必须忽略** `!event.isMainFrame`（子资源/广告/遥测加载失败不影响主页面）
     - 其余主帧错误上报 `onLoadError({ errorCode, errorDescription, validatedURL })`。
3. **文档新窗口拦截桥接（解决 Electron 22+ 移除 `new-window` 的问题）**：
   - 在 `dom-ready` 事件中，先检查 `const currentUrl = wv.getURL()`：
     - **仅当** `classifyGoogleUrl(currentUrl) === "drive"`（或 `doc`/`sheet`/`slide`）且 `!isGoogleAuthUrl(currentUrl)` 时，执行一次幂等注入（以 `window.__paseoGdocsBridgeInstalled` 防重复）：
     ```js
     (() => {
       if (window.__paseoGdocsBridgeInstalled) return;
       window.__paseoGdocsBridgeInstalled = true;
       const PREFIX = "__PASEO_GDOCS_OPEN_TAB__:";
       const isDocUrl = (raw) => {
         try {
           const u = new URL(raw, location.href);
           if (u.protocol !== "https:") return false;
           if (u.hostname === "docs.google.com") {
             return /^\/(document|spreadsheets|presentation|forms)\//.test(u.pathname);
           }
           if (u.hostname === "drive.google.com") {
             return /^\/(file\/d\/|open)/.test(u.pathname);
           }
           return false;
         } catch { return false; }
       };
       const origOpen = window.open.bind(window);
       window.open = function(url, target, features) {
         if (typeof url === "string" && isDocUrl(url)) {
           console.debug(PREFIX + new URL(url, location.href).href);
           return null;
         }
         return origOpen(url, target, features);
       };
       document.addEventListener("click", (e) => {
         const a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
         if (!a) return;
         if (a.target === "_blank" && isDocUrl(a.href)) {
           e.preventDefault();
           e.stopPropagation();
           console.debug(PREFIX + a.href);
         }
       }, true);
     })();
     ```
   - 宿主监听 `<webview>` 的 `console-message` 事件：检测到 `event.message.startsWith("__PASEO_GDOCS_OPEN_TAB__:")` 时，提取 URL 并调用 `isInterceptableWorkspaceDocUrl(url)` 二次校验后，通知 `SubTabManager` 打开/聚焦对应子标签！
   - **安全保证**：
     - 绝不向 `accounts.google.com` 注入任何 JS；
     - 二次校验只放行 `https://docs.google.com/...` 和 `https://drive.google.com/...`，防止任意协议（如 `javascript:` / `file:`）注入。

---

### 4.5 子标签状态机与保活策略（`client/google-drive-panel.tsx`）

```ts
export interface SubTab {
  id: string;               // "drive-home" (常驻不可关闭) 或 "doc-<timestamp>"
  kind: GooglePageKind;
  title: string;            // 默认 "Google Drive" / "加载中..."，随 page-title-updated 更新
  initialUrl: string;
  currentUrl: string;
  pinned: boolean;          // drive-home 为 true
  isLoading: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  loadError: { errorCode: number; errorDescription: string; validatedURL: string } | null;
}
```

**关键交互与资源规范**：
1. **常驻 Drive 根标签**：初始化仅包含 1 个 `id: "drive-home"`，`initialUrl: sanitizeDriveHomeUrl(settings.driveHomeUrl)`，`pinned: true`。
2. **去重聚焦**：当用户再次点击已经打开的同一文档 URL（按归一化文档 ID 匹配，如 `/d/{docId}`），直接切换到已有子标签而非重复新建。
3. **保活上限（防内存泄漏）**：除常驻 Drive 标签外，最多同时保活 **6 个**文档子标签；超出上限时自动回收最早打开且非当前激活的文档子标签，并 Toast 提示。
4. **保活隐藏方式**：非激活子标签容器设置 `display: "none"`（而非卸载组件），切回 Google Drive 时 **0ms 瞬切、目录与滚动位置完全保留**。
5. **退出登录实现**：
   - 点击导航栏「退出」按钮（带二次确认防止误触）→ 导航 Drive `<webview>` 到 `https://accounts.google.com/Logout?continue=https://drive.google.com/drive/my-drive`，同时关闭所有已打开的文档子标签，退出完成后 Google 自动重回 Google 认证页！
   - 注意：走 Google 官方 `/Logout` 端点清除会话是最干净安全的方式，无需依赖未暴露的 Electron `session.clearStorageData` IPC！

---

### 4.6 非桌面端降级策略（`client/google-drive-fallback.tsx`）

当 `detectClientRuntime() !== "electron-desktop"` 时：
1. 展示 Google Material 3 卡片说明：原生嵌入 Google Drive 需要 Paseo Desktop 桌面端；
2. 主按钮：`↗ 在浏览器中打开 Google Drive`（调用 `openExternal(driveHomeUrl)`）；
3. 次按钮：`切换到 API 文档工作台`（展开既有 `GoogleDocsWorkbench`，支持在 Web/Mobile 下通过 Service Account / OAuth 读写文档）。

---

## 5. 架构师代码审核门禁（DeepSeek 4.1 提交前必查）

DeepSeek 4.1 完成编码后，架构师（Neon）将按以下红线逐项 Review：

1. **零构建错误**：`npm run typecheck` 通过（0 errors），不得引入任何需要原生编译的 npm 包；
2. **零安全违规**：
   - 严禁向 `accounts.google.com` 注入任何脚本；
   - 严禁在日志或控制台打印用户 Cookie、Token、私钥；
   - `console-message` 回调必须做严格的 HTTPS + Google 域名白名单校验；
3. **无内存与监听器泄漏**：`<webview>` 组件卸载时必须移除所有 `addEventListener` 监听并从 DOM 移除节点；
4. **`ERR_ABORTED (-3)` 静默处理**：Google 登录重定向期间不得闪烁报错页；
5. **向后兼容**：`shared/settings.ts` 升级 `version: 4` 不破坏旧用户配置，`server/` 下的 6 个 Agent 工具全部保持可用；
6. **测试覆盖**：新增的纯逻辑模块单元测试 100% 通过。
