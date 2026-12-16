# Paseo Google Docs & Drive 技术架构规格书（Technical SPEC v0.0.6）

| 字段 | 内容 |
| :--- | :--- |
| **架构版本** | `v0.0.6`（领域分层服务端 + 模块化编辑器套件 + 全链路双语错误码 + 12 个 Agent 工具） |
| **软件架构师** | Neon |
| **研发实现** | DeepSeek 4.1 |
| **运行时要求** | Paseo `>=0.21.3` · 纯 Node.js（零第三方运行时 npm 依赖） |

---

## 1. 系统总体架构

```mermaid
flowchart TB
    subgraph Client["Paseo Client Layer (React Native / Web)"]
        Entry["index.client.tsx<br/>Panel / Screen / Sidebar / Command / /gdocs"]
        Panel["GoogleDrivePanel<br/>路由容器 + tab.setTitle / tab.setModified"]
        AuthHook["useGoogleAuthFlow<br/>统一登录状态机 Hook"]
        AuthGate["GoogleAuthGate<br/>极简认证页 + 3步引导 + 远程兜底"]
        Settings["GoogleDocsSettingsScreen<br/>语言 / 端口 / 认证 / API 体检 / Agent 开关"]

        subgraph DriveUI["Material 3 Google Drive (Modular)"]
            Browser["GoogleDriveBrowser<br/>分页 / 排序偏好 / 批量多选 / 拖拽上传"]
            Header["drive-header.tsx"]
            Sidebar["drive-sidebar.tsx"]
            FileViews["drive-file-views.tsx"]
            Modals["drive-modals.tsx + share-modal.tsx + drive-prefs.ts"]
        end

        subgraph Editors["Workspace Editors & Preview Suite"]
            DocEditor["GoogleDocEditorView<br/>A4白纸 + MarkdownPreview + 草稿恢复"]
            DocParts["doc-comments-drawer / doc-editor-modals<br/>doc-find-bar / doc-outline / doc-revisions-modal"]
            SheetEditor["GoogleSheetEditor + sheet-csv.ts<br/>绿色网格 + Tab CRUD + CSV + 键盘导航"]
            SlideEditor["SlideEditor<br/>琥珀黄 16:9 胶片栏 + 备注 + 删页/排序"]
            FilePreview["FilePreviewView<br/>PDF / 图片缩放 / 文本预览 / 版本历史 / 下载"]
        end
    end

    subgraph Server["Paseo Plugin Daemon (Pure Node.js)"]
        ServerEntry["index.server.ts (RPC + agent.open.before)"]
        AuthMgr["GoogleAuthManager<br/>OAuth优先 -> SA其次 + .signed-out + invalid_grant自愈"]
        Loopback["OAuthLoopbackController<br/>127.0.0.1 + PKCE S256 + state + 双语回调页"]
        Health["health-check.ts (Drive/Docs/Sheets/Slides 体检)"]
        ApiFacade["GoogleDocsApi (google-api.ts 门面)"]
        ApiDomains["api-common / api-drive / api-docs<br/>api-sheets-slides / api-comments"]
        Parsers["drive-utils / docs-parser / docs-markdown / slides-parser"]
        Http["http-client.ts (CONNECT 代理)"]
        AgentTools["agent-tools.ts (12 Tools)"]
    end

    Entry --> Panel & Settings
    Panel --> AuthGate & Browser & DocEditor & FilePreview
    AuthGate & Settings --> AuthHook
    Browser --> Header & Sidebar & FileViews & Modals
    DocEditor --> DocParts & SheetEditor & SlideEditor
    Client <--> ServerEntry
    ServerEntry --> AuthMgr & ApiFacade & Health & AgentTools
    AuthMgr --> Loopback & Http
    ApiFacade --> ApiDomains --> Parsers & Http
```

---

## 2. 模块清单与职责边界

### 2.1 共享层（`shared/`）
| 模块 | 职责 |
| :--- | :--- |
| `shared/settings.ts` | Host Settings Schema (`version: 6`)：路径配置、默认文件夹、`enableAgentTools`、`defaultViewMode`、`uiLanguage`、`oauthLoopbackPort` |
| `shared/rpc.ts` | 全部 Zod 强类型 RPC 合约（认证、Drive CRUD/上传/移动/导出/权限、Docs 读写/追加、Sheets 读写/Tab 管理、Slides 读写/增删/排序、评论 CRUD、API 体检） |
| `shared/errors.ts` | 统一跨 RPC 编码错误协议 `[GDOCS_ERR:<CODE>|<JSON>]`，`createCodedError` / `parseCodedError` / `hasErrorCode` |

### 2.2 服务端（`server/`）
| 模块 | 职责 |
| :--- | :--- |
| `server/http-client.ts` | 纯 Node.js HTTPS 客户端，支持 `HTTP_PROXY`/`HTTPS_PROXY` 鉴权 CONNECT 隧道与 `throwOnHttpError` |
| `server/oauth-loopback.ts` | RFC 8252 本地回环控制器：`127.0.0.1` 随机/固定端口、PKCE `S256`、`state` CSRF 校验、远程手动粘贴解析、中英双语回调页 |
| `server/google-auth.ts` | `GoogleAuthManager`：`OAuth 2.0 > Service Account` 优先级、`.signed-out` 持久化、`invalid_grant` 自动自愈 |
| `server/health-check.ts` | 并行探测 Drive / Docs / Sheets / Slides 四大 API 连通性、延迟与未启用服务 GCP 启用链接提取 |
| `server/drive-utils.ts` | 全类型 MIME 分类（含 `pdf`/`image`/`office`/`other`）、ID 提取、分页与 `quotaBytesUsed` 排序查询构建、Service Account 0 GB 配额错误映射 |
| `server/docs-parser.ts` | Google Docs JSON → 纯文本/Markdown 转换与 `inspectDocRichContent` 富元素检测 |
| `server/docs-markdown.ts` | Markdown → Google Docs `batchUpdate` AST 转换（全量样式写回与无损 `buildMarkdownToDocsAppendRequests` 追加，UTF-16 索引与安全链接过滤） |
| `server/slides-parser.ts` | Google Slides API v1 解析（标题/正文/演讲者备注 `notesObjectId`）与 `computeSlideInsertionIndex` 排序索引计算 |
| `server/api-*.ts` + `server/google-api.ts` | 领域拆分（`api-common`、`api-drive`、`api-docs`、`api-sheets-slides`、`api-comments`），由 `GoogleDocsApi` 统一门面暴露 |
| `server/agent-tools.ts` | 12 个交互式 Agent 工具：`google_docs_list`、`google_docs_read`、`google_docs_save`、`google_docs_append`、`google_docs_create`、`google_docs_comments`、`google_docs_comment_add`、`google_docs_revisions`、`google_sheets_save`、`google_slides_save`、`google_slides_add`、`google_drive_share` |

### 2.3 客户端（`client/`）
| 模块 | 职责 |
| :--- | :--- |
| `client/google-drive-panel.tsx` | 状态路由容器（AuthGate / DriveBrowser / DocEditorView / FilePreviewView），同步 `tab.setTitle` 与 `tab.setModified` |
| `client/use-google-auth-flow.ts` & `client/google-auth-gate.tsx` | 共享认证 Hook 与极简 OAuth 2.0 / Service Account 登录页 |
| `client/google-drive-browser.tsx` + `drive-*.tsx` + `share-modal.tsx` + `drive-prefs.ts` | Material 3 Drive 浏览器（`useInfiniteQuery` 分页、持久化视图/排序偏好、多选批量操作、Web 拖拽与文件选择上传、移动、副本、共享权限弹窗、永久删除二次确认） |
| `client/google-doc-editor-view.tsx` + `doc-*.tsx` + `draft-storage.ts` | 统一文档编辑容器（A4 白纸、Markdown 预览、7 天本地草稿恢复、查找替换条 `doc-find-bar.tsx` + 大纲浮层 `doc-outline-popover.tsx` + 版本历史 `doc-revisions-modal.tsx`、乐观锁冲突/富文本保护/安全追加/离开确认、互动评论抽屉、多格式导出、一键复制给 Agent） |
| `client/sheet-editor.tsx` + `client/sheet-csv.ts` | Google Sheets 绿色网格编辑器（Tab 增删改、CSV/TSV 导入导出、`Tab`/`Enter` 键盘导航、统一保存句柄） |
| `client/slide-editor.tsx` | Google Slides 16:9 编辑器（可编辑演讲者备注、增删页、上下移页、放映模式、统一保存句柄） |
| `client/file-preview-view.tsx` | PDF（Blob URL iframe）、图片（`<img>` 适应/缩放）与文本文件只读安全预览 + 原文件下载 |
| `client/error-i18n.ts` & `client/i18n.ts` & `client/web.tsx` | 前后端错误码双语渲染层、100% 对齐 `zh-CN`/`en` 字典、安全剪贴板与延迟回收 Blob 下载工具 |

---

## 3. 安全边界与合规设计
1. **OAuth 回调隔离**：回环 HTTP Server 仅监听 `127.0.0.1`，严格校验 `state` 与 PKCE `code_verifier`，完成/超时/卸载立即释放端口。
2. **XSS / 链接 / SVG 防护**：回调 HTML 全量转义；Docs Markdown 链接仅放行 `http/https/mailto`；图片预览仅用 `<img>` 隔离 SVG 脚本执行。
3. **体积与内存守卫**：文件预览、上传、导出均在前后双阶段校验 10 MB / 512 KB 上限，二进制 multipart 采用 `Buffer.concat` 零损拼接。
4. **最小权限落盘**：所有凭据与 `.signed-out` 标记以 `0600` 原子写入 `~/.config/google-docs-mcp/`，严禁进入仓库。
