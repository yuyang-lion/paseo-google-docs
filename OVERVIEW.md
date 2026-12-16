Google Docs brings your Google Drive documents directly into Paseo so you and your coding agents can read, review, edit, and create docs without leaving your workspace.

## What you can do

- **Open Google Docs anywhere in Paseo**: Launch from the left sidebar, the workspace **Google Docs** panel, Command Center (`Open Google Docs`), or `/gdocs`.
- **Browse & search**: Filter by shared Drive folders and search across document titles and full text.
- **Read & edit inline**: Switch between formatted Markdown preview and live editing, rename titles, save changes directly back to Google Docs, inspect document comments and replies, or jump to the original Google Docs tab in one click.
- **Create docs directly in your Drive folder**: Create new Google Docs inside any shared folder so they appear immediately in your Google Drive.
- **Built-in agent tools**: Optionally attaches `google_docs_list`, `google_docs_read`, `google_docs_save`, `google_docs_create`, and `google_docs_comments` to every interactive Paseo agent.

## Authentication (Zero Re-Login)

Configure credentials directly in **Settings → Plugins → Google Docs**:

1. **Service Account JSON (Recommended — never expires)**: Paste your Google Cloud Service Account JSON in Settings and share any target Google Drive folder or document with the service account email. Works across macOS, Windows, and Linux with zero browser re-authentication.
2. **OAuth 2.0 (Optional)**: Paste your OAuth client JSON, open the generated authorization URL once, and paste back the redirect code to store a persistent refresh token.

## Security & Architecture

- Pure Node.js runtime with zero third-party npm runtime dependencies (`node:crypto` RS256 signing and native `HTTP_PROXY` / `HTTPS_PROXY` support).
- Private keys and tokens are stored locally on the daemon host with `0600` file permissions and are never synced in plaintext.
