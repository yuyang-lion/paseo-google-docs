# Paseo Google Docs 开发与测试计划（Development & QA Plan）

| 字段 | 内容 |
| :--- | :--- |
| **架构设计 & 审核** | Neon（软件架构师） |
| **开发实施** | DeepSeek 4.1（研发工程师） |
| **依据文档** | [PRD.md](./PRD.md) · [TECH_SPEC.md](./TECH_SPEC.md) · [prototype.html](./prototype.html) |

---

## 一、研发任务拆解（交付给 DeepSeek 4.1 按序实施）

建议拆分为 **4 个清晰 PR / 提交阶段**，每阶段完成后交由 Neon 做架构与代码 Review：

### 阶段 1：基础设施与纯函数工具（无 UI 副作用，优先写单测）
- **T1.1**：更新 `shared/settings.ts` 升级至 `version: 4`（新增 `driveHomeUrl`、`webviewPartitionMode`、`showNavBarByDefault`、`interceptDocPopups`，100% 保留旧字段与默认值）。
- **T1.2**：新增 `client/runtime-detect.ts`（实现 `detectClientRuntime()` 与 `buildCleanChromeUserAgent()`）。
- **T1.3**：新增 `client/google-url-utils.ts`（实现 `classifyGoogleUrl`、`isInterceptableWorkspaceDocUrl`、`isGoogleAuthUrl`、`sanitizeDriveHomeUrl`、`formatCompactHostLabel`）。
- **T1.4**：在 `package.json` 引入 `vitest`（`devDependencies`）并新增 `npm test` 脚本，编写上述 3 个模块的单元测试。

### 阶段 2：Electron `<webview>` 核心封装与右侧主面板
- **T2.1**：新增 `client/google-drive-webview.tsx`：
  - 命令式创建与清理 `<webview>` DOM 节点；
  - 严格按序设置 `partition`、`allowpopups="true"`、`autosize="on"`、`useragent`、`src`；
  - 绑定 `did-start-loading`、`did-stop-loading`、`did-navigate`、`did-navigate-in-page`、`page-title-updated`、`did-fail-load`（过滤 `-3` 与非主帧）；
  - 实现 `dom-ready` 安全文档链接拦截桥接与 `console-message` 白名单校验。
- **T2.2**：新增 `client/google-drive-panel.tsx`：
  - 实现 34px 极简导航栏（`←`、`↻`、常驻 Drive 子标签、动态文档子标签、短 URL、外部打开 `↗`、沉浸模式 `⛶`、退出确认）；
  - 实现子标签保活（`display: none` 切换）、同文档 ID 去重聚焦、上限 6 个自动回收；
  - 实现 2px 顶部加载进度条与主帧加载失败错误卡片。

### 阶段 3：跨端降级、设置页升级与入口切换
- **T3.1**：新增 `client/google-drive-fallback.tsx`（非 Electron 桌面端自动降级，提供外链打开与展开原 API Workbench 切换）。
- **T3.2**：改造 `client/settings-screen.tsx`：顶部增加「Google Drive 嵌入式面板设置」；原有 Service Account / OAuth 归入「AI Agent 工具授权（高级可选）」分区。
- **T3.3**：更新 `index.client.tsx`，将 `addWorkspacePanel` 与 `addScreen` 入口切至 `GoogleDrivePanel`。
- **T3.4**：回归验证 `server/` 与 6 个 Agent 工具零破坏。

### 阶段 4：上架 `plugins.paseo.sh` 准备
- **T4.1**：补齐中英文 UI 文案（i18n）。
- **T4.2**：录制/截取真机高清中英文截图存入 `assets/`，并在 `paseo-plugin.json` 注册 `media` 与 `translations["zh-CN"].media`，更新 `README.md`、`OVERVIEW.md`、`OVERVIEW.zh-CN.md`。
- **T4.3**：全量回归验收通过后由架构师（Neon）终审，打正式 Release Tag 提交至 `plugins.paseo.sh`。

---

## 二、自动化单元测试矩阵（Vitest）

| 用例组 | 被测模块 | 必须覆盖的测试点 |
| :--- | :--- | :--- |
| **UT-01** | `runtime-detect.ts` | 1. 清洗含 `Paseo/0.21.3 Electron/33.2.0 Chrome/130.0.0.0` 的 UA 后无 `Paseo`/`Electron` 且保留 `Chrome/`；<br/>2. 空 UA 回退为标准桌面 Chrome UA；<br/>3. 正确区分 Electron Desktop / Web Browser / Mobile。 |
| **UT-02** | `google-url-utils.ts` | 1. 准确分类 `accounts.google.com` (`auth`)、`drive.google.com` (`drive`)、`docs.google.com/document/d/xxx` (`doc`)、`spreadsheets` (`sheet`)、`presentation` (`slide`)；<br/>2. `isInterceptableWorkspaceDocUrl` 对 Docs/Sheets/Slides/Drive 文件返回 `true`，对 `accounts.google.com`、`javascript:alert(1)`、`http://evil.com`、`file:///etc/passwd` 一律返回 `false`；<br/>3. `sanitizeDriveHomeUrl` 对非法/非 Google URL 自动回退为 `https://drive.google.com/drive/my-drive`。 |
| **UT-03** | 子标签状态机（纯 reducer） | 1. 初始状态仅含常驻 `drive-home`；<br/>2. 打开同一文档 ID（带不同 query 参数）自动聚焦已有子标签不重复创建；<br/>3. 打开第 7 个文档子标签时正确淘汰最早的非激活文档标签，`drive-home` 永不被淘汰；<br/>4. 关闭当前激活文档子标签后自动回切 `drive-home`。 |
| **UT-04** | `shared/settings.ts` | 1. 空对象 `{}` 解析后所有 v4 默认值正确；<br/>2. 传入旧版 v3 配置对象（不含新字段）可无缝解析升级，零报错。 |

---

## 三、Paseo Desktop 真机端到端验收测试计划（E2E 手工用例）

构建部署方式：修改代码后执行 `npm run typecheck && npm test`，再运行 `paseo plugin reload google-docs`，在 **Paseo Desktop** 真机逐条验收：

### 3.1 核心认证与直嵌流程（P0）

| 用例编号 | 场景 | 操作步骤 | 预期结果 |
| :--- | :--- | :--- | :--- |
| **TC-01** | 首次打开进入认证页 | 在 Paseo 右侧点击 `+ → Google Docs`（全新会话分区） | 右侧面板直接加载真实 Google 登录页，无 `X-Frame-Options` 拒绝连接报错，无白屏 |
| **TC-02** | 完成 Google 身份认证 | 点击「登录」，输入 Google 账号/密码并完成 2FA 验证 | 无「此浏览器或应用可能不安全」阻断，登录通过后自动跳转真实 `drive.google.com` |
| **TC-03** | 原生 Google Drive 完整性 | 在右侧面板中浏览 `My Drive > intellihub`、点击 `+ New`、右键文件、顶部搜索 | 与 Chrome 打开 `drive.google.com` 100% 一致，无仿写菜单、无布局截断 |
| **TC-04** | 会话持久化（免重登） | 关闭右侧 `Google Docs` 标签并重启 Paseo Desktop，再点 `+ → Google Docs` | 直接进入 Google Drive 页面，无需再次登录 |
| **TC-05** | 退出登录闭环 | 点击 34px 顶栏「退出」并确认 | 所有文档子标签关闭，页面登出并回到 Google 身份认证页 |

### 3.2 面板内子标签与交互（P0）

| 用例编号 | 场景 | 操作步骤 | 预期结果 |
| :--- | :--- | :--- | :--- |
| **TC-06** | Drive 中打开 Docs | 在嵌入式 Drive 中双击 `Untitled document` | 不弹出外部浏览器窗口；顶部新增 `[ ≡ Untitled document × ]` 子标签并在右侧面板打开原生 Google Docs 编辑器 |
| **TC-07** | Drive 中打开 Sheets/Slides | 分别点击一个 Google Sheet 与一个 Google Slides | 均在右侧面板新增子标签打开对应原生编辑器，公式/单元格/幻灯片正常操作 |
| **TC-08** | 子标签保活瞬切 | 从文档子标签点击 `▲ Google Drive` 子标签 | 瞬间切回原 Drive 文件夹与原滚动位置，无重新加载白屏 |
| **TC-09** | 重复打开去重 | 在 Drive 中再次点击已打开的 `Untitled document` | 直接聚焦已有的 `Untitled document` 子标签，不产生重复标签 |
| **TC-10** | 沉浸全屏切换 | 点击 34px 顶栏右侧 `⛶`，再点击右上角悬浮恢复按钮 | 顶栏隐藏进入 100% 纯净全屏；点悬浮按钮可立即恢复导航条 |
| **TC-11** | 后退 / 刷新 / 外链 | 在 Drive 目录钻取后点 `←`、`↻`、`↗` | 后退返回上级目录，刷新正常重载，`↗` 用系统浏览器打开当前精确 URL |

### 3.3 边界、异常与兼容性（P1）

| 用例编号 | 场景 | 操作步骤 | 预期结果 |
| :--- | :--- | :--- | :--- |
| **TC-12** | 重定向不误报错误 | 观察登录 302 跳转过程 | 触发 `ERR_ABORTED (-3)` 时被静默忽略，绝不闪现错误页 |
| **TC-13** | 断网 / 代理异常 | 断开网络后点击刷新 | 显示友好错误卡片（含错误码与「重试」按钮），恢复网络点重试可恢复 |
| **TC-14** | 共享会话模式 | 在设置页将分区模式切为「与 Paseo 浏览器共享」并重载 | 自动复用 Paseo 内置浏览器的 Google 登录态 |
| **TC-15** | 自定义启动目录 | 在设置页将默认首页设为 `https://drive.google.com/drive/folders/<id>` | 重新打开面板直接进入指定文件夹 |
| **TC-16** | 非桌面端降级 | 在普通 Chrome 访问 Paseo Web 打开本插件 | 不崩溃、不白屏，正常渲染降级卡片与「浏览器打开 / API 工作台」按钮 |
| **TC-17** | 后台 Agent 工具回归 | 在左侧对话框让 Agent 调用 `google_docs_list` / `google_docs_read` | 6 个 Agent 工具全部正常运行，未受前端重构影响 |
| **TC-18** | 内存与监听器清理 | 连续打开并关闭 10 次文档子标签，再关闭整个 Google Docs 面板 | 仅保活不超过 6 个子标签，无 console 报错或游离 `<webview>` DOM 残留 |

---

## 四、发布上架 `plugins.paseo.sh` 终审清单

- [ ] `npm run typecheck` 0 报错
- [ ] `npm test` 全部单元测试通过
- [ ] TC-01 ~ TC-18 在 Paseo Desktop 真机全部通过
- [ ] Neon（软件架构师）完成最终 Code Review 与安全红线复核
- [ ] 中英文截图与 `paseo-plugin.json` `media` 字段配置完毕
- [ ] 推送 GitHub Release Tag 并提交至 `plugins.paseo.sh`
