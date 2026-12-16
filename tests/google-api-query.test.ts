import { describe, expect, it } from "vitest";
import {
  DRIVE_FILE_FIELDS,
  SERVICE_ACCOUNT_QUOTA_MESSAGE,
  buildDriveListQuery,
  classifyFileKind,
  escapeDriveQueryValue,
  friendlyDriveCreateError,
  normalizeDriveFile,
  parsePresentationSlides,
} from "../server/google-api";
import { hasErrorCode, parseCodedError } from "../shared/errors";

describe("google-api Drive query builder", () => {
  it("builds queries for all five sections", () => {
    const trash = buildDriveListQuery({ section: "trash" });
    expect(trash.q).toContain("trashed = true");
    expect(trash.q).not.toContain("trashed = false");

    const starred = buildDriveListQuery({ section: "starred" });
    expect(starred.q).toContain("trashed = false");
    expect(starred.q).toContain("starred = true");

    const shared = buildDriveListQuery({ section: "shared" });
    expect(shared.q).toContain("trashed = false");
    expect(shared.q).toContain("sharedWithMe = true");

    const recent = buildDriveListQuery({ section: "recent" });
    expect(recent.q).toContain("trashed = false");
    expect(recent.q).toContain("mimeType != 'application/vnd.google-apps.folder'");
    expect(recent.orderBy).toBe("viewedByMeTime desc, modifiedTime desc");

    const myDrive = buildDriveListQuery({ section: "my-drive" });
    expect(myDrive.q).toContain("trashed = false");
    expect(myDrive.q).toContain("'root' in parents");
  });

  it("supports folder drill-down, Service Account shared roots and filters", () => {
    const drilled = buildDriveListQuery({
      section: "my-drive",
      folderId: "folder-123",
      fileKind: "doc",
      query: "spec",
    });
    expect(drilled.q).toContain("'folder-123' in parents");
    expect(drilled.q).not.toContain("'root' in parents");
    expect(drilled.q).toContain("mimeType = 'application/vnd.google-apps.document'");
    expect(drilled.q).toContain("(name contains 'spec' or fullText contains 'spec')");

    const serviceAccount = buildDriveListQuery({
      section: "my-drive",
      isServiceAccount: true,
    });
    expect(serviceAccount.q).not.toContain("'root' in parents");
    expect(serviceAccount.q).toContain("trashed = false");
    expect(serviceAccount.fields).toContain("size");
    expect(serviceAccount.fields).toContain("starred");
    expect(serviceAccount.fields).toContain("shared");
    expect(serviceAccount.fields).toContain("owners(displayName,emailAddress)");
    expect(DRIVE_FILE_FIELDS).toContain("owners(displayName,emailAddress)");
  });

  it("escapes single quotes and backslashes in query and folderId", () => {
    expect(escapeDriveQueryValue("O'Reilly\\Docs")).toBe("O\\'Reilly\\\\Docs");
    const built = buildDriveListQuery({
      query: "it's\\danger",
      folderId: "parent'\\id",
    });
    expect(built.q).toContain("'parent\\'\\\\id' in parents");
    expect(built.q).toContain("(name contains 'it\\'s\\\\danger' or fullText contains 'it\\'s\\\\danger')");
  });
});

describe("normalizeDriveFile fields", () => {
  it("normalizes all Drive metadata fields", () => {
    const file = normalizeDriveFile({
      id: "doc-1",
      name: "Architecture Doc",
      mimeType: "application/vnd.google-apps.document",
      modifiedTime: "2026-01-02T03:04:05.000Z",
      webViewLink: "https://docs.google.com/document/d/doc-1/edit",
      parents: ["root"],
      owners: [{ emailAddress: "owner@example.com", displayName: "Owner Name" }],
      size: "2048",
      starred: true,
      shared: true,
    });
    expect(file).toEqual({
      id: "doc-1",
      name: "Architecture Doc",
      mimeType: "application/vnd.google-apps.document",
      fileKind: "doc",
      isFolder: false,
      modifiedTime: "2026-01-02T03:04:05.000Z",
      webViewLink: "https://docs.google.com/document/d/doc-1/edit",
      embedUrl: "https://docs.google.com/document/d/doc-1/edit?embedded=true",
      embedMinimalUrl: "https://docs.google.com/document/d/doc-1/edit?rm=minimal&embedded=true",
      parents: ["root"],
      ownerEmail: "owner@example.com",
      ownerName: "Owner Name",
      size: 2048,
      starred: true,
      shared: true,
    });
  });

  it("handles missing optional metadata gracefully", () => {
    const folder = normalizeDriveFile({
      id: "folder-1",
      name: "intellihub",
      mimeType: "application/vnd.google-apps.folder",
    });
    expect(folder.isFolder).toBe(true);
    expect(folder.fileKind).toBe("folder");
    expect(folder.ownerEmail).toBeNull();
    expect(folder.ownerName).toBeNull();
    expect(folder.size).toBeNull();
    expect(folder.starred).toBe(false);
    expect(folder.shared).toBe(false);
  });
});

describe("friendlyDriveCreateError", () => {
  it("translates Google service account quota 403 errors into a coded quota error", () => {
    const first = friendlyDriveCreateError(
      new Error("Google API HTTP 403: Service Accounts do not have storage quota."),
    );
    expect(first.message).toBe(SERVICE_ACCOUNT_QUOTA_MESSAGE);
    expect(first.message).toContain("Service Account");
    expect(first.message).toContain("OAuth 2.0");
    expect(hasErrorCode(first, "ERR_SA_STORAGE_QUOTA")).toBe(true);
    expect(parseCodedError(first)?.code).toBe("ERR_SA_STORAGE_QUOTA");

    const second = friendlyDriveCreateError(
      new Error('Google API HTTP 403: {"error":{"errors":[{"reason":"storageQuotaExceeded"}]}}'),
    );
    expect(second.message).toBe(SERVICE_ACCOUNT_QUOTA_MESSAGE);
    expect(hasErrorCode(second, "ERR_SA_STORAGE_QUOTA")).toBe(true);
  });

  it("keeps unrelated errors unchanged", () => {
    const original = new Error("Google API HTTP 500: backend error");
    expect(friendlyDriveCreateError(original)).toBe(original);
    expect(friendlyDriveCreateError("plain failure").message).toBe("plain failure");
  });
});

describe("drive file classification and expanded queries", () => {
  it("classifies folder, native Google, markdown, pdf, image, office and other", () => {
    expect(classifyFileKind("application/vnd.google-apps.folder", "x")).toBe("folder");
    expect(classifyFileKind("application/vnd.google-apps.document", "x")).toBe("doc");
    expect(classifyFileKind("application/vnd.google-apps.spreadsheet", "x")).toBe("sheet");
    expect(classifyFileKind("application/vnd.google-apps.presentation", "x")).toBe("slide");
    expect(classifyFileKind("text/markdown", "x")).toBe("markdown");
    expect(classifyFileKind("application/pdf", "x")).toBe("pdf");
    expect(classifyFileKind("application/octet-stream", "Report.PDF")).toBe("pdf");
    expect(classifyFileKind("image/png", "x")).toBe("image");
    expect(classifyFileKind("application/octet-stream", "photo.webp")).toBe("image");
    expect(
      classifyFileKind(
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "brief",
      ),
    ).toBe("office");
    expect(classifyFileKind("application/octet-stream", "slides.pptx")).toBe("office");
    expect(classifyFileKind("application/zip", "archive.bin")).toBe("other");
  });

  it("includes headRevisionId in DRIVE_FILE_FIELDS", () => {
    expect(DRIVE_FILE_FIELDS).toContain("headRevisionId");
  });

  it("does not restrict fileKind=all to Google native/markdown whitelist", () => {
    const all = buildDriveListQuery({ section: "my-drive", fileKind: "all" });
    expect(all.q).toContain("trashed = false");
    expect(all.q).toContain("'root' in parents");
    expect(all.q).not.toContain("application/vnd.google-apps.document");
    expect(all.q).not.toContain("mimeType =");
  });

  it("builds pdf, image and office Drive query clauses", () => {
    const pdf = buildDriveListQuery({ fileKind: "pdf" });
    expect(pdf.q).toContain("application/pdf");
    expect(pdf.q).toContain(".pdf");
    const image = buildDriveListQuery({ fileKind: "image" });
    expect(image.q).toContain("image/");
    expect(image.q).toContain(".png");
    const office = buildDriveListQuery({ fileKind: "office" });
    expect(office.q).toContain("officedocument");
    expect(office.q).toContain(".docx");
    expect(office.q).toContain(".xlsx");
    expect(office.q).toContain(".pptx");
  });

  it("normalizes PDF and image metadata with generic Drive preview URLs", () => {
    const pdf = normalizeDriveFile({
      id: "pdf-1",
      name: "Spec.pdf",
      mimeType: "application/pdf",
      size: "1048576",
      modifiedTime: "2026-01-02T03:04:05.000Z",
      webViewLink: "https://drive.google.com/file/d/pdf-1/view",
    });
    expect(pdf.fileKind).toBe("pdf");
    expect(pdf.isFolder).toBe(false);
    expect(pdf.size).toBe(1048576);
    expect(pdf.webViewLink).toBe("https://drive.google.com/file/d/pdf-1/view");
  });

  it("omits orderBy when fullText search query is present to avoid Drive API HTTP 403", () => {
    const search = buildDriveListQuery({
      section: "my-drive",
      query: "paseo",
      sortBy: "modifiedTime",
      sortOrder: "desc",
    });
    expect(search.q).toContain("fullText contains 'paseo'");
    expect(search.orderBy).toBe("");
  });
});

describe("parsePresentationSlides", () => {
  it("parses title/body placeholders, extra text boxes, speaker notes and page ordering", () => {
    const slides = parsePresentationSlides({
      title: "Deck",
      slides: [
        {
          objectId: "slide-a",
          pageElements: [
            {
              objectId: "title-a",
              shape: {
                placeholder: { type: "TITLE" },
                text: { textElements: [{ textRun: { content: "Quarterly Plan\n" } }] },
              },
            },
            {
              objectId: "body-a",
              shape: {
                placeholder: { type: "BODY" },
                text: {
                  textElements: [
                    { textRun: { content: "First paragraph\nSecond line\n" } },
                  ],
                },
              },
            },
            {
              objectId: "extra-a",
              shape: {
                text: { textElements: [{ textRun: { content: "Extra note" } }] },
              },
            },
          ],
          slideProperties: {
            notesPage: {
              pageElements: [
                {
                  objectId: "notes-a",
                  shape: {
                    text: {
                      textElements: [{ textRun: { content: "Speaker note line\n" } }],
                    },
                  },
                },
              ],
            },
          },
        },
        {
          objectId: "slide-b",
          pageElements: [
            {
              objectId: "title-b",
              shape: {
                placeholder: { type: "TITLE" },
                text: { textElements: [] },
              },
            },
          ],
        },
        {
          objectId: "slide-c",
          pageElements: [
            {
              objectId: "box-1",
              shape: { text: { textElements: [{ textRun: { content: "Manual title" } }] } },
            },
            {
              objectId: "box-2",
              shape: { text: { textElements: [{ textRun: { content: "Manual body" } }] } },
            },
          ],
        },
      ],
    });

    expect(slides).toHaveLength(3);
    expect(slides.map((s) => s.pageNumber)).toEqual([1, 2, 3]);
    expect(slides.map((s) => s.slideId)).toEqual(["slide-a", "slide-b", "slide-c"]);

    expect(slides[0]).toEqual({
      slideId: "slide-a",
      pageNumber: 1,
      title: "Quarterly Plan",
      body: "First paragraph\nSecond line\n\nExtra note",
      speakerNotes: "Speaker note line",
      titleObjectId: "title-a",
      bodyObjectId: "body-a",
    });

    expect(slides[1]).toEqual({
      slideId: "slide-b",
      pageNumber: 2,
      title: "",
      body: "",
      speakerNotes: "",
      titleObjectId: "title-b",
      bodyObjectId: null,
    });

    expect(slides[2]).toEqual({
      slideId: "slide-c",
      pageNumber: 3,
      title: "Manual title",
      body: "Manual body",
      speakerNotes: "",
      titleObjectId: "box-1",
      bodyObjectId: "box-2",
    });
  });
});

describe("buildDriveListQuery sorting and pagination fields", () => {
  it("maps sortBy and sortOrder to Drive orderBy clauses (size -> quotaBytesUsed)", () => {
    expect(buildDriveListQuery({ sortBy: "name", sortOrder: "asc" }).orderBy).toBe("folder,name");
    expect(buildDriveListQuery({ sortBy: "name", sortOrder: "desc" }).orderBy).toBe(
      "folder,name desc",
    );
    expect(buildDriveListQuery({ sortBy: "size" }).orderBy).toBe(
      "folder,quotaBytesUsed desc",
    );
    expect(buildDriveListQuery({ sortBy: "size", sortOrder: "asc" }).orderBy).toBe(
      "folder,quotaBytesUsed",
    );
    expect(buildDriveListQuery({ sortBy: "modifiedTime", sortOrder: "asc" }).orderBy).toBe(
      "folder,modifiedTime",
    );
    expect(buildDriveListQuery({ sortBy: "modifiedTime" }).orderBy).toBe(
      "folder,modifiedTime desc",
    );
  });

  it("respects explicit user sorting on the recent view while keeping default recent ordering", () => {
    expect(buildDriveListQuery({ section: "recent" }).orderBy).toBe(
      "viewedByMeTime desc, modifiedTime desc",
    );
    expect(
      buildDriveListQuery({ section: "recent", sortBy: "name", sortOrder: "asc" }).orderBy,
    ).toBe("folder,name");
  });

  it("requests nextPageToken and files in the list fields", () => {
    const built = buildDriveListQuery();
    expect(built.fields.startsWith("nextPageToken,files(")).toBe(true);
    expect(built.fields).toContain(DRIVE_FILE_FIELDS);
  });
});
