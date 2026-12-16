# Paseo Google Docs & Drive 技术架构规格书（Technical SPEC v0.0.6）

| 字段 | 内容 |
| :--- | :--- |
| **架构版本** | v0.0.6（领域分层服务端 + 模块化编辑器套件 + 全链路双语错误码 + 12 个 Agent 工具） |
| **软件架构师** | Neon |
| **研发实现** | DeepSeek 4.1 |
| **运行时要求** | Paseo `>=0.21.3` · 纯 Node.js（零第三方运行时 npm 依赖） |
| **技术栈** | TypeScript 5.9 · React 19 / React Native 0.81 · TanStack Query 5 · Zod 4 · Vitest 4 |
| **配套文档** | [PRD.md](./PRD.md) · [USER_MANUAL.md](./USER_MANUAL.md) · [TEST_PLAN.md](./TEST_PLAN.md) |

---

## 1. 系统总体架构

```mermaid
flowchart TB
    subgraph Client["Paseo Client Layer (React Native / Web)"]
        Entry["index.client.tsx"]
        Panel["GoogleDrivePanel 路由容器"]
        AuthHook["useGoogleAuthFlow"]
        AuthGate["GoogleAuthGate"]
        Settings["GoogleDocsSettingsScreen"]
        Browser["GoogleDriveBrowser"]
        DocEditor["GoogleDocEditorView"]
        SheetEditor["GoogleSheetEditor"]
        SlideEditor["SlideEditor"]
        FilePreview["FilePreviewView"]
    end
    subgraph Server["Paseo Plugin Daemon (Pure Node.js)"]
        ServerEntry["index.server.ts"]
        AuthMgr["GoogleAuthManager"]
        Loopback["OAuthLoopbackController"]
        Health["health-check.ts"]
        ApiFacade["GoogleDocsApi 门面"]
        ApiDomains["api-common / drive / docs / sheets-slides / comments"]
        Parsers["drive-utils / docs-parser / docs-markdown / slides-parser"]
        Http["http-client.ts"]
        AgentTools["agent-tools.ts"]
    end
    Entry --> Panel
    Entry --> Settings
    Panel --> AuthGate
    Panel --> Browser
    Panel --> DocEditor
    Panel --> SheetEditor
    Panel --> SlideEditor
    Panel --> FilePreview
    AuthGate --> AuthHook
    Settings --> AuthHook
    Client <--> ServerEntry
    ServerEntry --> AuthMgr
    ServerEntry --> ApiFacade
    ServerEntry --> Health
    ServerEntry --> AgentTools
    AuthMgr --> Loopback
    AuthMgr --> Http
    ApiFacade --> ApiDomains --> Parsers
    ApiDomains --> Http
```

**分层说明**：客户端通过 Zod 强类型 RPC 调用服务端；服务端 `GoogleDocsApi` 门面按领域拆分到 `api-*.ts`；所有出站请求经 `http-client.ts`（支持代理 CONNECT）；Agent 工具与 UI 共用同一门面，保证行为一致。

## 2. 模块清单与职责边界

### 2.1 共享层（`shared/`）
| 模块 | 职责 |
| :--- | :--- |
| `shared/settings.ts` | Host Settings Schema（`version: 6`）：`serviceAccountPath`、`oauthClientPath`、`oauthTokenPath`（默认位于 `~/.config/google-docs-mcp/`）、默认文件夹、`enableAgentTools`、`defaultViewMode`、`uiLanguage`、`oauthLoopbackPort`；兼容 v3/v4/v5 旧配置 |
| `shared/rpc.ts` | 全部 Zod RPC 契约（认证、Drive CRUD/上传/移动/导出/权限、Docs 读写/追加、Sheets 读写/Tab、Slides 读写/增删/排序、评论、版本、API 体检）；定义 `UPLOAD_MAX_BYTES` / `EXPORT_MAX_BYTES`（10 MB） |
| `shared/errors.ts` | 跨 RPC 错误协议 `[GDOCS_ERR:<CODE>|<JSON>]`：`createCodedError` / `parseCodedError` / `hasErrorCode` |

### 2.2 服务端（`server/`）
| 模块 | 职责 |
| :--- | :--- |
| `http-client.ts` | 纯 Node.js HTTPS 客户端，支持 `HTTP_PROXY`/`HTTPS_PROXY` 鉴权 CONNECT 隧道与 `throwOnHttpError` |
| `oauth-loopback.ts` | RFC 8252 回环控制器：`127.0.0.1` 随机/固定端口、PKCE `S256`、`state` 校验、远程手动粘贴解析、双语回调页；超时 5 分钟；导出 `GOOGLE_OAUTH_SCOPES` |
| `google-auth.ts` | `GoogleAuthManager`：OAuth 2.0 优先于 Service Account；`.signed-out` 持久化；`invalid_grant` 自愈 |
| `health-check.ts` | 并行探测四大 API 连通性与延迟，提取未启用服务的 GCP 启用链接（`classifyApiProbeResult`） |
| `drive-utils.ts` | MIME 分类（`pdf`/`image`/`office`/`other` 等）、ID 提取、分页（默认 80、上限 100）与排序（`size → quotaBytesUsed`）、Service Account 0 GB 配额错误映射 |
| `docs-parser.ts` | Docs JSON → 文本/Markdown；`inspectDocRichContent` 富元素检测 |
| `docs-markdown.ts` | Markdown → `batchUpdate` 请求（全量样式写回 / `buildMarkdownToDocsAppendRequests` 无损追加；UTF-16 索引；链接白名单） |
| `slides-parser.ts` | Slides v1 解析（标题 / 正文 / 备注 `notesObjectId`）；`computeSlideInsertionIndex` |
| `api-common.ts` | 公共常量与工具：`PREVIEW_IMAGE_PDF_MAX_BYTES`（10 MB）、`PREVIEW_TEXT_MAX_BYTES`（512 KB） |
| `api-drive.ts` | Drive 列表 / 上传 / 移动 / 副本 / 权限 / 导出 / 预览 / `listRevisions` |
| `api-docs.ts` | Docs 读取、保存（乐观锁 + 富文本保护）、追加 |
| `api-sheets-slides.ts` | Sheets 读写与 Tab 管理、Slides 读写与增删排序 |
| `api-comments.ts` | 评论列表（`pageSize=100`）、新建、回复、解决、重开 |
| `google-api.ts` | `GoogleDocsApi` 统一门面 |
| `agent-tools.ts` | 12 个 Agent 工具定义与执行 |

### 2.3 客户端（`client/`）
| 模块 | 职责 |
| :--- | :--- |
| `google-drive-panel.tsx` | 状态路由（AuthGate / DriveBrowser / DocEditorView / FilePreviewView），同步 `tab.setTitle` 与 `tab.setModified` |
| `use-google-auth-flow.ts` / `google-auth-gate.tsx` | 共享认证 Hook 与登录页（OAuth + Service Account） |
| `google-drive-browser.tsx` + `drive-*.tsx` + `share-modal.tsx` + `drive-prefs.ts` | Drive 浏览器（`useInfiniteQuery` 分页、偏好持久化与白名单降级、批量多选、拖拽上传、共享） |
| `google-doc-editor-view.tsx` + `doc-*.tsx` + `draft-storage.ts` | 文档编辑容器：A4 画布、预览、草稿（800 ms 防抖、7 天 TTL）、查找替换、大纲、版本历史、评论、导出 |
| `sheet-editor.tsx` + `sheet-csv.ts` | Sheets 网格编辑与 CSV/TSV 序列化 |
| `slide-editor.tsx` | Slides 编辑与放映 |
| `file-preview-view.tsx` | PDF / 图片 / 文本只读预览与下载 |
| `error-i18n.ts` / `i18n.ts` / `web.tsx` | 错误码本地化、双语字典、剪贴板与 Blob 下载工具 |
| `settings-screen.tsx` | 设置页：语言、端口、认证、API 体检、Agent 开关 |

## 3. 关键流程

### 3.1 OAuth 2.0 回环登录
```mermaid
sequenceDiagram
    participant U as 用户
    participant C as Paseo 客户端
    participant S as 插件服务端
    participant B as 系统浏览器
    participant G as Google
    U->>C: 点击「登录」
    C->>S: 请求授权 URL
    S->>S: 生成 PKCE verifier/challenge 与 state，监听 127.0.0.1
    S-->>C: 授权 URL
    C->>B: 打开授权页
    B->>G: 用户同意
    G-->>B: 重定向 127.0.0.1?code&state
    B->>S: 回调请求
    S->>S: 校验 state，释放端口
    S->>G: code + code_verifier 换取 Token
    G-->>S: access / refresh token
    S->>S: 0600 落盘，清除 .signed-out
    S-->>C: 登录成功
```
远程服务端：用户将浏览器地址栏回调 URL 粘贴回客户端，由服务端以同样的 `state` 校验解析；或配置固定端口配合 `ssh -L`。

### 3.2 文档保存（乐观锁 + 富文本保护）
1. 打开文档时记录 `revisionId` 与富元素检测结果（`inspectDocRichContent`）。
2. 保存前校验云端 `revisionId`；不一致抛出 `ERR_DOC_REVISION_CONFLICT`，客户端弹窗选择「重新加载」或「强制覆盖」。
3. 含图片 / 表格 / 公式时，全量保存抛出 `ERR_DOC_RICH_CONTENT_GUARD`，客户端二次确认；推荐使用「安全追加」仅在文末插入。
4. 保存成功后清除本地草稿；Markdown 文件改名后刷新 `revisionId`。

### 3.3 认证优先级与自愈
`OAuth Token > Service Account`；存在 `.signed-out` 时视为退出态；刷新 Token 返回 `invalid_grant` 时自动删除失效 Token 并回到登录页。

## 4. 数据与存储

| 位置 | 内容 | 权限 |
| :--- | :--- | :--- |
| `~/.config/google-docs-mcp/oauth-client.json` | OAuth 客户端 JSON | `0600` |
| `~/.config/google-docs-mcp/oauth-token.json` | Refresh / Access Token | `0600` |
| `~/.config/google-docs-mcp/service-account.json` | Service Account 密钥 | `0600` |
| `~/.config/google-docs-mcp/.signed-out` | 退出态标记 | `0600` |
| 客户端 `localStorage`（可用时） | 编辑草稿（7 天）、Drive 视图与排序偏好 | 无 `localStorage` 时安全降级 |

OAuth 范围：`drive`、`documents`、`spreadsheets`、`presentations`、`userinfo.email`。

## 5. 限制与阈值

| 项目 | 值 | 来源 |
| :--- | :--- | :--- |
| 上传 / 导出 | 10 MB | `shared/rpc.ts` |
| 图片 / PDF 预览 | 10 MB | `server/api-common.ts` |
| 文本预览 | 512 KB | `server/api-common.ts` |
| Drive 分页 | 默认 80，最大 100 | `server/drive-utils.ts` |
| 版本 / 评论分页 | 最大 100 | `api-drive.ts` / `api-comments.ts` |
| OAuth 回环超时 | 5 分钟 | `server/oauth-loopback.ts` |
| 草稿 TTL / 防抖 | 7 天 / 800 ms | `draft-storage.ts` / `google-doc-editor-view.tsx` |

体积校验为双阶段：先依据元信息 `size` 拦截，缺失时下载后按 `Buffer.length` 再次拦截。

## 6. 错误处理与国际化
- 服务端仅抛出 `[GDOCS_ERR:<CODE>|<JSON>]`，不含自然语言文案。
- 客户端 `error-i18n.ts` 按 `zh-CN` / `en` 模板与参数渲染；未知错误码降级为通用提示。
- 测试保证：全错误码双语覆盖、服务端零硬编码中文。

## 7. 安全边界与合规设计
1. **OAuth 回调隔离**：回环服务仅监听 `127.0.0.1`，严格校验 `state` 与 PKCE；完成 / 超时 / 卸载立即释放端口。
2. **XSS / 链接 / SVG 防护**：回调 HTML 全量转义；Markdown 链接仅放行 `http/https/mailto`（拦截 `javascript:`、`data:`）；图片仅用 `<img>`。
3. **体积与内存守卫**：见 §5；multipart 采用 `Buffer.concat` 零损拼接。
4. **最小权限落盘**：凭据与标记 `0600` 原子写入，严禁入库（`.gitignore` 已覆盖）。
5. **Agent 约束**：设置页可整体关闭 Agent 工具；写入类工具复用乐观锁与富文本保护。
6. **已知取舍**：使用 `drive` 全量范围以支持浏览任意文件；后续可评估 `drive.file` 模式。

## 8. 质量保障
- 命令：`npm run typecheck && npm test`。
- 14 个测试集 / 132 条用例，覆盖认证、Drive、Docs、Sheets、Slides、评论、版本、偏好、i18n、设置（详见 [TEST_PLAN.md](./TEST_PLAN.md)）。
- 发布前真机 E2E（TC-01 ~ TC-06）。

## 9. 扩展与演进建议
- 版本还原 RPC 与 UI。
- Sheets 单元格格式与公式增强；Slides 版式编辑。
- 写操作离线队列与重试。
- Token 存储可选系统钥匙串。
