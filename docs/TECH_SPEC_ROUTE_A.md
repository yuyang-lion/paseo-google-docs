# Paseo Google Docs 路线 A 技术架构规格书（v3.0 合规产品版）

| 字段 | 内容 |
| :--- | :--- |
| **架构路线** | 路线 A：Google 官方 RFC 8252 系统浏览器 OAuth 2.0 回环认证 + Drive/Docs/Sheets API 驱动的嵌入式右侧工作台 |
| **软件架构师** | Neon（架构设计、安全把关与 Code Review） |
| **研发工程师** | DeepSeek 4.1（编码实现与单元测试） |
| **适用平台** | Paseo Desktop / Web / Mobile 全端一致可用 |

---

## 1. 背景与架构决策

经 Paseo Desktop 真机实测验证：Google 服务端全站强制拦截内嵌 Electron `<webview>` 登录（`"无法登录 — 此浏览器或应用可能不安全"`，RFC 8252）。
因此插件采用 **Google 官方唯一认可的桌面端合规架构（路线 A）**：

1. **认证层**：点击「登录」唤起本机系统浏览器完成 Google OAuth 2.0 授权（含 **PKCE `S256` + `state` CSRF 防护 + `127.0.0.1` 临时本地回环回调**），授权后自动回传 Refresh Token 并以 `0600` 权限落盘，实现「一次登录、永久免重登」；同时兼容 **Service Account JSON**（永久零过期，团队共享文件夹场景）。
2. **界面层**：全程嵌入 **Paseo 右侧面板**，严格遵循用户三步闭环：
   - **页面 1（未认证）**：极简 Google 身份认证页（Google G Logo + `登录到您的 Google 账号` + 蓝色 `登录` 按钮 + 底部折叠 Service Account 入口）；
   - **页面 2（已认证）**：Google Drive Material 3 风格文件工作台（顶部搜索栏 + 账号头像/登出 + 响应式左侧导航 `+ 新建 / 我的云端硬盘 / 与我共享 / 最近使用 / 已加星标 / 回收站 / 存储配额` + 面包屑钻取 + 类型筛选 + 列表/网格视图 + 行操作菜单）；
   - **页面 3（打开文件）**：同面板内切换为文档编辑器（左上角固定 `← 返回 Drive` 保留目录位置 + Docs/`.md` 编辑器 + Sheets 电子表格网格 + `↗ 在浏览器打开原版 Google`）。
3. **Agent 协同层**：后端 `server/agent-tools.ts` 的 6 个工具复用同一套认证与 API 引擎，无缝赋能左侧 AI Agent。

---

## 2. 服务端技术规格（纯 Node.js，零外部依赖）

### 2.1 `server/google-auth.ts` 升级（RFC 8252 OAuth 2.0 回环引擎 + 登出）

新增方法：
1. `startOAuthLoopback(): Promise<{ sessionId: string; authUrl: string; redirectUri: string }>`
   - 使用 `node:http.createServer` 绑定 `127.0.0.1` 随机端口（`port: 0`）；
   - 生成随机 `state`（24 字节 hex）与 PKCE `code_verifier`（32 字节 base64url）及 `code_challenge = base64url(sha256(code_verifier))`；
   - 构造 `https://accounts.google.com/o/oauth2/v2/auth` 参数：`client_id`、`redirect_uri = http://127.0.0.1:${port}/oauth/callback`、`response_type=code`、`scope`（Drive + Docs + Spreadsheets + `userinfo.email`）、`access_type=offline`、`prompt=consent`、`state`、`code_challenge`、`code_challenge_method=S256`；
   - 启动 **5 分钟自动超时关闭**定时器，同时在发起新会话前自动关闭旧未完成监听服务器，防止端口泄漏；
   - 收到 `/oauth/callback` 请求时：
     - 严格校验 `state` 一致（不一致返回 400）；
     - 若带 `error` 参数，标为 `"error"` 并返回友好失败 HTML；
     - 用 `code` + `code_verifier` + `redirect_uri` 向 `https://oauth2.googleapis.com/token` 换取 Token，获取邮箱信息后 `0600` 写入 `oauthTokenPath`，清除 `signedOut` 标记与内存缓存，状态标为 `"completed"`；
     - 返回清爽的 HTML 页面提示「✅ Google 认证成功，可关闭此标签页返回 Paseo」，随即异步关闭临时 HTTP Server。
2. `getOAuthLoopbackStatus(sessionId: string)`: 返回 `{ status: "pending" | "completed" | "error" | "expired" | "idle"; identity: string | null; error: string | null }`。
3. `cancelOAuthLoopback()`: 关闭活动监听服务器并重置状态。
4. `signOut()`:
   - 清除内存 token 缓存，设置实例级 `signedOut = true`；
   - 若 `oauthTokenPath` 存在则删除该文件（不删除用户手动配置的 `serviceAccountPath` 与 `oauthClientPath`，仅暂停自动登录）；
   - 新增 `resumeServiceAccount()`: 清除 `signedOut` 标记并立即验证 Service Account，使认证页底部「使用已有 Service Account 一键登录」可立即进入 Drive。
5. `getStatus()` 调整：若 `signedOut === true`，返回 `{ authenticated: false, activeMode: "unconfigured", ... }`（同时保留 `serviceAccountPresent` / `oauthClientPresent` 供认证页展示快捷按钮）。

### 2.2 `server/google-api.ts` 升级（真实 Google Drive 目录与配额能力）

1. **`listFiles` 增强**：
   - 新增参数 `section?: "my-drive" | "shared" | "recent" | "starred" | "trash"`；
   - Drive API `fields` 补充 `size,starred,shared,owners(displayName,emailAddress)`；
   - 查询构造规则：
     - `trash`：`trashed = true`
     - `starred`：`trashed = false and starred = true`
     - `shared`：`trashed = false and sharedWithMe = true`
     - `recent`：`trashed = false and mimeType != folder`，按 `viewedByMeTime desc, modifiedTime desc` 排序
     - `my-drive`：若传 `folderId` 则 `'${folderId}' in parents and trashed = false`；未传 `folderId` 时：
       - 若为 OAuth 个人账号：优先查 `'root' in parents and trashed = false`（若为空回退到全部非回收站顶层文件夹与文件）；
       - 若为 Service Account（没有自己的 `My Drive` 文件，文件均为共享文件夹）：自动展示所有共享给服务账号的顶层文件夹与文件（如 `intellihub`），绝不出现空列表！
   - 返回的 `DriveFile` 补充字段：`size: number | null`、`starred: boolean`、`shared: boolean`、`ownerName: string | null`。
2. **新增方法**：
   - `getDriveAbout()`: 调用 `GET /drive/v3/about?fields=user(displayName,emailAddress),storageQuota(limit,usage)`（失败时优雅降级返回 `null` 字段不阻断页面）；
   - `createFolder({ name, parentId? })`: 创建 Drive 文件夹并返回标准 `DriveFile`；
   - `fileAction({ fileId, action: "rename" | "star" | "unstar" | "trash" | "restore", name? })`: 执行文件重命名、星标切换、移至回收站或还原。

### 2.3 `shared/rpc.ts` & `index.server.ts` 新增 RPC

- `gdocs.oauth-loopback-start`
- `gdocs.oauth-loopback-status`
- `gdocs.oauth-loopback-cancel`
- `gdocs.sign-out`
- `gdocs.resume-sa`
- `gdocs.about`
- `gdocs.create-folder`
- `gdocs.file-action`

> 原有全部 RPC（`gdocs.status`、`gdocs.list`、`gdocs.read`、`gdocs.save`、`gdocs.save-sheet`、`gdocs.create`、`gdocs.comments` 等）与 `server/agent-tools.ts` 保持 **100% 向后兼容**。

---

## 3. 客户端组件规格（Material 3 + 严格三步闭环）

| 文件 | 变更 | 核心职责 |
| :--- | :--- | :--- |
| `client/google-auth-gate.tsx` | **新增** | 页面 1：极简 Google 身份认证页（Google G SVG + 标题 + `#0B57D0` 蓝色「登录」按钮 + OAuth 回环等待态 + 首次配置 OAuth Client JSON 内联引导 + 底部折叠 Service Account 快捷登录） |
| `client/google-drive-browser.tsx` | **新增** | 页面 2：Material 3 Google Drive 界面（顶部搜索与头像账号弹层 + 响应式左侧栏 `+ 新建` / 5 大视图 / 存储配额 + 面包屑目录钻取 + 类型筛选 + 列表/网格切换 + 行内 `⋮` 菜单） |
| `client/google-doc-editor-view.tsx` | **新增** | 页面 3：面板内文档/表格/幻灯片/Markdown 查看与编辑器（固定 `← 返回 Drive` 顶栏 + 标题重命名 + 保存 + 评论抽屉 + `↗ 在浏览器打开原版 Google` + 复用 `MarkdownPreview` 与 `GoogleSheetEditor`） |
| `client/google-drive-panel.tsx` | **重写** | 统一主容器：根据 `gdocs.status` 在 `AuthGate` / `DriveBrowser` / `DocEditorView` 间切换，保留 `tab?.setTitle(...)` 动态标题（`Google 登录` / `Google Drive` / 文档名），切换返回 Drive 时保留当前面包屑目录！ |
| `client/settings-screen.tsx` | **精简更新** | 移除已废弃的 WebView 分区/弹窗拦截设置项，聚焦「连接状态与登录管理（OAuth 2.0 一键登录 + Service Account）」、「默认打开文件夹」、「AI Agent 工具开关」 |
| `shared/settings.ts` | **更新** | 升级至 `version: 5`，保留兼容字段，移除失效的 WebView 专用字段 |
| `client/google-drive-webview.tsx`, `client/google-drive-fallback.tsx`, `client/google-drive-tabs.ts`, `client/runtime-detect.ts` | **清理删除** | 移除被 Google RFC 8252 阻断的死代码（同步清理对应旧单测，新增路线 A 核心单测） |

---

## 4. 安全红线与单元测试要求

1. **安全红线**：
   - OAuth 本地回调服务**必须**绑定 `127.0.0.1`（禁止 `0.0.0.0`），必须校验 `state` 且使用 PKCE `S256`；
   - 回调服务收到请求或 5 分钟超时或插件卸载时**必须**关闭释放端口；
   - 绝不在日志/控制台输出 `access_token`、`refresh_token`、`client_secret`、`private_key`；
   - Drive 查询语句中用户输入（`query`、`folderId`）必须转义单引号与反斜杠防止查询注入。
2. **单元测试（Vitest）**：
   - `tests/google-auth-loopback.test.ts`：测试 PKCE 生成、OAuth URL 参数完整性、回环回调 `state` 校验拒绝伪造请求、超时关闭与 `signOut()`/`resumeServiceAccount()` 状态切换；
   - `tests/google-api-query.test.ts`：测试 Drive v3 `listFiles` 查询拼装（5 大 section + 目录钻取 + 特殊字符转义）与 `normalizeDriveFile` 字段完整性；
   - `tests/settings.test.ts`：测试 v5 默认值与旧版 v3/v4 配置无缝兼容升级。
