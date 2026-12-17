import { defineAgentTool } from "@getpaseo/plugin/server";
import { z } from "zod";
import { createCodedError } from "../shared/errors";
import { DEFAULT_SETTINGS, type GoogleDocsSettings } from "../shared/settings";
import type { GoogleDocsApi } from "./google-api";

export type AgentPermissionGroup = "create" | "edit" | "comment" | "share";

const READ_ONLY_TOOLS = new Set([
  "google_docs_list",
  "google_docs_read",
  "google_docs_comments",
  "google_docs_revisions",
]);

const TOOL_PERMISSION_GROUPS: Record<string, AgentPermissionGroup> = {
  google_docs_create: "create",
  google_slides_add: "create",
  google_docs_save: "edit",
  google_docs_append: "edit",
  google_sheets_save: "edit",
  google_slides_save: "edit",
  google_docs_comment_add: "comment",
  google_drive_share: "share",
};

export function checkAgentToolPermission(
  toolName: string,
  settings: GoogleDocsSettings,
):
  | { allowed: true }
  | { allowed: false; permissionGroup: AgentPermissionGroup } {
  if (READ_ONLY_TOOLS.has(toolName)) return { allowed: true };
  const group = TOOL_PERMISSION_GROUPS[toolName];
  if (!group) return { allowed: true };
  const allowed =
    group === "create"
      ? settings.permCreate
      : group === "edit"
        ? settings.permEdit
        : group === "comment"
          ? settings.permComment
          : settings.permShare;
  if (allowed) return { allowed: true };
  return { allowed: false, permissionGroup: group };
}

export function createGoogleDocsAgentTools(
  api: GoogleDocsApi,
  getSettings: () => GoogleDocsSettings = () => DEFAULT_SETTINGS,
) {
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
      const check = checkAgentToolPermission("google_docs_save", getSettings());
      if (!check.allowed) {
        return {
          isError: true,
          text: createCodedError("ERR_AGENT_PERMISSION_DENIED", {
            permission: check.permissionGroup,
          }).message,
        };
      }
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
      const check = checkAgentToolPermission("google_docs_create", getSettings());
      if (!check.allowed) {
        return {
          isError: true,
          text: createCodedError("ERR_AGENT_PERMISSION_DENIED", {
            permission: check.permissionGroup,
          }).message,
        };
      }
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
      const check = checkAgentToolPermission("google_sheets_save", getSettings());
      if (!check.allowed) {
        return {
          isError: true,
          text: createCodedError("ERR_AGENT_PERMISSION_DENIED", {
            permission: check.permissionGroup,
          }).message,
        };
      }
      try {
        const res = await api.saveSheet({ documentId, sheetTitle, rows, title });
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const appendDoc = defineAgentTool({
    name: "google_docs_append",
    title: "Append Markdown to Google Doc (Lossless)",
    description:
      "Append Markdown content to the end of an existing Google Doc without deleting existing content. Lossless: preserves images, tables, equations, and other rich elements.",
    input: z.object({
      documentId: z.string().min(1).describe("Google Docs file ID or URL."),
      content: z.string().describe("Markdown content to append to the end of the document."),
      expectedRevisionId: z
        .string()
        .nullable()
        .optional()
        .describe("Optional optimistic-lock revision ID from a previous read/save."),
    }),
    async execute({ documentId, content, expectedRevisionId }) {
      const check = checkAgentToolPermission("google_docs_append", getSettings());
      if (!check.allowed) {
        return {
          isError: true,
          text: createCodedError("ERR_AGENT_PERMISSION_DENIED", {
            permission: check.permissionGroup,
          }).message,
        };
      }
      try {
        const res = await api.appendDocument({ documentId, content, expectedRevisionId });
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const commentAdd = defineAgentTool({
    name: "google_docs_comment_add",
    title: "Add, Reply to, Resolve, or Reopen Google Drive Comments",
    description:
      "Create a new comment on a Google Doc/Sheet/Slide, or reply to / resolve / reopen an existing comment by passing commentId (with optional action resolve or reopen).",
    input: z.object({
      documentId: z.string().min(1).describe("Google Drive file ID or URL."),
      commentId: z
        .string()
        .optional()
        .describe("Existing comment ID to reply to / resolve / reopen. Omit to create a new comment."),
      content: z
        .string()
        .optional()
        .describe("Comment or reply text. Required when creating a comment or replying without action."),
      quotedText: z
        .string()
        .optional()
        .describe("Optional quoted text for a newly created comment."),
      action: z
        .enum(["resolve", "reopen"])
        .optional()
        .describe("Optional action when updating an existing comment."),
    }),
    async execute({ documentId, commentId, content, quotedText, action }) {
      const check = checkAgentToolPermission("google_docs_comment_add", getSettings());
      if (!check.allowed) {
        return {
          isError: true,
          text: createCodedError("ERR_AGENT_PERMISSION_DENIED", {
            permission: check.permissionGroup,
          }).message,
        };
      }
      try {
        if (commentId) {
          const res = await api.replyComment({ documentId, commentId, content, action });
          return { text: JSON.stringify(res, null, 2), structuredContent: res };
        }
        const res = await api.createComment({ documentId, content: content ?? "", quotedText });
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const saveSlides = defineAgentTool({
    name: "google_slides_save",
    title: "Update a Google Slides Page",
    description:
      "Update the title, body, and optional speaker notes of an existing slide page in a Google Slides presentation.",
    input: z.object({
      documentId: z.string().min(1).describe("Google Slides presentation ID or URL."),
      slideId: z.string().min(1).describe("Slide page objectId."),
      title: z.string().describe("Slide title text."),
      body: z.string().describe("Slide body text."),
      speakerNotes: z.string().optional().describe("Optional speaker notes text."),
      docTitle: z.string().optional().describe("Optional new presentation title."),
    }),
    async execute({ documentId, slideId, title, body, speakerNotes, docTitle }) {
      const check = checkAgentToolPermission("google_slides_save", getSettings());
      if (!check.allowed) {
        return {
          isError: true,
          text: createCodedError("ERR_AGENT_PERMISSION_DENIED", {
            permission: check.permissionGroup,
          }).message,
        };
      }
      try {
        const res = await api.saveSlide({
          documentId,
          slideId,
          title,
          body,
          speakerNotes,
          docTitle,
        });
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const addSlide = defineAgentTool({
    name: "google_slides_add",
    title: "Add a Google Slides Page",
    description:
      "Add a new slide page (with optional title and body) to an existing Google Slides presentation.",
    input: z.object({
      documentId: z.string().min(1).describe("Google Slides presentation ID or URL."),
      title: z.string().optional().describe("Optional title text for the new slide."),
      body: z.string().optional().describe("Optional body text for the new slide."),
    }),
    async execute({ documentId, title, body }) {
      const check = checkAgentToolPermission("google_slides_add", getSettings());
      if (!check.allowed) {
        return {
          isError: true,
          text: createCodedError("ERR_AGENT_PERMISSION_DENIED", {
            permission: check.permissionGroup,
          }).message,
        };
      }
      try {
        const res = await api.addSlide({ documentId, title, body });
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const driveShare = defineAgentTool({
    name: "google_drive_share",
    title: "Manage Google Drive Sharing Permissions",
    description:
      "List, add, or remove sharing permissions on a Google Drive file or folder. Use action=list to inspect permissions, action=add to grant access (type=user requires emailAddress; type=anyone shares by link), or action=remove with permissionId.",
    input: z.object({
      fileId: z.string().min(1).describe("Google Drive file ID or URL."),
      action: z.enum(["list", "add", "remove"]).describe("Permission action to perform."),
      emailAddress: z
        .string()
        .optional()
        .describe("Email address when type is user and action is add."),
      role: z
        .enum(["reader", "commenter", "writer"])
        .optional()
        .describe("Permission role for action=add (default: reader)."),
      type: z
        .enum(["user", "anyone"])
        .optional()
        .describe("Permission type for action=add (default: user when emailAddress is provided, otherwise anyone)."),
      permissionId: z
        .string()
        .optional()
        .describe("Permission ID required for action=remove."),
    }),
    async execute({ fileId, action, emailAddress, role, type, permissionId }) {
      const check = checkAgentToolPermission("google_drive_share", getSettings());
      if (!check.allowed) {
        return {
          isError: true,
          text: createCodedError("ERR_AGENT_PERMISSION_DENIED", {
            permission: check.permissionGroup,
          }).message,
        };
      }
      try {
        let res: unknown;
        if (action === "list") {
          res = await api.listPermissions(fileId);
        } else if (action === "add") {
          res = await api.createPermission({
            fileId,
            type: type ?? (emailAddress ? "user" : "anyone"),
            role: role ?? "reader",
            emailAddress,
          });
        } else {
          res = await api.deletePermission(fileId, permissionId ?? "");
        }
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  const listRevisions = defineAgentTool({
    name: "google_docs_revisions",
    title: "List Google Drive File Revisions",
    description:
      "List the version history (revision ID, modified time, last modifying user, size, keepForever) for a Google Doc, Sheet, Slide, or Drive file, newest first.",
    input: z.object({
      documentId: z.string().min(1).describe("Google Drive file ID or URL."),
      pageSize: z
        .number()
        .int()
        .min(1)
        .max(100)
        .optional()
        .describe("Optional maximum number of revisions to fetch (1-100)."),
    }),
    async execute({ documentId, pageSize }) {
      try {
        const res = await api.listRevisions({ documentId, pageSize });
        return { text: JSON.stringify(res, null, 2), structuredContent: res };
      } catch (error) {
        return { isError: true, text: error instanceof Error ? error.message : String(error) };
      }
    },
  });

  return [
    listDocs,
    readDoc,
    saveDoc,
    saveSheet,
    createDoc,
    listComments,
    appendDoc,
    commentAdd,
    saveSlides,
    addSlide,
    driveShare,
    listRevisions,
  ];
}
