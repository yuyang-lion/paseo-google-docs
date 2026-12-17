# Paseo Google Docs & Drive — Architecture & Development Handoff

## 1. Product Goal & Current Release
- **Repository**: `https://github.com/yuyang-lion/paseo-google-docs`
- **Current Release**: **`v0.2.0`** (Product-Grade 3-Track Cross-Machine OAuth Architecture: Stateless HTTPS OAuth Broker Client & Reference `broker/` for Cloudflare Workers/Node.js, Custom Public HTTPS Callback URL & `web` OAuth Client Auto-Detection, Remote Zero-Click Clipboard Auto-Capture & Auto-Submit on Paste)
- **Target Marketplace**: `plugins.paseo.sh` (Paseo `>=0.21.3`)

## 2. Finalized Architecture Decisions (Route A — Google RFC 8252 Compliant)
1. **Why RFC 8252 System Browser OAuth 2.0 (instead of Embedded WebView)**:
   - Live testing on Paseo Desktop confirmed Google blocks signing into `accounts.google.com` inside Electron `<webview>` (`"This browser or app may not be secure"`), and `drive.google.com` sends `X-Frame-Options: SAMEORIGIN`.
   - Therefore the plugin uses **RFC 8252 Loopback OAuth 2.0** (`127.0.0.1` + PKCE `S256` + `state` CSRF protection) in the user's real system browser, plus remote-daemon manual callback paste fallback, optional fixed loopback port (`oauthLoopbackPort`), optional env-var OAuth Client fallback (`PASEO_GDOCS_OAUTH_CLIENT_ID` / `PASEO_GDOCS_OAUTH_CLIENT_SECRET`), dual scope mode (`full` vs `minimal`/`drive.file`), and **Service Account JSON** support.
2. **Multi-Account Auth & Permission Lifecycle**:
   - `server/oauth-loopback.ts` + `server/google-auth.ts`: Multi-account store in `oauth-accounts.json` (`0600`) with automatic migration from legacy `oauth-token.json` and active-account backward compatibility sync; priority `OAuth 2.0 Refresh Token > Service Account RS256 JWT`; persistent `.signed-out` marker (`0600`) on last-account sign-out prevents auto-relogin after restart; `invalid_grant` self-heals only the failing account and falls back to the next healthy account if present.
   - `client/use-google-auth-flow.ts`: Single React hook shared by `GoogleAuthGate` and `SettingsAccountsTab`.
   - `server/agent-tools.ts`: `checkAgentToolPermission` enforces `permCreate` / `permEdit` / `permComment` / `permShare` (from `settings v7`, with `permShare` defaulting to `false`) before any write API call, returning `ERR_AGENT_PERMISSION_DENIED` while keeping read-only tools always allowed.
   - `index.client.tsx` + `server/api-drive.ts`: Registers native `@drive` Context Provider via `defineAttachmentSource` + `client.addAttachmentSource(...)` backed by `searchDriveAttachmentsRpc`.
3. **Modular Codebase Structure**:
   - **Shared**: `shared/rpc.ts` (incl. `accountsListRpc`, `accountSwitchRpc`, `accountLabelRpc`, `accountRemoveRpc`, `searchDriveAttachmentsRpc`), `shared/settings.ts` (v7), `shared/errors.ts` (`[GDOCS_ERR:<CODE>|<JSON>]` unified bilingual error protocol).
   - **Backend (Pure Node.js, zero runtime npm deps)**: `http-client.ts` (CONNECT proxy + `throwOnHttpError`), `oauth-loopback.ts`, `google-auth.ts`, `drive-utils.ts`, `docs-parser.ts`, `docs-markdown.ts`, `slides-parser.ts`, `health-check.ts`, domain-split API modules (`api-common.ts`, `api-drive.ts` incl. `listRevisions` & `searchDriveAttachments`, `api-docs.ts`, `api-sheets-slides.ts`, `api-comments.ts`) fronted by thin `google-api.ts` facade, and `agent-tools.ts` (12 interactive Agent tools with permission guardrails).
   - **Frontend (Google Material 3 + EN/zh-CN i18n)**: `google-drive-panel.tsx`, `google-auth-gate.tsx`, `google-drive-browser.tsx` (`drive-header.tsx` with multi-account switcher, `drive-sidebar.tsx`, `drive-file-views.tsx`, `drive-modals.tsx`, `share-modal.tsx`, `drive-prefs.ts`), `google-doc-editor-view.tsx` (`doc-format.ts`, `doc-outline.ts`, `doc-find-bar.tsx`, `doc-outline-popover.tsx`, `doc-revisions-modal.tsx`, `markdown-preview.tsx`, `draft-storage.ts`, `doc-comments-drawer.tsx`, `doc-editor-modals.tsx`, `sheet-editor.tsx` + `sheet-csv.ts`, `slide-editor.tsx`), `file-preview-view.tsx`, `error-i18n.ts`, `google-icons.tsx`, `google-theme.ts`, `i18n.ts`, and 5-tab `settings-screen.tsx` (`settings-overview-tab.tsx`, `settings-accounts-tab.tsx`, `settings-tools-tab.tsx`, `settings-permissions-tab.tsx`, `settings-context-tab.tsx`).
4. **Quality & Verification**:
   - `npm run typecheck`: 0 errors (including `broker/`).
   - `npm test`: 16 Vitest suites, 185 tests passing.
   - Local Paseo plugin running from `/root/paseo-google-docs` (`paseo plugin reload google-docs`).

## 3. Team Roles
- **Neon**: Software Architect (architecture design, specs, PRD, user manual, prototype, and code review).
- **Senior Software Engineer**: Implementation and unit tests.

## 4. Remaining Nice-to-Have Before Submitting to `plugins.paseo.sh`
- [ ] Capture clean English & Chinese UI screenshots into `assets/` and register them in `paseo-plugin.json` (`media` and `translations["zh-CN"].media`).
- [ ] Submit `https://github.com/yuyang-lion/paseo-google-docs` to `plugins.paseo.sh`.
