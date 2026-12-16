# Paseo Google Docs & Drive 产品需求文档（PRD）

| 字段 | 内容 |
| :--- | :--- |
| **产品名称** | `paseo-google-docs`（Google Docs & Drive for Paseo） |
| **当前版本** | `v0.0.6`（版本历史 × 查找替换与大纲 × Drive 批量多选与拖拽上传 × 12 个 Agent 工具） |
| **发布目标** | `https://github.com/yuyang-lion/paseo-google-docs` & 上架 `plugins.paseo.sh` |
| **软件架构师** | Neon（架构设计、PRD/SPEC/原型/手册与代码审核） |
| **研发工程师** | DeepSeek 4.1（编码实现与单元测试） |
| **交互原型** | [docs/prototype.html](./prototype.html) |

---

## 1. 产品定位与核心价值

为 Paseo 用户在工作区右侧面板提供一套 **安全合规、原生 Google Workspace Material 3 质感、全端兼容** 的 Google Drive 与文档协作工作台，同时通过内置 12 个 Agent 工具让左侧 AI Agent 与右侧人工编辑共享同一份云端文档。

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
    C -- "认证通过" --> D["页面 2：Material 3 Google Drive<br/>搜索 / 5大视图 / 分页排序 / 批量多选<br/>拖拽上传 / 共享权限 / 移动与副本"]
    B -- "已登录（永久免重登）" --> D
    D -- "打开 Docs / .md" --> E1["A4 白纸画布 + 样式写回 / 安全追加<br/>查找替换 / 大纲 / 版本历史 / 互动评论"]
    D -- "打开 Sheets" --> E2["绿色电子表格网格 + fx 公式栏<br/>Tab CRUD / CSV导入导出 / 键盘导航"]
    D -- "打开 Slides" --> E3["琥珀黄 16:9 缩略图胶片栏<br/>16:9 主舞台 / 备注写回 / 删页排序"]
    D -- "打开 PDF / 图片 / 文本" --> E4["面板内只读安全预览<br/>PDF Blob / 图片缩放 / 版本历史 / 下载"]
    E1 & E2 & E3 & E4 -- "← 返回 Drive（未保存保护）" --> D
```

---

## 3. 功能需求清单（v0.0.6 全量实现）

| 编号 | 模块 | 功能说明 | 状态 |
| :--- | :--- | :--- | :--- |
| **FR-01** | 登录认证 | RFC 8252 系统浏览器 OAuth 2.0 一键回环（PKCE `S256` + `state`），双语「✓ 登录成功」与失败回调页，首次无配置提供 3 步极简引导与 GCP 直达链接；支持远程服务端手动粘贴回调 URL 与可选固定端口 SSH 转发。 | ✅ 已完成 |
| **FR-02** | 会话、自愈与体检 | Refresh Token 落盘（`0600`），OAuth 优先级高于 Service Account；退出态 `.signed-out` 持久化防重启复登；遇到 `invalid_grant` 自动清理失效 Token；内置 Drive/Docs/Sheets/Slides 四大 API 一键体检与 GCP 开启直达链接。 | ✅ 已完成 |
| **FR-03** | Google Drive | Material 3 浅灰蓝壳层 `#F8FAFD` + 纯白圆角画布 `#FFFFFF` + 官方矢量 SVG 图标；支持 5 大视图、面包屑钻取、全文搜索、全类型文件可见与筛选、视图/排序偏好持久化与分页加载更多、多选批量操作（移动/加星/移入回收站/还原/永久删除）、Web 拖拽与文件选择上传（10 MB）、移动到目录、创建副本、共享权限管理、复制链接、新建/重命名/星标/回收站/还原/永久删除（二次确认）。 | ✅ 已完成 |
| **FR-04** | Word & MD 编辑器 | `#F9FBFD` 画布 + 居中 A4 白纸阴影卡片 + `#EDF2FA` 圆角排版工具栏 + Markdown 样式写回 + 富文本防误覆盖保护与无损「安全追加」 + 乐观锁冲突解决 + `Cmd/Ctrl+F` 查找替换与标题大纲（TOC）跳转 + 版本历史弹窗 + Paseo Tab 脏状态 & 7 天本地草稿自动恢复 + 评论抽屉完整读写 + 多格式导出（PDF/DOCX/MD）+ 共享弹窗 + 4 种视图模式 + 一键「复制给 Agent」。 | ✅ 已完成 |
| **FR-05** | Excel 编辑器 | Google Sheets 绿色 `#0F9D58` 电子表格网格编辑器（`A/B/C` 列头、行号、`fx` 公式栏、行列增删、工作表 Tab 新建/重命名/删除末页保护、CSV/TSV 粘贴导入与 CSV 导出、Web 端 `Tab`/`Enter` 键盘网格导航、Sheets API v4 原地写回、多格式导出 XLSX/CSV/PDF、版本历史、统一 `Cmd/Ctrl+S` 与「保存并离开」）。 | ✅ 已完成 |
| **FR-06** | PPT 编辑器 | Google Slides 琥珀黄 `#F4B400` 幻灯片工作台：左侧 16:9 缩略图胶片栏 + 中央 16:9 演示舞台 + 可编辑演讲者备注写回 + 放映预览模式 + 新建/保存/删除（末页保护）/上下调整页序 + 导出 PDF/PPTX + 版本历史 + 统一 `Cmd/Ctrl+S` 与「保存并离开」。 | ✅ 已完成 |
| **FR-07** | 文件安全预览与下载 | 面板内只读预览 PDF（Web Blob URL iframe）、图片（仅 `<img>` 防 SVG 脚本，支持适应窗口与缩放）及纯文本/代码文件，支持版本历史查看、原文件一键下载与超限（10 MB）元信息保护。 | ✅ 已完成 |
| **FR-08** | AI Agent 工具 | 交互式 Paseo Agent 自动挂载 12 个工具：`google_docs_list`、`google_docs_read`、`google_docs_save`、`google_docs_append`、`google_docs_create`、`google_docs_comments`、`google_docs_comment_add`、`google_docs_revisions`、`google_sheets_save`、`google_slides_save`、`google_slides_add`、`google_drive_share`（可在设置页开关）。 | ✅ 已完成 |
| **FR-09** | 全链路双语 | 全量中英双语（`auto` / `zh-CN` / `en`），前后端统一 `[GDOCS_ERR:<CODE>|<JSON>]` 错误码协议本地化渲染，服务端零硬编码中文报错。 | ✅ 已完成 |

---

## 4. 非功能与安全要求
- **零外部运行时依赖**：纯 Node.js（`node:http` / `node:https` / `node:crypto`），原生兼容 `HTTP_PROXY` / `HTTPS_PROXY` 鉴权代理。
- **凭据安全**：所有密钥与 Token 仅以 `0600` 权限落盘于宿主机 `~/.config/google-docs-mcp/`，严禁进入 Git 仓库或同步明文。
- **质量门禁**：`npm run typecheck` 0 报错，Vitest 单元测试 100% 通过。
