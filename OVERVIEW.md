# Google Docs & Drive for Paseo

Bring a native **Material 3 Google Drive** workspace directly into Paseo's right-hand panel. Sign in once with your personal Google account, browse and organize Drive folders, edit Google Docs, Sheets, Slides, and Markdown files, and let left-side AI Agents work with the same Drive content through 6 built-in tools.

## Highlights

- **One-click personal Google sign-in (RFC 8252 OAuth 2.0)**: Uses the system browser with a local `127.0.0.1` loopback callback, PKCE `S256`, `state` CSRF protection, and persistent refresh tokens. Remote server users can paste the callback URL or configure a fixed loopback port with SSH forwarding.
- **Native Material 3 Drive browser**: Search, My Drive / Shared with me / Recent / Starred / Trash, breadcrumb folder drill-down, full-type visibility & filters (Docs/Sheets/Slides/Markdown/PDF/Images/Office), list & grid views, real storage quota, new files/folders, rename, star, trash, and restore.
- **In-panel document workspace & preview**: Edit Google Docs (with styled Markdown write-back, rich-content safety guard, and revision conflict protection), Sheets, Slides, and Markdown with unsaved-change protection & local auto-draft recovery, plus inline preview for PDF, images, and text files.
- **One-click API diagnostics**: Check Drive, Docs, Sheets, and Slides API status with latency metrics and direct Google Cloud Console enable links.
- **Service Account support**: Paste a Service Account JSON for permanent access to shared team folders and documents (ideal for shared drives and headless servers).
- **6 built-in Agent tools**: `google_docs_list`, `google_docs_read`, `google_docs_save`, `google_docs_create`, `google_docs_comments`, and `google_sheets_save`.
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
