import type {
  DriveFile,
  DriveSection,
  DriveSortBy,
  DriveSortOrder,
  FileKind,
} from "../shared/rpc";
import { createCodedError } from "../shared/errors";

export const FOLDER_MIME = "application/vnd.google-apps.folder";
export const DOC_MIME = "application/vnd.google-apps.document";
export const SHEET_MIME = "application/vnd.google-apps.spreadsheet";
export const SLIDE_MIME = "application/vnd.google-apps.presentation";
export const MARKDOWN_MIME = "text/markdown";
export const PDF_MIME = "application/pdf";

export interface RawDriveFile {
  id: string;
  name?: string;
  mimeType?: string;
  modifiedTime?: string;
  headRevisionId?: string;
  webViewLink?: string;
  parents?: string[];
  owners?: Array<{ emailAddress?: string; displayName?: string }>;
  size?: string | number;
  starred?: boolean;
  shared?: boolean;
}

export const DRIVE_FILE_FIELDS =
  "id,name,mimeType,modifiedTime,headRevisionId,webViewLink,parents,owners(displayName,emailAddress),size,starred,shared";

export const DRIVE_FILES_FIELDS = `nextPageToken,files(${DRIVE_FILE_FIELDS})`;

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

const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".avif"];
const OFFICE_EXTENSIONS = [".docx", ".doc", ".xlsx", ".xls", ".pptx", ".ppt"];

function hasExtension(lowerName: string, extensions: string[]): boolean {
  return extensions.some((ext) => lowerName.endsWith(ext));
}

export function isOfficeMime(mimeType: string): boolean {
  const mime = mimeType.toLowerCase();
  return (
    mime.startsWith("application/vnd.openxmlformats-officedocument.") ||
    mime === "application/msword" ||
    mime === "application/vnd.ms-excel" ||
    mime === "application/vnd.ms-powerpoint"
  );
}

export function classifyFileKind(mimeType: string, name: string): FileKind {
  const mime = (mimeType ?? "").toLowerCase();
  const lowerName = (name ?? "").toLowerCase();
  if (mime === FOLDER_MIME) return "folder";
  if (mime === DOC_MIME) return "doc";
  if (mime === SHEET_MIME) return "sheet";
  if (mime === SLIDE_MIME) return "slide";
  if (
    mime === MARKDOWN_MIME ||
    mime === "text/x-markdown" ||
    lowerName.endsWith(".md") ||
    lowerName.endsWith(".markdown")
  ) {
    return "markdown";
  }
  if (mime === PDF_MIME || lowerName.endsWith(".pdf")) {
    return "pdf";
  }
  if (mime.startsWith("image/") || hasExtension(lowerName, IMAGE_EXTENSIONS)) {
    return "image";
  }
  if (isOfficeMime(mime) || hasExtension(lowerName, OFFICE_EXTENSIONS)) {
    return "office";
  }
  return "other";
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
  fileKind?:
    | "all"
    | "doc"
    | "sheet"
    | "slide"
    | "markdown"
    | "pdf"
    | "image"
    | "office"
    | "other"
    | "folder";
  isServiceAccount?: boolean;
  pageSize?: number;
  omitRootParent?: boolean;
  sortBy?: DriveSortBy;
  sortOrder?: DriveSortOrder;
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

  const typeClauseMap: Record<string, string | undefined> = {
    folder: `mimeType = '${FOLDER_MIME}'`,
    all: undefined,
    doc: `mimeType = '${DOC_MIME}'`,
    sheet: `mimeType = '${SHEET_MIME}'`,
    slide: `mimeType = '${SLIDE_MIME}'`,
    markdown: `(mimeType = '${MARKDOWN_MIME}' or mimeType = 'text/x-markdown' or name contains '.md')`,
    pdf: `(mimeType = '${PDF_MIME}' or name contains '.pdf')`,
    image: `(mimeType contains 'image/' or name contains '.png' or name contains '.jpg' or name contains '.jpeg' or name contains '.gif' or name contains '.webp' or name contains '.svg' or name contains '.bmp' or name contains '.avif')`,
    office: `(mimeType contains 'officedocument' or mimeType = 'application/msword' or mimeType = 'application/vnd.ms-excel' or mimeType = 'application/vnd.ms-powerpoint' or name contains '.docx' or name contains '.doc' or name contains '.xlsx' or name contains '.xls' or name contains '.pptx' or name contains '.ppt')`,
    other: `not mimeType contains 'vnd.google-apps' and not mimeType contains 'officedocument' and not mimeType = '${FOLDER_MIME}' and not mimeType = '${PDF_MIME}' and not mimeType contains 'image/' and not mimeType = '${MARKDOWN_MIME}' and not mimeType = 'text/x-markdown'`,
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

  const typeClause = Object.prototype.hasOwnProperty.call(typeClauseMap, filterKind)
    ? typeClauseMap[filterKind]
    : typeClauseMap.all;
  if (typeClause) clauses.push(typeClause);
  if (queryText) {
    const escaped = escapeDriveQueryValue(queryText);
    clauses.push(`(name contains '${escaped}' or fullText contains '${escaped}')`);
  }

  let orderBy =
    section === "recent" ? "viewedByMeTime desc, modifiedTime desc" : "folder,modifiedTime desc";
  const sortBy = input.sortBy;
  if (sortBy) {
    const direction = input.sortOrder === "asc" ? "" : " desc";
    const driveField =
      sortBy === "name" ? "name" : sortBy === "size" ? "quotaBytesUsed" : "modifiedTime";
    orderBy = `folder,${driveField}${direction}`;
  }
  // Google Drive API v3 rejects `orderBy` whenever `q` contains `fullText contains` (HTTP 403).
  if (queryText) {
    orderBy = "";
  }

  return {
    section,
    q: clauses.join(" and "),
    orderBy,
    pageSize,
    fields: DRIVE_FILES_FIELDS,
  };
}

export const SERVICE_ACCOUNT_QUOTA_MESSAGE = createCodedError("ERR_SA_STORAGE_QUOTA").message;

export function friendlyDriveCreateError(error: unknown): Error {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (
    /Service Accounts do not have storage quota/i.test(message) ||
    /storageQuotaExceeded/i.test(message)
  ) {
    return createCodedError("ERR_SA_STORAGE_QUOTA");
  }
  return error instanceof Error ? error : new Error(message);
}
