# Paseo Google Docs & Drive 产品需求文档（PRD）

| 字段 | 内容 |
| :--- | :--- |
| **产品名称** | `paseo-google-docs`（Google Docs & Drive for Paseo） |
| **当前版本** | `v0.0.2`（全量架构梳理 + Material 3 编辑器三件套升级版） |
| **发布目标** | `https://github.com/yuyang-lion/paseo-google-docs` & 上架 `plugins.paseo.sh` |
| **软件架构师** | Neon（架构设计、PRD/SPEC/原型/手册与代码审核） |
| **研发工程师** | DeepSeek 4.1（编码实现与单元测试） |
| **交互原型** | [docs/prototype.html](./prototype.html) |

---

## 1. 产品定位与核心价值

为 Paseo 用户在工作区右侧面板提供一套 **安全合规、原生 Google Workspace Material 3 质感、全端兼容** 的 Google Drive 与文档协作工作台，同时通过内置 6 个 Agent 工具让左侧 AI Agent 与右侧人工编辑共享同一份云端文档。

### 核心设计原则
1. **Google 官方安全合规（RFC 8252）**：不绕过 Google 内嵌 WebView 登录限制，采用系统浏览器 OAuth 2.0 + `127.0.0.1` 回环 + PKCE `S256` + `state` CSRF 校验；同时支持 Service Account JSON（团队共享/无头服务器）。
2. **三步自然闭环**：`点击 Google Docs → Google 身份认证页 → Material 3 Google Drive → 面板内打开 Word / Excel / PPT / Markdown`。
3. **四大文档专业体验**：严格遵循 Google 官方色彩体系（Docs 蓝 `#2684FC`、Sheets 绿 `#0F9D58`、Slides 琥珀黄 `#F4B400`、Markdown 紫 `#7B1FA2`），均提供可编辑工作台 + 一键跳转 Chrome 原版 Google。
4. **全球市场就绪**：全量中英双语（`zh-CN` / `en`，自动跟随系统或手动切换），零原生编译依赖，跨 macOS / Windows / Linux / Web / Mobile。

---

## 2. 核心用户旅程

```mermaid
flowchart LR
    A["点击右侧 + -> Google Docs<br/>或 /gdocs"] --> B{"检查本地认证态<br/>(含 .signed-out 持久化)"}
    B -- "未登录 / 已退出" --> C["页面 1：Google 身份认证页<br/>OAuth 2.0 一键回环 / 远程粘贴兜底<br/>+ Service Account 快捷入口"]
    C -- "认证通过" --> D["页面 2：Material 3 Google Drive<br/>搜索 / 5大视图 / 面包屑 / +新建 / 配额"]
    B -- "已登录（永久免重登）" --> D
    D -- "打开 Docs / .md" --> E1["A4 白纸画布 + #EDF2FA 排版栏<br/>白纸/双纸分屏/预览/Google嵌入"]
    D -- "打开 Sheets" --> E2["绿色电子表格网格 + fx 公式栏<br/>多 Sheet 标签 + 原地写回"]
    D -- "打开 Slides" --> E3["琥珀黄 16:9 缩略图胶片栏<br/>16:9 主舞台 + 演讲备注 + 放映模式"]
    E1 & E2 & E3 -- "← 返回 Drive（保留原目录）" --> D
```

---

## 3. 功能需求清单（v0.0.2 全量实现）

| 编号 | 模块 | 功能说明 | 状态 |
| :--- | :--- | :--- | :--- |
| **FR-01** | 登录认证 | RFC 8252 系统浏览器 OAuth 2.0 一键回环（PKCE `S256` + `state`），双语「✓ 登录成功」回调页，首次无配置提供 3 步极简引导与 GCP 直达链接；支持远程服务端手动粘贴回调 URL 与可选固定端口 SSH 转发。 | ✅ 已完成 |
| **FR-02** | 会话与自愈 | Refresh Token 加密落盘（`0600`），OAuth 优先级高于 Service Account；退出态 `.signed-out` 持久化防重启复登；遇到 `invalid_grant` 自动清理失效 Token 并引导一键重登。 | ✅ 已完成 |
| **FR-03** | Google Drive | Material 3 浅灰蓝壳层 `#F8FAFD` + 纯白圆角画布 `#FFFFFF` + 官方矢量 SVG 图标；支持 5 大视图（我的云端硬盘/与我共享/最近使用/已加星标/回收站）、面包屑钻取、全文搜索、类型筛选、列表/网格切换、真实存储配额、新建文档/表格/幻灯片/Markdown/文件夹、重命名/星标/移至回收站/还原。 | ✅ 已完成 |
| **FR-04** | Word & MD 编辑器 | `#F9FBFD` 画布 + 居中 A4 白纸阴影卡片 + `#EDF2FA` 圆角排版工具栏（H1–H3/粗体/斜体/列表/待办/引用/代码/表格/分割线）+ `Cmd/Ctrl+S` 保存 + 实时字数/行数统计 + 评论抽屉 + 4 种视图模式（白纸/双纸分屏/阅读预览/Google 原页嵌入）；Markdown 独立紫色 `#7B1FA2` 主题。 | ✅ 已完成 |
| **FR-05** | Excel 编辑器 | Google Sheets 绿色 `#0F9D58` 电子表格网格编辑器（`A/B/C` 列头、行号、`fx` 公式栏、行列增删、多 Sheet 标签切换、Sheets API v4 原地写回，未启用 API 时自动降级 CSV 预览并附一键启用链接）。 | ✅ 已完成 |
| **FR-06** | PPT 编辑器 | Google Slides 琥珀黄 `#F4B400` 幻灯片工作台：左侧 16:9 缩略图胶片栏 + 中央 16:9 演示舞台 + 底部演讲者备注 + 放映预览模式 + Slides API v1 新建幻灯片与逐页保存写回（未启用 API 时自动降级只读预览并附一键启用链接）。 | ✅ 已完成 |
| **FR-07** | AI Agent 工具 | 交互式 Paseo Agent 自动挂载 `google_docs_list`、`google_docs_read`、`google_docs_save`、`google_sheets_save`、`google_docs_create`、`google_docs_comments`（可在设置页开关）。 | ✅ 已完成 |
| **FR-08** | 双语与设置 | 全量中英双语（`auto` / `zh-CN` / `en`），设置页与登录页共享同一 OAuth 认证状态机。 | ✅ 已完成 |

---

## 4. 非功能与安全要求
- **零外部运行时依赖**：纯 Node.js（`node:http` / `node:https` / `node:crypto`），原生兼容 `HTTP_PROXY` / `HTTPS_PROXY` 鉴权代理。
- **凭据安全**：所有密钥与 Token 仅以 `0600` 权限落盘于宿主机 `~/.config/google-docs-mcp/`，严禁进入 Git 仓库或同步明文。
- **质量门禁**：`npm run typecheck` 0 报错，Vitest 单元测试 100% 通过。
