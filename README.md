# Paseo Plugin: Google Docs

Browse, preview, edit, comment-inspect, and create **Google Docs** directly inside [Paseo](https://paseo.sh), with zero-dependency cross-platform Node.js runtime and built-in tools for all Paseo agents.

## Features

- **Native Paseo UI**: Sidebar shortcut, full-screen workbench, workspace/explorer panel, `/gdocs` slash command, and Command Center actions.
- **Read & Edit**: Formatted Markdown preview, inline text & title editing with atomic Google Docs `batchUpdate` saves, comments & replies drawer, and one-click external link open.
- **Create in Shared Folders**: Create new Google Docs directly inside your shared Drive folders so they appear immediately in your Google Drive.
- **Permanent Auth (No Re-Login)**:
  - **Service Account JSON (Recommended)**: Pure `node:crypto` RS256 JWT auth — never expires, works on headless servers and desktops alike.
  - **OAuth 2.0**: Built-in headless authorization flow with persistent refresh tokens.
- **Cross-Platform & Proxy-Aware**: Pure Node.js standard library (`node:crypto`, `node:http`, `node:https`, `node:tls`) with native `HTTP_PROXY` / `HTTPS_PROXY` CONNECT tunneling support on macOS, Windows, and Linux.
- **Automatic Agent Tools**: Optionally exposes `google_docs_list`, `google_docs_read`, `google_docs_save`, `google_docs_create`, and `google_docs_comments` to interactive Paseo agents.

## Installation

Install directly from a local directory or Git repository:

```bash
paseo plugin install /path/to/paseo-google-docs
```

Or from GitHub:

```bash
paseo plugin install git:yuyang-lion/paseo-google-docs
```

## Quick Setup (2 Minutes, Permanent Auth)

1. In [Google Cloud Console](https://console.cloud.google.com/), enable **Google Docs API** and **Google Drive API**.
2. Create a **Service Account** under **IAM & Admin → Service Accounts**, then go to **Keys → Add Key → Create new key → JSON**.
3. In Paseo, open **Settings → Plugins → Google Docs**, paste the downloaded JSON, and click **Verify & Save JSON**.
4. Copy the displayed Service Account email and share any target Google Drive folder (e.g. `My Drive > my-project`) with it (**Editor** for read/write, **Viewer** for read-only).

## License

MIT
