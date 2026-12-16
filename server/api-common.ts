import { createCodedError, parseCodedError } from "../shared/errors";
import { DRIVE_FILE_FIELDS, type RawDriveFile } from "./drive-utils";
import { httpRequest } from "./http-client";

export const DRIVE_API = "https://www.googleapis.com/drive/v3";
export const DRIVE_UPLOAD_API = "https://www.googleapis.com/upload/drive/v3";
export const DOCS_API = "https://docs.googleapis.com/v1";
export const SHEETS_API = "https://sheets.googleapis.com/v4/spreadsheets";
export const SLIDES_API = "https://slides.googleapis.com/v1/presentations";

export type AuthHeadersFn = (
  extra?: Record<string, string>,
) => Promise<Record<string, string>>;

export async function getFileMetadata(
  authHeaders: AuthHeadersFn,
  documentId: string,
): Promise<RawDriveFile> {
  const headers = await authHeaders();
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

export const PREVIEW_IMAGE_PDF_MAX_BYTES = 10 * 1024 * 1024;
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

export function guessMimeFromName(name: string): string {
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
  if (
    lower.endsWith(".ts") ||
    lower.endsWith(".tsx") ||
    lower.endsWith(".jsx") ||
    lower.endsWith(".py") ||
    lower.endsWith(".go") ||
    lower.endsWith(".rs") ||
    lower.endsWith(".java") ||
    lower.endsWith(".c") ||
    lower.endsWith(".cpp") ||
    lower.endsWith(".h") ||
    lower.endsWith(".rb") ||
    lower.endsWith(".php") ||
    lower.endsWith(".sh") ||
    lower.endsWith(".yml") ||
    lower.endsWith(".yaml")
  ) {
    return "text/plain";
  }
  return "";
}

export function parseCsvRows(csvText: string): string[][] {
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

export function rowsToMarkdownTable(rows: string[][]): string {
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim().length > 0));
  if (nonEmpty.length === 0) return "";

  const colCount = Math.max(...nonEmpty.map((r) => r.length), 1);
  const escapeCell = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ").trim();
  const header = nonEmpty[0]!;
  const headerCells = Array.from({ length: colCount }, (_, idx) =>
    escapeCell(header[idx] ?? `Col ${idx + 1}`),
  );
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

export function parseCsvToMarkdownTable(csvText: string): string {
  return rowsToMarkdownTable(parseCsvRows(csvText));
}

export function rethrowDocsWriteError(
  error: unknown,
  expectedRevisionId: string | null,
): never {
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
