import { defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import type { GoogleDocsApi } from "./google-api";

export function createGoogleDocsAgentTools(api: GoogleDocsApi) {
  const listDocs = defineAgentTool({
    name: "google_docs_list",
    title: "List Google Drive Docs/Sheets/Slides/MD",
    description:
      "Search or list Google Drive folders, Google Docs, Google Sheets, Google Slides, and Markdown (.md) files accessible to Paseo.",
    input: z.object({
      query: z.string().optional().describe("Optional keyword matching file name or text content."),
      folderId: z.string().optional().describe("Optional Google Drive folder ID to filter by."),
      fileKind: z
        .enum(["all", "doc", "sheet", "slide", "markdown", "pdf", "image", "office", "other"])
        .optional()
        .describe("Optional file type filter (default: all)."),
    }),
    async execute({ query, folderId, fileKind }) {
      try {
        const res = await api.listFiles({ query, folderId, fileKind });
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const readDoc = defineAgentTool({
    name: "google_docs_read",
    title: "Read Google Doc / Sheet / Slide / MD",
    description:
      "Read a Google Doc, Google Sheet (as Markdown table + CSV), Google Slide, or Markdown (.md) file from Google Drive by file ID or URL.",
    input: z.object({
      documentId: z.string().min(1).describe("Google Drive file ID or full docs.google.com / drive.google.com URL."),
    }),
    async execute({ documentId }) {
      try {
        const res = await api.readDocument(documentId);
        return {
          text: `# ${res.title} (${res.fileKind})\n\nURL: ${res.webViewLink}\n\n${res.markdown}`,
          structuredContent: res,
        };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const saveDoc = defineAgentTool({
    name: "google_docs_save",
    title: "Save Google Doc or Markdown (.md)",
    description:
      "Update the full content (and optionally rename the title) of an existing Google Doc or Markdown (.md) file on Google Drive.",
    input: z.object({
      documentId: z.string().min(1).describe("Google Drive file ID or URL."),
      content: z.string().describe("Full replacement text/Markdown content."),
      title: z.string().optional().describe("Optional new file title."),
      expectedRevisionId: z
        .string()
        .nullable()
        .optional()
        .describe("Optional optimistic lock revision ID from a previous read/save."),
      forceOverwriteRich: z
        .boolean()
        .optional()
        .describe("Set true to explicitly overwrite documents containing images, tables, equations, or other rich elements."),
    }),
    async execute({ documentId, content, title, expectedRevisionId, forceOverwriteRich }) {
      try {
        const res = await api.saveDocument({
          documentId,
          content,
          title,
          expectedRevisionId,
          forceOverwriteRich,
        });
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const createDoc = defineAgentTool({
    name: "google_docs_create",
    title: "Create Google Doc / Sheet / Slide / MD",
    description:
      "Create a new Google Doc (doc), Google Sheet (sheet), Google Slide (slide), or Markdown (.md) file inside a shared Google Drive folder.",
    input: z.object({
      title: z.string().min(1).describe("Title / filename of the new file."),
      fileKind: z
        .enum(["doc", "sheet", "slide", "markdown"])
        .optional()
        .describe("File type to create: doc, sheet, slide, or markdown (default: doc)."),
      content: z.string().optional().describe("Optional initial text/Markdown content (for doc or markdown)."),
      folderId: z.string().optional().describe("Optional shared folder ID so the user sees it in their Drive."),
    }),
    async execute({ title, fileKind, content, folderId }) {
      try {
        const res = await api.createDocument({ title, fileKind: fileKind ?? "doc", content, folderId });
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const listComments = defineAgentTool({
    name: "google_docs_comments",
    title: "Read Google Drive File Comments",
    description: "List comments and replies on a Google Doc, Sheet, Slide, or file by ID or URL.",
    input: z.object({
      documentId: z.string().min(1).describe("Google Drive file ID or URL."),
    }),
    async execute({ documentId }) {
      try {
        const res = await api.listComments(documentId);
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const saveSheet = defineAgentTool({
    name: "google_sheets_save",
    title: "Save Google Sheet Grid",
    description:
      "Write a 2D array of string cell values (supports formulas like =SUM(A2:A10)) to a worksheet tab in an existing Google Sheet.",
    input: z.object({
      documentId: z.string().min(1).describe("Google Sheet ID or URL."),
      sheetTitle: z.string().min(1).describe("Worksheet tab name (e.g. Sheet1)."),
      rows: z.array(z.array(z.string())).describe("2D matrix of cell values."),
      title: z.string().optional().describe("Optional new spreadsheet title."),
    }),
    async execute({ documentId, sheetTitle, rows, title }) {
      try {
        const res = await api.saveSheet({ documentId, sheetTitle, rows, title });
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  return [listDocs, readDoc, saveDoc, saveSheet, createDoc, listComments];
}
