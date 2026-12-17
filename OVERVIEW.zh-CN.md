# Paseo Google 文档与云端硬盘

在 Paseo 右侧面板内原生集成 **Material 3 Google Drive** 工作台：一次登录个人 Google 账号，即可浏览与管理云端硬盘文件夹、管理共享权限与多格式导出下载、编辑 Google Docs / Sheets / Slides / Markdown 文件、面板内预览 PDF/图片，并让左侧 AI Agent 通过 12 个内置工具深度协同处理同一份 Drive 内容。

## 核心亮点

- **产品级三轨多账号 Google OAuth 2.0**：支持无状态 HTTPS OAuth Broker 自动登录（出站 PKCE + `ticketSecret` 轮询 Claim，远程 Linux / NAT / 防火墙零 `127.0.0.1` 报错、零 Token 落盘，仓库内置 Cloudflare Workers 与 Node.js 参考 `broker/`）、自定义公网 HTTPS 回调 URL（适配反代 / Tunnel / `web` 客户端）以及 RFC 8252 本地回环（远程场景支持切回 Paseo 窗口回焦自动识别剪贴板 `state+code` 秒登、粘贴即自动提交与一键读取剪贴板）。支持多账号（`oauth-accounts.json`）、自定义标签、秒切账号与完整 / 最小（`drive.file`）双权限模式。
- **5 标签页配置中心、Agent 写权限守卫与 `@drive` 上下文源**：内置 `概览`、`账号`、`工具 (12)`、`权限`（只读默认内置，写操作分 `创建` / `编辑与追加` / `评论` / `共享` 四组独立授权，`共享` 默认关闭并由服务端实时拦截）与 `上下文提供器 (1)`（在 Paseo 聊天输入框直接输入 `@drive` 挂载云端文档）。
- **Material 3 Google Drive 原生界面**：搜索、我的云端硬盘 / 与我共享 / 最近使用 / 已加星标 / 回收站、面包屑目录钻取、全类型文件可见与筛选、视图/排序偏好持久化与分页加载更多、多选批量操作（批量移动/加星/删除/还原/永久删除）、Web 拖拽与文件选择上传（最高 10 MB）、移动到文件夹、创建副本、共享权限管理、一键复制链接与真实存储配额。
- **面板内文档工作台、历史、导出与预览**：编辑 Google Docs（Markdown 样式写回、富文档无损安全追加、富文本防误覆盖与乐观锁冲突解决、`Cmd/Ctrl+F` 查找替换与文档大纲跳转）、Sheets（工作表 Tab 增删改、CSV/TSV 导入导出、Tab/Enter 键盘网格导航）、Slides（演讲者备注可编辑写回、删页与页序调整）和 Markdown，全编辑器统一 `Cmd/Ctrl+S` 与「保存并离开」、本地草稿自动恢复、版本历史弹窗、评论抽屉完整读写、多格式导出下载、一键「复制给 Agent」；同时支持 PDF、图片（适应/缩放）与文本文件面板内安全预览。
- **一键 Google API 体检**：并行检测 Drive / Docs / Sheets / Slides 四大 API 连通性与延迟，API 未启用时直达 GCP 控制台开启页面。
- **Service Account 团队共享**：粘贴 Service Account JSON 即可永久访问共享文件夹与文档，适合团队共享云端硬盘与无界面服务器。
- **12 个内置 Agent 工具**：`google_docs_list`、`google_docs_read`、`google_docs_save`、`google_docs_append`、`google_docs_create`、`google_docs_comments`、`google_docs_comment_add`、`google_docs_revisions`、`google_sheets_save`、`google_slides_save`、`google_slides_add`、`google_drive_share`。
- **全链路中英双语**：界面与前后端错误提示 100% 双语本地化，自动跟随系统语言或手动切换。
- **跨平台与代理支持**：纯 Node.js 运行时，零原生编译依赖，原生支持 `HTTP_PROXY` / `HTTPS_PROXY`。

## 快速开始

1. 从 `plugins.paseo.sh` 安装本插件。
2. 在 Paseo 左侧边栏、工作区面板、命令中心或 `/gdocs` 命令打开 **Google Docs**。
3. 点击「登录」，在系统浏览器完成 Google 授权后返回 Paseo，即可自动进入 Google Drive。

## 隐私与安全

- OAuth 凭证仅以 `0600` 权限保存在本机 Paseo 服务端，插件不会上传任何凭证。
- 插件不会读取或记录你的 Google 密码；OAuth 回环服务仅绑定 `127.0.0.1`，并通过 PKCE 与 `state` 严格校验。
- 无第三方运行时 npm 依赖，所有 Google API 请求均由你自己的 Paseo 服务端发起。
