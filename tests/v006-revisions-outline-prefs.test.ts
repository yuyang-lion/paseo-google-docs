import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasErrorCode } from "../shared/errors";
import type { GoogleAuthManager } from "../server/google-auth";
import type { GoogleDocsApi as GoogleDocsApiType } from "../server/google-api";

vi.mock("../server/http-client", () => ({
  httpRequest: vi.fn(),
}));

import { httpRequest } from "../server/http-client";
import { GoogleDocsApi } from "../server/google-api";
import { createGoogleDocsAgentTools } from "../server/agent-tools";
import {
  extractMarkdownHeadings,
  findTextMatches,
  replaceAllMatches,
  replaceMatchAt,
} from "../client/doc-outline";
import {
  DRIVE_PREFS_KEY,
  readDrivePrefs,
  saveDrivePrefs,
} from "../client/drive-prefs";
import { getStrings } from "../client/i18n";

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

describe("Drive Revisions v3", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("parses revisions, extracts IDs from full URLs, and sorts newest first", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockResolvedValueOnce(
      jsonResponse({
        revisions: [
          {
            id: "rev-old",
            modifiedTime: "2026-01-01T10:00:00.000Z",
            lastModifyingUser: { displayName: "Alice", emailAddress: "alice@example.com" },
            size: "120",
            keepForever: false,
          },
          {
            id: "rev-new",
            modifiedTime: "2026-01-03T10:00:00.000Z",
            lastModifyingUser: { displayName: "Bob", emailAddress: "bob@example.com" },
            size: "300",
            keepForever: true,
          },
          {
            id: "rev-mid",
            modifiedTime: "2026-01-02T10:00:00.000Z",
            size: "200",
          },
        ],
      }),
    );
    const api = new GoogleDocsApi(fakeAuth());
    const res = await api.listRevisions({
      documentId: "https://docs.google.com/document/d/doc-123/edit?usp=sharing",
      pageSize: 25,
    });
    expect(res.documentId).toBe("doc-123");
    expect(res.revisions).toEqual([
      {
        id: "rev-new",
        modifiedTime: "2026-01-03T10:00:00.000Z",
        lastModifyingUserName: "Bob",
        lastModifyingUserEmail: "bob@example.com",
        size: 300,
        keepForever: true,
      },
      {
        id: "rev-mid",
        modifiedTime: "2026-01-02T10:00:00.000Z",
        lastModifyingUserName: null,
        lastModifyingUserEmail: null,
        size: 200,
        keepForever: false,
      },
      {
        id: "rev-old",
        modifiedTime: "2026-01-01T10:00:00.000Z",
        lastModifyingUserName: "Alice",
        lastModifyingUserEmail: "alice@example.com",
        size: 120,
        keepForever: false,
      },
    ]);
    const call = mocked.mock.calls[0]!;
    const url = new URL(String(call[0]));
    expect(url.pathname).toBe("/drive/v3/files/doc-123/revisions");
    expect(url.searchParams.get("pageSize")).toBe("25");
    expect(url.searchParams.get("fields")).toBe(
      "revisions(id,modifiedTime,lastModifyingUser(displayName,emailAddress),size,keepForever)",
    );
  });

  it("rejects empty document IDs with ERR_FILE_ID_REQUIRED", async () => {
    const mocked = vi.mocked(httpRequest);
    const api = new GoogleDocsApi(fakeAuth());
    await expect(api.listRevisions({ documentId: "   " })).rejects.toSatisfy(
      (err: unknown) => hasErrorCode(err, "ERR_FILE_ID_REQUIRED"),
    );
    expect(mocked).not.toHaveBeenCalled();
  });

  it("exports 12 agent tools and executes google_docs_revisions", async () => {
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
      listPermissions: vi.fn(),
      createPermission: vi.fn(),
      deletePermission: vi.fn(),
      listRevisions: vi.fn(async () => ({
        documentId: "doc-1",
        revisions: [{ id: "rev-1", keepForever: true }],
      })),
    } as unknown as GoogleDocsApiType;
    const tools = createGoogleDocsAgentTools(api);
    expect(tools).toHaveLength(12);
    const revisionsTool = tools.find((tool) => tool.name === "google_docs_revisions")!;
    expect(revisionsTool).toBeTruthy();
    const res = await revisionsTool.execute(
      { documentId: "doc-1", pageSize: 10 },
      {} as never,
    );
    expect(api.listRevisions).toHaveBeenCalledWith({ documentId: "doc-1", pageSize: 10 });
    expect(res.isError).toBeUndefined();
    expect(res.structuredContent).toEqual({
      documentId: "doc-1",
      revisions: [{ id: "rev-1", keepForever: true }],
    });
  });
});

describe("Markdown outline headings", () => {
  it("extracts H1-H6 with line numbers and UTF-16 offsets while skipping fenced code", () => {
    const content = [
      "# H1",
      "intro",
      "## H2",
      "### H3",
      "#### H4",
      "##### H5",
      "###### H6",
      "```md",
      "# Code heading",
      "```",
      "####### Too many",
      "#NoSpace",
    ].join("\n");
    const headings = extractMarkdownHeadings(content);
    expect(headings.map((h) => h.level)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(headings.map((h) => h.text)).toEqual(["H1", "H2", "H3", "H4", "H5", "H6"]);
    expect(headings.map((h) => h.line)).toEqual([1, 3, 4, 5, 6, 7]);
    expect(headings[0]!.offset).toBe(0);
    expect(headings[1]!.offset).toBe(content.indexOf("## H2"));
    expect(headings[5]!.offset).toBe(content.indexOf("###### H6"));
    expect(headings.some((h) => h.text === "Code heading")).toBe(false);
  });

  it("computes UTF-16 offsets correctly for emoji and Chinese text", () => {
    const content = "😀 intro\n## 中文标题\n### 第三节";
    const headings = extractMarkdownHeadings(content);
    expect(headings).toEqual([
      { level: 2, text: "中文标题", line: 2, offset: content.indexOf("## 中文标题") },
      { level: 3, text: "第三节", line: 3, offset: content.indexOf("### 第三节") },
    ]);
    expect(headings[0]!.offset).toBe(9);
  });

  it("handles CRLF line endings and headings with trailing spaces", () => {
    const content = "## First  \r\nbody\r\n### Second";
    const headings = extractMarkdownHeadings(content);
    expect(headings).toEqual([
      { level: 2, text: "First", line: 1, offset: 0 },
      { level: 3, text: "Second", line: 3, offset: content.indexOf("### Second") },
    ]);
  });
});

describe("Find and replace pure helpers", () => {
  it("finds non-overlapping matches case-insensitively and case-sensitively", () => {
    const content = "Hello hello HELLO";
    expect(findTextMatches(content, "hello")).toEqual([
      { start: 0, end: 5 },
      { start: 6, end: 11 },
      { start: 12, end: 17 },
    ]);
    expect(findTextMatches(content, "hello", true)).toEqual([{ start: 6, end: 11 }]);
    expect(findTextMatches(content, "")).toEqual([]);
    expect(findTextMatches(content, "missing")).toEqual([]);
    expect(findTextMatches("aaaa", "aa")).toEqual([
      { start: 0, end: 2 },
      { start: 2, end: 4 },
    ]);
  });

  it("replaces a single match literally without interpreting replacement patterns", () => {
    expect(replaceMatchAt("Hello world", { start: 0, end: 5 }, "Hi")).toBe("Hi world");
    expect(replaceMatchAt("a.b c", { start: 0, end: 3 }, "$1 .*")).toBe("$1 .* c");
  });

  it("replaces all matches literally and respects case sensitivity", () => {
    expect(replaceAllMatches("a.b a.b", "a.b", "$1 .*")).toEqual({
      content: "$1 .* $1 .*",
      count: 2,
    });
    expect(replaceAllMatches("Foo foo", "foo", "bar", false)).toEqual({
      content: "bar bar",
      count: 2,
    });
    expect(replaceAllMatches("Foo foo", "foo", "bar", true)).toEqual({
      content: "Foo bar",
      count: 1,
    });
    expect(replaceAllMatches("unchanged", "zzz", "x")).toEqual({
      content: "unchanged",
      count: 0,
    });
  });
});

function withStorage(value: unknown): () => void {
  const original = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      if (value instanceof Error) throw value;
      return value;
    },
  });
  return () => {
    if (original) {
      Object.defineProperty(globalThis, "localStorage", original);
    } else {
      delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
    }
  };
}

describe("Drive preference persistence", () => {
  it("round-trips preferences and uses the expected localStorage key", () => {
    const store = new Map<string, string>();
    const restore = withStorage({
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    });
    try {
      const prefs = { viewMode: "grid" as const, sortBy: "size" as const, sortOrder: "asc" as const };
      saveDrivePrefs(prefs);
      expect(store.has(DRIVE_PREFS_KEY)).toBe(true);
      expect(readDrivePrefs()).toEqual(prefs);

      saveDrivePrefs({ viewMode: "list", sortBy: "name", sortOrder: "desc" });
      expect(readDrivePrefs()).toEqual({
        viewMode: "list",
        sortBy: "name",
        sortOrder: "desc",
      });
    } finally {
      restore();
    }
  });

  it("falls back safely for missing storage, corrupt JSON and invalid values", () => {
    let restore = withStorage(undefined);
    try {
      expect(readDrivePrefs()).toEqual({
        viewMode: "list",
        sortBy: "modifiedTime",
        sortOrder: "desc",
      });
      expect(() =>
        saveDrivePrefs({ viewMode: "grid", sortBy: "name", sortOrder: "asc" }),
      ).not.toThrow();
    } finally {
      restore();
    }

    const store = new Map<string, string>();
    const fakeStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
    };
    restore = withStorage(fakeStorage);
    try {
      store.set(DRIVE_PREFS_KEY, "{not valid json");
      expect(readDrivePrefs()).toEqual({
        viewMode: "list",
        sortBy: "modifiedTime",
        sortOrder: "desc",
      });

      store.set(
        DRIVE_PREFS_KEY,
        JSON.stringify({ viewMode: "weird", sortBy: "name", sortOrder: "sideways" }),
      );
      expect(readDrivePrefs()).toEqual({
        viewMode: "list",
        sortBy: "name",
        sortOrder: "desc",
      });

      store.set(DRIVE_PREFS_KEY, JSON.stringify(["not", "an", "object"]));
      expect(readDrivePrefs().viewMode).toBe("list");
    } finally {
      restore();
    }
  });

  it("degrades safely when localStorage throws", () => {
    const restore = withStorage(
      new Error("storage access denied"),
    );
    try {
      expect(() => readDrivePrefs()).not.toThrow();
      expect(readDrivePrefs().viewMode).toBe("list");
      expect(() =>
        saveDrivePrefs({ viewMode: "grid", sortBy: "size", sortOrder: "asc" }),
      ).not.toThrow();
    } finally {
      restore();
    }

    const throwingStorage = {
      getItem: () => {
        throw new Error("read denied");
      },
      setItem: () => {
        throw new Error("quota exceeded");
      },
    };
    const restore2 = withStorage(throwingStorage);
    try {
      expect(readDrivePrefs()).toEqual({
        viewMode: "list",
        sortBy: "modifiedTime",
        sortOrder: "desc",
      });
      expect(() =>
        saveDrivePrefs({ viewMode: "grid", sortBy: "size", sortOrder: "asc" }),
      ).not.toThrow();
    } finally {
      restore2();
    }
  });
});

describe("v0.0.6 bilingual UI strings", () => {
  it("includes new revision, find, outline, batch and drag upload keys in both locales", () => {
    const en = getStrings("en");
    const zh = getStrings("zh-CN");
    const keys = [
      "revisionsButton",
      "revisionsTitle",
      "revisionsOpenFullHistory",
      "editorFind",
      "editorOutline",
      "editorOutlineTitle",
      "batchSelect",
      "batchDeleteForever",
      "browserDropUploadHint",
      "browserUploadBatchResult",
    ] as const;
    for (const key of keys) {
      expect(en[key].trim().length).toBeGreaterThan(0);
      expect(zh[key].trim().length).toBeGreaterThan(0);
      expect(zh[key]).not.toBe(en[key]);
    }
  });
});
