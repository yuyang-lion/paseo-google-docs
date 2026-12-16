import type { DriveFile, DriveSection, FileKind } from "../shared/rpc";

export const FOLDER_MIME = "application/vnd.google-apps.folder";
export const DOC_MIME = "application/vnd.google-apps.document";
export const SHEET_MIME = "application/vnd.google-apps.spreadsheet";
export const SLIDE_MIME = "application/vnd.google-apps.presentation";
export const MARKDOWN_MIME = "text/markdown";

export interface RawDriveFile {
  id: string;
  name?: string;
  mimeType?: string;
  modifiedTime?: string;
  webViewLink?: string;
  parents?: string[];
  owners?: Array<{ emailAddress?: string; displayName?: string }>;
  size?: string | number;
  starred?: boolean;
  shared?: boolean;
}

export const DRIVE_FILE_FIELDS =
  "id,name,mimeType,modifiedTime,webViewLink,parents,owners(displayName,emailAddress),size,starred,shared";

const DRIVE_FILES_FIELDS = `files(${DRIVE_FILE_FIELDS})`;

export function extractDocumentId(input: string): string {
  const trimmed = input.trim();
  const patterns = [
    /\/document\/d\/([a-zA-Z0-9_-]+)/,
    /\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/,
    /\/presentation\/d\/([a-zA-Z0-9_-]+)/,
    /\/file\/d\/([a-zA-Z0-9_-]+)/,
    /[?&]id=([a-zA-Z0-9_-]+)/,
  ];
  for (const pat of patterns) {
    const match = trimmed.match(pat);
    if (match?.[1]) return match[1];
  }
  return trimmed;
}

export function classifyFileKind(mimeType: string, name: string): FileKind {
  if (mimeType === FOLDER_MIME) return "folder";
  if (mimeType === DOC_MIME) return "doc";
  if (mimeType === SHEET_MIME) return "sheet";
  if (mimeType === SLIDE_MIME) return "slide";
  if (
    mimeType === MARKDOWN_MIME ||
    mimeType === "text/x-markdown" ||
    name.toLowerCase().endsWith(".md") ||
    name.toLowerCase().endsWith(".markdown")
  ) {
    return "markdown";
  }
  return "doc";
}

export function buildUrls(id: string, kind: FileKind, fallbackWebLink?: string) {
  if (kind === "doc") {
    const edit = `https://docs.google.com/document/d/${id}/edit`;
    return {
      webViewLink: fallbackWebLink || edit,
      embedUrl: `${edit}?embedded=true`,
      embedMinimalUrl: `${edit}?rm=minimal&embedded=true`,
    };
  }
  if (kind === "sheet") {
    const edit = `https://docs.google.com/spreadsheets/d/${id}/edit`;
    return {
      webViewLink: fallbackWebLink || edit,
      embedUrl: edit,
      embedMinimalUrl: `${edit}?rm=minimal`,
    };
  }
  if (kind === "slide") {
    const edit = `https://docs.google.com/presentation/d/${id}/edit`;
    return {
      webViewLink: fallbackWebLink || edit,
      embedUrl: edit,
      embedMinimalUrl: `${edit}?rm=minimal`,
    };
  }
  if (kind === "folder") {
    const url = fallbackWebLink || `https://drive.google.com/drive/folders/${id}`;
    return { webViewLink: url, embedUrl: url, embedMinimalUrl: url };
  }
  const view = fallbackWebLink || `https://drive.google.com/file/d/${id}/view`;
  const preview = `https://drive.google.com/file/d/${id}/preview`;
  return {
    webViewLink: view,
    embedUrl: preview,
    embedMinimalUrl: preview,
  };
}

export function normalizeDriveFile(raw: RawDriveFile): DriveFile {
  const mimeType = raw.mimeType ?? "";
  const name = raw.name ?? "Untitled";
  const fileKind = classifyFileKind(mimeType, name);
  const urls = buildUrls(raw.id, fileKind, raw.webViewLink);
  const owner = raw.owners?.[0];
  const parsedSize =
    raw.size === undefined || raw.size === null || raw.size === "" ? Number.NaN : Number(raw.size);
  return {
    id: raw.id,
    name,
    mimeType,
    fileKind,
    isFolder: fileKind === "folder",
    modifiedTime: raw.modifiedTime ?? null,
    webViewLink: urls.webViewLink,
    embedUrl: urls.embedUrl,
    embedMinimalUrl: urls.embedMinimalUrl,
    parents: raw.parents ?? [],
    ownerEmail: owner?.emailAddress ?? null,
    ownerName: owner?.displayName ?? null,
    size: Number.isFinite(parsedSize) ? parsedSize : null,
    starred: Boolean(raw.starred),
    shared: Boolean(raw.shared),
  };
}

export interface BuildDriveListQueryInput {
  section?: DriveSection;
  folderId?: string;
  query?: string;
  fileKind?: "all" | "doc" | "sheet" | "slide" | "markdown" | "folder";
  isServiceAccount?: boolean;
  pageSize?: number;
  omitRootParent?: boolean;
}

export interface BuiltDriveListQuery {
  section: DriveSection;
  q: string;
  orderBy: string;
  pageSize: number;
  fields: string;
}

export function escapeDriveQueryValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
}

export function buildDriveListQuery(input: BuildDriveListQueryInput = {}): BuiltDriveListQuery {
  const section: DriveSection = input.section ?? "my-drive";
  const folderId = (input.folderId ?? "").trim();
  const queryText = (input.query ?? "").trim();
  const filterKind = input.fileKind ?? "all";
  const pageSize = Math.min(Math.max(input.pageSize ?? 80, 1), 100);

  const typeClauseMap: Record<string, string> = {
    folder: `mimeType = '${FOLDER_MIME}'`,
    all: `(mimeType = '${FOLDER_MIME}' or mimeType = '${DOC_MIME}' or mimeType = '${SHEET_MIME}' or mimeType = '${SLIDE_MIME}' or mimeType = '${MARKDOWN_MIME}' or mimeType = 'text/x-markdown' or name contains '.md')`,
    doc: `mimeType = '${DOC_MIME}'`,
    sheet: `mimeType = '${SHEET_MIME}'`,
    slide: `mimeType = '${SLIDE_MIME}'`,
    markdown: `(mimeType = '${MARKDOWN_MIME}' or mimeType = 'text/x-markdown' or name contains '.md')`,
  };

  const clauses: string[] = [];
  if (section === "trash") {
    clauses.push("trashed = true");
  } else if (section === "starred") {
    clauses.push("trashed = false", "starred = true");
  } else if (section === "shared") {
    clauses.push("trashed = false", "sharedWithMe = true");
  } else if (section === "recent") {
    clauses.push("trashed = false", `mimeType != '${FOLDER_MIME}'`);
  } else {
    clauses.push("trashed = false");
    if (folderId) {
      clauses.push(`'${escapeDriveQueryValue(folderId)}' in parents`);
    } else if (!input.isServiceAccount && !input.omitRootParent) {
      clauses.push("'root' in parents");
    }
  }

  clauses.push(typeClauseMap[filterKind] ?? typeClauseMap.all!);
  if (queryText) {
    const escaped = escapeDriveQueryValue(queryText);
    clauses.push(`(name contains '${escaped}' or fullText contains '${escaped}')`);
  }

  return {
    section,
    q: clauses.join(" and "),
    orderBy: section === "recent" ? "viewedByMeTime desc, modifiedTime desc" : "folder,modifiedTime desc",
    pageSize,
    fields: DRIVE_FILES_FIELDS,
  };
}

export const SERVICE_ACCOUNT_QUOTA_MESSAGE =
  "当前为 Service Account（服务账号）模式，Google 不再为服务账号提供个人 Drive 新建配额（仅可编辑已有共享文档，或在 Google Workspace 共享云端硬盘中新建）。请点击右上角头像退出，切换为个人 Google 账号（OAuth 2.0）登录即可正常新建文件。";

export function friendlyDriveCreateError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (
    /Service Accounts do not have storage quota/i.test(message) ||
    /storageQuotaExceeded/i.test(message)
  ) {
    return new Error(SERVICE_ACCOUNT_QUOTA_MESSAGE);
  }
  return error instanceof Error ? error : new Error(message);
}
