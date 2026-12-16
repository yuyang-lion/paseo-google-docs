**Google 文档（Google Docs）** 插件将你的 Google Drive 文档直接接入 Paseo 工作台，让你和所有 AI Agent 无需切换窗口即可统一浏览、阅读、编辑和新建 Google 文档。

## 核心功能

- **多入口直达**：支持从 Paseo 左侧边栏、工作区 **Google Docs** 面板、命令面板或 `/gdocs` 快捷命令一键打开。
- **文件夹筛选与全文搜索**：按已共享的 Google Drive 文件夹快速过滤，并支持按标题与正文关键字实时搜索。
- **阅读预览 + 在线编辑保存**：支持格式化 Markdown 排版阅读与全屏在线编辑切换，支持直接修改标题并写回云端 Google Docs、查看文档评论与回复、复制链接及一键跳转原网页。
- **在共享文件夹中直接新建文档**：新建文档时可直接指定目标共享文件夹，创建后立即出现在你的 Google Drive 中。
- **自动赋能所有 Agent**：默认向 Paseo 交互式 Agent 挂载 `google_docs_list`、`google_docs_read`、`google_docs_save`、`google_docs_create`、`google_docs_comments` 五个原生工具（可在设置中随时开关）。

## 鉴权方式（一次配置，永久免重登）

直接在 **设置 → 插件 → Google 文档** 中完成可视化配置，无需手动改文件：

1. **Service Account 服务账号 JSON（推荐，永不过期）**：在设置页粘贴 Google Cloud 下载的 Service Account JSON，然后把需要协作的 Google Drive 文件夹共享给服务账号邮箱即可，跨 macOS / Windows / Linux 永久有效。
2. **OAuth 2.0 个人账号授权（可选）**：粘贴 OAuth 客户端 JSON，生成授权链接完成一次浏览器授权后自动保存 Refresh Token 静默续期。

## 安全与跨平台设计

- 纯 Node.js 原生实现，零外部运行时依赖（使用 `node:crypto` 完成 RS256 签名，原生兼容 `HTTP_PROXY` / `HTTPS_PROXY` 鉴权代理）。
- 私钥与令牌仅以 `0600` 权限保存在宿主机本地，不进入明文配置同步。
