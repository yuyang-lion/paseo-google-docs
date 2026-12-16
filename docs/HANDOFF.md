# Paseo Google Docs & Drive — Architecture & Development Handoff

## 1. Product Goal & Current Release
- **Repository**: `https://github.com/yuyang-lion/paseo-google-docs`
- **Current Release**: **`v0.0.6`** (Version History, Find & Replace + Heading Outline TOC, Drive Batch Multi-Select + Web Drag-and-Drop Upload + Persistent Layout Prefs, 12 Built-in Agent Tools & Complete v0.0.6 Docs)
- **Target Marketplace**: `plugins.paseo.sh` (Paseo `>=0.21.3`)

## 2. Finalized Architecture Decisions (Route A — Google RFC 8252 Compliant)
1. **Why RFC 8252 System Browser OAuth 2.0 (instead of Embedded WebView)**:
   - Live testing on Paseo Desktop confirmed Google blocks signing into `accounts.google.com` inside Electron `<webview>` (`"This browser or app may not be secure"`), and `drive.google.com` sends `X-Frame-Options: SAMEORIGIN`.
   - Therefore the plugin uses **RFC 8252 Loopback OAuth 2.0** (`127.0.0.1` + PKCE `S256` + `state` CSRF protection) in the user's real system browser, plus remote-daemon manual callback paste fallback and optional fixed loopback port (`oauthLoopbackPort`), alongside **Service Account JSON** support.
2. **Unified Auth Lifecycle**:
   - `server/oauth-loopback.ts` + `server/google-auth.ts`: Priority `OAuth 2.0 Refresh Token > Service Account RS256 JWT`; persistent `.signed-out` marker (`0600`) prevents auto-relogin after restart; `invalid_grant` automatically clears stale tokens and prompts clean re-auth.
   - `client/use-google-auth-flow.ts`: Single React hook shared by `GoogleAuthGate` and `GoogleDocsSettingsScreen`.
3. **Modular Codebase Structure**:
   - **Shared**: `shared/rpc.ts`, `shared/settings.ts`, `shared/errors.ts` (`[GDOCS_ERR:<CODE>|<JSON>]` unified bilingual error protocol).
   - **Backend (Pure Node.js, zero runtime npm deps)**: `http-client.ts` (CONNECT proxy + `throwOnHttpError`), `oauth-loopback.ts`, `google-auth.ts`, `drive-utils.ts` (full-type classification, sorting, pagination), `docs-parser.ts` (`inspectDocRichContent`), `docs-markdown.ts` (Markdown → Docs `batchUpdate` replace & lossless append AST), `slides-parser.ts` (`notesObjectId`, `computeSlideInsertionIndex`), `health-check.ts` (4-API parallel probe), domain-split API modules (`api-common.ts`, `api-drive.ts` incl. `listRevisions`, `api-docs.ts`, `api-sheets-slides.ts`, `api-comments.ts`) fronted by thin `google-api.ts` facade, and `agent-tools.ts` (12 interactive Agent tools).
   - **Frontend (Google Material 3 + EN/zh-CN i18n)**: `google-drive-panel.tsx` (`tab.setModified`), `google-auth-gate.tsx`, `google-drive-browser.tsx` (`drive-header.tsx`, `drive-sidebar.tsx`, `drive-file-views.tsx`, `drive-modals.tsx` incl. `MoveFileModal` & `DeleteForeverModal`, `share-modal.tsx`, `drive-prefs.ts`, multi-select batch bar & Web drag-drop upload), `google-doc-editor-view.tsx` (`doc-format.ts`, `doc-outline.ts`, `doc-find-bar.tsx`, `doc-outline-popover.tsx`, `doc-revisions-modal.tsx`, `markdown-preview.tsx`, `draft-storage.ts`, `doc-comments-drawer.tsx`, `doc-editor-modals.tsx`, `sheet-editor.tsx` + `sheet-csv.ts`, `slide-editor.tsx`), `file-preview-view.tsx` (PDF/Image/Text inline preview, history & download), `error-i18n.ts`, `google-icons.tsx`, `google-theme.ts`, `i18n.ts`, `settings-screen.tsx` (API Health Check card).
4. **Quality & Verification**:
   - `npm run typecheck`: 0 errors.
   - `npm test`: 14 Vitest suites, 132 tests passing.
   - Local Paseo plugin running from `/root/paseo-google-docs` (`paseo plugin reload google-docs`).

## 3. Team Roles
- **Neon**: Software Architect (architecture design, specs, PRD, user manual, prototype, and code review).
- **DeepSeek 4.1**: Software Engineer (implementation and unit tests).

## 4. Remaining Nice-to-Have Before Submitting to `plugins.paseo.sh`
- [ ] Capture clean English & Chinese UI screenshots into `assets/` and register them in `paseo-plugin.json` (`media` and `translations["zh-CN"].media`).
- [ ] Submit `https://github.com/yuyang-lion/paseo-google-docs` to `plugins.paseo.sh`.
