# Paseo Plugin: Google Docs & Drive

A **Material 3 Google Drive workspace** inside [Paseo](https://paseo.sh): sign in with a personal Google account via official RFC 8252 OAuth 2.0, browse and organize Drive, share & export files, edit Docs / Sheets / Slides / Markdown and preview PDF/images in the right-hand panel, and give left-side AI Agents 12 built-in Google Workspace tools.

## Features

- **Material 3 Drive browser**: Search, My Drive / Shared with me / Recent / Starred / Trash, breadcrumb folder navigation, full-type visibility & filters (Docs, Sheets, Slides, Markdown, PDF, Images, Office, Other), persistent view/sort preferences (modified time / name / size) & infinite pagination ("Load more"), multi-select batch operations (move / star / trash / restore / permanent delete), Web drag-and-drop & file-picker upload (up to 10 MB), storage quota, move to folder, make a copy, share & permissions modal (invite email / toggle public link / remove), copy link, create/rename/star/trash/restore/delete forever, and new folders.
- **In-panel editors, version history, export & preview**: Edit Google Docs (styled Markdown write-back, lossless Markdown append for rich docs, rich-content safety guard, optimistic revision conflict resolution, `Cmd/Ctrl+F` find & replace, heading outline TOC), Sheets (multi-tab add/rename/delete, CSV/TSV import & CSV export, Tab/Enter keyboard grid navigation), Slides (editable speaker notes, slide delete & reorder), and Markdown files without leaving Paseo, with unified `Cmd/Ctrl+S` + "Save & Leave" across all editors, Paseo tab dirty-state tracking, 7-day local auto-draft recovery, version history modal, full interactive comments (post / reply / resolve / reopen), multi-format export/download (PDF/DOCX/MD/XLSX/CSV/PPTX/raw), one-click "Copy for Agent", and inline preview for PDF, images (fit/zoom), and text/code files.
- **Google API health check**: Built-in diagnostics for Drive, Docs, Sheets, and Slides APIs with latency badges and one-click Google Cloud Console enable links when an API is disabled.
- **Product-grade 3-track OAuth 2.0 & 5-Tab Settings Hub**: Antigravity-grade plugin hub (`Overview` / `Accounts` / `Tools (12)` / `Permissions` / `Context Providers (1)`):
  1. **Stateless HTTPS OAuth Broker** (`oauthBrokerUrl` / `PASEO_GDOCS_OAUTH_BROKER_URL`): outbound PKCE + `ticketSecret` claim polling works behind NAT/firewalls with zero `127.0.0.1` errors, zero local `oauth-client.json`, and zero token storage on the broker (self-hostable reference `broker/` included for Cloudflare Workers & Node.js).
  2. **Custom Public HTTPS Callback URL** (`oauthCallbackUrl` / `PASEO_GDOCS_OAUTH_CALLBACK_URL`, or auto-detected from `web` OAuth client JSON) for reverse proxies, Caddy/Nginx, Tailscale Funnel, or Cloudflare Tunnel.
  3. **RFC 8252 Local Loopback + Zero-Click Remote Fallback**: switching back to Paseo after copying the browser callback URL automatically captures matching `state+code` from clipboard, pasting auto-submits immediately, plus a one-click **"Paste from clipboard & finish"** button.
  Supports multiple accounts (`oauth-accounts.json`, `0600`), custom labels, instant switching, single-account sign-out, and Full vs Minimal (`drive.file`) scopes.
- **Granular Agent write-permission guardrails**: Read-only tools are built-in and always allowed; write capabilities (`Create`, `Edit & Append`, `Comment`, `Share`) are independently toggleable in the **Permissions** tab (`Share` defaults to off) and enforced server-side before any Google API write call (`ERR_AGENT_PERMISSION_DENIED`).
- **Native `@drive` Context Provider**: Type `@drive` directly in Paseo's chat composer to search and attach Drive files into the conversation context.
- **Remote-friendly**: Remote-server users can paste the browser callback URL into Paseo, or configure a fixed loopback port with SSH port forwarding.
- **Service Account support**: Paste a Service Account JSON for permanent access to shared team folders / shared drives.
- **12 Agent tools**: `google_docs_list`, `google_docs_read`, `google_docs_save`, `google_docs_append`, `google_docs_create`, `google_docs_comments`, `google_docs_comment_add`, `google_docs_revisions`, `google_sheets_save`, `google_slides_save`, `google_slides_add`, `google_drive_share`.
- **Full bilingual UI & error i18n** (Chinese / English, automatic or manual) across client & server errors, with zero native npm runtime dependencies.

## Installation

From `plugins.paseo.sh`, or install locally / from Git:

```bash
paseo plugin install /path/to/paseo-google-docs
paseo plugin install git:yuyang-lion/paseo-google-docs
```

## OAuth 2.0 Setup (3 Steps, One-Time)

1. In [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), create an **OAuth client ID** of type **Desktop app** and download the JSON. Enable **Google Drive API**, **Google Docs API**, and **Google Sheets API**.
2. On the **OAuth consent screen**, add your Gmail address under **Test users** (or publish the app).
3. In Paseo open **Google Docs**, click **Sign in**, paste the downloaded JSON the first time, then finish sign-in in the system browser. Paseo automatically applies the default folder mapping when available.

### Remote server / Broker / SSH forwarding

If Paseo's server runs remotely (for example on Linux while the Paseo app is on macOS):

- **Zero-config (Desktop OAuth client)**: After Google redirects to `127.0.0.1`, press `Cmd+L, Cmd+C` in Chrome and switch back to Paseo — Paseo automatically captures the matching `state+code` callback URL from the clipboard and completes sign-in (or click **"Paste from clipboard & finish"** / paste to auto-submit).
- **Zero-error automatic (Stateless OAuth Broker)**: Deploy the included zero-dependency [`broker/`](./broker/README.md) (Cloudflare Workers or standalone Node.js) and set **OAuth Broker URL** in **Settings → Google Docs → Accounts → Advanced** (or `PASEO_GDOCS_OAUTH_BROKER_URL`).
- **Reverse proxy / Tunnel**: Set **Custom Public HTTPS Callback URL** (`oauthCallbackUrl`) or upload a Google **Web application** OAuth Client JSON.
- **SSH port forwarding**: Set **OAuth Loopback Port** (e.g. `53682`) and forward it: `ssh -L 53682:127.0.0.1:53682 user@remote-host`.

## Service Account Setup

1. In Google Cloud Console enable **Google Drive API**, **Google Docs API**, and **Google Sheets API**.
2. Create a **Service Account** under **IAM & Admin → Service Accounts**, then create a JSON key.
3. In Paseo **Settings → Plugins → Google Docs**, paste the JSON and click **Verify & Save JSON**.
4. Share the target Google Drive folder(s) with the displayed service account email (**Editor** for read/write, **Viewer** for read-only).

> Note: Google no longer grants personal Drive storage quota to Service Accounts for creating new files. Use a personal Google OAuth 2.0 account to create files in My Drive, or use a Google Workspace shared drive.

## Agent Tools

When enabled in settings, interactive Paseo Agents can call:

- `google_docs_list` — list/search Drive folders and all Drive file types
- `google_docs_read` — read Docs, Sheets (Markdown + tabs), Slides, and Markdown files
- `google_docs_save` — save text/Markdown content and optional title to Docs or `.md` files (with optimistic locking & rich-content guard)
- `google_docs_append` — losslessly append styled Markdown sections to Docs (preserving images/tables/equations) or `.md` files
- `google_docs_create` — create new Docs, Sheets, Slides, or `.md` files
- `google_docs_comments` — list comments and replies
- `google_docs_comment_add` — post a new review comment, reply to an existing comment, or resolve/reopen it
- `google_docs_revisions` — inspect version history (revision IDs, timestamps, editors, sizes) for any Drive file
- `google_sheets_save` — write a 2D matrix of cell values/formulas into a Sheet tab
- `google_slides_save` — update title, body, and speaker notes on a Slide page
- `google_slides_add` — add a new Slide page with optional title and body
- `google_drive_share` — list, invite/grant (`user` or `anyone`), or remove Google Drive sharing permissions

## Privacy & Security

- No third-party runtime npm dependencies; all API requests run on your Paseo server using Node.js standard library modules.
- OAuth tokens, Service Account keys, and OAuth client secrets are stored locally on the server with `0600` permissions and are never committed or uploaded by the plugin.
- The OAuth loopback server binds strictly to `127.0.0.1`, validates `state`, and uses PKCE `S256`. The plugin never reads or records your Google password.

## License

MIT
