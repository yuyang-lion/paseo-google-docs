import { describe, expect, it, vi } from "vitest";
import { hasErrorCode } from "../shared/errors";
import type { GoogleAuthManager } from "../server/google-auth";

vi.mock("../server/http-client", () => ({
  httpRequest: vi.fn(),
}));

import { httpRequest } from "../server/http-client";
import { GoogleDocsApi } from "../server/google-api";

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

function richDoc(revisionId: string) {
  return {
    documentId: "doc-1",
    title: "Doc",
    revisionId,
    body: {
      content: [
        { endIndex: 2, paragraph: { elements: [{ textRun: { content: "\n" } }] } },
        {
          endIndex: 3,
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

describe("GoogleDocsApi.saveDocument protection", () => {
  it("rejects overwriting rich content unless forceOverwriteRich is true", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/drive/v3/files/doc-1?")) return jsonResponse(DOC_META);
      if (url.endsWith("/documents/doc-1")) return jsonResponse(richDoc("rev-1"));
      if (url.includes(":batchUpdate")) {
        return jsonResponse({ writeControl: { requiredRevisionId: "rev-2" } });
      }
      throw new Error(`unexpected ${url}`);
    });
    try {
      const api = new GoogleDocsApi(fakeAuth());
      await expect(
        api.saveDocument({ documentId: "doc-1", content: "# Hello" }),
      ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_DOC_RICH_CONTENT_GUARD"));

      const batchCallsBefore = mocked.mock.calls.filter(([url]) =>
        String(url).includes(":batchUpdate"),
      ).length;
      expect(batchCallsBefore).toBe(0);

      const saved = await api.saveDocument({
        documentId: "doc-1",
        content: "# Hello",
        forceOverwriteRich: true,
      });
      expect(saved.revisionId).toBe("rev-2");
      const batchCall = mocked.mock.calls.find(([url]) => String(url).includes(":batchUpdate"));
      expect(batchCall).toBeTruthy();
      const body = JSON.parse(String(batchCall?.[1]?.body)) as {
        requests: Array<Record<string, unknown>>;
      };
      expect(body.requests[0]).toHaveProperty("deleteContentRange");
      expect(body.requests[1]).toEqual({
        insertText: { location: { index: 1 }, text: "Hello" },
      });
    } finally {
      mocked.mockReset();
    }
  });

  it("enforces expectedRevisionId optimistic lock before and during batchUpdate", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("/drive/v3/files/doc-1?")) return jsonResponse(DOC_META);
      if (url.endsWith("/documents/doc-1")) {
        return jsonResponse({
          documentId: "doc-1",
          title: "Doc",
          revisionId: "rev-1",
          body: { content: [{ endIndex: 2, paragraph: { elements: [] } }] },
        });
      }
      if (url.includes(":batchUpdate")) {
        throw new Error(
          "Google API HTTP 400: The required revision ID does not match the current revision.",
        );
      }
      throw new Error(`unexpected ${url}`);
    });
    try {
      const api = new GoogleDocsApi(fakeAuth());
      await expect(
        api.saveDocument({
          documentId: "doc-1",
          content: "text",
          expectedRevisionId: "stale-rev",
        }),
      ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_DOC_REVISION_CONFLICT"));

      await expect(
        api.saveDocument({
          documentId: "doc-1",
          content: "text",
          expectedRevisionId: "rev-1",
        }),
      ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_DOC_REVISION_CONFLICT"));
    } finally {
      mocked.mockReset();
    }
  });

  it("checks markdown headRevisionId optimistic lock and sends writeMode plain when requested", async () => {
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
      if (url.includes("/upload/drive/v3/files/md-1") && options?.method === "PATCH") {
        return jsonResponse({ headRevisionId: "hr-2", modifiedTime: "2026-01-03T00:00:00.000Z" });
      }
      if (url.includes("/drive/v3/files/md-1?")) return jsonResponse(mdMeta);
      if (url.includes("/drive/v3/files/doc-1?")) return jsonResponse(DOC_META);
      if (url.endsWith("/documents/doc-1")) {
        return jsonResponse({
          documentId: "doc-1",
          title: "Doc",
          revisionId: "rev-1",
          body: { content: [{ endIndex: 2, paragraph: { elements: [] } }] },
        });
      }
      if (url.includes(":batchUpdate")) {
        return jsonResponse({ writeControl: { requiredRevisionId: "rev-2" } });
      }
      throw new Error(`unexpected ${url}`);
    });
    try {
      const api = new GoogleDocsApi(fakeAuth());
      await expect(
        api.saveDocument({
          documentId: "md-1",
          content: "hello",
          expectedRevisionId: "hr-old",
        }),
      ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_DOC_REVISION_CONFLICT"));

      const mdSaved = await api.saveDocument({
        documentId: "md-1",
        content: "hello",
        expectedRevisionId: "hr-1",
      });
      expect(mdSaved.revisionId).toBe("hr-2");

      await api.saveDocument({
        documentId: "doc-1",
        content: "raw **text**",
        writeMode: "plain",
      });
      const batchCall = mocked.mock.calls.find(([url]) => String(url).includes(":batchUpdate"));
      const body = JSON.parse(String(batchCall?.[1]?.body)) as {
        requests: Array<Record<string, unknown>>;
      };
      expect(body.requests).toEqual([
        { insertText: { location: { index: 1 }, text: "raw **text**" } },
      ]);
    } finally {
      mocked.mockReset();
    }
  });
  it("refreshes markdown revisionId after a rename PATCH", async () => {
    const mdMeta = {
      id: "md-1",
      name: "notes.md",
      mimeType: "text/markdown",
      modifiedTime: "2026-01-02T00:00:00.000Z",
      headRevisionId: "hr-1",
      webViewLink: "https://drive.google.com/file/d/md-1/view",
    };
    const mocked = vi.mocked(httpRequest);
    const renameRequests: string[] = [];
    mocked.mockImplementation(async (url: string, options?: { method?: string }) => {
      if (url.includes("/upload/drive/v3/files/md-1") && options?.method === "PATCH") {
        return jsonResponse({ headRevisionId: "hr-2", modifiedTime: "2026-01-03T00:00:00.000Z" });
      }
      if (url.includes("/drive/v3/files/md-1?") && options?.method === "PATCH") {
        renameRequests.push(url);
        return jsonResponse({ id: "md-1", name: "Renamed.md", headRevisionId: "hr-3", modifiedTime: "2026-01-04T00:00:00.000Z" });
      }
      if (url.includes("/drive/v3/files/md-1?")) return jsonResponse(mdMeta);
      throw new Error(`unexpected ${url}`);
    });
    try {
      const api = new GoogleDocsApi(fakeAuth());
      const saved = await api.saveDocument({
        documentId: "md-1",
        content: "hello",
        title: "Renamed",
        expectedRevisionId: "hr-1",
      });
      expect(saved.title).toBe("Renamed.md");
      expect(saved.revisionId).toBe("hr-3");
      expect(renameRequests).toHaveLength(1);
      expect(renameRequests[0]).toContain("fields=id%2Cname%2CheadRevisionId%2CmodifiedTime");
    } finally {
      mocked.mockReset();
    }
  });
});

describe("GoogleDocsApi.previewFile", () => {
  it("returns base64 data URLs for images/pdf, text for readable text, and skips unsupported binaries", async () => {
    const mocked = vi.mocked(httpRequest);
    const responseMeta = (meta: Record<string, unknown>) => {
      mocked.mockImplementation(async (url: string) => {
        if (url.includes("/drive/v3/files/")) {
          if (url.includes("alt=media")) {
            return { status: 200, headers: {}, body: Buffer.from("file-bytes", "utf8") };
          }
          return jsonResponse(meta);
        }
        throw new Error(`unexpected ${url}`);
      });
    };
    try {
      const api = new GoogleDocsApi(fakeAuth());

      responseMeta({
        id: "img-1",
        name: "pic.png",
        mimeType: "image/png",
        size: "8",
        modifiedTime: "2026-01-01T00:00:00.000Z",
        webViewLink: "https://drive.google.com/file/d/img-1/view",
      });
      const image = await api.previewFile("img-1");
      expect(image.fileKind).toBe("image");
      expect(image.previewKind).toBe("image");
      expect(image.dataUrl).toBe(
        `data:image/png;base64,${Buffer.from("file-bytes").toString("base64")}`,
      );
      expect(image.tooLarge).toBe(false);

      const callsBefore = mocked.mock.calls.length;
      responseMeta({
        id: "big.pdf",
        name: "big.pdf",
        mimeType: "application/pdf",
        size: String(11 * 1024 * 1024),
        modifiedTime: null,
        webViewLink: "https://drive.google.com/file/d/big.pdf/view",
      });
      const bigPdf = await api.previewFile("big.pdf");
      expect(bigPdf.previewKind).toBe("pdf");
      expect(bigPdf.tooLarge).toBe(true);
      expect(bigPdf.dataUrl).toBeNull();
      const mediaCalls = mocked.mock.calls
        .slice(callsBefore)
        .filter(([url]) => String(url).includes("alt=media"));
      expect(mediaCalls).toHaveLength(0);

      responseMeta({
        id: "txt-1",
        name: "note.txt",
        mimeType: "text/plain",
        size: "10",
        modifiedTime: null,
        webViewLink: "https://drive.google.com/file/d/txt-1/view",
      });
      const text = await api.previewFile("txt-1");
      expect(text.previewKind).toBe("text");
      expect(text.textContent).toBe("file-bytes");
      expect(text.dataUrl).toBeNull();

      const callsBeforeOffice = mocked.mock.calls.length;
      responseMeta({
        id: "office-1",
        name: "report.docx",
        mimeType:
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        size: "2048",
        modifiedTime: null,
        webViewLink: "https://drive.google.com/file/d/office-1/view",
      });
      const office = await api.previewFile("office-1");
      expect(office.fileKind).toBe("office");
      expect(office.previewKind).toBe("unsupported");
      expect(office.tooLarge).toBe(false);
      const officeDownloads = mocked.mock.calls
        .slice(callsBeforeOffice)
        .filter(([url]) => String(url).includes("alt=media"));
      expect(officeDownloads).toHaveLength(0);
    } finally {
      mocked.mockReset();
    }
  });
  it("re-checks downloaded byte length when Drive metadata omits size", async () => {
    const bigBuffer = Buffer.alloc(512 * 1024 + 1, "a");
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.includes("alt=media")) {
        return { status: 200, headers: {}, body: bigBuffer };
      }
      if (url.includes("/drive/v3/files/big.txt?")) {
        return jsonResponse({
          id: "big.txt",
          name: "big.txt",
          mimeType: "text/plain",
          modifiedTime: null,
          webViewLink: "https://drive.google.com/file/d/big.txt/view",
        });
      }
      throw new Error(`unexpected ${url}`);
    });
    try {
      const api = new GoogleDocsApi(fakeAuth());
      const result = await api.previewFile("big.txt");
      expect(result.previewKind).toBe("text");
      expect(result.tooLarge).toBe(true);
      expect(result.textContent).toBeNull();
      expect(result.dataUrl).toBeNull();
      expect(result.size).toBe(bigBuffer.length);
    } finally {
      mocked.mockReset();
    }
  });
});
