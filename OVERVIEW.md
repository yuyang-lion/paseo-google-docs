# Google Docs & Drive for Paseo

Bring a native **Material 3 Google Drive** workspace directly into Paseo's right-hand panel. Sign in once with your personal Google account, browse and organize Drive folders, share and export files, edit Google Docs, Sheets, Slides, and Markdown files, preview PDF/images inline, and let left-side AI Agents collaborate on the same Drive content through 12 built-in tools.

## Highlights

- **Product-grade 3-track multi-account Google OAuth 2.0**: Supports stateless HTTPS OAuth Broker (outbound PKCE + `ticketSecret` claim polling — zero `127.0.0.1` errors on remote Linux/NAT/mobile, reference `broker/` included), custom public HTTPS callback URLs (reverse proxy / Tunnel / `web` OAuth clients), and RFC 8252 `127.0.0.1` loopback with window-focus clipboard auto-capture & paste-to-submit. Add multiple accounts (`oauth-accounts.json`), attach custom labels (`Personal` / `Work`), switch active accounts in Settings or Drive header, and choose Full vs Minimal (`drive.file`) scopes.
- **5-Tab Settings Hub, Granular Permissions & `@drive` Context Provider**: Manage everything from `Overview`, `Accounts`, `Tools (12)`, `Permissions` (independent `Create` / `Edit & Append` / `Comment` / `Share` Agent write guardrails, with read-only built-in and `Share` off by default), and `Context Providers (1)` (`@drive` attachment search right inside Paseo's chat composer).
- **Native Material 3 Drive browser**: Search, My Drive / Shared with me / Recent / Starred / Trash, breadcrumb folder drill-down, full-type visibility & filters, persistent view/sort preferences & pagination ("Load more"), multi-select batch actions, Web drag-and-drop & file-picker upload, move to folder, make a copy, share & permissions management, copy link, real storage quota, new files/folders, rename, star, trash, restore, and permanent delete.
- **In-panel document workspace, history, export & preview**: Edit Google Docs (styled Markdown write-back, lossless rich-doc append, rich-content safety guard, revision conflict protection, `Cmd/Ctrl+F` find & replace, heading outline TOC), Sheets (tab add/rename/delete, CSV/TSV import & export, Tab/Enter cell navigation), Slides (editable speaker notes, delete & reorder), and Markdown with unified `Cmd/Ctrl+S`, unsaved-change protection & local auto-draft recovery, version history modal, full interactive comments (post/reply/resolve), multi-format download/export (PDF/DOCX/MD/XLSX/CSV/PPTX/raw), one-click "Copy for Agent", plus inline preview for PDF, images, and text files.
- **One-click API diagnostics**: Check Drive, Docs, Sheets, and Slides API status with latency metrics and direct Google Cloud Console enable links.
- **Service Account support**: Paste a Service Account JSON for permanent access to shared team folders and documents (ideal for shared drives and headless servers).
- **12 built-in Agent tools**: `google_docs_list`, `google_docs_read`, `google_docs_save`, `google_docs_append`, `google_docs_create`, `google_docs_comments`, `google_docs_comment_add`, `google_docs_revisions`, `google_sheets_save`, `google_slides_save`, `google_slides_add`, and `google_drive_share`.
- **Bilingual UI & error messages**: Automatic Chinese / English interface and server error localization with manual language override.
- **Cross-platform & proxy-aware**: Pure Node.js runtime with zero native dependencies and native `HTTP_PROXY` / `HTTPS_PROXY` support.

## Quick start

1. Install the plugin from `plugins.paseo.sh`.
2. Open **Google Docs** from Paseo's sidebar, workspace panel, Command Center, or `/gdocs`.
3. Click **Sign in**, complete Google authorization in your system browser, and return to Paseo — Drive opens automatically.

## Privacy & security

- OAuth credentials are stored locally on your Paseo host with `0600` permissions and are never uploaded by the plugin.
- The plugin never reads or records your Google password. OAuth callbacks are bound exclusively to `127.0.0.1` and validated with PKCE and `state`.
- No third-party runtime npm dependencies; all Google API calls are made from your own Paseo server.
