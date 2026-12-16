import { beforeEach, describe, expect, it, vi } from "vitest";
import { hasErrorCode, parseCodedError } from "../shared/errors";
import type { GoogleAuthManager } from "../server/google-auth";
import type { GoogleDocsApi as GoogleDocsApiType } from "../server/google-api";

vi.mock("../server/http-client", () => ({
  httpRequest: vi.fn(),
}));

import { httpRequest } from "../server/http-client";
import { GoogleDocsApi } from "../server/google-api";
import {
  computeSlideInsertionIndex,
  parsePresentationSlides,
} from "../server/slides-parser";
import { createGoogleDocsAgentTools } from "../server/agent-tools";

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
  name: "Doc",
  mimeType: "application/vnd.google-apps.document",
  modifiedTime: "2026-01-01T00:00:00.000Z",
  webViewLink: "https://docs.google.com/document/d/doc-1/edit",
  headRevisionId: "head-rev",
};

function richDoc(revisionId: string, endIndex = 9) {
  return {
    documentId: "doc-1",
    title: "Rich Doc",
    revisionId,
    body: {
      content: [
        { endIndex: 2, paragraph: { elements: [{ textRun: { content: "\n" } }] } },
        {
          endIndex,
          paragraph: {
            elements: [
              { inlineObjectElement: { inlineObjectId: "img-1" } },
              { textRun: { content: "\n" } },
            ],
          },
        },
      ],
    },
    inlineObjects: { "img-1": {} },
  };
}

describe("GoogleDocsApi.appendDocument", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("appends to rich Google Docs without hitting ERR_DOC_RICH_CONTENT_GUARD", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/drive/v3/files/doc-1?")) return jsonResponse(DOC_META);
      if (url.endsWith("/documents/doc-1")) return jsonResponse(richDoc("rev-1", 9));
      if (url.includes(":batchUpdate")) {
        return jsonResponse({ writeControl: { requiredRevisionId: "rev-2" } });
      }
      throw new Error(`unexpected ${url}`);
    });

    const api = new GoogleDocsApi(fakeAuth());
    const result = await api.appendDocument({
      documentId: "doc-1",
      content: "# Appended",
    });
    expect(result.revisionId).toBe("rev-2");
    expect(result.fileKind).toBe("doc");
    expect(result.title).toBe("Rich Doc");
    expect(result.charCount).toBe("# Appended".length);

    const batchCall = mocked.mock.calls.find(([url]) => String(url).includes(":batchUpdate"));
    expect(batchCall).toBeTruthy();
    const body = JSON.parse(String(batchCall?.[1]?.body)) as {
      requests: Array<Record<string, unknown>>;
      writeControl?: unknown;
    };
    expect(body.writeControl).toBeUndefined();
    expect(body.requests[0]).toEqual({
      insertText: { location: { index: 8 }, text: "\nAppended" },
    });
    expect(JSON.stringify(body.requests)).not.toContain("deleteContentRange");
  });

  it("enforces expectedRevisionId and forwards writeControl", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/drive/v3/files/doc-1?")) return jsonResponse(DOC_META);
      if (url.endsWith("/documents/doc-1")) return jsonResponse(richDoc("rev-1", 9));
      if (url.includes(":batchUpdate")) {
        return jsonResponse({ writeControl: { requiredRevisionId: "rev-2" } });
      }
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());

    await expect(
      api.appendDocument({
        documentId: "doc-1",
        content: "text",
        expectedRevisionId: "stale-rev",
      }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_DOC_REVISION_CONFLICT"));
    expect(mocked.mock.calls.filter(([url]) => String(url).includes(":batchUpdate"))).toHaveLength(
      0,
    );

    const saved = await api.appendDocument({
      documentId: "doc-1",
      content: "text",
      expectedRevisionId: "rev-1",
    });
    expect(saved.revisionId).toBe("rev-2");
    const batchCall = mocked.mock.calls.find(([url]) => String(url).includes(":batchUpdate"));
    const body = JSON.parse(String(batchCall?.[1]?.body)) as {
      writeControl?: { requiredRevisionId: string };
    };
    expect(body.writeControl).toEqual({ requiredRevisionId: "rev-1" });
  });

  it("appends Markdown files by trimming trailing newlines and concatenating with two newlines", async () => {
    const mdMeta = {
      id: "md-1",
      name: "notes.md",
      mimeType: "text/markdown",
      modifiedTime: "2026-01-02T00:00:00.000Z",
      headRevisionId: "hr-1",
      webViewLink: "https://drive.google.com/file/d/md-1/view",
    };
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string, options?: { method?: string }) => {
      if (url.includes("/drive/v3/files/md-1?") && url.includes("alt=media")) {
        return { status: 200, headers: {}, body: Buffer.from("existing\n\n", "utf8") };
      }
      if (url.includes("/upload/drive/v3/files/md-1") && options?.method === "PATCH") {
        return jsonResponse({ headRevisionId: "hr-2", modifiedTime: "2026-01-03T00:00:00.000Z" });
      }
      if (url.includes("/drive/v3/files/md-1?")) return jsonResponse(mdMeta);
      throw new Error(`unexpected ${url}`);
    });

    const api = new GoogleDocsApi(fakeAuth());
    await expect(
      api.appendDocument({
        documentId: "md-1",
        content: "more",
        expectedRevisionId: "hr-old",
      }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_DOC_REVISION_CONFLICT"));

    const result = await api.appendDocument({
      documentId: "md-1",
      content: "more",
      expectedRevisionId: "hr-1",
    });
    expect(result.revisionId).toBe("hr-2");
    expect(result.fileKind).toBe("markdown");
    const uploadCall = mocked.mock.calls.find(
      ([url, options]) =>
        String(url).includes("/upload/drive/v3/files/md-1") &&
        (options as { method?: string } | undefined)?.method === "PATCH",
    );
    expect(uploadCall?.[1]?.body).toBe("existing\n\nmore");
  });

  it("rejects unsupported file kinds with ERR_INLINE_SAVE_UNSUPPORTED", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/drive/v3/files/sheet-1?")) {
        return jsonResponse({
          id: "sheet-1",
          name: "Sheet",
          mimeType: "application/vnd.google-apps.spreadsheet",
          modifiedTime: "2026-01-01T00:00:00.000Z",
          headRevisionId: "h1",
        });
      }
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    await expect(
      api.appendDocument({ documentId: "sheet-1", content: "x" }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_INLINE_SAVE_UNSUPPORTED"));
  });
});

describe("GoogleDocsApi comments write operations", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("validates createComment content and sends quotedText when provided", async () => {
    const mocked = vi.mocked(httpRequest);
    const api = new GoogleDocsApi(fakeAuth());

    await expect(
      api.createComment({ documentId: "doc-1", content: "   " }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_COMMENT_CONTENT_REQUIRED"));
    expect(mocked).not.toHaveBeenCalled();

    mocked.mockResolvedValueOnce(
      jsonResponse({
        id: "c-1",
        author: { displayName: "Alice", emailAddress: "a@example.com" },
        content: "Please review",
        createdTime: "2026-01-01T00:00:00.000Z",
        resolved: false,
        quotedFileContent: { value: "quoted" },
        replies: [
          {
            author: { displayName: "Bob" },
            content: "Sure",
            createdTime: "2026-01-02T00:00:00.000Z",
          },
        ],
      }),
    );

    const created = await api.createComment({
      documentId: "doc-1",
      content: "Please review",
      quotedText: "quoted",
    });
    expect(created).toEqual({
      id: "c-1",
      author: "Alice",
      content: "Please review",
      quotedText: "quoted",
      resolved: false,
      createdTime: "2026-01-01T00:00:00.000Z",
      replies: [
        {
          author: "Bob",
          content: "Sure",
          createdTime: "2026-01-02T00:00:00.000Z",
        },
      ],
    });

    const call = mocked.mock.calls[0]!;
    expect(call[0]).toContain("/drive/v3/files/doc-1/comments?");
    expect(call[0]).toContain("fields=");
    expect((call[1] as { method?: string }).method).toBe("POST");
    const body = JSON.parse(String((call[1] as { body?: string }).body)) as Record<string, unknown>;
    expect(body).toEqual({
      content: "Please review",
      quotedFileContent: { value: "quoted" },
    });
  });

  it("validates replyComment input and supports reply text plus resolve/reopen actions", async () => {
    const mocked = vi.mocked(httpRequest);
    const api = new GoogleDocsApi(fakeAuth());

    await expect(
      api.replyComment({ documentId: "doc-1", commentId: "  ", content: "hi" }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_COMMENT_ID_REQUIRED"));
    await expect(
      api.replyComment({ documentId: "doc-1", commentId: "c-1", content: "  " }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_COMMENT_CONTENT_REQUIRED"));
    expect(mocked).not.toHaveBeenCalled();

    mocked.mockResolvedValueOnce(
      jsonResponse({
        id: "r-1",
        author: { displayName: "Alice" },
        content: "Reply text",
        createdTime: "2026-01-01T00:00:00.000Z",
        action: null,
      }),
    );
    const reply = await api.replyComment({
      documentId: "doc-1",
      commentId: "c-1",
      content: "Reply text",
    });
    expect(reply).toEqual({
      id: "r-1",
      author: "Alice",
      content: "Reply text",
      createdTime: "2026-01-01T00:00:00.000Z",
      action: null,
    });
    let call = mocked.mock.calls[0]!;
    expect(call[0]).toContain("/drive/v3/files/doc-1/comments/c-1/replies?");
    expect((call[1] as { method?: string }).method).toBe("POST");
    let body = JSON.parse(String((call[1] as { body?: string }).body)) as Record<string, unknown>;
    expect(body).toEqual({ content: "Reply text" });

    mocked.mockClear();
    mocked.mockResolvedValueOnce(
      jsonResponse({
        id: "r-2",
        author: { emailAddress: "b@example.com" },
        content: "",
        createdTime: "2026-01-02T00:00:00.000Z",
        action: "resolve",
      }),
    );
    const resolved = await api.replyComment({
      documentId: "doc-1",
      commentId: "c-1",
      action: "resolve",
    });
    expect(resolved.action).toBe("resolve");
    expect(resolved.author).toBe("b@example.com");
    call = mocked.mock.calls[0]!;
    body = JSON.parse(String((call[1] as { body?: string }).body)) as Record<string, unknown>;
    expect(body).toEqual({ action: "resolve" });

    mocked.mockClear();
    mocked.mockResolvedValueOnce(
      jsonResponse({ id: "r-3", author: { displayName: "C" }, content: "", action: "reopen" }),
    );
    await api.replyComment({
      documentId: "doc-1",
      commentId: "c-1",
      action: "reopen",
    });
    body = JSON.parse(
      String((mocked.mock.calls[0]![1] as { body?: string }).body),
    ) as Record<string, unknown>;
    expect(body).toEqual({ action: "reopen" });
  });
});

describe("Slides parser and CRUD", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("parses notesObjectId from notesProperties first and BODY placeholder second", () => {
    const slides = parsePresentationSlides({
      slides: [
        {
          objectId: "slide-1",
          slideProperties: {
            notesPage: {
              notesProperties: { speakerNotesObjectId: "notes-preferred" },
              pageElements: [
                {
                  objectId: "notes-body",
                  shape: {
                    placeholder: { type: "BODY" },
                    text: { textElements: [{ textRun: { content: "note\n" } }] },
                  },
                },
              ],
            },
          },
        },
        {
          objectId: "slide-2",
          slideProperties: {
            notesPage: {
              pageElements: [
                {
                  objectId: "notes-body-2",
                  shape: {
                    placeholder: { type: "BODY" },
                    text: { textElements: [{ textRun: { content: "fallback note" } }] },
                  },
                },
              ],
            },
          },
        },
      ],
    });
    expect(slides[0]?.notesObjectId).toBe("notes-preferred");
    expect(slides[1]?.notesObjectId).toBe("notes-body-2");
  });

  it("computes updateSlidesPosition insertionIndex for forward and backward moves", () => {
    expect(computeSlideInsertionIndex(0, 1)).toBe(2);
    expect(computeSlideInsertionIndex(1, 3)).toBe(4);
    expect(computeSlideInsertionIndex(3, 1)).toBe(1);
    expect(computeSlideInsertionIndex(1, 0)).toBe(0);
    expect(computeSlideInsertionIndex(2, -5)).toBe(0);
  });

  it("writes speaker notes in the same batchUpdate as slide title/body", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.endsWith("/presentations/pres-1")) {
        return jsonResponse({
          presentationId: "pres-1",
          title: "Deck",
          slides: [
            {
              objectId: "slide-1",
              pageElements: [
                {
                  objectId: "title-1",
                  shape: {
                    placeholder: { type: "TITLE" },
                    text: { textElements: [{ textRun: { content: "Old title" } }] },
                  },
                },
                {
                  objectId: "body-1",
                  shape: {
                    placeholder: { type: "BODY" },
                    text: { textElements: [{ textRun: { content: "Old body" } }] },
                  },
                },
              ],
              slideProperties: {
                notesPage: {
                  notesProperties: { speakerNotesObjectId: "notes-1" },
                  pageElements: [
                    {
                      objectId: "notes-1",
                      shape: {
                        text: { textElements: [{ textRun: { content: "Old notes" } }] },
                      },
                    },
                  ],
                },
              },
            },
          ],
        });
      }
      if (url.includes(":batchUpdate")) return jsonResponse({});
      throw new Error(`unexpected ${url}`);
    });

    const api = new GoogleDocsApi(fakeAuth());
    await api.saveSlide({
      documentId: "pres-1",
      slideId: "slide-1",
      title: "New title",
      body: "New body",
      speakerNotes: "New notes",
    });

    const batchCall = mocked.mock.calls.find(([url]) => String(url).includes(":batchUpdate"));
    expect(batchCall).toBeTruthy();
    const body = JSON.parse(String(batchCall?.[1]?.body)) as {
      requests: Array<Record<string, unknown>>;
    };
    expect(body.requests).toContainEqual({
      deleteText: { objectId: "notes-1", textRange: { type: "ALL" } },
    });
    expect(body.requests).toContainEqual({
      insertText: { objectId: "notes-1", insertionIndex: 0, text: "New notes" },
    });
    expect(body.requests).toContainEqual({
      insertText: { objectId: "title-1", insertionIndex: 0, text: "New title" },
    });
    expect(body.requests).toContainEqual({
      insertText: { objectId: "body-1", insertionIndex: 0, text: "New body" },
    });
  });

  it("deleteSlide refuses to delete the last remaining slide", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.endsWith("/presentations/pres-1")) {
        return jsonResponse({
          presentationId: "pres-1",
          slides: [{ objectId: "only-slide", pageElements: [] }],
        });
      }
      if (url.includes(":batchUpdate")) return jsonResponse({});
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());
    await expect(
      api.deleteSlide({ documentId: "pres-1", slideId: "only-slide" }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_SLIDE_DELETE_LAST"));
    expect(mocked.mock.calls.filter(([url]) => String(url).includes(":batchUpdate"))).toHaveLength(
      0,
    );
  });

  it("deletes a slide when more than one exists and reorders with computed insertion index", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.endsWith("/presentations/pres-1")) {
        return jsonResponse({
          presentationId: "pres-1",
          slides: [
            { objectId: "slide-1", pageElements: [] },
            { objectId: "slide-2", pageElements: [] },
          ],
        });
      }
      if (url.includes(":batchUpdate")) return jsonResponse({});
      throw new Error(`unexpected ${url}`);
    });
    const api = new GoogleDocsApi(fakeAuth());

    const deleted = await api.deleteSlide({ documentId: "pres-1", slideId: "slide-1" });
    expect(deleted.pageCount).toBe(1);
    let batchCall = mocked.mock.calls.find(([url]) => String(url).includes(":batchUpdate"));
    let body = JSON.parse(String(batchCall?.[1]?.body)) as {
      requests: Array<Record<string, unknown>>;
    };
    expect(body.requests).toEqual([{ deleteObject: { objectId: "slide-1" } }]);

    mocked.mockClear();
    mocked.mockImplementation(async (url: string) => {
      if (url.endsWith("/presentations/pres-1")) {
        return jsonResponse({
          presentationId: "pres-1",
          slides: [
            { objectId: "slide-1", pageElements: [] },
            { objectId: "slide-2", pageElements: [] },
          ],
        });
      }
      if (url.includes(":batchUpdate")) return jsonResponse({});
      throw new Error(`unexpected ${url}`);
    });

    await api.reorderSlide({
      documentId: "pres-1",
      slideId: "slide-1",
      fromIndex: 0,
      toIndex: 1,
    });
    batchCall = mocked.mock.calls.find(([url]) => String(url).includes(":batchUpdate"));
    body = JSON.parse(String(batchCall?.[1]?.body)) as {
      requests: Array<Record<string, unknown>>;
    };
    expect(body.requests).toEqual([
      {
        updateSlidesPosition: {
          slideObjectIds: ["slide-1"],
          insertionIndex: 2,
        },
      },
    ]);

    mocked.mockClear();
    mocked.mockImplementation(async (url: string) => {
      if (url.endsWith("/presentations/pres-1")) {
        return jsonResponse({
          presentationId: "pres-1",
          slides: [
            { objectId: "slide-1", pageElements: [] },
            { objectId: "slide-2", pageElements: [] },
          ],
        });
      }
      if (url.includes(":batchUpdate")) return jsonResponse({});
      throw new Error(`unexpected ${url}`);
    });
    await api.reorderSlide({
      documentId: "pres-1",
      slideId: "slide-2",
      fromIndex: 1,
      toIndex: 0,
    });
    batchCall = mocked.mock.calls.find(([url]) => String(url).includes(":batchUpdate"));
    body = JSON.parse(String(batchCall?.[1]?.body)) as {
      requests: Array<Record<string, unknown>>;
    };
    expect(body.requests).toEqual([
      {
        updateSlidesPosition: {
          slideObjectIds: ["slide-2"],
          insertionIndex: 0,
        },
      },
    ]);
  });
});

describe("Agent tools v0.0.4 expansion", () => {
  it("exports 12 tools including append, comments add, slides save, slides add, drive share and revisions", async () => {
    const api = {
      listFiles: vi.fn(),
      readDocument: vi.fn(),
      saveDocument: vi.fn(),
      saveSheet: vi.fn(),
      createDocument: vi.fn(),
      listComments: vi.fn(),
      appendDocument: vi.fn(async () => ({ documentId: "doc-1", revisionId: "rev-2" })),
      createComment: vi.fn(async () => ({ id: "c-1", content: "hi" })),
      replyComment: vi.fn(async () => ({ id: "r-1", action: "resolve" })),
      saveSlide: vi.fn(async () => ({ documentId: "pres-1", slideId: "slide-1" })),
      addSlide: vi.fn(async () => ({ documentId: "pres-1", slideId: "slide-2", pageCount: 2 })),
      listPermissions: vi.fn(),
      createPermission: vi.fn(),
      deletePermission: vi.fn(),
      listRevisions: vi.fn(),
    } as unknown as GoogleDocsApiType;

    const tools = createGoogleDocsAgentTools(api);
    expect(tools).toHaveLength(12);
    const names = tools.map((tool) => tool.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "google_docs_append",
        "google_docs_comment_add",
        "google_slides_save",
        "google_slides_add",
        "google_drive_share",
        "google_docs_revisions",
      ]),
    );

    const appendTool = tools.find((tool) => tool.name === "google_docs_append")!;
    const appendRes = await appendTool.execute(
      { documentId: "doc-1", content: "# More", expectedRevisionId: "rev-1" },
      {} as never,
    );
    expect(api.appendDocument).toHaveBeenCalledWith({
      documentId: "doc-1",
      content: "# More",
      expectedRevisionId: "rev-1",
    });
    expect(appendRes.isError).toBeUndefined();

    const commentTool = tools.find((tool) => tool.name === "google_docs_comment_add")!;
    await commentTool.execute(
      { documentId: "doc-1", content: "new comment", quotedText: "quote" },
      {} as never,
    );
    expect(api.createComment).toHaveBeenCalledWith({
      documentId: "doc-1",
      content: "new comment",
      quotedText: "quote",
    });
    await commentTool.execute(
      { documentId: "doc-1", commentId: "c-1", action: "resolve" },
      {} as never,
    );
    expect(api.replyComment).toHaveBeenCalledWith({
      documentId: "doc-1",
      commentId: "c-1",
      content: undefined,
      action: "resolve",
    });

    const slidesSaveTool = tools.find((tool) => tool.name === "google_slides_save")!;
    await slidesSaveTool.execute(
      {
        documentId: "pres-1",
        slideId: "slide-1",
        title: "T",
        body: "B",
        speakerNotes: "N",
      },
      {} as never,
    );
    expect(api.saveSlide).toHaveBeenCalledWith({
      documentId: "pres-1",
      slideId: "slide-1",
      title: "T",
      body: "B",
      speakerNotes: "N",
      docTitle: undefined,
    });

    const slidesAddTool = tools.find((tool) => tool.name === "google_slides_add")!;
    const addRes = await slidesAddTool.execute(
      { documentId: "pres-1", title: "New", body: "Body" },
      {} as never,
    );
    expect(api.addSlide).toHaveBeenCalledWith({
      documentId: "pres-1",
      title: "New",
      body: "Body",
    });
    expect(addRes.structuredContent).toEqual({
      documentId: "pres-1",
      slideId: "slide-2",
      pageCount: 2,
    });
  });

  it("returns isError for tool execution failures and exposes coded errors", async () => {
    const api = {
      listFiles: vi.fn(),
      readDocument: vi.fn(),
      saveDocument: vi.fn(),
      saveSheet: vi.fn(),
      createDocument: vi.fn(),
      listComments: vi.fn(),
      appendDocument: vi.fn(async () => {
        throw new Error("[GDOCS_ERR:ERR_DOC_REVISION_CONFLICT] conflict");
      }),
      createComment: vi.fn(),
      replyComment: vi.fn(),
      saveSlide: vi.fn(),
      addSlide: vi.fn(),
      listPermissions: vi.fn(),
      createPermission: vi.fn(),
      deletePermission: vi.fn(),
      listRevisions: vi.fn(),
    } as unknown as GoogleDocsApiType;
    const tools = createGoogleDocsAgentTools(api);
    const appendTool = tools.find((tool) => tool.name === "google_docs_append")!;
    const res = await appendTool.execute({ documentId: "doc-1", content: "x" }, {} as never);
    expect(res.isError).toBe(true);
    expect(parseCodedError(res.text)?.code).toBe("ERR_DOC_REVISION_CONFLICT");
  });
});
