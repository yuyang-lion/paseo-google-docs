# Paseo Google Docs & Drive 用户使用手册（v0.0.2）

欢迎使用 **Google Docs & Drive for Paseo**！本插件将 Material 3 风格的 **Google Drive** 及 **Google Docs（Word）、Google Sheets（Excel）、Google Slides（PPT）、Markdown（`.md`）** 编辑器直接集成到 Paseo 右侧面板中，并同步赋能左侧 AI Agent 读写云端文档。

---

## 一、安装与打开

1. 从 `plugins.paseo.sh` 搜索 **`Google Docs & Drive`** 安装，或命令行安装：
   ```bash
   paseo plugin install https://github.com/yuyang-lion/paseo-google-docs
   ```
2. 任意工作区中通过以下任一方式打开：
   - 点击右侧面板 **`+`** 菜单 → **`Google Docs`**
   - 对话框输入 **`/gdocs`**
   - 命令面板搜索 **`Open Google Docs`**
   - 点击左侧边栏文档图标

---

## 二、首次登录（一次授权，永久免重登）

### 方式 A：个人 Google 账号一键登录（推荐，支持完整新建与个人 5TB/15GB 配额）
1. 打开插件进入 **Google 认证页**，点击蓝色 **「登录」** 按钮；
2. 如为首次使用，按页面展开的 **3 步指引** 获取免费的 Google Cloud 桌面应用 OAuth JSON：
   - 点击快捷按钮打开 [Google Cloud 凭据页](https://console.cloud.google.com/apis/credentials)；
   - 在 **OAuth 同意屏幕 → 测试用户** 中添加您的 Gmail 邮箱；
   - 点击 **+ 创建凭据 → OAuth 客户端 ID → 应用类型选「桌面应用 (Desktop app)」→ 下载 JSON**，复制内容粘贴进输入框点击 **「保存并继续登录」**；
3. 系统浏览器自动打开 Google 授权页，点允许授权：
   - **本机桌面端用户**：浏览器直接显示 **「✓ 登录成功」**，Paseo 右侧面板 1 秒内自动进入 Google Drive；
   - **远程服务器用户（如 Mac 连远端 Linux）**：若浏览器回跳 `127.0.0.1` 显示无法访问，将浏览器地址栏完整链接复制粘贴到 Paseo 等待卡片底部的输入框，点 **「提交完成登录」** 即可（也可在设置中固定「OAuth 回调端口」配合 `ssh -L` 实现 0 粘贴自动跳转）。

### 方式 B：Service Account 服务账号登录（适合团队共享文件夹 / 无头服务器）
- 展开登录页底部的 **「使用已有 Service Account 一键登录」**，粘贴 Google Cloud 服务账号 JSON，并把目标 Google Drive 文件夹共享给服务账号邮箱即可。
- *注意：Google 已将个人 Gmail 下的服务账号存储配额设为 0 GB，Service Account 模式下可浏览并编辑已有共享文档，新建文件请切换为方式 A（个人 Google 账号）。*

---

## 三、Google Drive 与四大编辑器使用指南

### 1. Material 3 Google Drive 浏览与管理
- **顶部栏**：实时全文/标题搜索、手动刷新、紫色用户头像（点击查看账号、跳转设置或 **退出登录**）；
- **左侧导航**：`+ 新建`（文件夹 / Google 文档 / Google 表格 / Google 幻灯片 / Markdown `.md`）、`我的云端硬盘`、`与我共享`、`最近使用`、`已加星标`、`回收站` 与底部真实存储空间进度条；
- **主文件区**：支持面包屑逐级返回、类型筛选胶囊、列表/网格切换，以及每行 `⋮` 菜单（打开、在 Chrome 打开原版 Google、重命名、星标、移至回收站/还原）。

### 2. Google Docs（Word）与 Markdown（`.md`）纸张编辑器
- **A4 白纸画布**：支持 **白纸编辑 / 双纸分屏 / 阅读预览 / Google 原页嵌入** 四种视图自由切换；
- **快捷排版工具栏**：一键插入 `H1/H2/H3`、粗体、斜体、无序/有序列表、`- [ ]` 待办清单、引用、代码块、表格与分割线；
- **快捷键与协作**：支持 `Cmd/Ctrl + S` 一键保存回云端、实时字数与行数统计、查看文档评论与回复、以及右上角 **`↗ 在浏览器打开原版 Google`**。

### 3. Google Sheets（Excel）电子表格编辑器
- 绿色主题表格网格，支持 `A/B/C` 列头、行号、`fx` 公式栏、原地编辑单元格、增删行列、多 Sheet 标签切换与 Sheets API v4 实时写回。
- 若 GCP 项目尚未启用 Sheets API，顶部会自动降级为 CSV 只读预览并提供一键启用链接。

### 4. Google Slides（PPT）演示文稿工作台
- 琥珀黄主题三栏工作台：左侧 **16:9 缩略图胶片栏**、中央 **16:9 白色演示画布**、底部 **演讲者备注栏**；
- 支持 **`+ 新建幻灯片`**、逐页编辑标题与正文并保存回云端、以及 **`▶ 放映预览`** 全画布翻页模式。
- 若 GCP 项目尚未启用 Slides API，顶部黄色横幅会提供一键启用链接，启用后返回 Drive 重开即可编辑。

---

## 四、设置与 AI Agent 协同
在 **Paseo 设置 → Plugins → Google Docs** 可配置：
- **界面语言**：自动跟随系统 / 简体中文 / English；
- **默认打开文件夹 ID** 与 **默认编辑器视图模式**；
- **OAuth 回调端口**：默认 `0`（自动随机端口），远程开发机可设为固定端口配合 SSH 转发；
- **AI Agent 工具开关**：默认开启，交互式 Agent 自动获得 `google_docs_list`、`google_docs_read`、`google_docs_save`、`google_sheets_save`、`google_docs_create`、`google_docs_comments`。
