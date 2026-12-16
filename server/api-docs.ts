import type {
  CreatableFileKind,
  SheetTab,
  SlidePage,
} from "../shared/rpc";
import { createCodedError } from "../shared/errors";
import { httpRequest } from "./http-client";
import {
  DOC_MIME,
  MARKDOWN_MIME,
  SHEET_MIME,
  SLIDE_MIME,
  buildUrls,
  classifyFileKind,
  extractDocumentId,
  friendlyDriveCreateError,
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
  extractSlidesEnableUrl,
  normalizeSlideText,
  parsePresentationSlides,
  splitSlidesExportText,
  type RawPresentation,
} from "./slides-parser";
import {
  DOCS_API,
  DRIVE_API,
  DRIVE_UPLOAD_API,
  SHEETS_API,
  SLIDES_API,
  getFileMetadata,
  parseCsvRows,
  rethrowDocsWriteError,
  rowsToMarkdownTable,
  type AuthHeadersFn,
} from "./api-common";

export async function readDocument(authHeaders: AuthHeadersFn, rawDocId: string) {
  const headers = await authHeaders();
  const documentId = extractDocumentId(rawDocId);
  const meta = await getFileMetadata(authHeaders, documentId);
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

export async function saveDocument(authHeaders: AuthHeadersFn, input: {
  documentId: string;
  content: string;
  title?: string;
  expectedRevisionId?: string | null;
  forceOverwriteRich?: boolean;
  writeMode?: "markdown" | "plain";
}) {
  const headers = await authHeaders();
  const documentId = extractDocumentId(input.documentId);
  const meta = await getFileMetadata(authHeaders, documentId);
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
      rethrowDocsWriteError(error, expectedRevisionId);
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

export async function appendDocument(authHeaders: AuthHeadersFn, input: {
  documentId: string;
  content: string;
  expectedRevisionId?: string | null;
}) {
  const headers = await authHeaders();
  const documentId = extractDocumentId(input.documentId);
  const meta = await getFileMetadata(authHeaders, documentId);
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
      rethrowDocsWriteError(error, expectedRevisionId);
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

export async function createDocument(authHeaders: AuthHeadersFn, input: {
  title: string;
  fileKind?: CreatableFileKind;
  content?: string;
  folderId?: string;
}) {
  try {
    return await createDocumentInner(authHeaders, input);
  } catch (error) {
    throw friendlyDriveCreateError(error);
  }
}

async function createDocumentInner(authHeaders: AuthHeadersFn, input: {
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

    const headers = await authHeaders({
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

  const headers = await authHeaders({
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

