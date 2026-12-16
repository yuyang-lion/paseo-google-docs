# Paseo Google Docs & Drive 测试与验收计划（v0.0.2）

| 字段 | 内容 |
| :--- | :--- |
| **软件架构师（审核）** | Neon |
| **研发工程师（实现）** | DeepSeek 4.1 |
| **自动化命令** | `npm run typecheck && npm test` |

---

## 一、自动化单元测试矩阵（Vitest — 5 个测试集 / 34 条用例）

| 测试文件 | 覆盖模块 | 核心测试点 | 用例数 |
| :--- | :--- | :--- | :---: |
| `tests/google-auth-loopback.test.ts` | `server/oauth-loopback.ts` + `server/google-auth.ts` | PKCE `S256`、OAuth URL 参数与 `presentations` scope、伪造 `state` 拒绝、超时释放端口、手动回调解析与防 CSRF、固定端口绑定、双语 `successHtml`、OAuth > SA 优先级、`.signed-out` 跨实例持久化与清除、`invalid_grant` 自动清理失效 Token | 14 |
| `tests/google-api-query.test.ts` | `server/drive-utils.ts` + `server/slides-parser.ts` | Drive v3 5 大视图查询拼装、特殊字符转义、Service Account 配额 403 友好转换、`parsePresentationSlides` 占位符/多文本框/备注/排序解析 | 8 |
| `tests/settings.test.ts` | `shared/settings.ts` | v6 默认值（`uiLanguage: "auto"`, `oauthLoopbackPort: 0`）、旧版 v3/v4/v5 无缝兼容升级 | 4 |
| `tests/i18n.test.ts` | `client/i18n.ts` | `resolveLocale` 自动与手动解析、`en` 与 `zh-CN` 字典 key 100% 对齐无空值 | 4 |
| `tests/doc-format.test.ts` | `client/doc-format.ts` | 粗体/斜体、标题与列表前缀切换、代码块/表格/分割线插入、选区越界保护 | 4 |

---

## 二、Paseo Desktop 真机端到端验收用例（E2E）

| 编号 | 场景 | 操作与预期结果 |
| :--- | :--- | :--- |
| **TC-01** | 首次登录引导 | 无 OAuth Client 时点「登录」原地展开 3 步指引 + GCP 直达链接，保存 JSON 后自动拉起系统浏览器 |
| **TC-02** | 本地 / 远程 OAuth 闭环 | 本机用户自动跳转「✓ 登录成功」页并秒进 Drive；远程用户粘贴地址栏回跳 URL 点提交自动进入 Drive，且重启 Paseo 免重登 |
| **TC-03** | 退出持久化与自愈 | 点右上角头像退出登录并重启插件，仍停留在登录页不自动复登；重新登录或点 Service Account 恢复后正常进入 |
| **TC-04** | Material 3 Drive 管理 | 搜索、5 大视图切换、文件夹面包屑钻取、列表/网格切换、新建文件夹/Docs/Sheets/Slides/MD、重命名、星标、回收站与还原全部正常 |
| **TC-05** | Word（Docs）纸张编辑 | A4 白纸居中渲染、`#EDF2FA` 排版工具栏生效、`Cmd/Ctrl+S` 写回云端、4 种视图模式切换正常、评论抽屉可用 |
| **TC-06** | Excel（Sheets）网格编辑 | 绿色网格 + `fx` 公式栏 + 行列增删 + 多 Sheet 切换 + 原地写回云端；未启用 Sheets API 时优雅降级并展示一键启用按钮 |
| **TC-07** | PPT（Slides）幻灯片编辑 | 左侧 16:9 胶片栏 + 中央 16:9 舞台 + 新建幻灯片 + 保存当前页 + 放映模式 + 演讲备注；未启用 Slides API 时优雅降级并展示一键启用按钮 |
| **TC-08** | Markdown（`.md`）编辑 | 紫色 `#7B1FA2` 主题、等宽编辑、分屏 GFM 预览与 Drive 直写生效 |
| **TC-09** | 中英双语切换 | 设置页切换 `English / 简体中文 / Auto`，所有界面与标签标题实时切换 |
| **TC-10** | 6 个 Agent 工具回归 | 左侧对话让 Agent 调用 `google_docs_list` / `read` / `save` / `create` / `comments` / `google_sheets_save` 全部正常 |

---

## 三、发布门禁清单
- [x] `npm run typecheck` 0 报错
- [x] `npm test` 34/34 全部通过
- [x] 安全扫描 0 密钥文件进入 Git
- [x] `paseo plugin reload google-docs` 状态 `running` 无错误
- [x] GitHub Release Tag 同步发布
