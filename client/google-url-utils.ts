export type GooglePageKind =
  | "auth"
  | "drive"
  | "doc"
  | "sheet"
  | "slide"
  | "form"
  | "other";

export const DEFAULT_DRIVE_HOME_URL = "https://drive.google.com/drive/my-drive";

export const DOCS_WORKSPACE_PATH_RE =
  /^\/(?:document|spreadsheets|presentation|forms)(?:\/u\/\d+)?\/(?:d\/[^/?#]+|create(?:\/|$))/;
export const DRIVE_FILE_PATH_RE = /^\/file(?:\/u\/\d+)?\/d\/[^/?#]+/;

const AUTH_HOSTS = new Set([
  "accounts.google.com",
  "accounts.youtube.com",
  "myaccount.google.com",
  "gds.google.com",
  "consent.google.com",
  "workspace.google.com",
]);

function parseHttpsUrl(url: string): URL | null {
  try {
    const parsed = new URL(String(url ?? "").trim());
    if (parsed.protocol !== "https:") return null;
    return parsed;
  } catch {
    return null;
  }
}

export function isGoogleAuthUrl(url: string): boolean {
  const parsed = parseHttpsUrl(url);
  if (!parsed) return false;
  return AUTH_HOSTS.has(parsed.hostname.toLowerCase());
}

export function classifyGoogleUrl(url: string): GooglePageKind {
  const parsed = parseHttpsUrl(url);
  if (!parsed) return "other";
  const host = parsed.hostname.toLowerCase();
  if (AUTH_HOSTS.has(host)) return "auth";
  if (host === "drive.google.com") return "drive";
  if (host === "docs.google.com") {
    if (/^\/document(\/|$)/.test(parsed.pathname)) return "doc";
    if (/^\/spreadsheets(\/|$)/.test(parsed.pathname)) return "sheet";
    if (/^\/presentation(\/|$)/.test(parsed.pathname)) return "slide";
    if (/^\/forms(\/|$)/.test(parsed.pathname)) return "form";
  }
  return "other";
}

export function isInterceptableWorkspaceDocUrl(url: string): boolean {
  const parsed = parseHttpsUrl(url);
  if (!parsed) return false;
  const host = parsed.hostname.toLowerCase();
  if (host === "docs.google.com") {
    return DOCS_WORKSPACE_PATH_RE.test(parsed.pathname);
  }
  if (host === "drive.google.com") {
    if (DRIVE_FILE_PATH_RE.test(parsed.pathname)) return true;
    if (parsed.pathname === "/open" || parsed.pathname === "/open/") {
      const id = parsed.searchParams.get("id");
      return Boolean(id && id.trim());
    }
  }
  return false;
}

export function sanitizeDriveHomeUrl(raw: string): string {
  const parsed = parseHttpsUrl(raw);
  if (!parsed) return DEFAULT_DRIVE_HOME_URL;
  if (parsed.username || parsed.password) return DEFAULT_DRIVE_HOME_URL;
  const host = parsed.hostname.toLowerCase();
  if (host !== "drive.google.com" && host !== "docs.google.com") {
    return DEFAULT_DRIVE_HOME_URL;
  }
  return String(raw).trim();
}

export function formatCompactHostLabel(url: string): string {
  const parsed = parseHttpsUrl(url);
  if (!parsed) return "未连接";
  return parsed.hostname.toLowerCase().replace(/^www\./, "");
}

export function extractWorkspaceDocId(url: string): string | null {
  const parsed = parseHttpsUrl(url);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase();
  if (host === "docs.google.com") {
    const match =
      /^\/(?:document|spreadsheets|presentation|forms)(?:\/u\/\d+)?\/d\/([^/?#]+)/.exec(
        parsed.pathname,
      );
    return match && match[1] ? decodeURIComponent(match[1]) : null;
  }
  if (host === "drive.google.com") {
    const fileMatch = /^\/file(?:\/u\/\d+)?\/d\/([^/?#]+)/.exec(parsed.pathname);
    if (fileMatch && fileMatch[1]) return decodeURIComponent(fileMatch[1]);
    if (parsed.pathname === "/open" || parsed.pathname === "/open/") {
      const id = parsed.searchParams.get("id")?.trim();
      return id || null;
    }
  }
  return null;
}
