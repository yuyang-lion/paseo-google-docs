export type GDocsErrorCode =
  | "ERR_OAUTH_CLIENT_INVALID"
  | "ERR_OAUTH_CLIENT_NOT_FOUND"
  | "ERR_OAUTH_EXPIRED"
  | "ERR_OAUTH_TOKEN_MISSING"
  | "ERR_OAUTH_CALLBACK_EMPTY"
  | "ERR_OAUTH_CALLBACK_INVALID_URL"
  | "ERR_OAUTH_PROVIDER_ERROR"
  | "ERR_OAUTH_STATE_MISMATCH"
  | "ERR_OAUTH_CODE_MISSING"
  | "ERR_OAUTH_PORT_IN_USE"
  | "ERR_OAUTH_PORT_UNKNOWN"
  | "ERR_OAUTH_SESSION_EXPIRED"
  | "ERR_OAUTH_SESSION_ENDED"
  | "ERR_SA_INVALID"
  | "ERR_SA_NOT_FOUND"
  | "ERR_SA_STORAGE_QUOTA"
  | "ERR_SIGNED_OUT"
  | "ERR_NO_CREDENTIALS"
  | "ERR_INVALID_JSON"
  | "ERR_DOC_RICH_CONTENT_GUARD"
  | "ERR_DOC_REVISION_CONFLICT"
  | "ERR_INLINE_SAVE_UNSUPPORTED"
  | "ERR_SLIDE_NOT_FOUND"
  | "ERR_PREVIEW_TOO_LARGE"
  | "ERR_API_DISABLED"
  | "ERR_FOLDER_NAME_REQUIRED"
  | "ERR_FILE_ID_REQUIRED"
  | "ERR_RENAME_NAME_REQUIRED"
  | "ERR_COMMENT_CONTENT_REQUIRED"
  | "ERR_COMMENT_ID_REQUIRED"
  | "ERR_UPLOAD_TOO_LARGE"
  | "ERR_UPLOAD_NAME_REQUIRED"
  | "ERR_MOVE_INVALID_TARGET"
  | "ERR_SLIDE_DELETE_LAST"
  | "ERR_SHARE_EMAIL_REQUIRED"
  | "ERR_PERMISSION_ID_REQUIRED"
  | "ERR_EXPORT_TOO_LARGE"
  | "ERR_EXPORT_UNSUPPORTED"
  | "ERR_SHEET_TAB_TITLE_REQUIRED"
  | "ERR_SHEET_DELETE_LAST"
  | "ERR_ACCOUNT_NOT_FOUND"
  | "ERR_AGENT_PERMISSION_DENIED"
  | "ERR_OAUTH_BROKER_INVALID_URL"
  | "ERR_OAUTH_BROKER_REQUEST_FAILED"
  | "ERR_OAUTH_CALLBACK_URL_INVALID";

export type GDocsErrorParams = Record<string, string | number | boolean | null>;

export const GDOCS_ERROR_FALLBACKS: Record<GDocsErrorCode, string> = {
  ERR_OAUTH_CLIENT_INVALID:
    "Invalid OAuth client JSON: missing client_id or client_secret.",
  ERR_OAUTH_CLIENT_NOT_FOUND: "OAuth client JSON not found at {path}.",
  ERR_OAUTH_EXPIRED:
    "Google OAuth login has expired or been revoked. Please sign in again.",
  ERR_OAUTH_TOKEN_MISSING:
    "Google token response did not include an access token.",
  ERR_OAUTH_CALLBACK_EMPTY:
    "Please paste the Google OAuth callback URL or authorization code.",
  ERR_OAUTH_CALLBACK_INVALID_URL:
    "Invalid callback URL. Paste the complete URL from the browser address bar.",
  ERR_OAUTH_PROVIDER_ERROR: "Google authorization failed: {error}",
  ERR_OAUTH_STATE_MISMATCH:
    "OAuth state verification failed. Please start sign-in again.",
  ERR_OAUTH_CODE_MISSING:
    "The callback URL is missing the authorization code. Copy the complete address-bar URL.",
  ERR_OAUTH_PORT_IN_USE:
    "OAuth callback port {port} is already in use. Close the program using it or set the OAuth loopback port to 0 in settings.",
  ERR_OAUTH_PORT_UNKNOWN:
    "Unable to determine the OAuth loopback server port.",
  ERR_OAUTH_SESSION_EXPIRED:
    "The OAuth sign-in session does not exist or has expired. Please start sign-in again.",
  ERR_OAUTH_SESSION_ENDED:
    "The current OAuth sign-in session has already ended. Please start sign-in again.",
  ERR_SA_INVALID:
    'Invalid Service Account JSON: requires "type": "service_account", "client_email", and "private_key".',
  ERR_SA_NOT_FOUND:
    "Service Account JSON not found or invalid at {path}.",
  ERR_SA_STORAGE_QUOTA:
    "Service Accounts do not have personal Drive storage quota. Sign out and sign in with a personal Google account (OAuth 2.0), or create files in a shared Google Workspace drive.",
  ERR_SIGNED_OUT: "Google account is signed out. Please sign in again.",
  ERR_NO_CREDENTIALS:
    "No Google credentials found. Sign in with Google OAuth 2.0 or paste your Service Account JSON in Settings → Google Docs.",
  ERR_INVALID_JSON:
    "Invalid JSON format. Please paste the complete JSON downloaded from Google Cloud Console.",
  ERR_DOC_RICH_CONTENT_GUARD:
    "This document contains rich content that Markdown overwrite cannot preserve ({images} images, {tables} tables, {equations} equations, {other} other elements). Confirm force overwrite or edit it in Google Docs.",
  ERR_DOC_REVISION_CONFLICT:
    "The document has changed in the cloud since it was loaded. Reload the latest version or overwrite the cloud copy.",
  ERR_INLINE_SAVE_UNSUPPORTED:
    "Inline plain-text save is supported for Google Docs and Markdown (.md) files. For {kind}, edit directly in the embedded Google native page.",
  ERR_SLIDE_NOT_FOUND:
    "The slide page could not be found. It may have been deleted or the link updated.",
  ERR_PREVIEW_TOO_LARGE:
    "This file is too large to preview inline.",
  ERR_API_DISABLED: "The {service} API is disabled for this Google Cloud project.",
  ERR_FOLDER_NAME_REQUIRED: "Folder name is required.",
  ERR_FILE_ID_REQUIRED: "fileId is required.",
  ERR_RENAME_NAME_REQUIRED: "New file name is required for rename.",
  ERR_COMMENT_CONTENT_REQUIRED: "Comment content is required.",
  ERR_COMMENT_ID_REQUIRED: "commentId is required.",
  ERR_UPLOAD_TOO_LARGE: "File is too large to upload (maximum 10 MB).",
  ERR_UPLOAD_NAME_REQUIRED: "File name is required for upload.",
  ERR_MOVE_INVALID_TARGET: "Cannot move a file or folder into itself.",
  ERR_SLIDE_DELETE_LAST: "A presentation must keep at least one slide.",
  ERR_SHARE_EMAIL_REQUIRED: "Email address is required when sharing with a specific user.",
  ERR_PERMISSION_ID_REQUIRED: "permissionId is required.",
  ERR_EXPORT_TOO_LARGE: "Exported file exceeds the 10 MB size limit.",
  ERR_EXPORT_UNSUPPORTED: "This file type cannot be exported in the selected format.",
  ERR_SHEET_TAB_TITLE_REQUIRED: "Worksheet name is required.",
  ERR_SHEET_DELETE_LAST: "A spreadsheet must keep at least one worksheet.",
  ERR_ACCOUNT_NOT_FOUND: "The selected Google account was not found.",
  ERR_AGENT_PERMISSION_DENIED:
    'Permission "{permission}" is disabled in Google Docs & Drive → Permissions. Enable it in settings to allow the Agent to run this action.',
  ERR_OAUTH_BROKER_INVALID_URL:
    "Invalid OAuth Broker URL. Use an https:// URL (or http://127.0.0.1 / http://localhost for local development).",
  ERR_OAUTH_BROKER_REQUEST_FAILED: "OAuth Broker request failed: {error}",
  ERR_OAUTH_CALLBACK_URL_INVALID:
    "Invalid OAuth callback URL. Use an https:// URL or http://127.0.0.1 / http://localhost.",
};

const CODED_ERROR_PATTERN = /^\[GDOCS_ERR:([A-Z0-9_]+)(?:\|([^\]]*))?\]\s*([\s\S]*)$/;

export interface CodedError extends Error {
  code: GDocsErrorCode;
  params: GDocsErrorParams;
}

function applyFallbackParams(template: string, params?: GDocsErrorParams): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key: string) => {
    if (!(key in params)) return match;
    const value = params[key];
    return value === null || value === undefined ? "" : String(value);
  });
}

export function createCodedError(
  code: GDocsErrorCode,
  params?: GDocsErrorParams,
  fallback?: string,
): CodedError {
  const cleanParams: GDocsErrorParams = {};
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (value !== undefined) cleanParams[key] = value;
    }
  }
  const hasParams = Object.keys(cleanParams).length > 0;
  let serializedParams = "";
  if (hasParams) {
    try {
      serializedParams = `|${JSON.stringify(cleanParams)}`;
    } catch {
      serializedParams = "";
    }
  }
  const template = fallback ?? GDOCS_ERROR_FALLBACKS[code] ?? code;
  const message = `[GDOCS_ERR:${code}${serializedParams}] ${applyFallbackParams(template, cleanParams)}`;
  const error = new Error(message) as CodedError;
  error.code = code;
  error.params = cleanParams;
  return error;
}

export interface ParsedCodedError {
  code: GDocsErrorCode;
  params: GDocsErrorParams;
  fallbackMessage: string;
}

export function parseCodedError(errOrMessage: unknown): ParsedCodedError | null {
  const message =
    errOrMessage instanceof Error
      ? errOrMessage.message
      : typeof errOrMessage === "string"
        ? errOrMessage
        : errOrMessage && typeof errOrMessage === "object" && "message" in errOrMessage
          ? String((errOrMessage as { message?: unknown }).message ?? "")
          : "";
  const match = CODED_ERROR_PATTERN.exec(message);
  if (!match) return null;
  const code = match[1] as GDocsErrorCode;
  let params: GDocsErrorParams = {};
  if (match[2]) {
    try {
      const parsed = JSON.parse(match[2]) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
          if (
            value === null ||
            typeof value === "string" ||
            typeof value === "number" ||
            typeof value === "boolean"
          ) {
            params[key] = value as string | number | boolean | null;
          } else {
            params[key] = String(value);
          }
        }
      }
    } catch {
      params = {};
    }
  }
  return {
    code,
    params,
    fallbackMessage: match[3] ?? "",
  };
}

export function hasErrorCode(err: unknown, code: GDocsErrorCode): boolean {
  return parseCodedError(err)?.code === code;
}
