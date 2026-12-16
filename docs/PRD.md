# Paseo Google Docs 插件产品需求文档（PRD）

| 字段 | 内容 |
| :--- | :--- |
| **产品名称** | `paseo-google-docs`（Google Docs & Drive for Paseo） |
| **目标版本** | v2.0（原生直嵌 Google Drive 重构版） |
| **发布目标** | 上架 `plugins.paseo.sh` 面向全球 Paseo 用户开放安装 |
| **软件架构师** | Neon（负责架构设计、原型、规格与代码/架构审核） |
| **研发工程师** | DeepSeek 4.1（负责具体编码、单测与提交送审） |
| **交互原型** | [docs/prototype.html](./prototype.html) |

---

## 1. 产品背景与核心痛点

### 1.1 背景
Paseo 用户在左侧与 AI Agent 进行需求分析、架构设计和代码研发时，需要高频查阅和编辑 Google Drive 中的 Docs、Sheets、Slides 与共享文件夹，希望在 **Paseo 右侧面板内直接完成认证与文档协作**，无需频繁在 Paseo 与外部 Chrome 窗口之间切换。

### 1.2 v1 方案的问题
此前 v1 版本试图自研仿写文档列表和编辑器 UI，带来了两个核心问题：
1. **体验割裂**：与用户熟悉的原生 Google Drive 差异较大，缺失原生搜索、Ask Gemini、评论协作、权限分享、复杂排版、公式图表等完整能力；
2. **使用门槛高**：首次打开无法直接登录 Google 账号，需先跳转设置页配置 Service Account JSON 才能看到文件。

### 1.3 v2 产品目标（核心原则）
> **Google Drive 里面是什么就是什么，直接嵌入 Google Drive 页面。**

1. **零仿写原生直嵌**：在 Paseo Desktop 右侧面板中直接嵌入真实的 Google 身份认证页与 Google Drive 网页；
2. **极简两步闭环**：`点击 Google Docs → 完成 Google 认证 → 直接进入 Google Drive`，全程在右侧面板内完成；
3. **一次登录永久免重登**：登录会话持久化保存，重启 Paseo 后直接进入 Google Drive；
4. **面板内文档闭环**：在 Google Drive 中点开 Docs / Sheets / Slides 时，默认在 Paseo 右侧面板内以子标签打开，不跳出外部浏览器；
5. **后台 Agent 协同保留**：插件已有的 `google_docs_*` Agent 工具链保留在后台与设置页中，按需配置，不干扰右侧纯净的 Drive 体验。

---

## 2. 目标用户与使用场景

| 用户类型 | 运行端 | 核心场景 |
| :--- | :--- | :--- |
| **个人开发者 / 架构师（核心）** | Paseo Desktop (macOS / Windows / Linux) | 左侧与 Agent 对话，右侧直接浏览 Google Drive 并编辑 Docs / Sheets / Slides |
| **团队协作用户** | Paseo Desktop + Google Workspace | 在右侧直接查看共享文件夹、回复评论，同时让左侧 Agent 通过 Service Account / OAuth 自动读写文档 |
| **跨端用户（次要）** | Paseo Web / Mobile | 在不支持原生 WebView 的端上优雅降级，支持外链打开或使用 API 快捷视图 |

---

## 3. 核心用户旅程

```mermaid
flowchart LR
    U1["点击右侧面板 + 菜单<br/>选择 Google Docs"] --> U2{"检查持久化会话"}
    U2 -- "首次 / 已退出" --> U3["右侧面板展示<br/>真实 Google 身份认证页"]
    U3 -- "完成账号登录" --> U4["自动跳转<br/>真实 Google Drive 页面"]
    U2 -- "已登录" --> U4
    U4 -- "点击任意 Doc / Sheet / Slide" --> U5["右侧面板内开子标签<br/>展示原生 Google 编辑器"]
    U5 -- "点顶部 Drive 子标签" --> U4
    U4 -- "点右上角 ⛶" --> U6["沉浸全屏模式<br/>（隐藏 34px 顶栏）"]
```

---

## 4. 功能需求清单（Functional Requirements）

### P0（必须完成，核心闭环）

| 编号 | 模块 | 需求描述 | 验收标准（AC） |
| :--- | :--- | :--- | :--- |
| **FR-01** | 面板入口 | Paseo 右侧面板 `+` 菜单点击 `Google Docs`（以及左侧 Sidebar、Command Center、`/gdocs` 命令）打开插件主视图。 | 1. 点击 `+ → Google Docs` 在右侧新增标签页；<br/>2. 标签页标题随当前页面动态更新（如 `Google 登录` / `Google Drive` / 文档名）。 |
| **FR-02** | 原生认证直嵌 | 未登录态访问 `drive.google.com` 时，右侧面板直接加载真实的 `accounts.google.com` 登录页，支持邮箱/密码、2FA、Passkey 等完整 Google 认证流程。 | 1. 不出现 `X-Frame-Options` 拒绝连接报错；<br/>2. 不出现 Google `"This browser or app may not be secure"` 拦截；<br/>3. 认证通过后自动进入 Google Drive。 |
| **FR-03** | 原生 Drive 直嵌 | 认证成功后右侧面板 100% 展示真实 Google Drive 页面，所有原生菜单、搜索、新建、目录、共享、右键菜单均可正常使用。 | 1. 界面与 Chrome 打开 `drive.google.com` 完全一致；<br/>2. 支持进入任意文件夹、搜索、筛选、上传/新建文件。 |
| **FR-04** | 会话持久化 | 登录成功后会话 Cookie 持久化存储（支持独立分区 `persist:paseo-google-docs` 或可选共享 `persist:paseo-browser`）。 | 1. 关闭右侧标签或重启 Paseo Desktop 后重新打开 `Google Docs`，直接进入 Google Drive，无需重新登录。 |
| **FR-05** | 面板内文档子标签 | 在 Google Drive 中点击 Docs / Sheets / Slides / Drive 文件预览时，拦截新窗口跳转，在右侧面板内新增可关闭子标签打开对应原生页面；原 Drive 实例保活不刷新。 | 1. 点击文档不会弹出外部 OS 浏览器窗口；<br/>2. 顶部子标签栏显示 `[ ▲ Google Drive ] [ 📘 文档名 × ]`；<br/>3. 切回 `Google Drive` 子标签保持原目录与滚动位置；<br/>4. 同时认证期间的 `accounts.google.com` 弹窗不被误拦截。 |
| **FR-06** | 极简 34px 导航条与沉浸模式 | 顶部提供 34px 超薄控制条：后退(`←`)、刷新(`↻`)、子标签栏、当前域名提示、外部浏览器打开(`↗`)、沉浸全屏(`⛶`)、退出登录。 | 1. 点击 `⛶` 隐藏 34px 顶栏，右上角显示低调悬浮恢复按钮；<br/>2. 点击「退出」可清理 Google 会话并回到 Google 认证页。 |

### P1（产品级完善，上架前必备）

| 编号 | 模块 | 需求描述 | 验收标准（AC） |
| :--- | :--- | :--- | :--- |
| **FR-07** | 加载与异常处理 | 加载中显示 2px Google 蓝进度条；网络超时或代理异常时展示清晰错误页与重试/检查代理按钮。 | 1. 正常 302 重定向（`ERR_ABORTED / -3`）不误报错误页；<br/>2. 断网时展示友好错误页与「重试」按钮。 |
| **FR-08** | 跨平台优雅降级 | 在 Paseo Web / Mobile（无 Electron `<webview>` 环境）自动切换为降级视图。 | 1. 不白屏、不报未捕获异常；<br/>2. 提供「在浏览器中打开 Google Drive」与「切换到 API 快捷工作台（若已配置密钥）」两个按钮。 |
| **FR-09** | 设置页整合与中英双语 | 设置页分为两大清晰分区：「桌面端 Google Drive 浏览器设置」（默认首页 URL、会话分区模式、默认显示顶栏、拦截文档新窗口）与「AI Agent 工具授权（高级）」（保留原有 Service Account / OAuth 配置与 6 个 Agent 工具开关）。 | 1. 普通用户零配置开箱即用右侧 Drive；<br/>2. 高级用户可在设置页配置 Agent 工具；<br/>3. 界面支持中文 / 英文自动跟随或切换。 |

### P2（后续迭代）

| 编号 | 模块 | 需求描述 |
| :--- | :--- | :--- |
| **FR-10** | 自定义启动目录 | 允许用户一键将当前打开的 Drive 文件夹（如 `intellihub`）设为默认首页。 |
| **FR-11** | 发送当前文档给 Agent | 在文档子标签提供「把当前文档链接引用到左侧对话」快捷按钮。 |

---

## 5. 非功能需求（NFR）

1. **视觉规范**：控制条与降级/设置页面严格遵循 Google Workspace Material 3 官方配色（Docs 蓝 `#1A73E8` / `#2684FC`、Drive 浅灰蓝 `#F8FAFD`、选中胶囊 `#C2E7FF`），同时自适应 Paseo 深色/浅色主题。
2. **性能指标**：
   - 面板挂载首帧渲染 `< 100ms`；
   - Drive 与已打开文档子标签切换 `< 50ms`（DOM 保活隐藏，不重新加载）；
   - 限制同时保活的文档子标签上限（默认最多 6 个），防止内存膨胀。
3. **安全与隐私**：
   - 插件**绝不读取、窃取或上传** `<webview>` 中的 Google 账号密码或 Cookie；
   - 仅在 `drive.google.com` / `docs.google.com` 域注入最小化的链接拦截脚本，严禁向 `accounts.google.com` 注入任何脚本；
   - Agent API 密钥继续保持本地 `0600` 权限落盘，绝不写入 Git 仓库。
4. **上架合规**：符合 `plugins.paseo.sh` 清单规范，无 OS 专属二进制依赖，`npm run typecheck` 与单元测试 100% 通过，提供中英文 `OVERVIEW.md` 与截图素材。
