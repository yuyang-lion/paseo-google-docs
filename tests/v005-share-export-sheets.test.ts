import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasErrorCode } from "../shared/errors";
import type { GoogleAuthManager } from "../server/google-auth";
import type { GoogleDocsApi as GoogleDocsApiType } from "../server/google-api";

vi.mock("../server/http-client", () => ({
  httpRequest: vi.fn(),
}));

import { httpRequest } from "../server/http-client";
import {
  EXPORT_MAX_BYTES,
  GoogleDocsApi,
  resolveExportTarget,
  UPLOAD_MAX_BYTES,
} from "../server/google-api";
import { createGoogleDocsAgentTools } from "../server/agent-tools";
import { parseCsvText, serializeCsvRows } from "../client/sheet-csv";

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

const DOC_META = {
  id: "doc-1",
  name: "Spec",
  mimeType: "application/vnd.google-apps.document",
  modifiedTime: "2026-01-01T00:00:00.000Z",
  webViewLink: "https://docs.google.com/document/d/doc-1/edit",
  headRevisionId: "rev-1",
};

describe("Drive Permissions v3", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("listPermissions maps permissions and sends expected query fields", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockResolvedValueOnce(
      jsonResponse({
        permissions: [
          {
            id: "p-1",
            type: "user",
            role: "writer",
            emailAddress: "alice@example.com",
            displayName: "Alice",
          },
          { id: "p-anyone", type: "anyone", role: "reader" },
        ],
      }),
    );
    const api = new GoogleDocsApi(fakeAuth());
    const res = await api.listPermissions("file-1");
    expect(res).toEqual({
      fileId: "file-1",
      permissions: [
        {
          id: "p-1",
          type: "user",
          role: "writer",
          emailAddress: "alice@example.com",
          displayName: "Alice",
        },
        {
          id: "p-anyone",
          type: "anyone",
          role: "reader",
          emailAddress: null,
          displayName: null,
        },
      ],
    });
    const url = new URL(String(mocked.mock.calls[0]![0]));
    expect(url.pathname).toBe("/drive/v3/files/file-1/permissions");
    expect(url.searchParams.get("supportsAllDrives")).toBe("true");
    expect(url.searchParams.get("fields")).toBe(
      "permissions(id,type,role,emailAddress,displayName)",
    );
  });

  it("createPermission includes sendNotificationEmail only for user type", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockResolvedValue({
      status: 200,
      headers: {},
      body: Buffer.from(
        JSON.stringify({
          id: "p-new",
          type: "user",
          role: "writer",
          emailAddress: "bob@example.com",
          displayName: "Bob",
        }),
        "utf8",
      ),
    });
    const api = new GoogleDocsApi(fakeAuth());
    const created = await api.createPermission({
      fileId: "file-1",
      type: "user",
      role: "writer",
      emailAddress: " bob@example.com ",
      sendNotificationEmail: true,
    });
    expect(created).toEqual({
      id: "p-new",
      type: "user",
      role: "writer",
      emailAddress: "bob@example.com",
      displayName: "Bob",
    });
    let call = mocked.mock.calls[0]!;
    let url = new URL(String(call[0]));
    expect(url.pathname).toBe("/drive/v3/files/file-1/permissions");
    expect(url.searchParams.get("sendNotificationEmail")).toBe("true");
    expect(url.searchParams.get("fields")).toBe("id,type,role,emailAddress,displayName");
    expect((call[1] as { method?: string }).method).toBe("POST");
    let body = JSON.parse(String((call[1] as { body?: string }).body)) as Record<string, unknown>;
    expect(body).toEqual({
      type: "user",
      role: "writer",
      emailAddress: "bob@example.com",
    });

    mocked.mockClear();
    mocked.mockResolvedValueOnce(
      jsonResponse({ id: "p-anyone", type: "anyone", role: "reader" }),
    );
    await api.createPermission({
      fileId: "file-1",
      type: "anyone",
      role: "reader",
      sendNotificationEmail: true,
    });
    call = mocked.mock.calls[0]!;
    url = new URL(String(call[0]));
    expect(url.searchParams.has("sendNotificationEmail")).toBe(false);
    body = JSON.parse(String((call[1] as { body?: string }).body)) as Record<string, unknown>;
    expect(body).toEqual({ type: "anyone", role: "reader" });
  });

  it("createPermission rejects missing email for user type", async () => {
    const mocked = vi.mocked(httpRequest);
    const api = new GoogleDocsApi(fakeAuth());
    await expect(
      api.createPermission({
        fileId: "file-1",
        type: "user",
        role: "reader",
        emailAddress: "   ",
      }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_SHARE_EMAIL_REQUIRED"));
    expect(mocked).not.toHaveBeenCalled();
  });

  it("deletePermission handles 204 empty body without JSON.parse", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockResolvedValueOnce({ status: 204, headers: {}, body: Buffer.alloc(0) });
    const api = new GoogleDocsApi(fakeAuth());
    const res = await api.deletePermission("file-1", "perm-1");
    expect(res).toEqual({ ok: true, fileId: "file-1", permissionId: "perm-1" });
    const call = mocked.mock.calls[0]!;
    const url = new URL(String(call[0]));
    expect(url.pathname).toBe("/drive/v3/files/file-1/permissions/perm-1");
    expect(url.searchParams.get("supportsAllDrives")).toBe("true");
    expect((call[1] as { method?: string }).method).toBe("DELETE");

    mocked.mockClear();
    await expect(api.deletePermission("file-1", "  ")).rejects.toSatisfy((err: unknown) =>
      hasErrorCode(err, "ERR_PERMISSION_ID_REQUIRED"),
    );
    expect(mocked).not.toHaveBeenCalled();
  });
});

describe("exportFile and resolveExportTarget", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("maps all native export formats and extensions", () => {
    expect(resolveExportTarget("doc", "Spec", "pdf")).toMatchObject({
      mimeType: "application/pdf",
      extension: ".pdf",
      fileName: "Spec.pdf",
      raw: false,
    });
    expect(resolveExportTarget("doc", "Spec.doc", "docx")).toMatchObject({
      mimeType:
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      fileName: "Spec.docx",
    });
    expect(resolveExportTarget("doc", "Notes", "md")).toMatchObject({
      mimeType: "text/markdown",
      fileName: "Notes.md",
    });
    expect(resolveExportTarget("sheet", "Budget", "xlsx")).toMatchObject({
      mimeType:
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      fileName: "Budget.xlsx",
    });
    expect(resolveExportTarget("sheet", "Budget", "csv")).toMatchObject({
      mimeType: "text/csv",
      fileName: "Budget.csv",
    });
    expect(resolveExportTarget("sheet", "Budget", "pdf")).toMatchObject({
      mimeType: "application/pdf",
      fileName: "Budget.pdf",
    });
    expect(resolveExportTarget("slide", "Deck", "pdf")).toMatchObject({
      mimeType: "application/pdf",
      fileName: "Deck.pdf",
    });
    expect(resolveExportTarget("slide", "Deck", "pptx")).toMatchObject({
      mimeType:
        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
      fileName: "Deck.pptx",
    });

    for (const kind of ["markdown", "pdf", "image", "office", "other"] as const) {
      expect(resolveExportTarget(kind, "file.bin", "raw")).toMatchObject({
        fileName: "file.bin",
        raw: true,
      });
    }
  });

  it("rejects unsupported combinations with ERR_EXPORT_UNSUPPORTED", () => {
    expect(() => resolveExportTarget("doc", "Spec", "xlsx")).toThrowError();
    try {
      resolveExportTarget("doc", "Spec", "xlsx");
    } catch (err) {
      expect(hasErrorCode(err, "ERR_EXPORT_UNSUPPORTED")).toBe(true);
    }
    try {
      resolveExportTarget("markdown", "notes.md", "pdf");
    } catch (err) {
      expect(hasErrorCode(err, "ERR_EXPORT_UNSUPPORTED")).toBe(true);
    }
    try {
      resolveExportTarget("folder", "Folder", "raw");
    } catch (err) {
      expect(hasErrorCode(err, "ERR_EXPORT_UNSUPPORTED")).toBe(true);
    }
    expect(EXPORT_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(UPLOAD_MAX_BYTES).toBe(10 * 1024 * 1024);
  });

  it("exports native Google Docs bytes with resolved filename and mime type", async () => {
    const mocked = vi.mocked(httpRequest);
    const pdfBytes = Buffer.from("%PDF-1.4 test", "utf8");
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/drive/v3/files/doc-1?") && !url.includes("/export")) {
        return jsonResponse(DOC_META);
      }
      if (url.includes("/drive/v3/files/doc-1/export?")) {
        return { status: 200, headers: {}, body: pdfBytes };
      }
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    const res = await api.exportFile({ documentId: "doc-1", format: "pdf" });
    expect(res).toEqual({
      documentId: "doc-1",
      fileName: "Spec.pdf",
      mimeType: "application/pdf",
      base64Data: pdfBytes.toString("base64"),
      size: pdfBytes.length,
    });
    const exportCall = mocked.mock.calls.find(([url]) => String(url).includes("/export?"));
    const exportUrl = new URL(String(exportCall![0]));
    expect(exportUrl.searchParams.get("mimeType")).toBe("application/pdf");
  });

  it("exports non-native files via alt=media and enforces the 10 MB guard", async () => {
    const mocked = vi.mocked(httpRequest);
    const rawMeta = {
      id: "md-1",
      name: "notes.md",
      mimeType: "text/markdown",
      modifiedTime: "2026-01-01T00:00:00.000Z",
      webViewLink: "https://drive.google.com/file/d/md-1/view",
      size: "11",
    };
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/drive/v3/files/md-1?") && !url.includes("alt=media")) {
        return jsonResponse(rawMeta);
      }
      if (url.includes("/drive/v3/files/md-1?") && url.includes("alt=media")) {
        return { status: 200, headers: {}, body: Buffer.from("# Notes", "utf8") };
      }
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    const res = await api.exportFile({ documentId: "md-1", format: "raw" });
    expect(res.fileName).toBe("notes.md");
    expect(res.mimeType).toBe("text/markdown");
    expect(res.base64Data).toBe(Buffer.from("# Notes").toString("base64"));

    mocked.mockClear();
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/drive/v3/files/md-big?")) {
        return jsonResponse({ ...rawMeta, id: "md-big", size: String(EXPORT_MAX_BYTES + 1) });
      }
      throw new Error(`unexpected ${url}`);
    });
    await expect(
      api.exportFile({ documentId: "md-big", format: "raw" }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_EXPORT_TOO_LARGE"));
    expect(
      mocked.mock.calls.some(([url]) => String(url).includes("alt=media")),
    ).toBe(false);
  });

  it("checks downloaded export byte size against the 10 MB limit", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/drive/v3/files/doc-1?") && !url.includes("/export")) {
        return jsonResponse(DOC_META);
      }
      if (url.includes("/drive/v3/files/doc-1/export?")) {
        return { status: 200, headers: {}, body: Buffer.alloc(EXPORT_MAX_BYTES + 1, 1) };
      }
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    await expect(
      api.exportFile({ documentId: "doc-1", format: "pdf" }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_EXPORT_TOO_LARGE"));
  });
});

describe("fileAction copy and delete_forever", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("calls /copy with optional name and maps service-account quota errors", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockResolvedValueOnce(
      jsonResponse({
        id: "copy-1",
        name: "Clone",
        mimeType: "application/vnd.google-apps.document",
        modifiedTime: "2026-01-01T00:00:00.000Z",
        webViewLink: "https://docs.google.com/document/d/copy-1/edit",
      }),
    );
    const api = new GoogleDocsApi(fakeAuth());
    const copied = await api.fileAction({
      fileId: "doc-1",
      action: "copy",
      name: "Clone",
    });
    expect(copied.id).toBe("copy-1");
    const call = mocked.mock.calls[0]!;
    const url = new URL(String(call[0]));
    expect(url.pathname).toBe("/drive/v3/files/doc-1/copy");
    expect(url.searchParams.get("supportsAllDrives")).toBe("true");
    expect((call[1] as { method?: string }).method).toBe("POST");
    expect(JSON.parse(String((call[1] as { body?: string }).body))).toEqual({
      name: "Clone",
    });

    mocked.mockReset();
    mocked.mockRejectedValueOnce(
      new Error("Google API HTTP 403: Service Accounts do not have storage quota."),
    );
    await expect(
      api.fileAction({ fileId: "doc-1", action: "copy" }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_SA_STORAGE_QUOTA"));
  });

  it("fetches metadata then DELETEs forever and tolerates 204 empty response", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string, options?: { method?: string }) => {
      if (url.includes("/drive/v3/files/doc-1?") && options?.method !== "DELETE") {
        return jsonResponse({ ...DOC_META, parents: ["root"] });
      }
      if (url.includes("/drive/v3/files/doc-1?") && options?.method === "DELETE") {
        return { status: 204, headers: {}, body: Buffer.alloc(0) };
      }
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    const deleted = await api.fileAction({ fileId: "doc-1", action: "delete_forever" });
    expect(deleted.id).toBe("doc-1");
    expect(deleted.name).toBe("Spec");
    expect(mocked).toHaveBeenCalledTimes(2);
    expect((mocked.mock.calls[1]![1] as { method?: string }).method).toBe("DELETE");
    expect(new URL(String(mocked.mock.calls[1]![0])).searchParams.get("supportsAllDrives")).toBe(
      "true",
    );
  });
});

describe("Sheets worksheet tabs and CSV helpers", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("addSheet validates title and returns sheetId from replies", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockResolvedValueOnce(
      jsonResponse({
        replies: [{ addSheet: { properties: { sheetId: 42, title: "Data" } } }],
      }),
    );
    const api = new GoogleDocsApi(fakeAuth());
    const added = await api.sheetTabAction({
      documentId: "sheet-1",
      action: "add",
      title: "Data",
    });
    expect(added).toMatchObject({
      documentId: "sheet-1",
      action: "add",
      sheetId: 42,
      title: "Data",
    });
    const call = mocked.mock.calls[0]!;
    expect(String(call[0])).toContain("/v4/spreadsheets/sheet-1:batchUpdate");
    expect((call[1] as { method?: string }).method).toBe("POST");
    expect(JSON.parse(String((call[1] as { body?: string }).body))).toEqual({
      requests: [{ addSheet: { properties: { title: "Data" } } }],
    });

    mocked.mockClear();
    await expect(
      api.sheetTabAction({ documentId: "sheet-1", action: "add", title: "  " }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_SHEET_TAB_TITLE_REQUIRED"));
    expect(mocked).not.toHaveBeenCalled();
  });

  it("renameSheet updates title via updateSheetProperties", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockResolvedValueOnce(jsonResponse({}));
    const api = new GoogleDocsApi(fakeAuth());
    const renamed = await api.sheetTabAction({
      documentId: "sheet-1",
      action: "rename",
      sheetId: 42,
      title: "Renamed",
    });
    expect(renamed).toMatchObject({ action: "rename", sheetId: 42, title: "Renamed" });
    expect(JSON.parse(String((mocked.mock.calls[0]![1] as { body?: string }).body))).toEqual({
      requests: [
        {
          updateSheetProperties: {
            properties: { sheetId: 42, title: "Renamed" },
            fields: "title",
          },
        },
      ],
    });
  });

  it("deleteSheet refuses to delete the last remaining worksheet", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/v4/spreadsheets/sheet-1?fields=")) {
        return jsonResponse({
          sheets: [{ properties: { sheetId: 0, title: "Sheet1" } }],
        });
      }
      if (url.includes(":batchUpdate")) return jsonResponse({});
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    await expect(
      api.sheetTabAction({ documentId: "sheet-1", action: "delete", sheetId: 0 }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_SHEET_DELETE_LAST"));
    expect(
      mocked.mock.calls.filter(([url]) => String(url).includes(":batchUpdate")),
    ).toHaveLength(0);
  });

  it("deleteSheet deletes a worksheet when more than one exists", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/v4/spreadsheets/sheet-1?fields=")) {
        return jsonResponse({
          sheets: [
            { properties: { sheetId: 0, title: "Sheet1" } },
            { properties: { sheetId: 7, title: "Second" } },
          ],
        });
      }
      if (url.includes(":batchUpdate")) return jsonResponse({});
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    const deleted = await api.sheetTabAction({
      documentId: "sheet-1",
      action: "delete",
      sheetId: 7,
    });
    expect(deleted).toMatchObject({
      action: "delete",
      sheetId: 7,
      title: "Second",
    });
    const batchCall = mocked.mock.calls.find(([url]) => String(url).includes(":batchUpdate"));
    expect(JSON.parse(String((batchCall![1] as { body?: string }).body))).toEqual({
      requests: [{ deleteSheet: { sheetId: 7 } }],
    });
  });

  it("serializes and parses CSV with quotes, commas and embedded newlines", () => {
    const rows = [
      ["Name", "Note"],
      ["Alice", 'Says, "hi"'],
      ["Bob", "line1\nline2"],
      ["", "plain"],
    ];
    const csv = serializeCsvRows(rows);
    expect(csv).toBe('Name,Note\nAlice,"Says, ""hi"""\nBob,"line1\nline2"\n,plain');
    expect(parseCsvText(csv)).toEqual(rows);
    expect(parseCsvText(`${csv}\r\n`)).toEqual(rows);
  });

  it("parses tab-separated pasted TSV and round-trips with CSV serialization", () => {
    const tsv = "a\tb, c\n1\t2, 3";
    const parsed = parseCsvText(tsv);
    expect(parsed).toEqual([
      ["a", "b, c"],
      ["1", "2, 3"],
    ]);
    expect(parseCsvText(serializeCsvRows(parsed))).toEqual(parsed);
  });
});

describe("Agent tools v0.0.5 sharing and i18n", () => {
  it("exports 12 tools and google_drive_share handles list/add/remove", async () => {
    const api = {
      listFiles: vi.fn(),
      readDocument: vi.fn(),
      saveDocument: vi.fn(),
      saveSheet: vi.fn(),
      createDocument: vi.fn(),
      listComments: vi.fn(),
      appendDocument: vi.fn(),
      createComment: vi.fn(),
      replyComment: vi.fn(),
      saveSlide: vi.fn(),
      addSlide: vi.fn(),
      listPermissions: vi.fn(async () => ({
        fileId: "file-1",
        permissions: [{ id: "p-1", type: "user", role: "reader" }],
      })),
      createPermission: vi.fn(async () => ({
        id: "p-new",
        type: "user",
        role: "writer",
        emailAddress: "a@example.com",
        displayName: "A",
      })),
      deletePermission: vi.fn(async () => ({
        ok: true,
        fileId: "file-1",
        permissionId: "p-1",
      })),
      listRevisions: vi.fn(),
    } as unknown as GoogleDocsApiType;
    const tools = createGoogleDocsAgentTools(api);
    expect(tools).toHaveLength(12);
    const shareTool = tools.find((tool) => tool.name === "google_drive_share")!;
    expect(shareTool).toBeTruthy();

    const listRes = await shareTool.execute(
      { fileId: "file-1", action: "list" },
      {} as never,
    );
    expect(api.listPermissions).toHaveBeenCalledWith("file-1");
    expect(listRes.isError).toBeUndefined();
    expect(listRes.structuredContent).toEqual({
      fileId: "file-1",
      permissions: [{ id: "p-1", type: "user", role: "reader" }],
    });

    await shareTool.execute(
      {
        fileId: "file-1",
        action: "add",
        type: "user",
        emailAddress: "a@example.com",
        role: "writer",
      },
      {} as never,
    );
    expect(api.createPermission).toHaveBeenCalledWith({
      fileId: "file-1",
      type: "user",
      role: "writer",
      emailAddress: "a@example.com",
    });

    await shareTool.execute(
      { fileId: "file-1", action: "remove", permissionId: "p-1" },
      {} as never,
    );
    expect(api.deletePermission).toHaveBeenCalledWith("file-1", "p-1");

    const errorApi = {
      ...api,
      listPermissions: vi.fn(async () => {
        throw new Error("permission failure");
      }),
    } as unknown as GoogleDocsApiType;
    const errorTool = createGoogleDocsAgentTools(errorApi).find(
      (tool) => tool.name === "google_drive_share",
    )!;
    const errorRes = await errorTool.execute(
      { fileId: "file-1", action: "list" },
      {} as never,
    );
    expect(errorRes.isError).toBe(true);
  });
});
