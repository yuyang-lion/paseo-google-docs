# Paseo Google Docs Plugin — Architecture & Development Handoff

## 1. Product Goal
Build a product-grade, cross-platform [Paseo](https://paseo.sh) plugin (`paseo-google-docs`) publishable to `plugins.paseo.sh` that enables Paseo Desktop, Web, and Mobile users (plus all interactive Paseo Agents) to browse, preview, edit, create, and collaborate on:
- **Google Docs** (`application/vnd.google-apps.document`)
- **Google Sheets** (`application/vnd.google-apps.spreadsheet`)
- **Google Slides** (`application/vnd.google-apps.presentation`)
- **Markdown files (`.md`)** stored directly in Google Drive (`text/markdown`)

## 2. Key Architectural Decisions Made So Far
1. **Zero-Dependency Cross-Platform Node.js Runtime**:
   - No Python / `openssl` / OS-specific binary dependency.
   - `server/http-client.ts`: Pure Node.js `http`/`https`/`tls` client with native `HTTP_PROXY` / `HTTPS_PROXY` `CONNECT` tunneling (including Basic Proxy-Authorization) and immediate TLS tunnel socket teardown (`tunnelSocket.destroy()`).
   - `server/google-auth.ts`: Pure `node:crypto` RS256 JWT signing for **Service Account JSON** (permanent auth, never expires, zero re-login) + **OAuth 2.0 Refresh Token** fallback. Secrets are stored locally on the daemon host with `0600` permissions (default `~/.config/google-docs-mcp/`), outside Git repos.
2. **Google Workspace Material 3 Visual Design**:
   - `client/google-theme.ts`: Automatic Light/Dark Google Material 3 palettes using official Google product colors:
     - Google Docs Blue (`#1A73E8` / `#2684FC`)
     - Google Sheets Green (`#0F9D58`)
     - Google Slides Amber (`#F4B400`)
     - Markdown Purple (`#7B1FA2`)
   - Authentic Google Docs light cool-gray canvas (`#F9FBFD`), white document paper sheet (`#FFFFFF`), rounded `#EDF2FA` pill toolbar, and Google Material 3 tonal pills (`#C2E7FF`).
3. **Desktop-First Native Workbench (Solved Paseo Desktop WebView Cookie Isolation)**:
   - Paseo Desktop WebView isolates cookies from Chrome and Google forbids login inside third-party `<iframe>`, so embedding private Google pages hits a Google Sign-In wall on Desktop.
   - Therefore, default mode (`split`) opens zero-cookie API-backed editors directly inside Paseo:
     - **Google Docs & `.md`**: Dual-pane live editor + formatted Markdown preview with quick formatting toolbar (`H1/H2/H3/Bold/Lists/Quote/Code/Table/HR`), title rename, and atomic cloud save (`Docs batchUpdate` / `Drive media PATCH`).
     - **Google Sheets**: Interactive green-themed spreadsheet grid editor (`client/sheet-editor.tsx`) with `A/B/C` columns, row numbers, `fx` formula bar, inline cell editing, add/remove rows & columns, multi-tab sheet switcher, and Google Sheets API v4 in-place writeback (gracefully falling back to Drive CSV preview with a 1-click enable link if Sheets API is not yet enabled on GCP).
     - **Optional `Google 嵌入` tab**: Retained for public/link-shared docs or Chrome Web users who allow third-party cookies (with full toolbar vs `?rm=minimal` toggle).
4. **Built-in Agent Tools**:
   - `server/agent-tools.ts` attaches `google_docs_list`, `google_docs_read`, `google_docs_save`, `google_sheets_save`, `google_docs_create`, and `google_docs_comments` to interactive Paseo agents via `agent.open.before` (configurable in Settings).
5. **Local Environment Context (Host)**:
   - Service Account JSON is already configured and verified at `/root/.config/google-docs-mcp/service-account.json` (`intellihub-reader@gen-lang-client-0947797315.iam.gserviceaccount.com`).
   - Plugin is installed and running in Paseo from `/root/paseo-google-docs` (`paseo plugin reload google-docs` applies changes live).
   - User runs **Paseo Desktop**.

## 3. Remaining Checklist Before Submitting to `plugins.paseo.sh`
- [ ] Enable **Google Sheets API** on GCP project (`gen-lang-client-0947797315`) and live-test creating & editing a Google Sheet + `.md` file end-to-end.
- [ ] Polish UI & add keyboard shortcuts (`Cmd/Ctrl+S` save, undo/redo) and English/Chinese UI language switching (currently UI labels are mostly Chinese; marketplace `OVERVIEW.md` is bilingual).
- [ ] Add automated unit tests (e.g. `vitest`) and verify `npm run typecheck` cleanly.
- [ ] Capture clean English & Chinese screenshots in `assets/` and register them in `paseo-plugin.json` (`media` and `translations["zh-CN"].media`).
- [ ] Publish release tag on `https://github.com/yuyang-lion/paseo-google-docs` and submit to `plugins.paseo.sh`.
