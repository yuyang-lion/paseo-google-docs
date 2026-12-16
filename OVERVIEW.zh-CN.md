# Paseo Google 文档与云端硬盘

在 Paseo 右侧面板内原生集成 **Material 3 Google Drive** 工作台：一次登录个人 Google 账号，即可浏览与管理云端硬盘文件夹、管理共享权限与多格式导出下载、编辑 Google Docs / Sheets / Slides / Markdown 文件、面板内预览 PDF/图片，并让左侧 AI Agent 通过 11 个内置工具深度协同处理同一份 Drive 内容。

## 核心亮点

- **个人 Google 账号一键登录（RFC 8252 OAuth 2.0）**：通过系统浏览器完成 Google 官方授权，本地 `127.0.0.1` 回环回调 + PKCE `S256` + `state` CSRF 校验并持久化 Refresh Token。远程服务器用户可粘贴回调 URL 兜底，或设置固定回环端口配合 SSH 转发。
- **Material 3 Google Drive 原生界面**：搜索、我的云端硬盘 / 与我共享 / 最近使用 / 已加星标 / 回收站、面包屑目录钻取、全类型文件可见与筛选、按修改时间/名称/大小排序与分页加载更多、本地上传（最高 10 MB）、移动到文件夹、创建副本、共享权限管理（邀请邮箱 / 开关链接公开权限 / 移除权限）、一键复制链接、列表与网格视图、真实存储配额，以及新建/重命名/星标/回收站/还原/永久删除。
- **面板内文档工作台、导出与文件预览**：编辑 Google Docs（Markdown 样式写回、富文档无损安全追加、富文本防误覆盖与乐观锁冲突解决）、Sheets（工作表 Tab 增删改、CSV/TSV 粘贴导入与导出、Tab/Enter 键盘网格导航）、Slides（演讲者备注可编辑写回、删页与页序调整）和 Markdown，全编辑器统一 `Cmd/Ctrl+S` 与「保存并离开」、本地草稿自动恢复、评论抽屉完整读写（新建/回复/标记解决/重开）、多格式导出下载（PDF/DOCX/MD/XLSX/CSV/PPTX/原文件）、一键「复制给 Agent」；同时支持 PDF、图片（适应/缩放）与文本文件面板内安全预览。
- **一键 Google API 体检**：并行检测 Drive / Docs / Sheets / Slides 四大 API 连通性与延迟，API 未启用时直达 GCP 控制台开启页面。
- **Service Account 团队共享**：粘贴 Service Account JSON 即可永久访问共享文件夹与文档，适合团队共享云端硬盘与无界面服务器。
- **11 个内置 Agent 工具**：`google_docs_list`、`google_docs_read`、`google_docs_save`、`google_docs_append`、`google_docs_create`、`google_docs_comments`、`google_docs_comment_add`、`google_sheets_save`、`google_slides_save`、`google_slides_add`、`google_drive_share`。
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
