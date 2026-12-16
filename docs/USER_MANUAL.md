# Paseo Google Docs & Drive 用户使用手册（v0.0.6）

欢迎使用 **Google Docs & Drive for Paseo**！本插件将 Material 3 风格的 **Google Drive**、**Google Docs / Sheets / Slides / Markdown** 编辑器以及 **PDF / 图片 / 文本安全预览** 完整集成到 Paseo 右侧面板中，并同步赋能左侧 AI Agent 通过 **12 个内置工具** 深度协同云端文档。

---

## 一、安装与打开

1. 从 `plugins.paseo.sh` 搜索 **`Google Docs & Drive`** 安装，或命令行安装：
   ```bash
   paseo plugin install git:yuyang-lion/paseo-google-docs
   ```
2. 任意工作区中通过以下任一方式打开：
   - 点击右侧面板 **`+`** 菜单 → **`Google Docs`**
   - 对话框输入 **`/gdocs`**
   - 命令面板搜索 **`Open Google Docs`**
   - 点击左侧边栏文档图标

---

## 二、首次登录与 API 体检

### 方式 A：个人 Google 账号一键登录（推荐，支持完整新建与个人存储配额）
1. 打开插件进入 **Google 认证页**，点击蓝色 **「登录」** 按钮；
2. 如为首次使用，按页面展开的 **3 步指引** 获取 Google Cloud 桌面应用 OAuth JSON：
   - 打开 [Google Cloud 凭据页](https://console.cloud.google.com/apis/credentials)，启用 **Google Drive API / Docs API / Sheets API / Slides API**；
   - 在 **OAuth 同意屏幕 → 测试用户** 添加 Gmail 邮箱；
   - 创建 **OAuth 客户端 ID（桌面应用）** 并粘贴 JSON，点 **「保存并继续登录」**；
3. 系统浏览器完成授权后自动回到 Paseo；远程服务器用户可直接粘贴浏览器地址栏回调 URL 兜底，或在设置页配置固定「OAuth 回调端口」配合 `ssh -L` 自动回跳。

### 方式 B：Service Account 服务账号登录（团队共享文件夹 / 无头服务器）
- 展开登录页底部的 Service Account 入口粘贴 JSON，并将目标共享文件夹共享给服务账号邮箱。

### 一键 Google API 体检
- 在 **设置 → Google Docs** 或 Drive 右上角头像菜单点击 **「API 状态体检」**，可并行检测 Drive / Docs / Sheets / Slides 四大 API 状态与延迟；若某项未启用，点击附带链接直达 GCP 控制台一键开启。

---

## 三、Google Drive 与全套工作台使用指南

### 1. Material 3 Google Drive 文件管理
- **搜索、筛选与排序**：实时标题/全文搜索，支持 5 大视图、面包屑钻取、全类型筛选（Docs/Sheets/Slides/Markdown/PDF/图片/Office/其他）、按修改时间/名称/大小升降序（视图与排序偏好自动持久化）以及大目录「加载更多」分页。
- **上传与整理**：Web 端支持直接**拖拽文件**到列表区或点「上传文件」（最高 10 MB）；单文件 `⋮` 菜单支持打开、Chrome 打开原版、共享权限、移动到目录、创建副本、复制链接、重命名、星标、移至回收站/还原与回收站二次确认「永久删除」。
- **多选批量操作**：点击工具栏 **「多选」** 即可勾选多项，一键执行批量移动、批量加星、批量移入回收站、批量还原或批量永久删除。

### 2. Google Docs（Word）与 Markdown（`.md`）纸张编辑器
- **A4 白纸画布 & 样式写回**：支持白纸编辑 / 双纸分屏 / 阅读预览 / Google 原页嵌入；保存时将 Markdown 标题、粗体/斜体/删除线、列表/待办、引用、代码块与安全链接无损转换为原生 Google Docs 样式。
- **数据安全三保险**：
  - **富文本保护 + 安全追加**：含图片/表格/公式的文档顶部会显示琥珀色提醒，保存前二次确认，也可点 **「安全追加」** 在文末无损追加 Markdown 章节；
  - **乐观锁冲突解决**：云端版本变更时弹窗选择重新加载最新云端或强制覆盖；
  - **防丢字与草稿恢复**：实时同步 Paseo Tab 修改标记、离开二次确认（支持「保存并离开」）、每 800ms 自动本地草稿备份（保留 7 天）。
- **效率工具**：`Cmd/Ctrl+F` 查找与替换（支持区分大小写、逐项/全部替换）、**文档大纲（TOC）** 一键跳转标题、**版本历史**弹窗、**互动评论抽屉**（新建/回复/标记解决/重开）、多格式导出（PDF/DOCX/MD）、共享弹窗及一键 **「复制给 Agent」**。

### 3. Google Sheets（Excel）电子表格编辑器
- 绿色主题网格、`A/B/C` 列头、`fx` 公式栏、行列增删、工作表 Tab 新建/重命名/删除（末页保护）；
- 支持 **CSV/TSV 粘贴导入** 与 **CSV 导出**、Web 端 `Tab`/`Shift+Tab`/`Enter`/`Shift+Enter` 键盘网格导航、多格式导出（XLSX/CSV/PDF）以及统一 `Cmd/Ctrl+S` 与「保存并离开」。

### 4. Google Slides（PPT）演示文稿工作台
- 琥珀黄 16:9 缩略图胶片栏 + 16:9 演示舞台 + **可编辑演讲者备注写回** + 放映预览模式；
- 支持新建页面、保存写回、上移/下移页序、删除当前页（末页保护）、导出 PDF/PPTX 以及统一 `Cmd/Ctrl+S` 与「保存并离开」。

### 5. 全类型文件安全预览
- 在 Drive 点击 PDF、图片或纯文本/代码文件自动进入面板内只读预览（PDF Blob iframe、图片适应窗口/自由缩放且隔离 SVG 脚本、文本代码纸张），并支持查看版本历史与一键下载原文件。

---

## 四、设置与 12 个 AI Agent 工具
在 **Paseo 设置 → Plugins → Google Docs** 可配置界面语言（自动/简体中文/English）、默认文件夹、OAuth 固定端口、API 一键体检与 Agent 工具开关。开启后左侧交互式 Agent 自动获得 **12 个工具**：
`google_docs_list`、`google_docs_read`、`google_docs_save`、`google_docs_append`、`google_docs_create`、`google_docs_comments`、`google_docs_comment_add`、`google_docs_revisions`、`google_sheets_save`、`google_slides_save`、`google_slides_add`、`google_drive_share`。
