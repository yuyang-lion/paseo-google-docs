# Paseo Google Docs & Drive 产品需求文档（PRD）

| 字段 | 内容 |
| :--- | :--- |
| **产品名称** | `paseo-google-docs`（Google Docs & Drive for Paseo，插件 ID：`google-docs`） |
| **文档版本** | v0.2.0（产品级无感跨端 OAuth 架构：无状态 HTTPS OAuth Broker 三轨登录引擎 × 自定义公网 HTTPS 回调 × 远程回焦自动捕获剪贴板与粘贴自动提交 × 自托管参考 Broker） |
| **运行要求** | Paseo `>=0.21.3`；纯 Node.js，零第三方运行时依赖 |
| **代码仓库** | https://github.com/yuyang-lion/paseo-google-docs（计划上架 `plugins.paseo.sh`） |
| **软件架构师** | Neon（架构设计、PRD/SPEC/原型/手册与代码审核） |
| **研发工程师** | 高级研发工程师（编码实现与单元测试） |
| **交互原型** | [docs/prototype-v0.1.0.html](./prototype-v0.1.0.html)（v0.1.0 认证与插件中心） · [docs/prototype.html](./prototype.html)（Drive 与编辑器） |
| **配套文档** | [TECH_SPEC.md](./TECH_SPEC.md) · [USER_MANUAL.md](./USER_MANUAL.md) · [TEST_PLAN.md](./TEST_PLAN.md) |

---

## 1. 背景与问题陈述

Paseo 用户在 AI 辅助的工作流中，经常需要查阅、编辑 Google Drive 上的文档、表格与演示文稿。现状痛点：

1. **上下文割裂**：需在 Paseo 与浏览器之间反复切换，AI Agent 无法直接读写云端文档。
2. **登录受限**：Google 禁止在内嵌 WebView 中完成 OAuth 登录，常规嵌入方案不可行。
3. **人机协作缺位**：Agent 修改文档后，用户缺少就地审阅、评论、版本回溯的手段。

## 2. 产品定位与目标

为 Paseo 用户在工作区右侧面板提供一套 **安全合规、Google Workspace Material 3 质感、全端兼容** 的 Google Drive 与文档协作工作台；同时通过 12 个内置 Agent 工具，让左侧 AI Agent 与右侧人工编辑共享同一份云端文档。

### 2.1 产品目标
| 编号 | 目标 | 衡量方式 |
| :--- | :--- | :--- |
| G1 | 不离开 Paseo 完成 Drive 浏览与 Docs / Sheets / Slides / Markdown 编辑 | 核心路径无需跳转浏览器（仅登录授权除外） |
| G2 | 登录合规且一次授权长期有效 | 重启后免重登；`invalid_grant` 自动自愈 |
| G3 | Agent 与人工对同一文档协作且数据不丢失 | 乐观锁、富文本保护、安全追加、本地草稿 |
| G4 | 中英双语、零原生依赖、全平台可用 | `zh-CN` / `en` 字典 100% 对齐；无原生编译 |

### 2.2 非目标（当前版本明确不做）
- 不提供多人实时协同光标（以乐观锁 + 评论替代）。
- 不在面板内编辑 PDF、图片、Office 二进制文件（仅只读预览与下载）。
- 不支持超过 10 MB 的上传、导出与图片/PDF 预览（文本预览上限 512 KB）。
- 不接入 Google 之外的云盘服务。
- 不在设备外存储任何用户凭据或文档内容。

## 3. 目标用户与场景

| 用户画像 | 典型场景 |
| :--- | :--- |
| 个人开发者 / 知识工作者 | 用个人 Google 账号登录，让 Agent 起草 PRD、整理会议纪要并写入 Docs |
| 团队成员 | 通过 Service Account 访问共享文件夹，Agent 批量更新周报 Sheets / Slides 备注 |
| 远程 / 无头服务器用户 | 在远程服务端用粘贴回调 URL 或 SSH 端口转发完成 OAuth |

## 4. 设计原则
1. **Google 官方安全合规（RFC 8252）**：系统浏览器 OAuth 2.0 + `127.0.0.1` 回环 + PKCE `S256` + `state` CSRF 校验；同时支持 Service Account JSON。
2. **三步自然闭环**：`点击 Google Docs → Google 身份认证页 → Material 3 Google Drive → 面板内打开 Docs / Sheets / Slides / Markdown`。
3. **专业配色体系**：Docs 蓝 `#2684FC`、Sheets 绿 `#0F9D58`、Slides 琥珀黄 `#F4B400`、Markdown 紫 `#7B1FA2`；均提供可编辑工作台与「在 Chrome 打开原版」。
4. **数据安全优先**：任何可能覆盖云端内容的操作都有保护（确认、冲突弹窗、安全追加、草稿）。
5. **全球市场就绪**：`auto` / `zh-CN` / `en`，跨 macOS / Windows / Linux / Web / Mobile。

## 5. 核心用户旅程

```mermaid
flowchart LR
    A["点击右侧 + → Google Docs 或 /gdocs"] --> B{"检查本地认证态"}
    B -- "未登录 / 已退出" --> C["Google 身份认证页"]
    C -- "认证通过" --> D["Material 3 Google Drive"]
    B -- "已登录" --> D
    D -- "打开 Docs / .md" --> E1["A4 画布编辑器"]
    D -- "打开 Sheets" --> E2["绿色网格编辑器"]
    D -- "打开 Slides" --> E3["16:9 幻灯片工作台"]
    D -- "打开 PDF / 图片 / 文本" --> E4["只读安全预览"]
    E1 & E2 & E3 & E4 -- "返回 Drive（未保存保护）" --> D
```

| 步骤 | 用户动作 | 系统行为 |
| :--- | :--- | :--- |
| 1 | 点击右侧 `+` → Google Docs，或输入 `/gdocs` | 检查本地凭据与 `.signed-out` 标记 |
| 2 | 未登录则点击「登录」 | 启动回环服务，打开系统浏览器授权，5 分钟超时自动释放端口 |
| 3 | 在 Drive 中搜索、筛选、多选、拖拽上传 | 分页加载、偏好持久化 |
| 4 | 打开文件 | 按 MIME 路由到对应编辑器或预览 |
| 5 | 编辑并 `Cmd/Ctrl+S` 保存 | 写回云端；冲突 / 富文本则弹窗保护 |
| 6 | 返回 Drive | 有未保存修改则二次确认（可「保存并离开」） |

## 6. 功能需求清单（v0.2.0）

| 编号 | 模块 | 功能说明 | 状态 |
| :--- | :--- | :--- | :--- |
| **FR-01** | 产品级三轨登录与多账号认证 | 统一三轨登录优先级：**① 无状态 HTTPS OAuth Broker 自动登录**（支持 `oauthBrokerUrl` / `PASEO_GDOCS_OAUTH_BROKER_URL`，出站轮询 Claim，远程 Linux / NAT / 防火墙零端口暴露、零 `127.0.0.1` 报错、零 `client_secret` 下发、零 Token 服务端落盘）**② 自定义公网 HTTPS 回调 URL**（支持 `oauthCallbackUrl` / `PASEO_GDOCS_OAUTH_CALLBACK_URL` 或自动识别 `web` OAuth Client 的 `https://` 回调，适配反代 / Tailscale Funnel / Cloudflare Tunnel）**③ 本地 RFC 8252 Loopback + 远程零点击增强**（浏览器切回 Paseo 窗口回焦自动识别剪贴板匹配 `state+code` 秒登、输入框粘贴自动提交、一键「从剪贴板读取并完成登录」按钮）。同时保留多账号存储（`oauth-accounts.json`，`0600`）、标签、秒切、双 Scope 模式与 Service Account。 | ✅ |
| **FR-02** | 会话、自愈与体检 | 多账号 Refresh Token 以 `0600` 落盘并自动平滑迁移旧版 `oauth-token.json`；OAuth 优先于 Service Account；退出态 `.signed-out` 持久化防重启复登；`invalid_grant` 自动清理失效账号并优先回落至健康账号；Drive / Docs / Sheets / Slides 四大 API 并行体检并给出 GCP 开启链接。 | ✅ |
| **FR-03** | Google Drive | 5 大视图、面包屑、全文搜索（`fullText` 自动省略 `orderBy`）、全类型筛选、排序与视图偏好持久化、分页「加载更多」；多选批量（移动 / 加星 / 回收站 / 还原 / 永久删除）；Web 拖拽与选择上传（≤10 MB）；右上角头像菜单支持多账号一键秒切（切号自动复位目录与多选态）；移动、创建副本、共享权限、复制链接、新建、重命名、星标、永久删除二次确认。 | ✅ |
| **FR-04** | Word & MD 编辑器 | A4 白纸画布；Markdown 样式写回；富文本防误覆盖与「安全追加」；乐观锁冲突解决；`Cmd/Ctrl+F` 查找替换；标题大纲跳转；版本历史；Tab 脏状态与 7 天本地草稿恢复；评论抽屉读写；PDF / DOCX / MD 导出；共享弹窗；4 种视图模式；「复制给 Agent」。 | ✅ |
| **FR-05** | Excel 编辑器 | 绿色网格、`fx` 公式栏、行列增删、工作表 Tab 新建 / 重命名 / 删除（末页保护）、CSV/TSV 粘贴导入与 CSV 导出、键盘导航、Sheets API v4 原地写回、XLSX/CSV/PDF 导出、版本历史、`Cmd/Ctrl+S` 与「保存并离开」。 | ✅ |
| **FR-06** | PPT 编辑器 | 16:9 缩略图胶片栏与演示舞台；演讲者备注编辑写回；放映预览；新建 / 保存 / 删除（末页保护）/ 上下调序；PDF/PPTX 导出；版本历史；`Cmd/Ctrl+S` 与「保存并离开」。 | ✅ |
| **FR-07** | 安全预览与下载 | 只读预览 PDF（Blob URL iframe）、图片（仅 `<img>`，防 SVG 脚本，适应/缩放）、文本/代码；版本历史；原文件下载；超限元信息保护。 | ✅ |
| **FR-08** | 读写分级权限与 AI Agent 工具 | 12 个工具默认自带只读权限（`Included with plugin`：Read 不可撤销）；写操作按 4 项粒度（`Create` / `Edit & Append` / `Comments` / `Share`）在 `Permissions` Tab 独立开关、支持一键撤销，工具层强校验拦截未授权写入并输出编码双语提示。 | ✅ |
| **FR-09** | 原生 `@drive` 上下文源 | 基于 `@getpaseo/plugin` 的 `defineAttachmentSource` 注册 `@drive` Context Provider，支持在聊天输入框直接 `@drive` 搜索并挂载云端文档作为上下文（未登录时安全返回空列表）。 | ✅ |
| **FR-10** | 5-Tab 插件管理中心 & 全链路双语 | 设置页升级为 Antigravity 风格 5-Tab 布局（`Overview` / `Accounts` / `Tools (12)` / `Permissions` / `Context Providers (1)`），透明展示 `Domains`、`Scopes`、登录模式徽章与快捷示例；`auto` / `zh-CN` / `en` 全链路双语错误码协议，服务端与 `broker/` 零硬编码中文报错。 | ✅ |
| **FR-11** | 参考级 OAuth Broker 服务（`broker/`） | 仓库内置零运行时依赖、平台无关的参考级 OAuth Broker（`broker/core.ts`、`broker/worker.ts` 适配 Cloudflare Workers、`broker/node-server.ts` 适配独立 Node.js + Nginx/Caddy），支持 `POST /v1/google/ticket`（Scope 白名单校验）、`GET /v1/google/callback`（Material 3 双语 `✓ 登录成功` 页）、`POST /v1/google/claim`（`ticketSecret` + PKCE 单次消费即毁）与 `POST /v1/google/refresh`（无状态刷新），Node 入口内置 `64 KB` 请求体体积上限防护。 | ✅ |

## 7. Agent 工具清单

| 工具 | 用途 |
| :--- | :--- |
| `google_docs_list` | 列出 / 搜索 Drive 文件 |
| `google_docs_read` | 读取文档为文本 / Markdown |
| `google_docs_save` | 全量保存（含样式写回，受乐观锁与富文本保护约束） |
| `google_docs_append` | 在文末无损追加 Markdown |
| `google_docs_create` | 新建文档 |
| `google_docs_comments` | 读取评论 |
| `google_docs_comment_add` | 新建评论 / 回复 / 解决 / 重开 |
| `google_docs_revisions` | 查看版本历史（最新在前，单页最多 100 条） |
| `google_sheets_save` | 写回表格 |
| `google_slides_save` | 写回幻灯片文字与备注 |
| `google_slides_add` | 新增幻灯片 |
| `google_drive_share` | 管理共享权限 |

## 8. 关键限制与约束

| 项目 | 限制 |
| :--- | :--- |
| 上传 / 导出 / 图片与 PDF 预览 | ≤ 10 MB |
| 文本 / 代码预览 | ≤ 512 KB |
| Drive 列表分页 | 默认 80 条 / 页，最大 100 |
| 本地草稿 | 每 800 ms 自动备份，保留 7 天 |
| OAuth 回环授权 | 5 分钟超时，超时或完成即释放端口 |
| 配额 | Service Account 默认无个人存储配额，新建文件需写入共享文件夹 |
| OAuth 范围 | `drive`、`documents`、`spreadsheets`、`presentations`、`userinfo.email` |

## 9. 非功能与安全要求
- **零外部运行时依赖**：纯 Node.js（`node:http` / `node:https` / `node:crypto`），兼容 `HTTP_PROXY` / `HTTPS_PROXY` 鉴权代理。
- **凭据安全**：密钥与 Token 仅以 `0600` 权限落盘于 `~/.config/google-docs-mcp/`，严禁进入 Git 仓库。
- **XSS 与链接安全**：回调页全量转义；Markdown 链接仅放行 `http/https/mailto`；图片预览隔离 SVG 脚本。
- **性能**：Drive 分页加载；大文件前后端双阶段体积校验。
- **可靠性**：`invalid_grant` 自愈；保存失败保留本地草稿。
- **质量门禁**：`npm run typecheck` 0 报错；Vitest 16 个测试集 / 185 条用例全部通过。

## 10. 风险与应对

| 风险 | 影响 | 应对 |
| :--- | :--- | :--- |
| `drive` 为全量范围，权限较大 | 用户顾虑、Google 应用审核 | 个人 OAuth 客户端使用「测试」状态；说明仅访问用户授权账号 |
| 首次需自建 GCP OAuth 客户端 | 上手门槛 | 3 步引导 + 直达链接 + API 体检 |
| 并发修改冲突 | 数据覆盖 | 乐观锁 + 冲突弹窗 + 安全追加 |
| Agent 误改文档 | 数据损坏 | 富文本保护、版本历史回溯、设置页可关闭 Agent 工具 |
| Google API 配额 / 网络 | 操作失败 | 错误码本地化提示、代理支持 |

## 11. 验收标准
1. 全新环境下，按引导可在 5 分钟内完成登录并看到 Drive 列表。
2. 重启 Paseo 后无需重新登录；退出后重启仍为退出态。
3. 四类编辑器均可保存写回；冲突与富文本场景有保护弹窗。
4. 12 个 Agent 工具均可被交互式 Agent 调用；关闭开关后不再挂载。
5. 中英文切换后无缺失文案或硬编码中文报错。
6. 发布门禁见 [TEST_PLAN.md](./TEST_PLAN.md) 第三节。

## 12. 版本规划
| 版本 | 方向 |
| :--- | :--- |
| v0.0.6 | 版本历史、查找替换与大纲、批量与拖拽上传、12 个 Agent 工具（已发布） |
| v0.1.0 | Antigravity 风格 5-Tab 插件管理中心、多账号 OAuth 与标签切换、读写分级权限守卫、原生 `@drive` Context Provider、`drive.file` 最小权限模式（已发布） |
| v0.2.0（当前发布） | 产品级跨端无感 OAuth 架构：无状态 HTTPS OAuth Broker 三轨引擎 + 参考级 Worker/Node Broker + 自定义公网 HTTPS 回调 + 远程回焦自动捕获剪贴板与粘贴自动提交（已发布） |
| 后续候选 | 版本还原、Sheets 公式与格式编辑、Slides 版式编辑、离线队列 |
