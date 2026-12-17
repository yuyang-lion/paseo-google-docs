# Paseo Google Docs & Drive 用户使用手册（v0.2.0）

欢迎使用 **Google Docs & Drive for Paseo**！本插件把 Material 3 风格的 **Google Drive**、**Google Docs / Sheets / Slides / Markdown** 编辑器、**PDF / 图片 / 文本安全预览**、**多账号 OAuth 授权与 5 标签页配置中心**，以及原生 **`@drive` 上下文提供器** 集成到 Paseo 工作台中，并通过 **12 个内置工具（含读写分级权限守卫）** 让左侧 AI Agent 与你共同处理云端文档。

---

## 一、快速开始（5 分钟）

1. 安装插件（`Paseo >= 0.21.3`）。
2. 打开插件并点击 **「登录」**。
3. 首次使用按 3 步指引创建 Google OAuth 客户端并粘贴 JSON。
4. 浏览器授权后自动回到 Paseo，进入 Drive。
5. 双击文件开始编辑，`Cmd/Ctrl+S` 保存。

## 二、安装与打开

1. 从 `plugins.paseo.sh` 搜索 **`Google Docs & Drive`** 安装，或命令行安装：
   ```bash
   paseo plugin install git:yuyang-lion/paseo-google-docs
   ```
2. 任意工作区中可通过以下方式打开：
   - 右侧面板 **`+`** 菜单 → **`Google Docs`**
   - 对话框输入 **`/gdocs`**
   - 命令面板搜索 **`Open Google Docs`**
   - 左侧边栏文档图标

## 三、登录与 API 体检

### 方式 A：个人 Google 账号（推荐）
1. 在认证页点击蓝色 **「登录」**。
2. 首次使用，按展开的 **3 步指引** 操作：
   1. 打开 [Google Cloud 凭据页](https://console.cloud.google.com/apis/credentials)，启用 **Google Drive API / Docs API / Sheets API / Slides API**；
   2. 在 **OAuth 同意屏幕 → 测试用户** 中添加你的 Gmail 邮箱；
   3. 创建 **OAuth 客户端 ID（桌面应用）**，粘贴 JSON，点击 **「保存并继续登录」**。
3. 在系统浏览器中同意授权（需授权 Drive、Docs、Sheets、Slides 与邮箱），页面显示「✓ 登录成功」后返回 Paseo。授权需在 **5 分钟** 内完成。

> **远程服务器用户（3 种自动登录方式）**：
> 1. **零配置秒登**：Chrome 跳到 `127.0.0.1` 后，在浏览器地址栏按 `Cmd+L, Cmd+C` 切回 Paseo——窗口回焦自动识别匹配当前 `state` 与 `code` 的链接并**自动完成登录**（也可点击 **「从剪贴板读取并完成登录」** 或直接粘贴到输入框自动提交）。
> 2. **零报错全自动（OAuth Broker）**：部署仓库内置的 [`broker/`](../broker/README.md)（支持 Cloudflare Workers 或独立 Node.js）并在 **设置 → 账号 → 高级** 填入 **OAuth Broker URL**，浏览器直接显示 `✓ 登录成功`，远程服务端 1 秒出站取回 Token。
> 3. **反代 / Tunnel / SSH 转发**：在高级设置填入 **自定义公网 HTTPS 回调 URL**（或上传 Google Web 应用 OAuth JSON），或固定「OAuth 回调端口」配合 `ssh -L <端口>:127.0.0.1:<端口> <服务器>`。

### 方式 B：Service Account（团队共享 / 无头服务器）
1. 展开登录页底部的 Service Account 入口，粘贴服务账号 JSON。
2. 将目标共享文件夹共享给该服务账号邮箱。
3. 注意：服务账号没有个人存储配额，新建文件需位于共享文件夹中。

### API 状态体检
在 **设置 → Google Docs** 或 Drive 右上角头像菜单点击 **「API 状态体检」**，并行检测 Drive / Docs / Sheets / Slides 状态与延迟；未启用的项目会附带 GCP 控制台链接，点击即可开启。

### 退出、多账号切换与重新登录
- **多账号管理**：在 **设置 → Google Docs → 账号（Accounts）** 标签页可点击 **「添加账号」** 连接多个 Google 账号，点击 **「添加标签」** 标注 `Personal` / `Work`，并可在设置页或 Drive 右上角头像下拉菜单一键秒切当前活跃账号。
- **双权限模式**：支持 **完整 Drive 访问**（默认，适合完整工作台浏览与管理）与 **最小权限模式（`drive.file`）**（仅限本插件创建或显式授权的文件）。
- **单账号退出**：移除某一账号时，若仍有其他已登录账号则自动保留/切换至健康账号；移除最后一个账号或执行退出后写入 `.signed-out` 标记，即使重启 Paseo 也保持退出态。
- 授权被撤销或过期（`invalid_grant`）时，插件仅移除失效账号并优先回落至其他健康账号；全部失效时才回到登录页。
- 优先级：个人 OAuth > Service Account。

## 四、Google Drive 文件管理

| 功能 | 操作说明 |
| :--- | :--- |
| 视图与导航 | 5 大视图（如我的云端硬盘、与我共享、已加星、最近、回收站），面包屑逐级进入 / 返回 |
| 搜索与筛选 | 实时搜索；按类型筛选：Docs / Sheets / Slides / Markdown / PDF / 图片 / Office / 其他 |
| 排序 | 按修改时间 / 名称 / 大小，升降序；视图与排序偏好自动记忆 |
| 大目录 | 每页默认加载 80 项，点击「加载更多」继续 |
| 上传 | Web 端拖拽文件到列表区，或点「上传文件」；单文件 ≤ **10 MB** |
| 单文件菜单 `⋮` | 打开、在 Chrome 打开原版、共享权限、移动到目录、创建副本、复制链接、重命名、星标、移至回收站 / 还原 |
| 永久删除 | 仅在回收站内，二次确认后不可恢复 |
| 多选批量 | 点工具栏 **「多选」** → 勾选 → 批量移动 / 加星 / 移入回收站 / 还原 / 永久删除 |
| 共享 | 邀请协作者（设置角色）、开关「知道链接的人可访问」、移除权限 |

## 五、编辑器使用指南

### 1. Google Docs 与 Markdown（`.md`）
- **视图模式**：白纸编辑 / 双纸分屏 / 阅读预览 / Google 原页嵌入。
- **样式写回**：保存时，Markdown 的标题、粗体 / 斜体 / 删除线、列表 / 待办、引用、代码块与链接会转换为 Google Docs 原生样式；仅 `http`、`https`、`mailto` 链接会保留。
- **数据安全三保险**：
  - **富文本保护 + 安全追加**：含图片 / 表格 / 公式的文档顶部显示琥珀色提醒，保存前需二次确认；建议改用 **「安全追加」** 仅在文末追加内容，不影响原有内容。
  - **乐观锁冲突解决**：云端在你编辑期间被他人（或 Agent）修改时，弹窗选择「重新加载最新云端」或「强制覆盖」。
  - **防丢字与草稿恢复**：未保存时 Paseo Tab 显示修改标记；离开时二次确认（可「保存并离开」）；每 800 ms 自动本地备份，保留 7 天，重新打开可恢复。
- **效率工具**：
  - `Cmd/Ctrl+F` 查找与替换（可区分大小写；逐项或全部替换；按字面量匹配，`.*`、`$1` 不会被当作正则）；
  - **大纲（TOC）**：点击标题一键跳转（代码块中的 `#` 不计入）；
  - **版本历史**：弹窗查看最近修订（最新在前）；
  - **评论抽屉**：新建、回复、标记解决、重新打开；
  - **导出**：PDF / DOCX / MD（≤ 10 MB）；
  - **共享**与 **「复制给 Agent」**。

### 2. Google Sheets
- 绿色网格，`A/B/C` 列头、行号、`fx` 公式栏；行列增删；工作表 Tab 新建 / 重命名 / 删除（至少保留一个）。
- **CSV/TSV 粘贴导入**、**CSV 导出**；多格式导出 XLSX / CSV / PDF。
- 键盘：`Tab` / `Shift+Tab` 横向移动，`Enter` / `Shift+Enter` 纵向移动（Web 端）。
- `Cmd/Ctrl+S` 保存，离开时可「保存并离开」。

### 3. Google Slides
- 左侧 16:9 缩略图胶片栏，中央演示舞台；
- 编辑 **演讲者备注** 并写回；
- 新建页面、上移 / 下移页序、删除当前页（至少保留一页）；
- **放映预览**；导出 PDF / PPTX；`Cmd/Ctrl+S` 保存。

### 4. 文件预览
点击 PDF、图片、文本 / 代码文件进入只读预览：图片可适应窗口或缩放（SVG 脚本被隔离）；可查看版本历史并下载原文件。图片 / PDF 上限 **10 MB**，文本 / 代码上限 **512 KB**，超限仅显示元信息，请下载后查看。

## 六、快捷键速查

| 快捷键 | 场景 | 作用 |
| :--- | :--- | :--- |
| `Cmd/Ctrl+S` | 所有编辑器 | 保存 |
| `Cmd/Ctrl+F` | Docs / Markdown | 查找与替换 |
| `Tab` / `Shift+Tab` | Sheets（Web） | 右 / 左移单元格 |
| `Enter` / `Shift+Enter` | Sheets（Web） | 下 / 上移单元格 |

## 七、5 标签页配置中心、`@drive` 上下文与 12 个 AI Agent 工具

在 **Paseo 设置 → Plugins → Google Docs** 中，配置页采用 5 标签页结构：
- **概览（Overview）**：插件简介、快捷指令、`/gdocs` 命令、4 大 Google API 体检、界面语言与默认目录。
- **账号（Accounts）**：透明展示授权域名（`www.googleapis.com`）、OAuth Scopes 与当前登录模式徽章（Broker 自动登录 / 自定义 HTTPS 回调 / 本地回环）、完整 / 最小权限模式切换、多账号列表（添加账号 / 添加标签 / 切换账号 / 单账号退出），以及高级折叠区（OAuth Broker URL、自定义公网 HTTPS 回调 URL、OAuth 客户端 JSON、Service Account JSON、固定回环端口）。
- **工具（Tools (12)）**：总开关、默认视图模式，以及全部 12 个内置 Agent 工具的实时状态徽章（只读内置 / 已允许 / 已阻止）。
- **权限（Permissions）**：
  - **已允许的写权限（可随时撤销）**：`新建文件`、`编辑与追加`、`评论批注`、`共享权限管理`（均支持独立开关，关闭任意分组后服务端立即拦截对应 Agent 写调用并返回 `ERR_AGENT_PERMISSION_DENIED` 双语提示）。
  - **插件内置（不可撤销）**：读取任意 Google Drive 文件、评论与版本历史。
- **上下文提供器（Context Providers (1)）**：原生注册 **`@drive`**，在 Paseo 聊天输入框直接输入 `@drive` 即可实时搜索并挂载云端 Docs / Sheets / Slides / Markdown / PDF 文件作为对话上下文。

开启后，交互式 Agent 自动获得以下工具：

| 工具 | 作用 |
| :--- | :--- |
| `google_docs_list` | 列出 / 搜索文件 |
| `google_docs_read` | 读取文档内容 |
| `google_docs_save` | 全量保存文档 |
| `google_docs_append` | 文末无损追加 |
| `google_docs_create` | 新建文档 |
| `google_docs_comments` | 读取评论 |
| `google_docs_comment_add` | 新建 / 回复 / 解决评论 |
| `google_docs_revisions` | 查看版本历史 |
| `google_sheets_save` | 写回表格 |
| `google_slides_save` | 写回幻灯片 |
| `google_slides_add` | 新增幻灯片 |
| `google_drive_share` | 管理共享权限 |

示例指令：「读取《周报》并在文末追加本周总结」「给这份 PPT 的第 3 页添加演讲备注」。建议让 Agent 优先使用追加类操作，重要文档修改后可在版本历史中核对。

## 八、常见问题（FAQ）与排障

| 现象 | 原因 / 解决 |
| :--- | :--- |
| 授权后浏览器提示 `127.0.0.1` 拒绝连接 | 远程 Linux 服务端 + 本地浏览器场景的正常现象（授权其实已完成）：① 复制地址栏切回 Paseo 自动捕获剪贴板秒登（或点「从剪贴板读取并完成登录」）；② 固定回环端口（如 `53682`）并配 `ssh -fN -L 53682:127.0.0.1:53682 <服务器>`；③ 部署内置 [`broker/`](../broker/README.md) 并在高级设置填入 OAuth Broker URL 实现全网零报错自动登录 |
| 提示「API 未启用」 | 运行 API 体检，点击链接在 GCP 控制台启用对应 API，等待数分钟后重试 |
| 授权页提示应用未验证 / 禁止访问 | 在 OAuth 同意屏幕的「测试用户」中添加你的邮箱 |
| 新建文件提示存储配额为 0 | Service Account 无个人配额，请在共享文件夹内新建，或改用个人账号登录 |
| 保存时提示版本冲突 | 云端已被修改：先重新加载，必要时用「复制」保留本地内容再合并 |
| 保存时提示富文本保护 | 文档含图片 / 表格 / 公式，请使用「安全追加」或确认覆盖 |
| 上传或导出被拒绝 | 超过 10 MB 限制，请压缩或拆分 |
| 突然回到登录页 | 授权已撤销或过期，重新登录即可 |
| 公司网络无法访问 Google | 设置 `HTTP_PROXY` / `HTTPS_PROXY` 环境变量（支持鉴权代理）后重启插件 |
| 没有看到 Agent 工具 | 检查设置页中 Agent 工具开关是否开启，并使用交互式 Agent |

## 九、隐私与安全说明
- Token 与密钥仅以仅本人可读（`0600`）权限保存在本机 `~/.config/google-docs-mcp/`，不会上传或进入 Git 仓库。
- 插件只与 Google 官方 API 通信，不经过第三方服务器。
- 请勿将 `oauth-client.json`、`oauth-accounts.json`、`oauth-token.json`、`service-account.json` 分享给他人或提交到代码库。
- 如需撤销授权：在 [Google 账号 → 安全 → 第三方应用访问](https://myaccount.google.com/permissions) 中移除；随后在插件内退出。
