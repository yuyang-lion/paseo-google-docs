# Paseo Google Docs & Drive 测试与验收计划（v0.2.0）

| 字段 | 内容 |
| :--- | :--- |
| **软件架构师（审核）** | Neon |
| **研发工程师（实现）** | 高级研发工程师 |
| **自动化命令** | `npm run typecheck && npm test` |

---

## 一、自动化单元测试矩阵（Vitest — 16 个测试集 / 185 条用例）

| 测试文件 | 覆盖模块 | 核心测试点 | 用例数 |
| :--- | :--- | :--- | :---: |
| `tests/google-auth-loopback.test.ts` | `server/oauth-loopback.ts` + `server/google-auth.ts` | PKCE `S256`、OAuth URL 与 scope、伪造 `state` 拒绝、超时释放端口、手动回调解析与防 CSRF、固定端口、双语回调页、OAuth > SA 优先级、`.signed-out` 持久化、`invalid_grant` 自愈 | 14 |
| `tests/google-api-query.test.ts` | `server/drive-utils.ts` + `server/slides-parser.ts` | 全类型文件分类（含 `pdf`/`image`/`office`/`other`）、Drive v3 查询转义、`fullText` 搜索自动省略 `orderBy`、排序映射（`size -> quotaBytesUsed`）、`nextPageToken` 字段、Slides 解析与备注 | 17 |
| `tests/docs-markdown.test.ts` | `server/docs-markdown.ts` + `server/docs-parser.ts` | H1–H6 / 粗体 / 斜体 / 删除线 / 代码块 / 列表 / 待办 / 引用、安全链接过滤（拦截 `javascript:`/`data:`）、UTF-16 emoji/中文索引、无尾随多余空行、`buildMarkdownToDocsAppendRequests` 无损追加、`inspectDocRichContent` 富元素检测 | 11 |
| `tests/google-api-save.test.ts` | `server/api-docs.ts` + `server/api-drive.ts` | 富文本保护 `ERR_DOC_RICH_CONTENT_GUARD`、乐观锁 `ERR_DOC_REVISION_CONFLICT`、Markdown 改名刷新 `revisionId`、缺失 `size` 下载后体积拦截 | 6 |
| `tests/health-check.test.ts` | `server/health-check.ts` | `classifyApiProbeResult` 覆盖 200/404/403 `SERVICE_DISABLED` + GCP `enableUrl` 提取 / 401 / 网络异常 | 7 |
| `tests/errors-i18n.test.ts` | `shared/errors.ts` + `client/error-i18n.ts` | `[GDOCS_ERR:...]` 往返解析、全错误码 `zh-CN` / `en` 双语模板覆盖与参数插值、服务端与 `broker/` 零硬编码中文报错审计 | 10 |
| `tests/draft-storage.test.ts` | `client/draft-storage.ts` | 草稿写入/读取/清除、7 天过期清理、无 `localStorage` 或异常安全降级 | 5 |
| `tests/v004-collab-slides.test.ts` | `server/api-docs.ts` + `api-comments.ts` + `api-sheets-slides.ts` + `agent-tools.ts` | Docs/MD 无损追加、评论新建/回复/resolve/reopen、Slides 备注写回 / 删页保护 / `slideObjectIds` 排序、12 个 Agent 工具集成验证 | 13 |
| `tests/v004-drive-ops.test.ts` | `server/api-drive.ts` | 分页 `nextPageToken`、翻页去重文件夹、二进制 `Buffer.concat` 上传与 10 MB 拦截、目录移动防自嵌套与空 `parents` 兼容 | 9 |
| `tests/v005-share-export-sheets.test.ts` | `server/api-drive.ts` + `api-sheets-slides.ts` + `client/sheet-csv.ts` | Permissions CRUD（`anyone` 不传 `sendNotificationEmail`、DELETE 204）、多格式导出与 10 MB 拦截、`copy` / `delete_forever`、Sheets Tab 增删改与末页保护、CSV/TSV 序列化解析往返、`google_drive_share` | 18 |
| `tests/v006-revisions-outline-prefs.test.ts` | `server/api-drive.ts` + `client/doc-outline.ts` + `client/drive-prefs.ts` + `agent-tools.ts` | `listRevisions` 最新在前排序与 URL ID 提取、`google_docs_revisions`、Markdown 大纲跳过代码块与 UTF-16 偏移、字面量查找替换（含 `$1`/`.*`）、Drive 偏好持久化与白名单降级 | 13 |
| `tests/v010-accounts-perms-context.test.ts` | `server/google-auth.ts` + `server/oauth-loopback.ts` + `server/agent-tools.ts` + `server/api-drive.ts` | 多账号 `oauth-accounts.json` 读写与旧 `oauth-token.json` 自动迁移、添加/标签/切换/单账号退出/最后账号退出写 `.signed-out`、`full` vs `minimal`（`drive.file`）Scope 构造、环境变量默认 OAuth Client 回退、Agent 4 项写权限守卫拦截（`ERR_AGENT_PERMISSION_DENIED`）与只读工具始终放行、`searchDriveAttachments`（含未登录返回空数组与 Schema 合法性） | 19 |
| `tests/v020-oauth-broker-remote.test.ts` | `broker/core.ts` + `server/oauth-broker.ts` + `server/oauth-loopback.ts` + `server/google-auth.ts` + `client/oauth-clipboard.ts` | Broker 核心端到端（ticket 签发 / Scope 白名单拦截 / 回调双语 HTML / 伪造 state 拦截 / 错误 ticketSecret 拒绝 / 单次消费防重放 / TTL 过期 / Token 交换与无状态刷新）；`GoogleAuthManager` Broker 轨道全链路（start → poll pending → claim completed → `authProvider: "broker"` 持久化与刷新 → `invalid_grant` 自愈）；自定义公网 `https://` `oauthCallbackUrl` 与 `web.redirect_uris` 自动识别；`extractMatchingOAuthCallback` 严格 state 校验与非 OAuth 剪贴板防误触 | 27 |
| `tests/i18n.test.ts` | `client/i18n.ts` | `resolveLocale` 自动与手动解析、`en` 与 `zh-CN` 字典 key 100% 对齐无空值 | 4 |
| `tests/settings.test.ts` | `shared/settings.ts` | v8 默认值（含 `oauthBrokerUrl`、`oauthCallbackUrl`、`oauthScopeMode` 与 4 项权限开关）及旧版 v3–v7 无缝兼容升级 | 8 |
| `tests/doc-format.test.ts` | `client/doc-format.ts` | 快捷排版纯函数与选区越界保护 | 4 |

---

## 二、Paseo Desktop 真机端到端验收清单（E2E）

| 编号 | 场景 | 核心预期 |
| :--- | :--- | :--- |
| **TC-01** | OAuth 2.0 & API 体检 | 一键回环 / 远程粘贴闭环、退出持久化、设置页 4 大 API 状态与延迟正常展示 |
| **TC-02** | Drive 浏览、批量与拖拽上传 | 分页加载更多、排序与视图偏好持久化、多选批量移动/加星/删除/还原/永久删除、Web 拖拽上传（10 MB 拦截） |
| **TC-03** | 共享与多格式导出 | 邀请协作者/开关链接公开/移除权限正常；Docs/Sheets/Slides 多格式与普通文件原样下载正常 |
| **TC-04** | Docs & Markdown 编辑器 | 样式写回、富文本保护与安全追加、乐观锁冲突弹窗、Tab 脏态与草稿恢复、`Cmd/Ctrl+F` 查找替换、大纲跳转、版本历史、互动评论 |
| **TC-05** | Sheets & Slides 编辑器 | Sheets Tab 增删改 / CSV 导入导出 / `Tab`/`Enter` 导航；Slides 备注写回 / 删页 / 上下移页；统一 `Cmd/Ctrl+S` 与「保存并离开」 |
| **TC-06** | 全类型预览与 12 个 Agent 工具 | PDF/图片（适应/缩放）/文本安全预览；「复制给 Agent」与左侧调用全部 12 个工具正常 |
| **TC-07** | v0.1.0 多账号 & 标签切换 | `Accounts` Tab 添加第 2 个 Google 账号、设置 `Personal`/`Work` 标签、在设置页与 Drive 头像菜单秒切账号、单账号退出不影响另一账号、旧版单账号无缝迁移 |
| **TC-08** | v0.1.0 读写分级权限守卫 | `Permissions` Tab 撤销 `Create` 或 `Share` 权限后，Agent 调用对应写工具返回 `ERR_AGENT_PERMISSION_DENIED` 双语提示，而只读工具（`list`/`read`/`comments`/`revisions`）仍正常放行；重新允许后立即恢复 |
| **TC-09** | v0.1.0 原生 `@drive` 上下文源 | 在 Paseo 聊天输入框输入 `@drive` 搜索并挂载云端文档，未登录状态下不报错且安全返回空列表 |
| **TC-10** | v0.2.0 远程回焦自动捕获与粘贴秒登 | 远程无域名场景：Chrome 跳 `127.0.0.1` 后复制地址栏切回 Paseo，窗口回焦自动识别匹配 `state+code` 完成登录；或点「从剪贴板完成登录」/ 粘贴输入框自动提交，无需再点提交按钮 |
| **TC-11** | v0.2.0 Broker / 自定义 HTTPS 回调 | 配置 `oauthBrokerUrl`（或本地启动 `broker/node-server.ts`）后点登录：浏览器直接显示 `✓ 登录成功`，插件出站 Claim 自动完成登录并支持 Broker 无状态刷新 Token；配置 `oauthCallbackUrl` 时授权 URL 正确使用公网 HTTPS 回调 |

---

## 三、发布门禁清单
- [x] `npm run typecheck` 0 报错
- [x] `npm test` 16 个文件 / 185 条用例全部通过
- [x] 服务端与 `broker/` 零硬编码中文报错、零新增运行时 npm 依赖、0 密钥文件进入 Git
- [x] `paseo plugin reload google-docs` 状态 `running` 无错误
- [x] GitHub Release Tag `v0.2.0` 同步发布
