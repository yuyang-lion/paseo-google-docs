# Paseo Google Docs 插件用户使用手册

欢迎使用 **Google Docs & Drive for Paseo**！本插件将真实的 **Google 身份认证** 与 **Google Drive（Docs / Sheets / Slides）** 直接嵌入到 **Paseo 桌面端右侧面板**，让你在不离开 Paseo 工作区的情况下一边与 AI Agent 协作，一边直接浏览、新建和编辑云端文档。

---

## 一、环境要求与安装

### 1.1 支持平台
- **Paseo Desktop（macOS / Windows / Linux，推荐）**：支持完整原生嵌入 Google 登录页、Google Drive、Google Docs / Sheets / Slides。
- **Paseo Web / Mobile**：自动切换为跨端降级模式，支持一键在系统浏览器打开 Google Drive 或使用 API 快捷工作台。
- **Paseo 版本**：`>= 0.21.3`

### 1.2 安装方式
- **方式 A（推荐，从插件市场安装）**：在 Paseo 插件市场搜索 `Google Docs & Drive` 点击安装。
- **方式 B（命令行安装）**：
  ```bash
  paseo plugin install <plugin-id-or-path>
  ```

---

## 二、快速上手（2 步完成）

### 第 1 步：在 Paseo 右侧打开 Google Docs
在任意 Workspace 中，你可以通过以下任一入口打开插件：
- 点击 Paseo 右侧面板顶部的 **`+`** 按钮 → 选择 **`Google Docs`**（最常用）；
- 在对话框输入斜杠命令 **`/gdocs`**；
- 按快捷键打开 Command Center 搜索 **`Open Google Docs`**；
- 点击 Paseo 左侧边栏的文档图标。

### 第 2 步：完成 Google 身份认证
1. 首次打开时，右侧面板会自动加载 **Google 官方身份认证页面**。
2. 点击蓝色 **「登录」** 按钮，直接在 Paseo 右侧面板中输入您的 Google 账号与密码（支持两步验证 2FA 与 Passkey）。
3. 认证通过后，右侧面板会**自动跳转到您的 Google Drive 页面**。

> **一次登录，持久有效**：登录状态保存在本地安全会话分区中，关闭标签页或重启 Paseo 后再次打开将直接进入 Google Drive，无需重新登录。

---

## 三、日常使用指南

### 3.1 完整原生 Google Drive 体验
登录成功后，右侧面板展示的就是原汁原味的 Google Drive：
- **新建文件**：点击左上角 **`+ New` / `+ 新建`** 即可创建文件夹、Google 文档、Google 表格、Google 幻灯片或上传本地文件；
- **浏览与搜索**：支持顶部搜索栏、目录面包屑（如 `My Drive > intellihub`）、与我共享、最近使用、已加星标、右键菜单与 Ask Gemini 等全部原生能力。

### 3.2 面板内多文档子标签（不跳出 Paseo）
- 在 Google Drive 中点击任意 Google Docs / Sheets / Slides 文档时，插件会自动在**同一个右侧面板内新增一个子标签**打开文档，不会弹出杂乱的外部浏览器窗口。
- 顶部 34px 极简栏中，**`▲ Google Drive`** 标签常驻左侧，右侧排列你打开的文档子标签：
  - 点击 **`▲ Google Drive`** 可瞬间切回云端硬盘原目录（不会刷新丢失当前位置）；
  - 点击文档标签上的 **`×`** 关闭该文档；
  - 最多同时保活 6 个文档子标签，防止内存占用过高。

### 3.3 顶部 34px 极简工具条说明

| 图标 / 按钮 | 功能说明 |
| :--- | :--- |
| **`←`** | 返回当前标签页的上一页 |
| **`↻`** | 刷新当前 Google 页面 |
| **`▲ Google Drive`** | 一键切换回常驻的 Google Drive 目录 |
| **文档子标签** | 切换或关闭已打开的 Docs / Sheets / Slides |
| **`↗`** | 在系统默认浏览器（如 Chrome）中打开当前页面链接 |
| **`⛶`** | **沉浸模式**：隐藏 34px 顶栏，全屏显示 Google Drive / 文档（右上角悬浮按钮可随时恢复顶栏） |
| **`退出`** | 退出当前 Google 账号并返回登录认证页 |

---

## 四、进阶设置（可选）

打开 **Paseo 设置 → Plugins → Google Docs** 可按需调整：

### 4.1 桌面端 Drive 面板设置
- **默认首页地址**：默认为 `https://drive.google.com/drive/my-drive`，你也可以改成某个特定共享文件夹链接（例如 `https://drive.google.com/drive/folders/<folderId>`），每次打开直达项目目录。
- **会话分区模式**：
  - **独立会话（默认）**：Google 登录态独立保存，与其他网页隔离；
  - **与 Paseo 浏览器共享会话**：若你已在 Paseo 内置浏览器登录过 Google，开启后可直接复用登录态，连第一次登录都省去。
- **默认显示顶部导航栏**：可设为默认进入沉浸全屏模式。
- **面板内拦截打开文档**：默认开启（在右侧子标签打开文档）；关闭后将按默认弹窗方式打开。

### 4.2 AI Agent 工具授权（高级可选）
如果你希望 **左侧的 Paseo AI Agent 也能自动检索、阅读和修改你的 Google Docs / Sheets / Markdown 文件**，可在设置页下方展开「AI Agent 工具授权」：
- 粘贴 Google Cloud **Service Account JSON**（永久免过期，推荐）或配置 **OAuth 2.0**；
- 开启「启用 Agent 工具」后，交互式 Agent 将自动获得 6 个云端文档工具：`google_docs_list`、`google_docs_read`、`google_docs_save`、`google_sheets_save`、`google_docs_create`、`google_docs_comments`。
- *注意：如果你只需要在右侧人工使用 Google Drive，完全不需要配置此项！*

---

## 五、常见问题（FAQ）

1. **打开右侧面板一直转圈或提示无法连接 Google？**
   - 请确认本机系统代理 / VPN 已正常开启，且 Paseo Desktop 能正常访问 `drive.google.com`。点击错误页的 **「重试」** 按钮即可重新加载。
2. **登录时如何切换另一个 Google 账号？**
   - 方式一：直接在 Google Drive 页面右上角点击您的 Google 头像切换账号；
   - 方式二：点击 34px 顶栏最右侧的 **「退出」** 按钮回到 Google 认证页重新登录。
3. **为什么我在 Paseo Web 网页版里看不到嵌入式 Google Drive？**
   - Google 服务端禁止普通浏览器 `<iframe>` 嵌入 `drive.google.com`；原生嵌入式 Google Drive 依托 Paseo Desktop 的内置视图能力，网页版/移动端会自动展示快捷外链入口与 API 工作台。
4. **插件会收集或上传我的 Google 密码吗？**
   - **绝对不会**。所有登录认证均直接在 Google 官方页面（`accounts.google.com`）完成，插件代码不读取密码或 Cookie，所有会话数据仅存于您本机的 Paseo 应用数据目录。
