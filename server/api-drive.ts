import type {
  DriveFile,
  DriveSection,
  DriveSortBy,
  DriveSortOrder,
  ExportFormat,
  FileKind,
  PreviewKind,
} from "../shared/rpc";
import { EXPORT_MAX_BYTES, UPLOAD_MAX_BYTES } from "../shared/rpc";
import { createCodedError } from "../shared/errors";
import { httpRequest } from "./http-client";
import {
  DRIVE_FILE_FIELDS,
  FOLDER_MIME,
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
  DRIVE_API,
  DRIVE_UPLOAD_API,
  PREVIEW_IMAGE_PDF_MAX_BYTES,
  PREVIEW_TEXT_MAX_BYTES,
  getFileMetadata,
  guessMimeFromName,
  isReadableTextMime,
  type AuthHeadersFn,
} from "./api-common";

export async function listFiles(authHeaders: AuthHeadersFn, input: {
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
}, getAuthInfo?: () => Promise<{ accessToken: string; mode: string }>) {
  const authInfo = getAuthInfo ? await getAuthInfo() : { accessToken: "", mode: "oauth2" };
  const headers = await authHeaders();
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
      supportsAllDrives: "true",
      includeItemsFromAllDrives: "true",
      fields: built.fields,
    });
    if (built.orderBy) params.set("orderBy", built.orderBy);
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

export async function getDriveAbout(authHeaders: AuthHeadersFn): Promise<{
  displayName: string | null;
  emailAddress: string | null;
  storageLimit: number | null;
  storageUsage: number | null;
}> {
  try {
    const headers = await authHeaders();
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

export async function createFolder(authHeaders: AuthHeadersFn, input: { name: string; parentId?: string }): Promise<DriveFile> {
  try {
    return await createFolderInner(authHeaders, input);
  } catch (error) {
    throw friendlyDriveCreateError(error);
  }
}

async function createFolderInner(authHeaders: AuthHeadersFn, input: { name: string; parentId?: string }): Promise<DriveFile> {
  const name = input.name.trim();
  if (!name) {
    throw createCodedError("ERR_FOLDER_NAME_REQUIRED");
  }
  const headers = await authHeaders({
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

export async function fileAction(authHeaders: AuthHeadersFn, input: {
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
  const fileId = input.fileId.trim();
  if (!fileId) {
    throw createCodedError("ERR_FILE_ID_REQUIRED");
  }
  if (input.action === "copy") {
    try {
      const headers = await authHeaders({
        "Content-Type": "application/json; charset=utf-8",
      });
      const params = new URLSearchParams({
        supportsAllDrives: "true",
        fields: DRIVE_FILE_FIELDS,
      });
      const trimmedName = (input.name ?? "").trim();
      const resp = await httpRequest(
        `${DRIVE_API}/files/${encodeURIComponent(fileId)}/copy?${params.toString()}`,
        {
          method: "POST",
          headers,
          body: JSON.stringify(trimmedName ? { name: trimmedName } : {}),
        },
      );
      return normalizeDriveFile(JSON.parse(resp.body.toString("utf8")) as RawDriveFile);
    } catch (error) {
      throw friendlyDriveCreateError(error);
    }
  }
  if (input.action === "delete_forever") {
    const meta = await getFileMetadata(authHeaders, fileId);
    const headers = await authHeaders();
    const params = new URLSearchParams({ supportsAllDrives: "true" });
    await httpRequest(
      `${DRIVE_API}/files/${encodeURIComponent(fileId)}?${params.toString()}`,
      { method: "DELETE", headers },
    );
    return normalizeDriveFile(meta);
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

  const headers = await authHeaders({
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

export async function uploadFile(authHeaders: AuthHeadersFn, input: {
  name: string;
  mimeType?: string;
  base64Data: string;
  parentId?: string;
}): Promise<DriveFile> {
  try {
    return await uploadFileInner(authHeaders, input);
  } catch (error) {
    throw friendlyDriveCreateError(error);
  }
}

async function uploadFileInner(authHeaders: AuthHeadersFn, input: {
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

  const headers = await authHeaders({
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

export async function moveFile(authHeaders: AuthHeadersFn, input: { fileId: string; targetFolderId: string }): Promise<DriveFile> {
  const fileId = input.fileId.trim();
  if (!fileId) {
    throw createCodedError("ERR_FILE_ID_REQUIRED");
  }
  const targetFolderId = input.targetFolderId.trim();
  if (!targetFolderId || fileId === targetFolderId) {
    throw createCodedError("ERR_MOVE_INVALID_TARGET");
  }
  const meta = await getFileMetadata(authHeaders, fileId);
  const oldParents = (meta.parents ?? []).join(",");
  const headers = await authHeaders({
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

export async function previewFile(authHeaders: AuthHeadersFn, rawDocId: string) {
  const headers = await authHeaders();
  const documentId = extractDocumentId(rawDocId);
  const meta = await getFileMetadata(authHeaders, documentId);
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

export interface ExportTarget {
  mimeType: string;
  extension: string;
  fileName: string;
  raw: boolean;
}

const NATIVE_EXPORT_MAP: Record<string, Partial<Record<ExportFormat, { mimeType: string; extension: string }>>> = {
  doc: {
    pdf: { mimeType: "application/pdf", extension: ".pdf" },
    docx: {
      mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      extension: ".docx",
    },
    md: { mimeType: "text/markdown", extension: ".md" },
  },
  sheet: {
    xlsx: {
      mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      extension: ".xlsx",
    },
    csv: { mimeType: "text/csv", extension: ".csv" },
    pdf: { mimeType: "application/pdf", extension: ".pdf" },
  },
  slide: {
    pdf: { mimeType: "application/pdf", extension: ".pdf" },
    pptx: {
      mimeType: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      extension: ".pptx",
    },
  },
};

function stripFileExtension(fileName: string): string {
  const trimmed = fileName.trim() || "Untitled";
  return trimmed.replace(/\.[^./\\]+$/, "") || "Untitled";
}

export function resolveExportTarget(
  fileKind: FileKind,
  fileName: string,
  format: ExportFormat,
): ExportTarget {
  if (
    fileKind === "markdown" ||
    fileKind === "pdf" ||
    fileKind === "image" ||
    fileKind === "office" ||
    fileKind === "other"
  ) {
    if (format !== "raw") {
      throw createCodedError("ERR_EXPORT_UNSUPPORTED");
    }
    const baseName = fileName.trim() || "Untitled";
    return {
      mimeType: guessMimeFromName(baseName) || "application/octet-stream",
      extension: "",
      fileName: baseName,
      raw: true,
    };
  }
  const nativeMap = NATIVE_EXPORT_MAP[fileKind];
  const target = nativeMap?.[format];
  if (!target) {
    throw createCodedError("ERR_EXPORT_UNSUPPORTED");
  }
  return {
    mimeType: target.mimeType,
    extension: target.extension,
    fileName: `${stripFileExtension(fileName)}${target.extension}`,
    raw: false,
  };
}

export async function exportFile(
  authHeaders: AuthHeadersFn,
  input: { documentId: string; format: ExportFormat },
) {
  const headers = await authHeaders();
  const documentId = extractDocumentId(input.documentId);
  const meta = await getFileMetadata(authHeaders, documentId);
  const fileName = meta.name ?? "Untitled";
  const fileKind = classifyFileKind(meta.mimeType ?? "", fileName);
  const target = resolveExportTarget(fileKind, fileName, input.format);
  let buffer: Buffer;
  if (target.raw) {
    const parsedSize =
      meta.size === undefined || meta.size === null || meta.size === ""
        ? Number.NaN
        : Number(meta.size);
    if (Number.isFinite(parsedSize) && parsedSize > EXPORT_MAX_BYTES) {
      throw createCodedError("ERR_EXPORT_TOO_LARGE");
    }
    const params = new URLSearchParams({ alt: "media", supportsAllDrives: "true" });
    const resp = await httpRequest(
      `${DRIVE_API}/files/${encodeURIComponent(documentId)}?${params.toString()}`,
      { headers },
    );
    buffer = resp.body;
  } else {
    const params = new URLSearchParams({ mimeType: target.mimeType });
    const resp = await httpRequest(
      `${DRIVE_API}/files/${encodeURIComponent(documentId)}/export?${params.toString()}`,
      { headers },
    );
    buffer = resp.body;
  }
  if (buffer.length > EXPORT_MAX_BYTES) {
    throw createCodedError("ERR_EXPORT_TOO_LARGE");
  }
  const effectiveMime =
    target.raw && meta.mimeType && meta.mimeType !== "application/octet-stream"
      ? meta.mimeType
      : target.mimeType;
  return {
    documentId,
    fileName: target.fileName,
    mimeType: effectiveMime,
    base64Data: buffer.toString("base64"),
    size: buffer.length,
  };
}

function rawPermissionToSchema(raw: {
  id?: string;
  type?: string;
  role?: string;
  emailAddress?: string;
  displayName?: string;
}) {
  return {
    id: raw.id ?? "",
    type: raw.type ?? "",
    role: raw.role ?? "",
    emailAddress: raw.emailAddress ?? null,
    displayName: raw.displayName ?? null,
  };
}

export async function listPermissions(authHeaders: AuthHeadersFn, fileIdInput: string) {
  const fileId = extractDocumentId(fileIdInput);
  if (!fileId) throw createCodedError("ERR_FILE_ID_REQUIRED");
  const headers = await authHeaders();
  const params = new URLSearchParams({
    supportsAllDrives: "true",
    fields: "permissions(id,type,role,emailAddress,displayName)",
  });
  const resp = await httpRequest(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions?${params.toString()}`,
    { headers },
  );
  const data = JSON.parse(resp.body.toString("utf8")) as {
    permissions?: Array<{
      id?: string;
      type?: string;
      role?: string;
      emailAddress?: string;
      displayName?: string;
    }>;
  };
  return {
    fileId,
    permissions: (data.permissions ?? []).map(rawPermissionToSchema),
  };
}

export async function createPermission(
  authHeaders: AuthHeadersFn,
  input: {
    fileId: string;
    type: "user" | "anyone";
    role: "reader" | "commenter" | "writer";
    emailAddress?: string;
    sendNotificationEmail?: boolean;
  },
) {
  const fileId = extractDocumentId(input.fileId);
  if (!fileId) throw createCodedError("ERR_FILE_ID_REQUIRED");
  const body: Record<string, unknown> = {
    type: input.type,
    role: input.role,
  };
  if (input.type === "user") {
    const emailAddress = (input.emailAddress ?? "").trim();
    if (!emailAddress) {
      throw createCodedError("ERR_SHARE_EMAIL_REQUIRED");
    }
    body.emailAddress = emailAddress;
  }
  const headers = await authHeaders({
    "Content-Type": "application/json; charset=utf-8",
  });
  const params = new URLSearchParams({
    supportsAllDrives: "true",
    fields: "id,type,role,emailAddress,displayName",
  });
  if (input.type === "user" && typeof input.sendNotificationEmail === "boolean") {
    params.set("sendNotificationEmail", String(input.sendNotificationEmail));
  }
  const resp = await httpRequest(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions?${params.toString()}`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  );
  return rawPermissionToSchema(
    JSON.parse(resp.body.toString("utf8")) as {
      id?: string;
      type?: string;
      role?: string;
      emailAddress?: string;
      displayName?: string;
    },
  );
}

export async function deletePermission(
  authHeaders: AuthHeadersFn,
  fileIdInput: string,
  permissionIdInput: string,
) {
  const fileId = extractDocumentId(fileIdInput);
  if (!fileId) throw createCodedError("ERR_FILE_ID_REQUIRED");
  const permissionId = permissionIdInput.trim();
  if (!permissionId) throw createCodedError("ERR_PERMISSION_ID_REQUIRED");
  const headers = await authHeaders();
  const params = new URLSearchParams({ supportsAllDrives: "true" });
  await httpRequest(
    `${DRIVE_API}/files/${encodeURIComponent(fileId)}/permissions/${encodeURIComponent(permissionId)}?${params.toString()}`,
    { method: "DELETE", headers },
  );
  return { ok: true, fileId, permissionId };
}

export async function listRevisions(
  authHeaders: AuthHeadersFn,
  input: { documentId: string; pageSize?: number },
) {
  const documentId = extractDocumentId(input.documentId);
  if (!documentId) throw createCodedError("ERR_FILE_ID_REQUIRED");
  const pageSize = Math.min(Math.max(input.pageSize ?? 100, 1), 100);
  const headers = await authHeaders();
  const params = new URLSearchParams({
    pageSize: String(pageSize),
    fields:
      "revisions(id,modifiedTime,lastModifyingUser(displayName,emailAddress),size,keepForever)",
  });
  const resp = await httpRequest(
    `${DRIVE_API}/files/${encodeURIComponent(documentId)}/revisions?${params.toString()}`,
    { headers },
  );
  const data = JSON.parse(resp.body.toString("utf8")) as {
    revisions?: Array<{
      id?: string;
      modifiedTime?: string;
      lastModifyingUser?: { displayName?: string; emailAddress?: string };
      size?: string | number;
      keepForever?: boolean;
    }>;
  };
  const parsed = (data.revisions ?? []).map((rev, index) => {
    const parsedSize =
      rev.size === undefined || rev.size === null || rev.size === ""
        ? Number.NaN
        : Number(rev.size);
    return {
      index,
      revision: {
        id: rev.id ?? "",
        modifiedTime: rev.modifiedTime ?? null,
        lastModifyingUserName: rev.lastModifyingUser?.displayName ?? null,
        lastModifyingUserEmail: rev.lastModifyingUser?.emailAddress ?? null,
        size: Number.isFinite(parsedSize) ? parsedSize : null,
        keepForever: Boolean(rev.keepForever),
      },
    };
  });
  parsed.sort((a, b) => {
    const ta = a.revision.modifiedTime ? Date.parse(a.revision.modifiedTime) : Number.NaN;
    const tb = b.revision.modifiedTime ? Date.parse(b.revision.modifiedTime) : Number.NaN;
    const aValid = Number.isFinite(ta);
    const bValid = Number.isFinite(tb);
    if (aValid && bValid && ta !== tb) return tb - ta;
    if (aValid && !bValid) return -1;
    if (!aValid && bValid) return 1;
    return b.index - a.index;
  });
  return {
    documentId,
    revisions: parsed.map((item) => item.revision),
  };
}


export async function searchDriveAttachments(
  authHeaders: AuthHeadersFn,
  queryInput: string,
  getAuthInfo?: () => Promise<{ accessToken: string; mode: string }>,
) {
  try {
    if (getAuthInfo) {
      await getAuthInfo();
    }
    await authHeaders();
    const query = String(queryInput ?? "").trim();
    const result = await listFiles(
      authHeaders,
      { query, pageSize: 15 },
      getAuthInfo ?? (async () => ({ accessToken: "", mode: "oauth2" })),
    );
    const items = result.files
      .filter((file) => !file.isFolder)
      .map((file) => {
        const url = /^https:\/\//i.test(file.webViewLink)
          ? file.webViewLink
          : `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`;
        const subtitle = `${file.fileKind.toUpperCase()}${
          file.modifiedTime ? ` · ${file.modifiedTime.slice(0, 10)}` : ""
        }`;
        return {
          id: file.id,
          identifier: file.name,
          title: file.name,
          subtitle,
          url,
          text: `[Google Drive] ${file.name} (${file.fileKind})\nID: ${file.id}\nURL: ${url}`,
          resourceType: file.fileKind,
        };
      });
    return { items };
  } catch {
    return { items: [] };
  }
}
