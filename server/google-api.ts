import { UPLOAD_MAX_BYTES } from "../shared/rpc";
import type {
  CreatableFileKind,
  DocComment,
  DriveFile,
  DriveSection,
  DriveSortBy,
  DriveSortOrder,
  FileKind,
  PreviewKind,
  SheetTab,
  SlidePage,
} from "../shared/rpc";
import { createCodedError, parseCodedError } from "../shared/errors";
import type { GoogleAuthManager } from "./google-auth";
import { httpRequest } from "./http-client";
import {
  DOC_MIME,
  DRIVE_FILE_FIELDS,
  FOLDER_MIME,
  MARKDOWN_MIME,
  SHEET_MIME,
  SLIDE_MIME,
  buildDriveListQuery,
  buildUrls,
  classifyFileKind,
  extractDocumentId,
  friendlyDriveCreateError,
  normalizeDriveFile,
  type BuiltDriveListQuery,
  type RawDriveFile,
} from "./drive-utils";
import {
  extractMarkdownFallback,
  extractPlainText,
  inspectDocRichContent,
  type RawGoogleDoc,
} from "./docs-parser";
import {
  buildMarkdownToDocsAppendRequests,
  buildMarkdownToDocsRequests,
} from "./docs-markdown";
import {
  computeSlideInsertionIndex,
  createSlideTextBoxRequest,
  extractSlideTextElements,
  extractSlidesEnableUrl,
  getShapeTextById,
  newSlideObjectId,
  normalizeSlideText,
  parsePresentationSlides,
  splitSlidesExportText,
  type RawPresentation,
} from "./slides-parser";

export {
  DRIVE_FILE_FIELDS,
  SERVICE_ACCOUNT_QUOTA_MESSAGE,
  buildDriveListQuery,
  buildUrls,
  classifyFileKind,
  escapeDriveQueryValue,
  extractDocumentId,
  friendlyDriveCreateError,
  normalizeDriveFile,
} from "./drive-utils";
export type {
  BuildDriveListQueryInput,
  BuiltDriveListQuery,
  RawDriveFile,
} from "./drive-utils";
export { extractPlainText, extractMarkdownFallback, inspectDocRichContent } from "./docs-parser";
export { buildMarkdownToDocsRequests, buildMarkdownToDocsAppendRequests } from "./docs-markdown";
export type { RawGoogleDoc } from "./docs-parser";
export { computeSlideInsertionIndex, parsePresentationSlides } from "./slides-parser";
export type { RawPresentation } from "./slides-parser";

export const PREVIEW_IMAGE_PDF_MAX_BYTES = 10 * 1024 * 1024;
export { UPLOAD_MAX_BYTES } from "../shared/rpc";
export const PREVIEW_TEXT_MAX_BYTES = 512 * 1024;

export function isReadableTextMime(mimeType: string): boolean {
  const mime = (mimeType ?? "").toLowerCase().split(";")[0]!.trim();
  if (!mime) return false;
  if (mime.startsWith("text/")) return true;
  return (
    mime === "application/json" ||
    mime === "application/xml" ||
    mime === "application/javascript" ||
    mime === "application/x-javascript" ||
    mime === "application/x-yaml" ||
    mime === "application/yaml" ||
    mime === "application/csv" ||
    mime === "application/sql" ||
    mime === "application/x-sh"
  );
}

function guessMimeFromName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".png")) return "image/png";
  if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
  if (lower.endsWith(".gif")) return "image/gif";
  if (lower.endsWith(".webp")) return "image/webp";
  if (lower.endsWith(".svg")) return "image/svg+xml";
  if (lower.endsWith(".bmp")) return "image/bmp";
  if (lower.endsWith(".avif")) return "image/avif";
  if (lower.endsWith(".json")) return "application/json";
  if (lower.endsWith(".xml")) return "application/xml";
  if (lower.endsWith(".csv")) return "text/csv";
  if (lower.endsWith(".md") || lower.endsWith(".markdown")) return "text/markdown";
  if (lower.endsWith(".txt")) return "text/plain";
  if (lower.endsWith(".html") || lower.endsWith(".htm")) return "text/html";
  if (lower.endsWith(".css")) return "text/css";
  if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
  if (lower.endsWith(".ts") || lower.endsWith(".tsx") || lower.endsWith(".jsx") || lower.endsWith(".py") || lower.endsWith(".go") || lower.endsWith(".rs") || lower.endsWith(".java") || lower.endsWith(".c") || lower.endsWith(".cpp") || lower.endsWith(".h") || lower.endsWith(".rb") || lower.endsWith(".php") || lower.endsWith(".sh") || lower.endsWith(".yml") || lower.endsWith(".yaml")) return "text/plain";
  return "";
}

const DRIVE_API = "https://www.googleapis.com/drive/v3";
const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
const DOCS_API = "https://docs.googleapis.com/v1";
const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
const SLIDES_API = "https://slides.googleapis.com/v1/presentations";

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
  if (nonEmpty.length === 0) return "";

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
    fileKind?:
      | "all"
      | "doc"
      | "sheet"
      | "slide"
      | "markdown"
      | "pdf"
      | "image"
      | "office"
      | "other";
    section?: DriveSection;
    pageSize?: number;
    sortBy?: DriveSortBy;
    sortOrder?: DriveSortOrder;
    pageToken?: string;
  }) {
    const authInfo = await this.auth.getAccessToken();
    const headers = { Authorization: `Bearer ${authInfo.accessToken}` };
    const queryText = (input.query ?? "").trim();
    const folderId = (input.folderId ?? "").trim();
    const filterKind = input.fileKind ?? "all";
    const section: DriveSection = input.section ?? "my-drive";
    const isServiceAccount = authInfo.mode === "service_account";
    const pageToken = (input.pageToken ?? "").trim();

    const fetchRawFiles = async (
      built: BuiltDriveListQuery,
      token?: string,
    ): Promise<{ files: RawDriveFile[]; nextPageToken: string | null }> => {
      const params = new URLSearchParams({
        q: built.q,
        pageSize: String(built.pageSize),
        orderBy: built.orderBy,
        supportsAllDrives: "true",
        includeItemsFromAllDrives: "true",
        fields: built.fields,
      });
      if (token) params.set("pageToken", token);
      const resp = await httpRequest(`${DRIVE_API}/files?${params.toString()}`, { headers });
      const data = JSON.parse(resp.body.toString("utf8")) as {
        files?: RawDriveFile[];
        nextPageToken?: string;
      };
      return {
        files: data.files ?? [],
        nextPageToken: data.nextPageToken ?? null,
      };
    };

    let omitRootParent = false;
    let rawPage = await fetchRawFiles(
      buildDriveListQuery({
        section,
        folderId,
        query: queryText,
        fileKind: filterKind,
        isServiceAccount,
        pageSize: input.pageSize,
        sortBy: input.sortBy,
        sortOrder: input.sortOrder,
      }),
      pageToken || undefined,
    );
    let rawFiles = rawPage.files;

    // OAuth personal accounts may have files outside the Drive root pseudo-parent
    // (e.g. only shared files). Fall back to all accessible non-trashed items.
    if (
      !pageToken &&
      section === "my-drive" &&
      !folderId &&
      !isServiceAccount &&
      rawFiles.length === 0
    ) {
      omitRootParent = true;
      rawPage = await fetchRawFiles(
        buildDriveListQuery({
          section,
          folderId,
          query: queryText,
          fileKind: filterKind,
          isServiceAccount,
          pageSize: input.pageSize,
          omitRootParent: true,
          sortBy: input.sortBy,
          sortOrder: input.sortOrder,
        }),
      );
      rawFiles = rawPage.files;
    }

    let rawFolders: RawDriveFile[];
    if (pageToken) {
      rawFolders = [];
    } else if (filterKind !== "all") {
      const folderQuery = buildDriveListQuery({
        section,
        folderId,
        query: queryText,
        fileKind: "folder",
        isServiceAccount,
        pageSize: 50,
        omitRootParent,
        sortBy: input.sortBy,
        sortOrder: input.sortOrder,
      });
      const folderPage = await fetchRawFiles(folderQuery);
      rawFolders = folderPage.files;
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

    return { folders, files, nextPageToken: rawPage.nextPageToken };
  }

  async readDocument(rawDocId: string) {
    const headers = await this.authHeaders();
    const documentId = extractDocumentId(rawDocId);
    const meta = await this.getFileMetadata(documentId);
    const mimeType = meta.mimeType ?? DOC_MIME;
    const rawKind = classifyFileKind(mimeType, meta.name ?? "");
    const fileKind: CreatableFileKind =
      rawKind === "doc" ||
      rawKind === "sheet" ||
      rawKind === "slide" ||
      rawKind === "markdown"
        ? rawKind
        : "doc";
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
        revisionId: meta.headRevisionId ?? meta.modifiedTime ?? null,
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
      try {
        const slidesResp = await httpRequest(
          `${SLIDES_API}/${encodeURIComponent(documentId)}`,
          { headers },
        );
        const presentation = JSON.parse(
          slidesResp.body.toString("utf8"),
        ) as RawPresentation;
        const slides = parsePresentationSlides(presentation);
        const plainText = slides
          .map((slide) => [slide.title, slide.body].filter(Boolean).join("\n"))
          .filter(Boolean)
          .join("\n\n");
        const markdown = slides
          .map((slide, index) => {
            const heading = slide.title || `Slide ${index + 1}`;
            return `## ${heading}\n\n${slide.body}`.trim();
          })
          .join("\n\n---\n\n");
        return {
          documentId,
          title: presentation.title ?? meta.name ?? "Untitled presentation",
          fileKind,
          mimeType,
          revisionId: meta.modifiedTime ?? null,
          webViewLink: urls.webViewLink,
          embedUrl: urls.embedUrl,
          embedMinimalUrl: urls.embedMinimalUrl,
          plainText,
          markdown: markdown || plainText,
          editableInline: false,
          charCount: plainText.length,
          slidesApiEnabled: true,
          slidesApiHint: null,
          slides,
        };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const params = new URLSearchParams({ mimeType: "text/plain" });
        const resp = await httpRequest(
          `${DRIVE_API}/files/${encodeURIComponent(documentId)}/export?${params.toString()}`,
          { headers },
        );
        const slideText = resp.body.toString("utf8").trim();
        const pages = splitSlidesExportText(slideText);
        const slides: SlidePage[] = pages.map((pageText, index) => {
          const lines = pageText.split("\n");
          const title = normalizeSlideText(lines[0] ?? "");
          const body = normalizeSlideText(lines.slice(1).join("\n"));
          return {
            slideId: `fallback-slide-${index + 1}`,
            pageNumber: index + 1,
            title,
            body,
            speakerNotes: "",
            titleObjectId: null,
            bodyObjectId: null,
          };
        });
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
          markdown: slideText || "",
          editableInline: false,
          charCount: slideText.length,
          slidesApiEnabled: false,
          slidesApiHint: extractSlidesEnableUrl(message),
          slides,
        };
      }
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
      richSummary: inspectDocRichContent(doc),
    };
  }

  async saveDocument(input: {
    documentId: string;
    content: string;
    title?: string;
    expectedRevisionId?: string | null;
    forceOverwriteRich?: boolean;
    writeMode?: "markdown" | "plain";
  }) {
    const headers = await this.authHeaders();
    const documentId = extractDocumentId(input.documentId);
    const meta = await this.getFileMetadata(documentId);
    const rawKind = classifyFileKind(meta.mimeType ?? DOC_MIME, meta.name ?? "");
    const fileKind: CreatableFileKind =
      rawKind === "doc" ||
      rawKind === "sheet" ||
      rawKind === "slide" ||
      rawKind === "markdown"
        ? rawKind
        : "doc";
    const expectedRevisionId =
      typeof input.expectedRevisionId === "string" && input.expectedRevisionId.length > 0
        ? input.expectedRevisionId
        : null;

    if (fileKind === "markdown") {
      if (expectedRevisionId) {
        const currentRevision = meta.headRevisionId ?? meta.modifiedTime ?? null;
        if (expectedRevisionId !== currentRevision) {
          throw createCodedError("ERR_DOC_REVISION_CONFLICT", {
            expected: expectedRevisionId,
            actual: currentRevision ?? "",
          });
        }
      }
      const uploadParams = new URLSearchParams({
        uploadType: "media",
        supportsAllDrives: "true",
        fields: "id,name,headRevisionId,modifiedTime",
      });
      const uploadResp = await httpRequest(
        `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(documentId)}?${uploadParams.toString()}`,
        {
          method: "PATCH",
          headers: { ...headers, "Content-Type": "text/markdown; charset=utf-8" },
          body: input.content,
        },
      );
      let uploadedMeta: { headRevisionId?: string; modifiedTime?: string } = {};
      try {
        uploadedMeta = JSON.parse(uploadResp.body.toString("utf8")) as {
          headRevisionId?: string;
          modifiedTime?: string;
        };
      } catch {
        uploadedMeta = {};
      }
      let revisionId =
        uploadedMeta.headRevisionId ??
        uploadedMeta.modifiedTime ??
        new Date().toISOString();

      let finalTitle = meta.name ?? "Untitled.md";
      const trimmedTitle = (input.title ?? "").trim();
      if (trimmedTitle && trimmedTitle !== finalTitle) {
        const normalizedTitle =
          trimmedTitle.toLowerCase().endsWith(".md") || trimmedTitle.toLowerCase().endsWith(".markdown")
            ? trimmedTitle
            : `${trimmedTitle}.md`;
        const renameParams = new URLSearchParams({
          supportsAllDrives: "true",
          fields: "id,name,headRevisionId,modifiedTime",
        });
        const renameResp = await httpRequest(
          `${DRIVE_API}/files/${encodeURIComponent(documentId)}?${renameParams.toString()}`,
          {
            method: "PATCH",
            headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify({ name: normalizedTitle }),
          },
        );
        try {
          const renamedMeta = JSON.parse(renameResp.body.toString("utf8")) as {
            headRevisionId?: string;
            modifiedTime?: string;
          };
          revisionId =
            renamedMeta.headRevisionId ?? renamedMeta.modifiedTime ?? revisionId;
        } catch {
          // Keep the upload revision when rename metadata cannot be parsed.
        }
        finalTitle = normalizedTitle;
      }

      return {
        documentId,
        title: finalTitle,
        fileKind: "markdown" as const,
        revisionId,
        charCount: input.content.length,
        savedAt: new Date().toISOString(),
      };
    }

    if (fileKind !== "doc") {
      throw createCodedError("ERR_INLINE_SAVE_UNSUPPORTED", { kind: fileKind });
    }

    const docResp = await httpRequest(`${DOCS_API}/documents/${encodeURIComponent(documentId)}`, {
      headers,
    });
    const doc = JSON.parse(docResp.body.toString("utf8")) as RawGoogleDoc;

    const richSummary = inspectDocRichContent(doc);
    if (richSummary.hasRichElements && !input.forceOverwriteRich) {
      throw createCodedError("ERR_DOC_RICH_CONTENT_GUARD", {
        images: richSummary.imageCount,
        tables: richSummary.tableCount,
        equations: richSummary.equationCount,
        other: richSummary.otherRichCount,
      });
    }

    if (expectedRevisionId && doc.revisionId !== expectedRevisionId) {
      throw createCodedError("ERR_DOC_REVISION_CONFLICT", {
        expected: expectedRevisionId,
        actual: doc.revisionId ?? "",
      });
    }

    const currentTitle = doc.title ?? meta.name ?? "Untitled document";
    const elements = doc.body?.content ?? [];
    const endIndex = elements.length > 0 ? (elements[elements.length - 1]?.endIndex ?? 1) : 1;

    let requests: Array<Record<string, unknown>>;
    if (input.writeMode === "plain") {
      requests = [];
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
    } else {
      requests = buildMarkdownToDocsRequests(input.content, endIndex);
    }

    let revisionId = doc.revisionId ?? null;
    if (requests.length > 0) {
      let updResp;
      try {
        updResp = await httpRequest(
          `${DOCS_API}/documents/${encodeURIComponent(documentId)}:batchUpdate`,
          {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify({
              requests,
              ...(expectedRevisionId
                ? { writeControl: { requiredRevisionId: expectedRevisionId } }
                : {}),
            }),
          },
        );
      } catch (error) {
        const coded = parseCodedError(error);
        if (coded?.code === "ERR_DOC_REVISION_CONFLICT") throw error;
        const message = error instanceof Error ? error.message : String(error);
        if (expectedRevisionId && /requiredRevisionId/i.test(message)) {
          throw createCodedError("ERR_DOC_REVISION_CONFLICT", {
            expected: expectedRevisionId,
          });
        }
        if (
          expectedRevisionId &&
          /Google API HTTP (400|412)/i.test(message) &&
          /revision/i.test(message)
        ) {
          throw createCodedError("ERR_DOC_REVISION_CONFLICT", {
            expected: expectedRevisionId,
          });
        }
        throw error;
      }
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

  async appendDocument(input: {
    documentId: string;
    content: string;
    expectedRevisionId?: string | null;
  }) {
    const headers = await this.authHeaders();
    const documentId = extractDocumentId(input.documentId);
    const meta = await this.getFileMetadata(documentId);
    const rawKind = classifyFileKind(meta.mimeType ?? DOC_MIME, meta.name ?? "");
    const fileKind: CreatableFileKind =
      rawKind === "doc" ||
      rawKind === "sheet" ||
      rawKind === "slide" ||
      rawKind === "markdown"
        ? rawKind
        : "doc";
    const expectedRevisionId =
      typeof input.expectedRevisionId === "string" && input.expectedRevisionId.length > 0
        ? input.expectedRevisionId
        : null;

    if (fileKind === "markdown") {
      if (expectedRevisionId) {
        const currentRevision = meta.headRevisionId ?? meta.modifiedTime ?? null;
        if (expectedRevisionId !== currentRevision) {
          throw createCodedError("ERR_DOC_REVISION_CONFLICT", {
            expected: expectedRevisionId,
            actual: currentRevision ?? "",
          });
        }
      }
      const mediaParams = new URLSearchParams({ alt: "media", supportsAllDrives: "true" });
      const existingResp = await httpRequest(
        `${DRIVE_API}/files/${encodeURIComponent(documentId)}?${mediaParams.toString()}`,
        { headers },
      );
      const existing = existingResp.body.toString("utf8");
      const combined = existing
        ? `${existing.replace(/\n+$/, "")}\n\n${input.content}`
        : input.content;
      const uploadParams = new URLSearchParams({
        uploadType: "media",
        supportsAllDrives: "true",
        fields: "id,name,headRevisionId,modifiedTime",
      });
      const uploadResp = await httpRequest(
        `${DRIVE_UPLOAD_API}/files/${encodeURIComponent(documentId)}?${uploadParams.toString()}`,
        {
          method: "PATCH",
          headers: { ...headers, "Content-Type": "text/markdown; charset=utf-8" },
          body: combined,
        },
      );
      let uploadedMeta: { headRevisionId?: string; modifiedTime?: string } = {};
      try {
        uploadedMeta = JSON.parse(uploadResp.body.toString("utf8")) as {
          headRevisionId?: string;
          modifiedTime?: string;
        };
      } catch {
        uploadedMeta = {};
      }
      const revisionId =
        uploadedMeta.headRevisionId ??
        uploadedMeta.modifiedTime ??
        new Date().toISOString();
      return {
        documentId,
        title: meta.name ?? "Untitled.md",
        fileKind: "markdown" as const,
        revisionId,
        charCount: input.content.length,
        savedAt: new Date().toISOString(),
      };
    }

    if (fileKind !== "doc") {
      throw createCodedError("ERR_INLINE_SAVE_UNSUPPORTED", { kind: fileKind });
    }

    const docResp = await httpRequest(`${DOCS_API}/documents/${encodeURIComponent(documentId)}`, {
      headers,
    });
    const doc = JSON.parse(docResp.body.toString("utf8")) as RawGoogleDoc;

    if (expectedRevisionId && doc.revisionId !== expectedRevisionId) {
      throw createCodedError("ERR_DOC_REVISION_CONFLICT", {
        expected: expectedRevisionId,
        actual: doc.revisionId ?? "",
      });
    }

    const elements = doc.body?.content ?? [];
    const endIndex = elements.length > 0 ? (elements[elements.length - 1]?.endIndex ?? 1) : 1;
    const requests = buildMarkdownToDocsAppendRequests(input.content, endIndex);

    let revisionId = doc.revisionId ?? null;
    if (requests.length > 0) {
      let updResp;
      try {
        updResp = await httpRequest(
          `${DOCS_API}/documents/${encodeURIComponent(documentId)}:batchUpdate`,
          {
            method: "POST",
            headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
            body: JSON.stringify({
              requests,
              ...(expectedRevisionId
                ? { writeControl: { requiredRevisionId: expectedRevisionId } }
                : {}),
            }),
          },
        );
      } catch (error) {
        const coded = parseCodedError(error);
        if (coded?.code === "ERR_DOC_REVISION_CONFLICT") throw error;
        const message = error instanceof Error ? error.message : String(error);
        if (expectedRevisionId && /requiredRevisionId/i.test(message)) {
          throw createCodedError("ERR_DOC_REVISION_CONFLICT", {
            expected: expectedRevisionId,
          });
        }
        if (
          expectedRevisionId &&
          /Google API HTTP (400|412)/i.test(message) &&
          /revision/i.test(message)
        ) {
          throw createCodedError("ERR_DOC_REVISION_CONFLICT", {
            expected: expectedRevisionId,
          });
        }
        throw error;
      }
      const upd = JSON.parse(updResp.body.toString("utf8")) as {
        writeControl?: { requiredRevisionId?: string };
      };
      revisionId = upd.writeControl?.requiredRevisionId ?? revisionId;
    }

    return {
      documentId,
      title: doc.title ?? meta.name ?? "Untitled document",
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
      const contentRequests = buildMarkdownToDocsRequests(initialContent, 1);
      if (contentRequests.length > 0) {
        await httpRequest(
          `${DOCS_API}/documents/${encodeURIComponent(created.id)}:batchUpdate`,
          {
            method: "POST",
            headers,
            body: JSON.stringify({ requests: contentRequests }),
          },
        );
      }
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
      throw createCodedError("ERR_FOLDER_NAME_REQUIRED");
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
      throw createCodedError("ERR_FILE_ID_REQUIRED");
    }
    const patch: Record<string, unknown> = {};
    if (input.action === "rename") {
      const name = (input.name ?? "").trim();
      if (!name) {
        throw createCodedError("ERR_RENAME_NAME_REQUIRED");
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

  async uploadFile(input: {
    name: string;
    mimeType?: string;
    base64Data: string;
    parentId?: string;
  }): Promise<DriveFile> {
    try {
      return await this.uploadFileInner(input);
    } catch (error) {
      throw friendlyDriveCreateError(error);
    }
  }

  private async uploadFileInner(input: {
    name: string;
    mimeType?: string;
    base64Data: string;
    parentId?: string;
  }): Promise<DriveFile> {
    const name = input.name.trim();
    if (!name) {
      throw createCodedError("ERR_UPLOAD_NAME_REQUIRED");
    }
    const cleanBase64 = String(input.base64Data ?? "")
      .replace(/^data:[^;]*;base64,/, "")
      .replace(/\s+/g, "");
    const buffer = Buffer.from(cleanBase64, "base64");
    if (buffer.length > UPLOAD_MAX_BYTES) {
      throw createCodedError("ERR_UPLOAD_TOO_LARGE");
    }
    const mimeType =
      (input.mimeType ?? "").trim() || guessMimeFromName(name) || "application/octet-stream";
    const meta: Record<string, unknown> = { name, mimeType };
    const parentId = (input.parentId ?? "").trim();
    if (parentId) meta.parents = [parentId];

    const boundary = `paseo_upload_${Date.now()}_${Math.random().toString(16).slice(2)}`;
    const header = Buffer.from(
      `--${boundary}\r\n` +
        `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
        `${JSON.stringify(meta)}\r\n` +
        `--${boundary}\r\n` +
        `Content-Type: ${mimeType}\r\n\r\n`,
      "utf8",
    );
    const footer = Buffer.from(`\r\n--${boundary}--`, "utf8");
    const body = Buffer.concat([header, buffer, footer]);

    const headers = await this.authHeaders({
      "Content-Type": `multipart/related; boundary=${boundary}`,
    });
    const params = new URLSearchParams({
      uploadType: "multipart",
      supportsAllDrives: "true",
      fields: DRIVE_FILE_FIELDS,
    });
    const resp = await httpRequest(`${DRIVE_UPLOAD_API}/files?${params.toString()}`, {
      method: "POST",
      headers,
      body,
    });
    return normalizeDriveFile(JSON.parse(resp.body.toString("utf8")) as RawDriveFile);
  }

  async moveFile(input: { fileId: string; targetFolderId: string }): Promise<DriveFile> {
    const fileId = input.fileId.trim();
    if (!fileId) {
      throw createCodedError("ERR_FILE_ID_REQUIRED");
    }
    const targetFolderId = input.targetFolderId.trim();
    if (!targetFolderId || fileId === targetFolderId) {
      throw createCodedError("ERR_MOVE_INVALID_TARGET");
    }
    const meta = await this.getFileMetadata(fileId);
    const oldParents = (meta.parents ?? []).join(",");
    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });
    const params = new URLSearchParams({
      addParents: targetFolderId,
      supportsAllDrives: "true",
      fields: DRIVE_FILE_FIELDS,
    });
    if (oldParents.length > 0) {
      params.set("removeParents", oldParents);
    }
    const resp = await httpRequest(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?${params.toString()}`,
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({}),
      },
    );
    return normalizeDriveFile(JSON.parse(resp.body.toString("utf8")) as RawDriveFile);
  }

  async saveSlide(input: {
    documentId: string;
    slideId: string;
    title: string;
    body: string;
    speakerNotes?: string;
    docTitle?: string;
  }) {
    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });
    const documentId = extractDocumentId(input.documentId);
    const rawResp = await httpRequest(`${SLIDES_API}/${encodeURIComponent(documentId)}`, {
      headers,
    });
    const presentation = JSON.parse(rawResp.body.toString("utf8")) as RawPresentation;
    const slide = (presentation.slides ?? []).find((item) => item.objectId === input.slideId);
    if (!slide) {
      throw createCodedError("ERR_SLIDE_NOT_FOUND");
    }
    const parsedSlide = parsePresentationSlides(presentation).find(
      (item) => item.slideId === input.slideId,
    );
    const requests: Array<Record<string, unknown>> = [];

    const titleObjectId = parsedSlide?.titleObjectId ?? null;
    if (titleObjectId) {
      const currentText = getShapeTextById(slide, titleObjectId).replace(/\r\n/g, "\n");
      if (currentText.length > 0) {
        requests.push({
          deleteText: { objectId: titleObjectId, textRange: { type: "ALL" } },
        });
      }
      if (input.title.length > 0) {
        requests.push({
          insertText: { objectId: titleObjectId, insertionIndex: 0, text: input.title },
        });
      }
    } else if (input.title.length > 0) {
      const newTitleId = newSlideObjectId("paseo_title");
      requests.push(
        createSlideTextBoxRequest(input.slideId, newTitleId, {
          x: 457200,
          y: 274320,
          width: 8229600,
          height: 822960,
        }),
      );
      requests.push({
        insertText: { objectId: newTitleId, insertionIndex: 0, text: input.title },
      });
    }

    const bodyObjectId = parsedSlide?.bodyObjectId ?? null;
    if (bodyObjectId) {
      const currentText = getShapeTextById(slide, bodyObjectId).replace(/\r\n/g, "\n");
      if (currentText.length > 0) {
        requests.push({
          deleteText: { objectId: bodyObjectId, textRange: { type: "ALL" } },
        });
      }
      if (input.body.length > 0) {
        requests.push({
          insertText: { objectId: bodyObjectId, insertionIndex: 0, text: input.body },
        });
      }
    } else if (input.body.length > 0) {
      const newBodyId = newSlideObjectId("paseo_body");
      requests.push(
        createSlideTextBoxRequest(input.slideId, newBodyId, {
          x: 457200,
          y: 1371600,
          width: 8229600,
          height: 2743200,
        }),
      );
      requests.push({
        insertText: { objectId: newBodyId, insertionIndex: 0, text: input.body },
      });
    }

    const notesObjectId = parsedSlide?.notesObjectId ?? null;
    if (input.speakerNotes !== undefined && notesObjectId) {
      const notesPage = slide.slideProperties?.notesPage;
      const notesElement = (notesPage?.pageElements ?? []).find(
        (item) => item.objectId === notesObjectId,
      );
      const currentNotes = extractSlideTextElements(
        notesElement?.shape?.text?.textElements ?? [],
      ).replace(/\r\n/g, "\n");
      if (currentNotes.length > 0) {
        requests.push({
          deleteText: { objectId: notesObjectId, textRange: { type: "ALL" } },
        });
      }
      if (input.speakerNotes.length > 0) {
        requests.push({
          insertText: {
            objectId: notesObjectId,
            insertionIndex: 0,
            text: input.speakerNotes,
          },
        });
      }
    }

    if (requests.length > 0) {
      await httpRequest(`${SLIDES_API}/${encodeURIComponent(documentId)}:batchUpdate`, {
        method: "POST",
        headers,
        body: JSON.stringify({ requests }),
      });
    }

    let finalTitle = presentation.title ?? "Untitled presentation";
    const trimmedDocTitle = (input.docTitle ?? "").trim();
    if (trimmedDocTitle && trimmedDocTitle !== presentation.title) {
      const renameParams = new URLSearchParams({ supportsAllDrives: "true" });
      await httpRequest(
        `${DRIVE_API}/files/${encodeURIComponent(documentId)}?${renameParams.toString()}`,
        {
          method: "PATCH",
          headers,
          body: JSON.stringify({ name: trimmedDocTitle }),
        },
      );
      finalTitle = trimmedDocTitle;
    }

    return {
      documentId,
      title: finalTitle,
      slideId: input.slideId,
      savedAt: new Date().toISOString(),
    };
  }

  async addSlide(input: { documentId: string; title?: string; body?: string }) {
    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });
    const documentId = extractDocumentId(input.documentId);
    const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const slideId = `paseo_slide_${stamp}`;
    const titleObjectId = `paseo_title_${stamp}`;
    const bodyObjectId = `paseo_body_${stamp}`;
    const hasTitle = typeof input.title === "string" && input.title.length > 0;
    const hasBody = typeof input.body === "string" && input.body.length > 0;
    const placeholderIdMappings: Array<Record<string, unknown>> = [];
    if (hasTitle) {
      placeholderIdMappings.push({
        layoutPlaceholder: { type: "TITLE" },
        objectId: titleObjectId,
      });
    }
    if (hasBody) {
      placeholderIdMappings.push({
        layoutPlaceholder: { type: "BODY" },
        objectId: bodyObjectId,
      });
    }
    const createSlide: Record<string, unknown> = {
      objectId: slideId,
      slideLayoutReference: { predefinedLayout: "TITLE_AND_BODY" },
    };
    if (placeholderIdMappings.length > 0) {
      createSlide.placeholderIdMappings = placeholderIdMappings;
    }
    const requests: Array<Record<string, unknown>> = [{ createSlide }];
    if (hasTitle) {
      requests.push({
        insertText: { objectId: titleObjectId, insertionIndex: 0, text: input.title },
      });
    }
    if (hasBody) {
      requests.push({
        insertText: { objectId: bodyObjectId, insertionIndex: 0, text: input.body },
      });
    }
    await httpRequest(`${SLIDES_API}/${encodeURIComponent(documentId)}:batchUpdate`, {
      method: "POST",
      headers,
      body: JSON.stringify({ requests }),
    });

    let pageCount = 1;
    try {
      const rawResp = await httpRequest(`${SLIDES_API}/${encodeURIComponent(documentId)}`, {
        headers,
      });
      const presentation = JSON.parse(rawResp.body.toString("utf8")) as RawPresentation;
      pageCount = presentation.slides?.length ?? 1;
    } catch {
      // Best-effort page count; slide creation already succeeded.
    }
    return { documentId, slideId, pageCount };
  }

  async deleteSlide(input: { documentId: string; slideId: string }) {
    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });
    const documentId = extractDocumentId(input.documentId);
    const rawResp = await httpRequest(`${SLIDES_API}/${encodeURIComponent(documentId)}`, {
      headers,
    });
    const presentation = JSON.parse(rawResp.body.toString("utf8")) as RawPresentation;
    const slides = presentation.slides ?? [];
    const target = slides.find((item) => item.objectId === input.slideId);
    if (!target) {
      throw createCodedError("ERR_SLIDE_NOT_FOUND");
    }
    if (slides.length <= 1) {
      throw createCodedError("ERR_SLIDE_DELETE_LAST");
    }
    await httpRequest(`${SLIDES_API}/${encodeURIComponent(documentId)}:batchUpdate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        requests: [{ deleteObject: { objectId: input.slideId } }],
      }),
    });
    return {
      documentId,
      slideId: input.slideId,
      pageCount: slides.length - 1,
      deletedAt: new Date().toISOString(),
    };
  }

  async reorderSlide(input: {
    documentId: string;
    slideId: string;
    fromIndex: number;
    toIndex: number;
  }) {
    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });
    const documentId = extractDocumentId(input.documentId);
    const rawResp = await httpRequest(`${SLIDES_API}/${encodeURIComponent(documentId)}`, {
      headers,
    });
    const presentation = JSON.parse(rawResp.body.toString("utf8")) as RawPresentation;
    const slides = presentation.slides ?? [];
    const target = slides.find((item) => item.objectId === input.slideId);
    if (!target) {
      throw createCodedError("ERR_SLIDE_NOT_FOUND");
    }
    const insertionIndex = computeSlideInsertionIndex(input.fromIndex, input.toIndex);
    await httpRequest(`${SLIDES_API}/${encodeURIComponent(documentId)}:batchUpdate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        requests: [
          {
            updateSlidesPosition: {
              slideObjectIds: [input.slideId],
              insertionIndex,
            },
          },
        ],
      }),
    });
    return {
      documentId,
      slideId: input.slideId,
      fromIndex: input.fromIndex,
      toIndex: input.toIndex,
      savedAt: new Date().toISOString(),
    };
  }

  async previewFile(rawDocId: string) {
    const headers = await this.authHeaders();
    const documentId = extractDocumentId(rawDocId);
    const meta = await this.getFileMetadata(documentId);
    const guessedMime = guessMimeFromName(meta.name ?? "");
    const mimeType = (meta.mimeType && meta.mimeType !== "application/octet-stream"
      ? meta.mimeType
      : guessedMime) || meta.mimeType || "";
    const fileKind = classifyFileKind(mimeType, meta.name ?? "");
    const urls = buildUrls(documentId, fileKind, meta.webViewLink);
    const parsedSize =
      meta.size === undefined || meta.size === null || meta.size === ""
        ? Number.NaN
        : Number(meta.size);
    let size = Number.isFinite(parsedSize) ? parsedSize : null;
    const title = meta.name ?? "Untitled";
    const base = {
      documentId,
      title,
      fileKind,
      mimeType,
      size,
      modifiedTime: meta.modifiedTime ?? null,
      webViewLink: urls.webViewLink,
    };

    const downloadBuffer = async () => {
      const params = new URLSearchParams({ alt: "media", supportsAllDrives: "true" });
      const resp = await httpRequest(
        `${DRIVE_API}/files/${encodeURIComponent(documentId)}?${params.toString()}`,
        { headers },
      );
      return resp.body;
    };

    let previewKind: PreviewKind = "unsupported";
    let dataUrl: string | null = null;
    let textContent: string | null = null;
    let tooLarge = false;

    if (fileKind === "image" || fileKind === "pdf") {
      previewKind = fileKind;
      if (size !== null && size > PREVIEW_IMAGE_PDF_MAX_BYTES) {
        tooLarge = true;
      } else {
        const buffer = await downloadBuffer();
        if (buffer.length > PREVIEW_IMAGE_PDF_MAX_BYTES) {
          tooLarge = true;
          size = buffer.length;
        } else {
          const effectiveMime =
            fileKind === "pdf" ? "application/pdf" : mimeType || "image/png";
          dataUrl = `data:${effectiveMime};base64,${buffer.toString("base64")}`;
        }
      }
    } else if (
      fileKind !== "office" &&
      (fileKind === "markdown" || isReadableTextMime(mimeType))
    ) {
      previewKind = "text";
      if (size !== null && size > PREVIEW_TEXT_MAX_BYTES) {
        tooLarge = true;
      } else {
        const buffer = await downloadBuffer();
        if (buffer.length > PREVIEW_TEXT_MAX_BYTES) {
          tooLarge = true;
          size = buffer.length;
        } else {
          textContent = buffer.toString("utf8");
        }
      }
    }

    return {
      ...base,
      size,
      previewKind,
      dataUrl,
      textContent,
      tooLarge,
    };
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
  async createComment(input: {
    documentId: string;
    content: string;
    quotedText?: string;
  }): Promise<DocComment> {
    const content = String(input.content ?? "");
    if (!content.trim()) {
      throw createCodedError("ERR_COMMENT_CONTENT_REQUIRED");
    }
    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });
    const documentId = extractDocumentId(input.documentId);
    const body: Record<string, unknown> = { content };
    const quotedText = (input.quotedText ?? "").trim();
    if (quotedText) {
      body.quotedFileContent = { value: quotedText };
    }
    const params = new URLSearchParams({
      fields:
        "id,author(displayName,emailAddress),content,createdTime,resolved,quotedFileContent(value),replies(author(displayName),content,createdTime)",
    });
    const resp = await httpRequest(
      `${DRIVE_API}/files/${encodeURIComponent(documentId)}/comments?${params.toString()}`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      },
    );
    const raw = JSON.parse(resp.body.toString("utf8")) as {
      id?: string;
      author?: { displayName?: string; emailAddress?: string };
      content?: string;
      createdTime?: string;
      resolved?: boolean;
      quotedFileContent?: { value?: string };
      replies?: Array<{
        author?: { displayName?: string; emailAddress?: string };
        content?: string;
        createdTime?: string;
      }>;
    };
    return {
      id: raw.id ?? "",
      author: raw.author?.displayName ?? raw.author?.emailAddress ?? "Unknown",
      content: raw.content ?? "",
      quotedText: raw.quotedFileContent?.value ?? null,
      resolved: Boolean(raw.resolved),
      createdTime: raw.createdTime ?? null,
      replies: (raw.replies ?? []).map((r) => ({
        author: r.author?.displayName ?? r.author?.emailAddress ?? "Unknown",
        content: r.content ?? "",
        createdTime: r.createdTime ?? null,
      })),
    };
  }

  async replyComment(input: {
    documentId: string;
    commentId: string;
    content?: string;
    action?: "resolve" | "reopen";
  }): Promise<{
    id: string;
    author: string;
    content: string;
    createdTime: string | null;
    action: string | null;
  }> {
    const commentId = String(input.commentId ?? "").trim();
    if (!commentId) {
      throw createCodedError("ERR_COMMENT_ID_REQUIRED");
    }
    const content = String(input.content ?? "");
    const action = input.action;
    if (!action && !content.trim()) {
      throw createCodedError("ERR_COMMENT_CONTENT_REQUIRED");
    }
    const headers = await this.authHeaders({
      "Content-Type": "application/json; charset=utf-8",
    });
    const documentId = extractDocumentId(input.documentId);
    const body: Record<string, unknown> = {};
    if (action) body.action = action;
    if (content.trim()) body.content = content;
    const params = new URLSearchParams({
      fields: "id,author(displayName,emailAddress),content,createdTime,action",
    });
    const resp = await httpRequest(
      `${DRIVE_API}/files/${encodeURIComponent(documentId)}/comments/${encodeURIComponent(commentId)}/replies?${params.toString()}`,
      {
        method: "POST",
        headers,
        body: JSON.stringify(body),
      },
    );
    const raw = JSON.parse(resp.body.toString("utf8")) as {
      id?: string;
      author?: { displayName?: string; emailAddress?: string };
      content?: string;
      createdTime?: string;
      action?: string;
    };
    return {
      id: raw.id ?? "",
      author: raw.author?.displayName ?? raw.author?.emailAddress ?? "Unknown",
      content: raw.content ?? "",
      createdTime: raw.createdTime ?? null,
      action: raw.action ?? null,
    };
  }
}
