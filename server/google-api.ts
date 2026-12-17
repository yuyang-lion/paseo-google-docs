import type {
  CreatableFileKind,
  DocComment,
  DriveFile,
  DriveSection,
  DriveSortBy,
  DriveSortOrder,
  ExportFormat,
  FileKind,
  SheetTab,
  SlidePage,
} from "../shared/rpc";
import type { GoogleAuthManager } from "./google-auth";
import type { AuthHeadersFn } from "./api-common";
import {
  listFiles as listFilesImpl,
  getDriveAbout as getDriveAboutImpl,
  createFolder as createFolderImpl,
  fileAction as fileActionImpl,
  uploadFile as uploadFileImpl,
  moveFile as moveFileImpl,
  previewFile as previewFileImpl,
  exportFile as exportFileImpl,
  listPermissions as listPermissionsImpl,
  createPermission as createPermissionImpl,
  deletePermission as deletePermissionImpl,
  listRevisions as listRevisionsImpl,
  searchDriveAttachments as searchDriveAttachmentsImpl,
} from "./api-drive";
import {
  readDocument as readDocumentImpl,
  saveDocument as saveDocumentImpl,
  appendDocument as appendDocumentImpl,
  createDocument as createDocumentImpl,
} from "./api-docs";
import {
  saveSheet as saveSheetImpl,
  sheetTabAction as sheetTabActionImpl,
  saveSlide as saveSlideImpl,
  addSlide as addSlideImpl,
  deleteSlide as deleteSlideImpl,
  reorderSlide as reorderSlideImpl,
} from "./api-sheets-slides";
import {
  listComments as listCommentsImpl,
  createComment as createCommentImpl,
  replyComment as replyCommentImpl,
} from "./api-comments";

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
export type { RawGoogleDoc } from "./docs-parser";
export { buildMarkdownToDocsRequests, buildMarkdownToDocsAppendRequests } from "./docs-markdown";
export { computeSlideInsertionIndex, parsePresentationSlides } from "./slides-parser";
export type { RawPresentation } from "./slides-parser";
export {
  PREVIEW_IMAGE_PDF_MAX_BYTES,
  PREVIEW_TEXT_MAX_BYTES,
  isReadableTextMime,
} from "./api-common";
export { resolveExportTarget } from "./api-drive";
export type { ExportTarget } from "./api-drive";
export { UPLOAD_MAX_BYTES, EXPORT_MAX_BYTES } from "../shared/rpc";

export class GoogleDocsApi {
  constructor(private readonly auth: GoogleAuthManager) {}

  private async authHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
    const { accessToken } = await this.auth.getAccessToken();
    return { Authorization: `Bearer ${accessToken}`, ...extra };
  }

  private headersFn(): AuthHeadersFn {
    return (extra) => this.authHeaders(extra);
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
    return listFilesImpl(this.headersFn(), input, () => this.auth.getAccessToken());
  }

  async getDriveAbout(): Promise<{
    displayName: string | null;
    emailAddress: string | null;
    storageLimit: number | null;
    storageUsage: number | null;
  }> {
    return getDriveAboutImpl(this.headersFn());
  }

  async createFolder(input: { name: string; parentId?: string }): Promise<DriveFile> {
    return createFolderImpl(this.headersFn(), input);
  }

  async fileAction(input: {
    fileId: string;
    action:
      | "rename"
      | "star"
      | "unstar"
      | "trash"
      | "restore"
      | "copy"
      | "delete_forever";
    name?: string;
  }): Promise<DriveFile> {
    return fileActionImpl(this.headersFn(), input);
  }

  async uploadFile(input: {
    name: string;
    mimeType?: string;
    base64Data: string;
    parentId?: string;
  }): Promise<DriveFile> {
    return uploadFileImpl(this.headersFn(), input);
  }

  async moveFile(input: { fileId: string; targetFolderId: string }): Promise<DriveFile> {
    return moveFileImpl(this.headersFn(), input);
  }

  async previewFile(rawDocId: string) {
    return previewFileImpl(this.headersFn(), rawDocId);
  }

  async exportFile(input: { documentId: string; format: ExportFormat }) {
    return exportFileImpl(this.headersFn(), input);
  }

  async listRevisions(input: { documentId: string; pageSize?: number }) {
    return listRevisionsImpl(this.headersFn(), input);
  }

  async searchDriveAttachments(query: string) {
    return searchDriveAttachmentsImpl(this.headersFn(), query, () => this.auth.getAccessToken());
  }

  async listPermissions(fileId: string) {
    return listPermissionsImpl(this.headersFn(), fileId);
  }

  async createPermission(input: {
    fileId: string;
    type: "user" | "anyone";
    role: "reader" | "commenter" | "writer";
    emailAddress?: string;
    sendNotificationEmail?: boolean;
  }) {
    return createPermissionImpl(this.headersFn(), input);
  }

  async deletePermission(fileId: string, permissionId: string) {
    return deletePermissionImpl(this.headersFn(), fileId, permissionId);
  }

  async readDocument(rawDocId: string) {
    return readDocumentImpl(this.headersFn(), rawDocId);
  }

  async saveDocument(input: {
    documentId: string;
    content: string;
    title?: string;
    expectedRevisionId?: string | null;
    forceOverwriteRich?: boolean;
    writeMode?: "markdown" | "plain";
  }) {
    return saveDocumentImpl(this.headersFn(), input);
  }

  async appendDocument(input: {
    documentId: string;
    content: string;
    expectedRevisionId?: string | null;
  }) {
    return appendDocumentImpl(this.headersFn(), input);
  }

  async createDocument(input: {
    title: string;
    fileKind?: CreatableFileKind;
    content?: string;
    folderId?: string;
  }) {
    return createDocumentImpl(this.headersFn(), input);
  }

  async saveSheet(input: {
    documentId: string;
    sheetTitle: string;
    rows: string[][];
    title?: string;
  }) {
    return saveSheetImpl(this.headersFn(), input);
  }

  async sheetTabAction(input: {
    documentId: string;
    action: "add" | "rename" | "delete";
    sheetId?: number;
    title?: string;
  }) {
    return sheetTabActionImpl(this.headersFn(), input);
  }

  async saveSlide(input: {
    documentId: string;
    slideId: string;
    title: string;
    body: string;
    speakerNotes?: string;
    docTitle?: string;
  }) {
    return saveSlideImpl(this.headersFn(), input);
  }

  async addSlide(input: { documentId: string; title?: string; body?: string }) {
    return addSlideImpl(this.headersFn(), input);
  }

  async deleteSlide(input: { documentId: string; slideId: string }) {
    return deleteSlideImpl(this.headersFn(), input);
  }

  async reorderSlide(input: {
    documentId: string;
    slideId: string;
    fromIndex: number;
    toIndex: number;
  }) {
    return reorderSlideImpl(this.headersFn(), input);
  }

  async listComments(rawDocId: string): Promise<{ documentId: string; comments: DocComment[] }> {
    return listCommentsImpl(this.headersFn(), rawDocId);
  }

  async createComment(input: {
    documentId: string;
    content: string;
    quotedText?: string;
  }): Promise<DocComment> {
    return createCommentImpl(this.headersFn(), input);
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
    return replyCommentImpl(this.headersFn(), input);
  }
}

export type { FileKind, SheetTab, SlidePage };
