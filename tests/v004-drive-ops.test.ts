import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasErrorCode } from "../shared/errors";
import { UPLOAD_MAX_BYTES } from "../shared/rpc";
import type { GoogleAuthManager } from "../server/google-auth";

vi.mock("../server/http-client", () => ({
  httpRequest: vi.fn(),
}));

import { httpRequest } from "../server/http-client";
import { GoogleDocsApi } from "../server/google-api";
import {
  DRIVE_FILES_FIELDS,
  DRIVE_FILE_FIELDS,
  buildDriveListQuery,
} from "../server/drive-utils";

function fakeAuth(): GoogleAuthManager {
  return {
    getAccessToken: async () => ({
      accessToken: "token",
      mode: "oauth2" as const,
      identity: "u@example.com",
    }),
  } as unknown as GoogleAuthManager;
}

function jsonResponse(data: unknown, status = 200) {
  return {
    status,
    headers: {},
    body: Buffer.from(JSON.stringify(data), "utf8"),
  };
}

const FOLDER_RAW = {
  id: "folder-1",
  name: "Folder",
  mimeType: "application/vnd.google-apps.folder",
  modifiedTime: "2026-01-01T00:00:00.000Z",
  webViewLink: "https://drive.google.com/drive/folders/folder-1",
};

const DOC_RAW = {
  id: "doc-1",
  name: "Doc",
  mimeType: "application/vnd.google-apps.document",
  modifiedTime: "2026-01-02T00:00:00.000Z",
  webViewLink: "https://docs.google.com/document/d/doc-1/edit",
};

describe("drive list pagination and sorting", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("maps sort options including size -> quotaBytesUsed and requests nextPageToken", () => {
    expect(buildDriveListQuery({ sortBy: "name", sortOrder: "asc" }).orderBy).toBe("folder,name");
    expect(buildDriveListQuery({ sortBy: "name", sortOrder: "desc" }).orderBy).toBe(
      "folder,name desc",
    );
    expect(buildDriveListQuery({ sortBy: "size", sortOrder: "asc" }).orderBy).toBe(
      "folder,quotaBytesUsed",
    );
    expect(buildDriveListQuery({ sortBy: "size" }).orderBy).toBe(
      "folder,quotaBytesUsed desc",
    );
    expect(buildDriveListQuery({ sortBy: "modifiedTime", sortOrder: "asc" }).orderBy).toBe(
      "folder,modifiedTime",
    );
    expect(
      buildDriveListQuery({ section: "recent", sortBy: "name", sortOrder: "asc" }).orderBy,
    ).toBe("folder,name");
    expect(DRIVE_FILES_FIELDS).toBe(`nextPageToken,files(${DRIVE_FILE_FIELDS})`);
  });

  it("passes pageToken through, returns nextPageToken, and skips folder refetch on later pages", async () => {
    const mocked = vi.mocked(httpRequest);
    mockListResponses(mocked);
    const api = new GoogleDocsApi(fakeAuth());

    const first = await api.listFiles({
      section: "my-drive",
      fileKind: "doc",
      sortBy: "size",
      sortOrder: "asc",
    });
    expect(first.folders.map((folder) => folder.id)).toEqual(["folder-1"]);
    expect(first.files.map((file) => file.id)).toEqual(["doc-1"]);
    expect(first.nextPageToken).toBe("next-token-1");
    expect(mocked.mock.calls).toHaveLength(2);
    const firstUrl = new URL(String(mocked.mock.calls[0]![0]));
    expect(firstUrl.searchParams.get("orderBy")).toBe("folder,quotaBytesUsed");
    expect(firstUrl.searchParams.get("fields")).toBe(DRIVE_FILES_FIELDS);
    expect(firstUrl.searchParams.get("pageToken")).toBeNull();

    mocked.mockClear();
    mockListResponses(mocked);
    const second = await api.listFiles({
      section: "my-drive",
      fileKind: "doc",
      sortBy: "size",
      sortOrder: "asc",
      pageToken: "next-token-1",
    });
    expect(second.folders).toEqual([]);
    expect(second.files.map((file) => file.id)).toEqual(["doc-1"]);
    expect(second.nextPageToken).toBeNull();
    expect(mocked.mock.calls).toHaveLength(1);
    const secondUrl = new URL(String(mocked.mock.calls[0]![0]));
    expect(secondUrl.searchParams.get("pageToken")).toBe("next-token-1");
    expect(secondUrl.searchParams.get("orderBy")).toBe("folder,quotaBytesUsed");
  });

  it("filters folders out of files and returns folder items when fileKind is all", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockResolvedValueOnce(
      jsonResponse({ files: [FOLDER_RAW, DOC_RAW], nextPageToken: "tok" }),
    );
    const api = new GoogleDocsApi(fakeAuth());
    const res = await api.listFiles({ section: "my-drive" });
    expect(res.folders.map((folder) => folder.id)).toEqual(["folder-1"]);
    expect(res.files.map((file) => file.id)).toEqual(["doc-1"]);
    expect(res.nextPageToken).toBe("tok");
    expect(mocked).toHaveBeenCalledTimes(1);
  });
});

function mockListResponses(mocked: ReturnType<typeof vi.mocked<typeof httpRequest>>) {
  mocked.mockImplementation(async (url: string) => {
    const parsed = new URL(url);
    const q = parsed.searchParams.get("q") ?? "";
    if (q.includes("application/vnd.google-apps.folder")) {
      return jsonResponse({ files: [FOLDER_RAW] });
    }
    if (parsed.searchParams.get("pageToken") === "next-token-1") {
      return jsonResponse({ files: [DOC_RAW] });
    }
    return jsonResponse({ files: [DOC_RAW], nextPageToken: "next-token-1" });
  });
}

describe("drive upload binary handling", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("rejects empty names and oversized files before calling Drive", async () => {
    const mocked = vi.mocked(httpRequest);
    const api = new GoogleDocsApi(fakeAuth());

    await expect(
      api.uploadFile({ name: "   ", base64Data: "" }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_UPLOAD_NAME_REQUIRED"));
    expect(mocked).not.toHaveBeenCalled();

    const oversized = Buffer.alloc(UPLOAD_MAX_BYTES + 1, 0).toString("base64");
    await expect(
      api.uploadFile({ name: "big.bin", base64Data: oversized }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_UPLOAD_TOO_LARGE"));
    expect(mocked).not.toHaveBeenCalled();
  });

  it("preserves arbitrary binary bytes in multipart/related upload body", async () => {
    const mocked = vi.mocked(httpRequest);
    const originalBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0xff, 0x7f, 0x80, 0xfe, 0x01, 0x02,
    ]);
    mocked.mockResolvedValueOnce(
      jsonResponse({
        id: "up-1",
        name: "photo.png",
        mimeType: "image/png",
        modifiedTime: "2026-01-01T00:00:00.000Z",
        webViewLink: "https://drive.google.com/file/d/up-1/view",
        parents: ["folder-1"],
        size: String(originalBytes.length),
      }),
    );
    const api = new GoogleDocsApi(fakeAuth());
    const uploaded = await api.uploadFile({
      name: "photo.png",
      mimeType: "image/png",
      base64Data: `data:image/png;base64,${originalBytes.toString("base64")}`,
      parentId: "folder-1",
    });
    expect(uploaded.id).toBe("up-1");
    expect(uploaded.fileKind).toBe("image");
    expect(uploaded.parents).toEqual(["folder-1"]);

    const call = mocked.mock.calls[0]!;
    expect(String(call[0])).toContain("/upload/drive/v3/files?");
    expect(String(call[0])).toContain("uploadType=multipart");
    const options = call[1] as { method?: string; headers?: Record<string, string>; body?: Buffer };
    expect(options.method).toBe("POST");
    expect(Buffer.isBuffer(options.body)).toBe(true);
    const contentType = options.headers?.["Content-Type"] ?? "";
    const boundaryMatch = /boundary=([^;]+)/.exec(contentType);
    expect(boundaryMatch).toBeTruthy();
    const boundary = boundaryMatch![1]!;

    const body = options.body as Buffer;
    const metaMarker = Buffer.from(
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n`,
      "utf8",
    );
    const metaStart = body.indexOf(metaMarker);
    expect(metaStart).toBeGreaterThanOrEqual(0);
    const metaEnd = body.indexOf(
      Buffer.from(`\r\n--${boundary}\r\nContent-Type: image/png\r\n\r\n`, "utf8"),
      metaStart,
    );
    expect(metaEnd).toBeGreaterThan(metaStart);
    const metaJson = body
      .subarray(metaStart + metaMarker.length, metaEnd)
      .toString("utf8");
    const meta = JSON.parse(metaJson) as { name: string; mimeType: string; parents: string[] };
    expect(meta).toEqual({
      name: "photo.png",
      mimeType: "image/png",
      parents: ["folder-1"],
    });

    const binaryStart =
      metaEnd + Buffer.from(`\r\n--${boundary}\r\nContent-Type: image/png\r\n\r\n`, "utf8").length;
    const footer = Buffer.from(`\r\n--${boundary}--`, "utf8");
    const binaryEnd = body.indexOf(footer, binaryStart);
    expect(binaryEnd).toBeGreaterThanOrEqual(binaryStart);
    const extracted = body.subarray(binaryStart, binaryEnd);
    expect(Buffer.compare(extracted, originalBytes)).toBe(0);
  });
});

describe("drive moveFile", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("rejects moving a folder into itself", async () => {
    const mocked = vi.mocked(httpRequest);
    const api = new GoogleDocsApi(fakeAuth());
    await expect(
      api.moveFile({ fileId: "folder-1", targetFolderId: "folder-1" }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_MOVE_INVALID_TARGET"));
    expect(mocked).not.toHaveBeenCalled();
  });

  it("reads current parents then PATCHes addParents/removeParents", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string, options?: { method?: string }) => {
      if (url.includes("/drive/v3/files/file-1?") && options?.method !== "PATCH") {
        return jsonResponse({
          id: "file-1",
          name: "File",
          mimeType: "application/vnd.google-apps.document",
          parents: ["old-1", "old-2"],
        });
      }
      if (url.includes("/drive/v3/files/file-1?") && options?.method === "PATCH") {
        return jsonResponse({
          ...DOC_RAW,
          id: "file-1",
          name: "File",
          parents: ["target-folder"],
        });
      }
      throw new Error(`unexpected ${url} ${options?.method}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    const moved = await api.moveFile({ fileId: "file-1", targetFolderId: "target-folder" });
    expect(moved.id).toBe("file-1");
    expect(moved.parents).toEqual(["target-folder"]);
    expect(mocked).toHaveBeenCalledTimes(2);
    const patchUrl = new URL(String(mocked.mock.calls[1]![0]));
    expect(patchUrl.pathname).toBe("/drive/v3/files/file-1");
    expect(patchUrl.searchParams.get("addParents")).toBe("target-folder");
    expect(patchUrl.searchParams.get("removeParents")).toBe("old-1,old-2");
    expect(patchUrl.searchParams.get("supportsAllDrives")).toBe("true");
    expect(patchUrl.searchParams.get("fields")).toBe(DRIVE_FILE_FIELDS);
  });

  it("omits removeParents when the file currently has no parents", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string, options?: { method?: string }) => {
      if (url.includes("/drive/v3/files/file-1?") && options?.method !== "PATCH") {
        return jsonResponse({
          id: "file-1",
          name: "File",
          mimeType: "application/vnd.google-apps.document",
        });
      }
      if (url.includes("/drive/v3/files/file-1?") && options?.method === "PATCH") {
        return jsonResponse({ ...DOC_RAW, id: "file-1", name: "File", parents: ["target-folder"] });
      }
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    await api.moveFile({ fileId: "file-1", targetFolderId: "target-folder" });
    const patchUrl = new URL(String(mocked.mock.calls[1]![0]));
    expect(patchUrl.searchParams.get("addParents")).toBe("target-folder");
    expect(patchUrl.searchParams.has("removeParents")).toBe(false);
  });

  it("supports moving to My Drive root", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string, options?: { method?: string }) => {
      if (url.includes("/drive/v3/files/file-1?") && options?.method !== "PATCH") {
        return jsonResponse({
          id: "file-1",
          name: "File",
          mimeType: "application/vnd.google-apps.document",
          parents: ["old-1"],
        });
      }
      if (url.includes("/drive/v3/files/file-1?") && options?.method === "PATCH") {
        return jsonResponse({ ...DOC_RAW, id: "file-1", name: "File", parents: ["root"] });
      }
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    await api.moveFile({ fileId: "file-1", targetFolderId: "root" });
    const patchUrl = new URL(String(mocked.mock.calls[1]![0]));
    expect(patchUrl.searchParams.get("addParents")).toBe("root");
    expect(patchUrl.searchParams.get("removeParents")).toBe("old-1");
  });
});
