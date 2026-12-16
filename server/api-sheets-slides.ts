import { createCodedError } from "../shared/errors";
import { httpRequest } from "./http-client";
import {
  DRIVE_API,
  SHEETS_API,
  SLIDES_API,
  getFileMetadata,
  type AuthHeadersFn,
} from "./api-common";
import { extractDocumentId } from "./drive-utils";
import {
  computeSlideInsertionIndex,
  createSlideTextBoxRequest,
  extractSlideTextElements,
  getShapeTextById,
  newSlideObjectId,
  parsePresentationSlides,
  type RawPresentation,
} from "./slides-parser";

export async function saveSheet(authHeaders: AuthHeadersFn, input: {
  documentId: string;
  sheetTitle: string;
  rows: string[][];
  title?: string;
}) {
  const headers = await authHeaders({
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
    const meta = await getFileMetadata(authHeaders, documentId);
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
    const meta = await getFileMetadata(authHeaders, documentId);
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

export async function saveSlide(authHeaders: AuthHeadersFn, input: {
  documentId: string;
  slideId: string;
  title: string;
  body: string;
  speakerNotes?: string;
  docTitle?: string;
}) {
  const headers = await authHeaders({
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

export async function addSlide(authHeaders: AuthHeadersFn, input: { documentId: string; title?: string; body?: string }) {
  const headers = await authHeaders({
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

export async function deleteSlide(authHeaders: AuthHeadersFn, input: { documentId: string; slideId: string }) {
  const headers = await authHeaders({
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

export async function reorderSlide(authHeaders: AuthHeadersFn, input: {
  documentId: string;
  slideId: string;
  fromIndex: number;
  toIndex: number;
}) {
  const headers = await authHeaders({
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

export async function sheetTabAction(
  authHeaders: AuthHeadersFn,
  input: {
    documentId: string;
    action: "add" | "rename" | "delete";
    sheetId?: number;
    title?: string;
  },
) {
  const headers = await authHeaders({
    "Content-Type": "application/json; charset=utf-8",
  });
  const documentId = extractDocumentId(input.documentId);
  const title = (input.title ?? "").trim();
  const savedAt = new Date().toISOString();

  if (input.action === "add") {
    if (!title) throw createCodedError("ERR_SHEET_TAB_TITLE_REQUIRED");
    const resp = await httpRequest(
      `${SHEETS_API}/${encodeURIComponent(documentId)}:batchUpdate`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          requests: [{ addSheet: { properties: { title } } }],
        }),
      },
    );
    const data = JSON.parse(resp.body.toString("utf8")) as {
      replies?: Array<{
        addSheet?: { properties?: { sheetId?: number; title?: string } };
      }>;
    };
    const newSheetId = data.replies?.[0]?.addSheet?.properties?.sheetId ?? null;
    const newTitle = data.replies?.[0]?.addSheet?.properties?.title ?? title;
    return {
      documentId,
      action: "add" as const,
      sheetId: newSheetId,
      title: newTitle,
      savedAt,
    };
  }

  if (input.action === "rename") {
    if (input.sheetId === undefined || !title) {
      throw createCodedError("ERR_SHEET_TAB_TITLE_REQUIRED");
    }
    await httpRequest(`${SHEETS_API}/${encodeURIComponent(documentId)}:batchUpdate`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        requests: [
          {
            updateSheetProperties: {
              properties: { sheetId: input.sheetId, title },
              fields: "title",
            },
          },
        ],
      }),
    });
    return {
      documentId,
      action: "rename" as const,
      sheetId: input.sheetId,
      title,
      savedAt,
    };
  }

  if (input.sheetId === undefined) {
    throw createCodedError("ERR_SHEET_TAB_TITLE_REQUIRED");
  }
  const metaParams = new URLSearchParams({
    fields: "sheets(properties(sheetId,title))",
  });
  const metaResp = await httpRequest(
    `${SHEETS_API}/${encodeURIComponent(documentId)}?${metaParams.toString()}`,
    { headers },
  );
  const meta = JSON.parse(metaResp.body.toString("utf8")) as {
    sheets?: Array<{ properties?: { sheetId?: number; title?: string } }>;
  };
  const sheets = meta.sheets ?? [];
  if (sheets.length <= 1) {
    throw createCodedError("ERR_SHEET_DELETE_LAST");
  }
  const matched = sheets.find((sheet) => sheet.properties?.sheetId === input.sheetId);
  await httpRequest(`${SHEETS_API}/${encodeURIComponent(documentId)}:batchUpdate`, {
    method: "POST",
    headers,
    body: JSON.stringify({
      requests: [{ deleteSheet: { sheetId: input.sheetId } }],
    }),
  });
  return {
    documentId,
    action: "delete" as const,
    sheetId: input.sheetId,
    title: matched?.properties?.title ?? null,
    savedAt,
  };
}
