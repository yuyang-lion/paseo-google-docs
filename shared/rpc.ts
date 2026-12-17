import { defineRpc, PluginAttachmentSearchPayloadSchema } from "@getpaseo/plugin";
import { z } from "zod";

export const fileKindSchema = z.enum([
  "folder",
  "doc",
  "sheet",
  "slide",
  "markdown",
  "pdf",
  "image",
  "office",
  "other",
]);
export type FileKind = z.infer<typeof fileKindSchema>;

export const creatableKindSchema = z.enum(["doc", "sheet", "slide", "markdown"]);
export type CreatableFileKind = z.infer<typeof creatableKindSchema>;

export const oauthScopeModeSchema = z.enum(["full", "minimal"]);
export type OAuthScopeMode = z.infer<typeof oauthScopeModeSchema>;

export const oauthAuthStrategySchema = z.enum(["broker", "custom_callback", "loopback"]);
export type OAuthAuthStrategy = z.infer<typeof oauthAuthStrategySchema>;

export const googleAccountSummarySchema = z.object({
  id: z.string(),
  email: z.string(),
  label: z.string(),
  active: z.boolean(),
  scopeMode: oauthScopeModeSchema,
  scopes: z.array(z.string()),
  addedAt: z.string(),
});
export type GoogleAccountSummary = z.infer<typeof googleAccountSummarySchema>;

export const UPLOAD_MAX_BYTES = 10 * 1024 * 1024;
export const EXPORT_MAX_BYTES = 10 * 1024 * 1024;

export const driveFileSchema = z.object({
  id: z.string(),
  name: z.string(),
  mimeType: z.string(),
  fileKind: fileKindSchema,
  isFolder: z.boolean(),
  modifiedTime: z.string().nullable(),
  webViewLink: z.string(),
  embedUrl: z.string(),
  embedMinimalUrl: z.string(),
  parents: z.array(z.string()),
  ownerEmail: z.string().nullable(),
  ownerName: z.string().nullable(),
  size: z.number().nullable(),
  starred: z.boolean(),
  shared: z.boolean(),
});

export type DriveFile = z.infer<typeof driveFileSchema>;

export const drivePermissionRoleSchema = z.enum(["reader", "commenter", "writer"]);
export type DrivePermissionRole = z.infer<typeof drivePermissionRoleSchema>;

export const drivePermissionSchema = z.object({
  id: z.string(),
  type: z.string(),
  role: z.string(),
  emailAddress: z.string().nullable(),
  displayName: z.string().nullable(),
});

export type DrivePermission = z.infer<typeof drivePermissionSchema>;

export const driveRevisionSchema = z.object({
  id: z.string(),
  modifiedTime: z.string().nullable(),
  lastModifyingUserName: z.string().nullable(),
  lastModifyingUserEmail: z.string().nullable(),
  size: z.number().nullable(),
  keepForever: z.boolean(),
});

export type DriveRevision = z.infer<typeof driveRevisionSchema>;

export const sheetTabSchema = z.object({
  title: z.string(),
  sheetId: z.number().int(),
  rows: z.array(z.array(z.string())),
});

export type SheetTab = z.infer<typeof sheetTabSchema>;

export const slidePageSchema = z.object({
  slideId: z.string(),
  pageNumber: z.number().int(),
  title: z.string(),
  body: z.string(),
  speakerNotes: z.string(),
  titleObjectId: z.string().nullable(),
  bodyObjectId: z.string().nullable(),
  notesObjectId: z.string().nullable().optional(),
});

export type SlidePage = z.infer<typeof slidePageSchema>;

export const docRichSummarySchema = z.object({
  hasRichElements: z.boolean(),
  imageCount: z.number().int(),
  tableCount: z.number().int(),
  equationCount: z.number().int(),
  otherRichCount: z.number().int(),
});

export type DocRichSummary = z.infer<typeof docRichSummarySchema>;

export const docCommentReplySchema = z.object({
  author: z.string(),
  content: z.string(),
  createdTime: z.string().nullable(),
});

export const docCommentSchema = z.object({
  id: z.string(),
  author: z.string(),
  content: z.string(),
  quotedText: z.string().nullable(),
  resolved: z.boolean(),
  createdTime: z.string().nullable(),
  replies: z.array(docCommentReplySchema),
});

export type DocComment = z.infer<typeof docCommentSchema>;

export const authStatusRpc = defineRpc({
  name: "gdocs.status",
  input: z.object({
    forceRefresh: z.boolean().optional(),
  }),
  output: z.object({
    authenticated: z.boolean(),
    activeMode: z.enum(["service_account", "oauth2", "unconfigured", "error"]),
    identity: z.string().nullable(),
    serviceAccountPath: z.string(),
    serviceAccountPresent: z.boolean(),
    oauthClientPresent: z.boolean(),
    oauthTokenPresent: z.boolean(),
    error: z.string().nullable(),
  }),
});

export const saveCredentialsRpc = defineRpc({
  name: "gdocs.save-credentials",
  input: z.object({
    kind: z.enum(["service_account", "oauth_client"]),
    jsonText: z.string().min(2),
  }),
  output: z.object({
    ok: z.boolean(),
    savedPath: z.string(),
    identity: z.string().nullable(),
    message: z.string(),
  }),
});

export const driveSectionSchema = z.enum(["my-drive", "shared", "recent", "starred", "trash"]);
export type DriveSection = z.infer<typeof driveSectionSchema>;

export const driveSortBySchema = z.enum(["modifiedTime", "name", "size"]);
export type DriveSortBy = z.infer<typeof driveSortBySchema>;

export const driveSortOrderSchema = z.enum(["asc", "desc"]);
export type DriveSortOrder = z.infer<typeof driveSortOrderSchema>;

export const listFilesRpc = defineRpc({
  name: "gdocs.list",
  input: z.object({
    query: z.string().optional(),
    folderId: z.string().optional(),
    fileKind: z
      .enum(["all", "doc", "sheet", "slide", "markdown", "pdf", "image", "office", "other"])
      .optional(),
    section: driveSectionSchema.optional(),
    pageSize: z.number().int().min(1).max(100).optional(),
    sortBy: driveSortBySchema.optional(),
    sortOrder: driveSortOrderSchema.optional(),
    pageToken: z.string().optional(),
  }),
  output: z.object({
    folders: z.array(driveFileSchema),
    files: z.array(driveFileSchema),
    nextPageToken: z.string().nullable(),
  }),
});

export const readDocRpc = defineRpc({
  name: "gdocs.read",
  input: z.object({
    documentId: z.string().min(1),
  }),
  output: z.object({
    documentId: z.string(),
    title: z.string(),
    fileKind: creatableKindSchema,
    mimeType: z.string(),
    revisionId: z.string().nullable(),
    webViewLink: z.string(),
    embedUrl: z.string(),
    embedMinimalUrl: z.string(),
    plainText: z.string(),
    markdown: z.string(),
    editableInline: z.boolean(),
    charCount: z.number().int(),
    sheetsApiEnabled: z.boolean().optional(),
    sheetsApiHint: z.string().nullable().optional(),
    sheetTabs: z.array(sheetTabSchema).optional(),
    slidesApiEnabled: z.boolean().optional(),
    slidesApiHint: z.string().nullable().optional(),
    slides: z.array(slidePageSchema).optional(),
    richSummary: docRichSummarySchema.optional(),
  }),
});

export const saveDocRpc = defineRpc({
  name: "gdocs.save",
  input: z.object({
    documentId: z.string().min(1),
    content: z.string(),
    title: z.string().optional(),
    expectedRevisionId: z.string().nullable().optional(),
    forceOverwriteRich: z.boolean().optional(),
    writeMode: z.enum(["markdown", "plain"]).optional(),
  }),
  output: z.object({
    documentId: z.string(),
    title: z.string(),
    fileKind: creatableKindSchema,
    revisionId: z.string().nullable(),
    charCount: z.number().int(),
    savedAt: z.string(),
  }),
});

export const appendDocRpc = defineRpc({
  name: "gdocs.append",
  input: z.object({
    documentId: z.string().min(1),
    content: z.string(),
    expectedRevisionId: z.string().nullable().optional(),
  }),
  output: z.object({
    documentId: z.string(),
    title: z.string(),
    fileKind: creatableKindSchema,
    revisionId: z.string().nullable(),
    charCount: z.number().int(),
    savedAt: z.string(),
  }),
});

export const saveSheetRpc = defineRpc({
  name: "gdocs.save-sheet",
  input: z.object({
    documentId: z.string().min(1),
    sheetTitle: z.string().min(1),
    rows: z.array(z.array(z.string())),
    title: z.string().optional(),
  }),
  output: z.object({
    documentId: z.string(),
    title: z.string(),
    sheetTitle: z.string(),
    updatedRows: z.number().int(),
    updatedCells: z.number().int(),
    savedAt: z.string(),
  }),
});

export const sheetTabActionRpc = defineRpc({
  name: "gdocs.sheet-tab-action",
  input: z.object({
    documentId: z.string().min(1),
    action: z.enum(["add", "rename", "delete"]),
    sheetId: z.number().optional(),
    title: z.string().optional(),
  }),
  output: z.object({
    documentId: z.string(),
    action: z.enum(["add", "rename", "delete"]),
    sheetId: z.number().nullable(),
    title: z.string().nullable(),
    savedAt: z.string(),
  }),
});

export const createDocRpc = defineRpc({
  name: "gdocs.create",
  input: z.object({
    title: z.string().min(1),
    fileKind: creatableKindSchema.default("doc"),
    content: z.string().optional(),
    folderId: z.string().optional(),
  }),
  output: z.object({
    documentId: z.string(),
    title: z.string(),
    fileKind: creatableKindSchema,
    webViewLink: z.string(),
    embedUrl: z.string(),
    embedMinimalUrl: z.string(),
  }),
});

export const commentsRpc = defineRpc({
  name: "gdocs.comments",
  input: z.object({
    documentId: z.string().min(1),
  }),
  output: z.object({
    documentId: z.string(),
    comments: z.array(docCommentSchema),
  }),
});

export const createCommentRpc = defineRpc({
  name: "gdocs.comment-create",
  input: z.object({
    documentId: z.string().min(1),
    content: z.string(),
    quotedText: z.string().optional(),
  }),
  output: docCommentSchema,
});

export const replyCommentRpc = defineRpc({
  name: "gdocs.comment-reply",
  input: z.object({
    documentId: z.string().min(1),
    commentId: z.string().min(1),
    content: z.string().optional(),
    action: z.enum(["resolve", "reopen"]).optional(),
  }),
  output: z.object({
    id: z.string(),
    author: z.string(),
    content: z.string(),
    createdTime: z.string().nullable(),
    action: z.string().nullable(),
  }),
});

export const accountsListRpc = defineRpc({
  name: "gdocs.accounts-list",
  input: z.object({}),
  output: z.object({
    accounts: z.array(googleAccountSummarySchema),
    activeAccountId: z.string().nullable(),
    activeMode: z.enum(["service_account", "oauth2", "unconfigured", "error"]),
    domains: z.array(z.string()),
    scopes: z.array(z.string()),
    scopeMode: oauthScopeModeSchema,
    serviceAccountPresent: z.boolean(),
    serviceAccountEmail: z.string().nullable(),
    oauthClientSource: z.enum(["custom", "builtin", "none"]),
    oauthAuthStrategy: oauthAuthStrategySchema,
    oauthBrokerConfigured: z.boolean(),
    effectiveCallbackUrl: z.string().nullable(),
  }),
});

export const accountSwitchRpc = defineRpc({
  name: "gdocs.account-switch",
  input: z.object({ accountId: z.string().min(1) }),
  output: z.object({
    ok: z.boolean(),
    activeAccountId: z.string(),
    identity: z.string(),
  }),
});

export const accountLabelRpc = defineRpc({
  name: "gdocs.account-label",
  input: z.object({ accountId: z.string().min(1), label: z.string().max(40) }),
  output: z.object({
    ok: z.boolean(),
    account: googleAccountSummarySchema,
  }),
});

export const accountRemoveRpc = defineRpc({
  name: "gdocs.account-remove",
  input: z.object({ accountId: z.string().min(1) }),
  output: z.object({
    ok: z.boolean(),
    remainingCount: z.number().int(),
    activeAccountId: z.string().nullable(),
  }),
});

export const oauthLoopbackStartRpc = defineRpc({
  name: "gdocs.oauth-loopback-start",
  input: z.object({
    scopeMode: oauthScopeModeSchema.optional(),
  }),
  output: z.object({
    sessionId: z.string(),
    authUrl: z.string(),
    redirectUri: z.string(),
    state: z.string(),
    strategy: oauthAuthStrategySchema,
  }),
});

export const oauthLoopbackStatusRpc = defineRpc({
  name: "gdocs.oauth-loopback-status",
  input: z.object({
    sessionId: z.string().min(1),
  }),
  output: z.object({
    status: z.enum(["pending", "completed", "error", "expired", "idle"]),
    identity: z.string().nullable(),
    error: z.string().nullable(),
  }),
});

export const oauthLoopbackCompleteRpc = defineRpc({
  name: "gdocs.oauth-loopback-complete",
  input: z.object({
    sessionId: z.string().min(1),
    callbackUrlOrCode: z.string().min(4),
  }),
  output: z.object({
    ok: z.boolean(),
    identity: z.string().nullable(),
    message: z.string(),
  }),
});

export const oauthLoopbackCancelRpc = defineRpc({
  name: "gdocs.oauth-loopback-cancel",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
  }),
});

export const signOutRpc = defineRpc({
  name: "gdocs.sign-out",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    message: z.string(),
  }),
});

export const resumeServiceAccountRpc = defineRpc({
  name: "gdocs.resume-sa",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    authenticated: z.boolean(),
    identity: z.string().nullable(),
    message: z.string(),
  }),
});

export const driveAboutRpc = defineRpc({
  name: "gdocs.about",
  input: z.object({}),
  output: z.object({
    displayName: z.string().nullable(),
    emailAddress: z.string().nullable(),
    storageLimit: z.number().nullable(),
    storageUsage: z.number().nullable(),
  }),
});

export const createFolderRpc = defineRpc({
  name: "gdocs.create-folder",
  input: z.object({
    name: z.string().min(1),
    parentId: z.string().optional(),
  }),
  output: driveFileSchema,
});

export const uploadFileRpc = defineRpc({
  name: "gdocs.upload-file",
  input: z.object({
    name: z.string(),
    mimeType: z.string().optional(),
    base64Data: z.string(),
    parentId: z.string().optional(),
  }),
  output: driveFileSchema,
});

export const moveFileRpc = defineRpc({
  name: "gdocs.move-file",
  input: z.object({
    fileId: z.string().min(1),
    targetFolderId: z.string().min(1),
  }),
  output: driveFileSchema,
});

export const permissionsListRpc = defineRpc({
  name: "gdocs.permissions-list",
  input: z.object({
    fileId: z.string().min(1),
  }),
  output: z.object({
    fileId: z.string(),
    permissions: z.array(drivePermissionSchema),
  }),
});

export const permissionCreateRpc = defineRpc({
  name: "gdocs.permission-create",
  input: z.object({
    fileId: z.string().min(1),
    type: z.enum(["user", "anyone"]),
    role: drivePermissionRoleSchema,
    emailAddress: z.string().optional(),
    sendNotificationEmail: z.boolean().optional(),
  }),
  output: drivePermissionSchema,
});

export const permissionDeleteRpc = defineRpc({
  name: "gdocs.permission-delete",
  input: z.object({
    fileId: z.string().min(1),
    permissionId: z.string().min(1),
  }),
  output: z.object({
    ok: z.boolean(),
    fileId: z.string(),
    permissionId: z.string(),
  }),
});

export const fileActionRpc = defineRpc({
  name: "gdocs.file-action",
  input: z.object({
    fileId: z.string().min(1),
    action: z.enum(["rename", "star", "unstar", "trash", "restore", "copy", "delete_forever"]),
    name: z.string().optional(),
  }),
  output: driveFileSchema,
});

export const saveSlideRpc = defineRpc({
  name: "gdocs.save-slide",
  input: z.object({
    documentId: z.string().min(1),
    slideId: z.string().min(1),
    title: z.string(),
    body: z.string(),
    speakerNotes: z.string().optional(),
    docTitle: z.string().optional(),
  }),
  output: z.object({
    documentId: z.string(),
    title: z.string(),
    slideId: z.string(),
    savedAt: z.string(),
  }),
});

export const addSlideRpc = defineRpc({
  name: "gdocs.add-slide",
  input: z.object({
    documentId: z.string().min(1),
    title: z.string().optional(),
    body: z.string().optional(),
  }),
  output: z.object({
    documentId: z.string(),
    slideId: z.string(),
    pageCount: z.number().int(),
  }),
});

export const deleteSlideRpc = defineRpc({
  name: "gdocs.delete-slide",
  input: z.object({
    documentId: z.string().min(1),
    slideId: z.string().min(1),
  }),
  output: z.object({
    documentId: z.string(),
    slideId: z.string(),
    pageCount: z.number().int(),
    deletedAt: z.string(),
  }),
});

export const reorderSlideRpc = defineRpc({
  name: "gdocs.reorder-slide",
  input: z.object({
    documentId: z.string().min(1),
    slideId: z.string().min(1),
    fromIndex: z.number().int().min(0),
    toIndex: z.number().int().min(0),
  }),
  output: z.object({
    documentId: z.string(),
    slideId: z.string(),
    fromIndex: z.number().int(),
    toIndex: z.number().int(),
    savedAt: z.string(),
  }),
});

export const previewKindSchema = z.enum(["image", "pdf", "text", "unsupported"]);
export type PreviewKind = z.infer<typeof previewKindSchema>;

export const previewFileRpc = defineRpc({
  name: "gdocs.preview-file",
  input: z.object({
    documentId: z.string().min(1),
  }),
  output: z.object({
    documentId: z.string(),
    title: z.string(),
    fileKind: fileKindSchema,
    mimeType: z.string(),
    size: z.number().nullable(),
    modifiedTime: z.string().nullable(),
    webViewLink: z.string(),
    previewKind: previewKindSchema,
    dataUrl: z.string().nullable(),
    textContent: z.string().nullable(),
    tooLarge: z.boolean(),
  }),
});

export const revisionsListRpc = defineRpc({
  name: "gdocs.revisions-list",
  input: z.object({
    documentId: z.string().min(1),
    pageSize: z.number().int().min(1).max(100).optional(),
  }),
  output: z.object({
    documentId: z.string(),
    revisions: z.array(driveRevisionSchema),
  }),
});

export const exportFormatSchema = z.enum([
  "pdf",
  "docx",
  "md",
  "xlsx",
  "csv",
  "pptx",
  "raw",
]);
export type ExportFormat = z.infer<typeof exportFormatSchema>;

export const exportFileRpc = defineRpc({
  name: "gdocs.export-file",
  input: z.object({
    documentId: z.string().min(1),
    format: exportFormatSchema,
  }),
  output: z.object({
    documentId: z.string(),
    fileName: z.string(),
    mimeType: z.string(),
    base64Data: z.string(),
    size: z.number().int(),
  }),
});

export const apiHealthStatusSchema = z.enum([
  "ok",
  "disabled",
  "auth_error",
  "network_error",
  "skipped",
]);
export type ApiHealthStatus = z.infer<typeof apiHealthStatusSchema>;

export const apiHealthServiceSchema = z.enum(["drive", "docs", "sheets", "slides"]);
export type ApiHealthService = z.infer<typeof apiHealthServiceSchema>;

export const apiHealthItemSchema = z.object({
  service: apiHealthServiceSchema,
  status: apiHealthStatusSchema,
  latencyMs: z.number().int().nullable(),
  enableUrl: z.string().nullable(),
  errorCode: z.string().nullable(),
  detail: z.string().nullable(),
});
export type ApiHealthItem = z.infer<typeof apiHealthItemSchema>;

export const searchDriveAttachmentsRpc = defineRpc({
  name: "gdocs.attachments-search",
  input: z.object({ query: z.string().default("") }),
  output: PluginAttachmentSearchPayloadSchema,
});

export const healthCheckRpc = defineRpc({
  name: "gdocs.health-check",
  input: z.object({}),
  output: z.object({
    checkedAt: z.string(),
    authenticated: z.boolean(),
    identity: z.string().nullable(),
    activeMode: z.enum(["service_account", "oauth2", "unconfigured", "error"]),
    services: z.array(apiHealthItemSchema),
  }),
});
