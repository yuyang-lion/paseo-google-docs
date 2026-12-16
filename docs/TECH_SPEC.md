# Paseo Google Docs & Drive 技术架构规格书（Technical SPEC v0.0.2）

| 字段 | 内容 |
| :--- | :--- |
| **架构版本** | `v0.0.2`（模块化分层 + 统一认证体系 + 四大编辑器套件） |
| **软件架构师** | Neon |
| **研发实现** | DeepSeek 4.1 |
| **运行时要求** | Paseo `>=0.21.3` · 纯 Node.js（零第三方运行时 npm 依赖） |

---

## 1. 系统总体架构

```mermaid
flowchart TB
    subgraph Client["Paseo Client Layer (React Native / Web)"]
        Entry["index.client.tsx<br/>Panel / Screen / Sidebar / Command / /gdocs"]
        Panel["GoogleDrivePanel<br/>路由容器 + tab.setTitle 动态标题"]
        AuthHook["useGoogleAuthFlow<br/>统一登录状态机 Hook"]
        AuthGate["GoogleAuthGate<br/>极简认证页 + 3步引导 + 远程兜底"]
        Settings["GoogleDocsSettingsScreen<br/>语言 / 端口 / 认证 / Agent 开关"]

        subgraph DriveUI["Material 3 Google Drive (Modular)"]
            Browser["GoogleDriveBrowser (薄容器)"]
            Header["drive-header.tsx"]
            Sidebar["drive-sidebar.tsx"]
            FileViews["drive-file-views.tsx"]
            Modals["drive-modals.tsx"]
        end

        subgraph Editors["Workspace Editors Suite"]
            DocEditor["GoogleDocEditorView<br/>A4白纸 + #EDF2FA工具栏 + MarkdownPreview"]
            SheetEditor["GoogleSheetEditor<br/>绿色网格 + fx栏 + 多Sheet"]
            SlideEditor["SlideEditor<br/>琥珀黄 16:9 胶片栏 + 舞台 + 放映模式"]
        end
    end

    subgraph Server["Paseo Plugin Daemon (Pure Node.js)"]
        ServerEntry["index.server.ts (RPC + agent.open.before)"]
        AuthMgr["GoogleAuthManager<br/>OAuth优先 -> SA其次 + .signed-out + invalid_grant自愈"]
        Loopback["OAuthLoopbackController<br/>127.0.0.1 + PKCE S256 + state + 双语成功页"]
        Api["GoogleDocsApi (编排门面)"]
        DriveUtils["drive-utils.ts"]
        DocsParser["docs-parser.ts"]
        SlidesParser["slides-parser.ts"]
        Http["http-client.ts (CONNECT 代理)"]
        AgentTools["agent-tools.ts (6 Tools)"]
    end

    Entry --> Panel & Settings
    Panel --> AuthGate & Browser & DocEditor
    AuthGate & Settings --> AuthHook
    Browser --> Header & Sidebar & FileViews & Modals
    DocEditor --> SheetEditor & SlideEditor
    Client <--> ServerEntry
    ServerEntry --> AuthMgr & Api & AgentTools
    AuthMgr --> Loopback & Http
    Api --> DriveUtils & DocsParser & SlidesParser & Http
```

---

## 2. 模块清单与职责边界

### 2.1 服务端（`server/` + `shared/`）
| 模块 | 职责 |
| :--- | :--- |
| `shared/settings.ts` | Host Settings Schema (`version: 6`)：路径配置、默认文件夹、`enableAgentTools`、`defaultViewMode`、`uiLanguage`、`oauthLoopbackPort`（向后兼容 v3/v4/v5） |
| `shared/rpc.ts` | 全部 Zod 强类型 RPC 合约（认证、Drive CRUD、Docs/Sheets/Slides 读写与评论） |
| `server/http-client.ts` | 纯 Node.js HTTPS 客户端，原生支持 `HTTP_PROXY`/`HTTPS_PROXY` 鉴权 CONNECT 隧道与连接即时释放 |
| `server/oauth-loopback.ts` | 独立 RFC 8252 本地回环控制器：`127.0.0.1` 随机/固定端口绑定、PKCE `S256`、`state` CSRF 校验、`parseLoopbackManualInput`、5 分钟超时与 `EADDRINUSE` 处理、双语 `successHtml`/`failureHtml` |
| `server/google-auth.ts` | `GoogleAuthManager`：优先级 `OAuth 2.0 Refresh Token > Service Account RS256 JWT`；`.signed-out` 持久化退出态；`invalid_grant` 自动清理失效 Token 并提示重登 |
| `server/drive-utils.ts` | MIME 分类、文档 ID 提取、Drive v3 多视图查询构建与单引号/反斜杠转义、Service Account 0 GB 配额 403 友好中文错误转换 |
| `server/docs-parser.ts` | Google Docs JSON → 纯文本 / Markdown 转换 |
| `server/slides-parser.ts` | Google Slides API v1 解析（标题/正文占位符、多文本框、演讲者备注）与文本框创建请求构造 |
| `server/google-api.ts` | `GoogleDocsApi` 统一门面：Drive v3 / Docs v1 / Sheets v4 / Slides v1 读写、新建、重命名、星标、回收站、评论 |
| `server/agent-tools.ts` | 挂载至 Paseo 交互式 Agent 的 6 个工具：`google_docs_list`、`google_docs_read`、`google_docs_save`、`google_sheets_save`、`google_docs_create`、`google_docs_comments` |

### 2.2 客户端（`client/`）
| 模块 | 职责 |
| :--- | :--- |
| `client/google-drive-panel.tsx` | 状态路由容器（AuthGate / DriveBrowser / DocEditorView），管理 `tab?.setTitle` 动态标题与 Drive 保活挂载 |
| `client/use-google-auth-flow.ts` | 统一前端登录 Hook（被 `GoogleAuthGate` 与 `SettingsScreen` 共享），彻底消除认证逻辑漂移 |
| `client/google-auth-gate.tsx` | Google 认证页：Google 四色 G 标志、3 步 OAuth 引导、回环轮询、远程回调粘贴兜底、Service Account 折叠入口 |
| `client/google-drive-browser.tsx` | Drive 薄容器，组合 `drive-header.tsx`、`drive-sidebar.tsx`、`drive-file-views.tsx`、`drive-modals.tsx` |
| `client/google-doc-editor-view.tsx` | 统一文档编辑容器：Word/Markdown A4 纸张画布 + `#EDF2FA` 格式化工具栏 + `Cmd/Ctrl+S` + 评论抽屉 + 嵌入预览，并路由至 `GoogleSheetEditor` / `SlideEditor` |
| `client/doc-format.ts` | 文档快捷排版纯函数（标题/粗体/斜体/列表/待办/引用/代码块/表格/分割线） |
| `client/sheet-editor.tsx` | Google Sheets 绿色主题电子表格网格 + `fx` 公式栏 + 多 Sheet 标签编辑器 |
| `client/slide-editor.tsx` | Google Slides 琥珀黄 16:9 缩略图胶片栏 + 16:9 演示舞台 + 演讲者备注 + 放映模式 |
| `client/markdown-preview.tsx` | GFM Markdown 格式化渲染器 |
| `client/google-icons.tsx` & `google-theme.ts` | Google Material 3 官方矢量 SVG 图标库与自动明暗色板 |
| `client/i18n.ts` | 强类型中英双语字典（`zh-CN` / `en` 100% key 对齐） |

---

## 3. 安全边界与合规设计
1. **OAuth 回调隔离**：回环 HTTP Server 仅监听 `127.0.0.1`，严格校验 `state` 与 PKCE `code_verifier`，完成/超时/卸载立即关闭释放端口。
2. **HTML 转义防 XSS**：回调成功/失败页所有动态字段（邮箱、错误描述）均经过 `escapeHtml` 转义。
3. **查询防注入**：所有 Drive API `q` 查询的 `query` 和 `folderId` 参数均对 `\` 和 `'` 进行转义。
4. **最小权限落盘**：`oauth-client.json`、`oauth-token.json`、`service-account.json`、`.signed-out` 全部以 `0600` 原子写入宿主机 `~/.config/google-docs-mcp/`，`.gitignore` 严格屏蔽。
