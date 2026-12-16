import type { CreatableFileKind, DocComment, DriveFile, DriveSection, FileKind, SheetTab } from "../shared/rpc";
import type { GoogleAuthManager } from "./google-auth";
import { httpRequest } from "./http-client";

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const DOCS_API = "https://docs.googleapis.com/v1";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";

const FOLDER_MIME = "application/vnd.google-apps.folder";
const DOC_MIME = "application/vnd.google-apps.document";
const SHEET_MIME = "application/vnd.google-apps.spreadsheet";
const SLIDE_MIME = "application/vnd.google-apps.presentation";
const MARKDOWN_MIME = "text/markdown";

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

interface DocsParagraphElement {
  textRun?: { content?: string };
}

interface DocsStructuralElement {
  endIndex?: number;
  paragraph?: {
    paragraphStyle?: { namedStyleType?: string };
    elements?: DocsParagraphElement[];
  };
  table?: {
    tableRows?: Array<{
      tableCells?: Array<{
        content?: DocsStructuralElement[];
      }>;
    }>;
  };
}

interface RawGoogleDoc {
  documentId?: string;
  title?: string;
  revisionId?: string;
  body?: { content?: DocsStructuralElement[] };
}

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

function classifyFileKind(mimeType: string, name: string): FileKind {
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

function buildUrls(id: string, kind: FileKind, fallbackWebLink?: string) {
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
  // Markdown / regular Drive file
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

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i += 1) {
    const ch = csvText[i]!;
    const next = csvText[i + 1];
    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && next === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function rowsToMarkdownTable(rows: string[][]): string {
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim().length > 0));
  if (nonEmpty.length === 0) return "（空白表格）";

  const colCount = Math.max(...nonEmpty.map((r) => r.length), 1);
  const escapeCell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ").trim();
  const header = nonEmpty[0]!;
  const headerCells = Array.from({ length: colCount }, (_, idx) => escapeCell(header[idx] ?? `Col ${idx + 1}`));
  const lines = [
    `| ${headerCells.join(" | ")} |`,
    `| ${headerCells.map(() => "---").join(" | ")} |`,
  ];
  for (const dataRow of nonEmpty.slice(1, 200)) {
    const cells = Array.from({ length: colCount }, (_, idx) => escapeCell(dataRow[idx] ?? ""));
    lines.push(`| ${cells.join(" | ")} |`);
  }
  return lines.join("\n");
}

function parseCsvToMarkdownTable(csvText: string): string {
  return rowsToMarkdownTable(parseCsvRows(csvText));
}

export function extractPlainText(doc: RawGoogleDoc): string {
  const parts: string[] = [];
  for (const el of doc.body?.content ?? []) {
    if (el.paragraph) {
      for (const pe of el.paragraph.elements ?? []) {
        if (pe.textRun?.content) parts.push(pe.textRun.content);
      }
    } else if (el.table) {
      for (const row of el.table.tableRows ?? []) {
        const rowCells: string[] = [];
        for (const cell of row.tableCells ?? []) {
          const cellParts: string[] = [];
          for (const cel of cell.content ?? []) {
            for (const pe of cel.paragraph?.elements ?? []) {
              if (pe.textRun?.content) cellParts.push(pe.textRun.content.trim());
            }
          }
          rowCells.push(cellParts.filter(Boolean).join(" "));
        }
        parts.push(`${rowCells.join("\t")}\n`);
      }
    }
  }
  const joined = parts.join("");
  return joined.endsWith("\n") ? joined.slice(0, -1) : joined;
}

export function extractMarkdownFallback(doc: RawGoogleDoc): string {
  const lines: string[] = [];
  for (const el of doc.body?.content ?? []) {
    if (el.paragraph) {
      const style = el.paragraph.paragraphStyle?.namedStyleType ?? "";
      const text = (el.paragraph.elements ?? [])
        .map((pe) => pe.textRun?.content ?? "")
        .join("")
        .replace(/\n$/, "");
      if (!text) {
        lines.push("");
      } else if (style.startsWith("HEADING_")) {
        const lvl = Number(style.replace("HEADING_", ""));
        const hashes = Number.isFinite(lvl) && lvl >= 1 && lvl <= 6 ? "#".repeat(lvl) : "##";
        lines.push(`${hashes} ${text}`);
      } else {
        lines.push(text);
      }
    }
  }
  return lines.join("\n").trim();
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

export class GoogleDocsApi {
  constructor(private readonly auth: GoogleAuthManager) {}

  private async authHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
    const { accessToken } = await this.auth.getAccessToken();
    return { Authorization: `Bearer ${accessToken}`, ...extra };
  }

  private async getFileMetadata(documentId: string): Promise<RawDriveFile> {
    const headers = await this.authHeaders();
    const params = new URLSearchParams({
      supportsAllDrives: "true",
      fields: DRIVE_FILE_FIELDS,
    });
    const resp = await httpRequest(
      `${DRIVE_API}/files/${encodeURIComponent(documentId)}?${params.toString()}`,
      { headers },
    );
    return JSON.parse(resp.body.toString("utf8")) as RawDriveFile;
  }

  async listFiles(input: {
    query?: string;
    folderId?: string;
    fileKind?: "all" | "doc" | "sheet" | "slide" | "markdown";
    section?: DriveSection;
    pageSize?: number;
  }) {
    const authInfo = await this.auth.getAccessToken();
    const headers = { Authorization: `Bearer ${authInfo.accessToken}` };
    const queryText = (input.query ?? "").trim();
    const folderId = (input.folderId ?? "").trim();
    const filterKind = input.fileKind ?? "all";
    const section: DriveSection = input.section ?? "my-drive";
    const isServiceAccount = authInfo.mode === "service_account";

    const fetchRawFiles = async (built: BuiltDriveListQuery): Promise<RawDriveFile[]> => {
      const params = new URLSearchParams({
        q: built.q,
        pageSize: String(built.pageSize),
        orderBy: built.orderBy,
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        fields: built.fields,
      });
      const resp = await httpRequest(`${DRIVE_API}/files?${params.toString()}`, { headers });
      return (JSON.parse(resp.body.toString("utf8")) as { files?: RawDriveFile[] }).files ?? [];
    };

    let omitRootParent = false;
    let rawFiles = await fetchRawFiles(
      buildDriveListQuery({
        section,
        folderId,
        query: queryText,
        fileKind: filterKind,
        isServiceAccount,
        pageSize: input.pageSize,
      }),
    );

    // OAuth personal accounts may have files outside the Drive root pseudo-parent
    // (e.g. only shared files). Fall back to all accessible non-trashed items.
    if (section === "my-drive" && !folderId && !isServiceAccount && rawFiles.length === 0) {
      omitRootParent = true;
      rawFiles = await fetchRawFiles(
        buildDriveListQuery({
          section,
          folderId,
          query: queryText,
          fileKind: filterKind,
          isServiceAccount,
          pageSize: input.pageSize,
          omitRootParent: true,
        }),
      );
    }

    let rawFolders: RawDriveFile[];
    if (filterKind !== "all") {
      const folderQuery = buildDriveListQuery({
        section,
        folderId,
        query: queryText,
        fileKind: "folder",
        isServiceAccount,
        pageSize: 50,
        omitRootParent,
      });
      rawFolders = await fetchRawFiles(folderQuery);
    } else {
      rawFolders = rawFiles.filter((file) => file.mimeType === FOLDER_MIME);
    }

    const folders = rawFolders.map(normalizeDriveFile);
    const files = rawFiles
      .map(normalizeDriveFile)
      .filter((file) => {
        if (file.isFolder) return false;
        return true;
      });

    return { folders, files };
  }

  async readDocument(rawDocId: string) {
    const headers = await this.authHeaders();
    const documentId = extractDocumentId(rawDocId);
    const meta = await this.getFileMetadata(documentId);
    const mimeType = meta.mimeType ?? DOC_MIME;
    const rawKind = classifyFileKind(mimeType, meta.name ?? "");
    const fileKind: CreatableFileKind = rawKind === "folder" ? "doc" : rawKind;
    const urls = buildUrls(documentId, fileKind, meta.webViewLink);

    if (fileKind === "markdown") {
      const params = new URLSearchParams({ alt: "media", supportsAllDrives: "true" });
      const resp = await httpRequest(
        `${DRIVE_API}/files/${encodeURIComponent(documentId)}?${params.toString()}`,
        { headers },
      );
      const mdText = resp.body.toString("utf8");
      return {
        documentId,
        title: meta.name ?? "Untitled.md",
        fileKind,
        mimeType,
        revisionId: meta.modifiedTime ?? null,
        webViewLink: urls.webViewLink,
        embedUrl: urls.embedUrl,
        embedMinimalUrl: urls.embedMinimalUrl,
        plainText: mdText,
        markdown: mdText,
        editableInline: true,
        charCount: mdText.length,
      };
    }

    if (fileKind === "sheet") {
      // First attempt Google Sheets API v4 (multi-tab + editable cell grid)
      try {
        const metaParams = new URLSearchParams({
          fields: "properties.title,sheets(properties(sheetId,title))",
        });
        const metaResp = await httpRequest(
          `${SHEETS_API}/${encodeURIComponent(documentId)}?${metaParams.toString()}`,
          { headers },
        );
        const ss = JSON.parse(metaResp.body.toString("utf8")) as {
          properties?: { title?: string };
          sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
        };
        const rawSheets = ss.sheets ?? [{ properties: { sheetId: 0, title: "Sheet1" } }];
        const tabs: SheetTab[] = [];

        for (const s of rawSheets.slice(0, 12)) {
          const sTitle = s.properties?.title ?? "Sheet1";
          const sId = s.properties?.sheetId ?? 0;
          const range = encodeURIComponent(`'${sTitle.replace(/'/g, "''")}'!A1:Z200`);
          const valParams = new URLSearchParams({ valueRenderOption: "FORMULA" });
          const valResp = await httpRequest(
            `${SHEETS_API}/${encodeURIComponent(documentId)}/values/${range}?${valParams.toString()}`,
            { headers },
          );
          const valData = JSON.parse(valResp.body.toString("utf8")) as {
            values?: Array<Array<string | number | boolean>>;
          };
          const rows = (valData.values ?? []).map((r) => r.map((c) => String(c ?? "")));
          tabs.push({ title: sTitle, sheetId: sId, rows });
        }

        const firstRows = tabs[0]?.rows ?? [];
        const plainCsv = firstRows.map((r) => r.join(",")).join("\n");
        return {
          documentId,
          title: ss.properties?.title ?? meta.name ?? "Untitled spreadsheet",
          fileKind,
          mimeType,
          revisionId: meta.modifiedTime ?? null,
          webViewLink: urls.webViewLink,
          embedUrl: urls.embedUrl,
          embedMinimalUrl: urls.embedMinimalUrl,
          plainText: plainCsv,
          markdown: rowsToMarkdownTable(firstRows),
          editableInline: true,
          charCount: plainCsv.length,
          sheetsApiEnabled: true,
          sheetsApiHint: null,
          sheetTabs: tabs,
        };
      } catch (err) {
        // Fallback to Drive API CSV export if Sheets API is not yet enabled on GCP project
        const params = new URLSearchParams({ mimeType: "text/csv" });
        const resp = await httpRequest(
          `${DRIVE_API}/files/${encodeURIComponent(documentId)}/export?${params.toString()}`,
          { headers },
        );
        const csvText = resp.body.toString("utf8");
        const parsedRows = parseCsvRows(csvText);
        return {
          documentId,
          title: meta.name ?? "Untitled spreadsheet",
          fileKind,
          mimeType,
          revisionId: meta.modifiedTime ?? null,
          webViewLink: urls.webViewLink,
          embedUrl: urls.embedUrl,
          embedMinimalUrl: urls.embedMinimalUrl,
          plainText: csvText,
          markdown: rowsToMarkdownTable(parsedRows),
          editableInline: false,
          charCount: csvText.length,
          sheetsApiEnabled: false,
          sheetsApiHint: err instanceof Error ? err.message : String(err),
          sheetTabs: [{ title: "Sheet1", sheetId: 0, rows: parsedRows }],
        };
      }
    }

    if (fileKind === "slide") {
      const params = new URLSearchParams({ mimeType: "text/plain" });
      const resp = await httpRequest(
        `${DRIVE_API}/files/${encodeURIComponent(documentId)}/export?${params.toString()}`,
        { headers },
      );
      const slideText = resp.body.toString("utf8").trim();
      return {
        documentId,
        title: meta.name ?? "Untitled presentation",
        fileKind,
        mimeType,
        revisionId: meta.modifiedTime ?? null,
        webViewLink: urls.webViewLink,
        embedUrl: urls.embedUrl,
        embedMinimalUrl: urls.embedMinimalUrl,
        plainText: slideText,
        markdown: slideText || "（空白幻灯片）",
        editableInline: false,
        charCount: slideText.length,
      };
    }

    // Default: Google Doc
    const docResp = await httpRequest(`${DOCS_API}/documents/${encodeURIComponent(documentId)}`, {
      headers,
    });
    const doc = JSON.parse(docResp.body.toString("utf8")) as RawGoogleDoc;
    const plainText = extractPlainText(doc);

    let markdown = "";
    try {
      const params = new URLSearchParams({ mimeType: "text/markdown" });
      const mdResp = await httpRequest(
        `${DRIVE_API}/files/${encodeURIComponent(documentId)}/export?${params.toString()}`,
        { headers },
      );
      markdown = mdResp.body.toString("utf8").trim();
    } catch {
      markdown = extractMarkdownFallback(doc);
    }

    return {
      documentId,
      title: doc.title ?? meta.name ?? "Untitled document",
      fileKind: "doc" as const,
      mimeType: DOC_MIME,
      revisionId: doc.revisionId ?? null,
      webViewLink: urls.webViewLink,
      embedUrl: urls.embedUrl,
      embedMinimalUrl: urls.embedMinimalUrl,
      plainText,
      markdown: markdown || plainText,
      editableInline: true,
      charCount: plainText.length,
    };
  }

  async saveDocument(input: { documentId: string; content: string; title?: string }) {
    const headers = await this.authHeaders();
    const documentId = extractDocumentId(input.documentId);
    const meta = await this.getFileMetadata(documentId);
    const rawKind = classifyFileKind(meta.mimeType ?? DOC_MIME, meta.name ?? "");
    const fileKind: CreatableFileKind = rawKind === "folder" ? "doc" : rawKind;

    if (fileKind === "markdown") {
      const uploadParams = new URLSearchParams({
        uploadType: "media",
        supportsAllDrives: "true",
      });
      await httpRequest(
        `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(documentId)}?${uploadParams.toString()}`,
        {
          method: "PATCH",
          headers: { ...headers, "Content-Type": "text/markdown; charset=utf-8" },
          body: input.content,
        },
      );

      let finalTitle = meta.name ?? "Untitled.md";
      const trimmedTitle = (input.title ?? "").trim();
      if (trimmedTitle && trimmedTitle !== finalTitle) {
        const normalizedTitle =
          trimmedTitle.toLowerCase().endsWith(".md") || trimmedTitle.toLowerCase().endsWith(".markdown")
            ? trimmedTitle
            : `${trimmedTitle}.md`;
        const renameParams = new URLSearchParams({ supportsAllDrives: "true" });
        await httpRequest(
          `${DRIVE_API}/files/${encodeURIComponent(documentId)}?${renameParams.toString()}`,
          {
            method: "PATCH",
            headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify({ name: normalizedTitle }),
          },
        );
        finalTitle = normalizedTitle;
      }

      return {
        documentId,
        title: finalTitle,
        fileKind: "markdown" as const,
        revisionId: new Date().toISOString(),
        charCount: input.content.length,
        savedAt: new Date().toISOString(),
      };
    }

    if (fileKind !== "doc") {
      throw new Error(
        `Inline plain-text save is supported for Google Docs and Markdown (.md) files. For ${fileKind}, edit directly in the embedded Google native page.`,
      );
    }

    const docResp = await httpRequest(`${DOCS_API}/documents/${encodeURIComponent(documentId)}`, {
      headers,
    });
    const doc = JSON.parse(docResp.body.toString("utf8")) as RawGoogleDoc;
    const currentTitle = doc.title ?? meta.name ?? "Untitled document";
    const elements = doc.body?.content ?? [];
    const endIndex = elements.length > 0 ? (elements[elements.length - 1]?.endIndex ?? 1) : 1;

    const requests: Array<Record<string, unknown>> = [];
    if (endIndex > 2) {
      requests.push({
        deleteContentRange: {
          range: { startIndex: 1, endIndex: endIndex - 1 },
        },
      });
    }
    if (input.content.length > 0) {
      requests.push({
        insertText: {
          location: { index: 1 },
          text: input.content,
        },
      });
    }

    let revisionId = doc.revisionId ?? null;
    if (requests.length > 0) {
      const updResp = await httpRequest(
        `${DOCS_API}/documents/${encodeURIComponent(documentId)}:batchUpdate`,
        {
          method: "POST",
          headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
          body: JSON.stringify({ requests }),
        },
      );
      const upd = JSON.parse(updResp.body.toString("utf8")) as {
        writeControl?: { requiredRevisionId?: string };
      };
      revisionId = upd.writeControl?.requiredRevisionId ?? revisionId;
    }

    let finalTitle = currentTitle;
    const trimmedTitle = (input.title ?? "").trim();
    if (trimmedTitle && trimmedTitle !== currentTitle) {
      const params = new URLSearchParams({ supportsAllDrives: "true" });
      await httpRequest(
        `${DRIVE_API}/files/${encodeURIComponent(documentId)}?${params.toString()}`,
        {
          method: "PATCH",
          headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
          body: JSON.stringify({ name: trimmedTitle }),
        },
      );
      finalTitle = trimmedTitle;
    }

    return {
      documentId,
      title: finalTitle,
      fileKind: "doc" as const,
      revisionId,
      charCount: input.content.length,
      savedAt: new Date().toISOString(),
    };
  }

  async saveSheet(input: {
    documentId: string;
    sheetTitle: string;
    rows: string[][];
    title?: string;
  }) {
    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });
    const documentId = extractDocumentId(input.documentId);
    const safeTab = `'${input.sheetTitle.replace(/'/g, "''")}'`;

    // Clear existing grid range before writing updated matrix so deleted rows/cells are cleaned
    await httpRequest(
      `${SHEETS_API}/${encodeURIComponent(documentId)}/values/${encodeURIComponent(`${safeTab}!A1:Z500`)}:clear`,
      {
        method: "POST",
        headers,
        body: "{}",
      },
    );

    const normalizedRows = input.rows.length > 0 ? input.rows : [[""]];
    const putParams = new URLSearchParams({ valueInputOption: "USER_ENTERED" });
    const putResp = await httpRequest(
      `${SHEETS_API}/${encodeURIComponent(documentId)}/values/${encodeURIComponent(`${safeTab}!A1`)}?${putParams.toString()}`,
      {
        method: "PUT",
        headers,
        body: JSON.stringify({
          range: `${safeTab}!A1`,
          majorDimension: "ROWS",
          values: normalizedRows,
        }),
      },
    );
    const putData = JSON.parse(putResp.body.toString("utf8")) as {
      updatedRows?: number;
      updatedCells?: number;
    };

    let finalTitle = input.title?.trim() || "";
    if (finalTitle) {
      const meta = await this.getFileMetadata(documentId);
      if (meta.name !== finalTitle) {
        const renameParams = new URLSearchParams({ supportsAllDrives: "true" });
        await httpRequest(
          `${DRIVE_API}/files/${encodeURIComponent(documentId)}?${renameParams.toString()}`,
          {
            method: "PATCH",
            headers,
            body: JSON.stringify({ name: finalTitle }),
          },
        );
      }
    } else {
      const meta = await this.getFileMetadata(documentId);
      finalTitle = meta.name ?? "Untitled spreadsheet";
    }

    return {
      documentId,
      title: finalTitle,
      sheetTitle: input.sheetTitle,
      updatedRows: putData.updatedRows ?? normalizedRows.length,
      updatedCells: putData.updatedCells ?? normalizedRows.reduce((acc, r) => acc + r.length, 0),
      savedAt: new Date().toISOString(),
    };
  }

  async createDocument(input: {
    title: string;
    fileKind?: CreatableFileKind;
    content?: string;
    folderId?: string;
  }) {
    try {
      return await this.createDocumentInner(input);
    } catch (error) {
      throw friendlyDriveCreateError(error);
    }
  }

  private async createDocumentInner(input: {
    title: string;
    fileKind?: CreatableFileKind;
    content?: string;
    folderId?: string;
  }) {
    const fileKind: CreatableFileKind = input.fileKind ?? "doc";
    const folderId = (input.folderId ?? "").trim();
    const rawTitle = input.title.trim();
    const initialContent = input.content ?? "";

    // Markdown (.md) file via multipart upload to Google Drive
    if (fileKind === "markdown") {
      const mdName =
        rawTitle.toLowerCase().endsWith(".md") || rawTitle.toLowerCase().endsWith(".markdown")
          ? rawTitle
          : `${rawTitle}.md`;
      const meta: Record<string, unknown> = {
        name: mdName,
        mimeType: MARKDOWN_MIME,
      };
      if (folderId) meta.parents = [folderId];

      const boundary = `paseo_md_${Date.now()}_${Math.random().toString(16).slice(2)}`;
      const bodyText =
        `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(meta)}\r\n` +
        `--${boundary}\r\n` +
        `Content-Type: text/markdown; charset=UTF-8\r\n\r\n` +
        `${initialContent || `# ${rawTitle.replace(/\.md$/i, "")}\n\n`}\r\n` +
        `--${boundary}--`;

      const headers = await this.authHeaders({
        "Content-Type": `multipart/related; boundary=${boundary}`,
      });
      const params = new URLSearchParams({
        uploadType: "multipart",
        supportsAllDrives: "true",
        fields: "id,name,webViewLink",
      });
      const resp = await httpRequest(`${DRIVE_UPLOAD_API}/files?${params.toString()}`, {
        method: "POST",
        headers,
        body: bodyText,
      });
      const created = JSON.parse(resp.body.toString("utf8")) as {
        id: string;
        name?: string;
        webViewLink?: string;
      };
      const urls = buildUrls(created.id, "markdown", created.webViewLink);
      return {
        documentId: created.id,
        title: created.name ?? mdName,
        fileKind: "markdown" as const,
        webViewLink: urls.webViewLink,
        embedUrl: urls.embedUrl,
        embedMinimalUrl: urls.embedMinimalUrl,
      };
    }

    // Google Docs / Sheets / Slides via Drive API
    const mimeByKind: Record<Exclude<CreatableFileKind, "markdown">, string> = {
      doc: DOC_MIME,
      sheet: SHEET_MIME,
      slide: SLIDE_MIME,
    };

    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });

    const meta: Record<string, unknown> = {
      name: rawTitle,
      mimeType: mimeByKind[fileKind],
    };
    if (folderId) meta.parents = [folderId];

    const params = new URLSearchParams({
      supportsAllDrives: "true",
      fields: "id,name,webViewLink",
    });
    const resp = await httpRequest(`${DRIVE_API}/files?${params.toString()}`, {
      method: "POST",
      headers,
      body: JSON.stringify(meta),
    });
    const created = JSON.parse(resp.body.toString("utf8")) as {
      id: string;
      name?: string;
      webViewLink?: string;
    };

    if (fileKind === "doc" && initialContent) {
      await httpRequest(
        `${DOCS_API}/documents/${encodeURIComponent(created.id)}:batchUpdate`,
        {
          method: "POST",
          headers,
          body: JSON.stringify({
            requests: [
              {
                insertText: {
                  location: { index: 1 },
                  text: initialContent,
                },
              },
            ],
          }),
        },
      );
    }

    const urls = buildUrls(created.id, fileKind, created.webViewLink);
    return {
      documentId: created.id,
      title: created.name ?? rawTitle,
      fileKind,
      webViewLink: urls.webViewLink,
      embedUrl: urls.embedUrl,
      embedMinimalUrl: urls.embedMinimalUrl,
    };
  }

  async getDriveAbout(): Promise<{
    displayName: string | null;
    emailAddress: string | null;
    storageLimit: number | null;
    storageUsage: number | null;
  }> {
    try {
      const headers = await this.authHeaders();
      const params = new URLSearchParams({
        fields: "user(displayName,emailAddress),storageQuota(limit,usage)",
      });
      const resp = await httpRequest(`${DRIVE_API}/about?${params.toString()}`, { headers });
      const data = JSON.parse(resp.body.toString("utf8")) as {
        user?: { displayName?: string; emailAddress?: string };
        storageQuota?: { limit?: string | number; usage?: string | number };
      };
      const toNumberOrNull = (value: string | number | undefined): number | null => {
        if (value === undefined || value === null || value === "") return null;
        const num = Number(value);
        return Number.isFinite(num) ? num : null;
      };
      return {
        displayName: data.user?.displayName ?? null,
        emailAddress: data.user?.emailAddress ?? null,
        storageLimit: toNumberOrNull(data.storageQuota?.limit),
        storageUsage: toNumberOrNull(data.storageQuota?.usage),
      };
    } catch {
      return {
        displayName: null,
        emailAddress: null,
        storageLimit: null,
        storageUsage: null,
      };
    }
  }

  async createFolder(input: { name: string; parentId?: string }): Promise<DriveFile> {
    try {
      return await this.createFolderInner(input);
    } catch (error) {
      throw friendlyDriveCreateError(error);
    }
  }

  private async createFolderInner(input: { name: string; parentId?: string }): Promise<DriveFile> {
    const name = input.name.trim();
    if (!name) {
      throw new Error("Folder name is required.");
    }
    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });
    const meta: Record<string, unknown> = {
      name,
      mimeType: FOLDER_MIME,
    };
    const parentId = (input.parentId ?? "").trim();
    if (parentId) {
      meta.parents = [parentId];
    }
    const params = new URLSearchParams({
      supportsAllDrives: "true",
      fields: DRIVE_FILE_FIELDS,
    });
    const resp = await httpRequest(`${DRIVE_API}/files?${params.toString()}`, {
      method: "POST",
      headers,
      body: JSON.stringify(meta),
    });
    return normalizeDriveFile(JSON.parse(resp.body.toString("utf8")) as RawDriveFile);
  }

  async fileAction(input: {
    fileId: string;
    action: "rename" | "star" | "unstar" | "trash" | "restore";
    name?: string;
  }): Promise<DriveFile> {
    const fileId = input.fileId.trim();
    if (!fileId) {
      throw new Error("fileId is required.");
    }
    const patch: Record<string, unknown> = {};
    if (input.action === "rename") {
      const name = (input.name ?? "").trim();
      if (!name) {
        throw new Error("New file name is required for rename.");
      }
      patch.name = name;
    } else if (input.action === "star") {
      patch.starred = true;
    } else if (input.action === "unstar") {
      patch.starred = false;
    } else if (input.action === "trash") {
      patch.trashed = true;
    } else if (input.action === "restore") {
      patch.trashed = false;
    }

    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });
    const params = new URLSearchParams({
      supportsAllDrives: "true",
      fields: DRIVE_FILE_FIELDS,
    });
    const resp = await httpRequest(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?${params.toString()}`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify(patch),
      },
    );
    return normalizeDriveFile(JSON.parse(resp.body.toString("utf8")) as RawDriveFile);
  }

  async listComments(rawDocId: string): Promise<{ documentId: string; comments: DocComment[] }> {
    const headers = await this.authHeaders();
    const documentId = extractDocumentId(rawDocId);
    const params = new URLSearchParams({
      fields:
        "comments(id,author(displayName,emailAddress),content,createdTime,resolved,quotedFileContent(value),replies(author(displayName),content,createdTime))",
      pageSize: "100",
    });

    const resp = await httpRequest(
      `${DRIVE_API}/files/${encodeURIComponent(documentId)}/comments?${params.toString()}`,
      { headers },
    );
    const data = JSON.parse(resp.body.toString("utf8")) as {
      comments?: Array<{
        id?: string;
        author?: { displayName?: string; emailAddress?: string };
        content?: string;
        createdTime?: string;
        resolved?: boolean;
        quotedFileContent?: { value?: string };
        replies?: Array<{
          author?: { displayName?: string };
          content?: string;
          createdTime?: string;
        }>;
      }>;
    };

    const comments: DocComment[] = (data.comments ?? []).map((c) => ({
      id: c.id ?? "",
      author: c.author?.displayName ?? c.author?.emailAddress ?? "Unknown",
      content: c.content ?? "",
      quotedText: c.quotedFileContent?.value ?? null,
      resolved: Boolean(c.resolved),
      createdTime: c.createdTime ?? null,
      replies: (c.replies ?? []).map((r) => ({
        author: r.author?.displayName ?? "Unknown",
        content: r.content ?? "",
        createdTime: r.createdTime ?? null,
      })),
    }));

    return { documentId, comments };
  }
}
