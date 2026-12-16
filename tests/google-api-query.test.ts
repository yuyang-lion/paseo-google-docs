import { describe, expect, it } from "vitest";
import {
  DRIVE_FILE_FIELDS,
  SERVICE_ACCOUNT_QUOTA_MESSAGE,
  buildDriveListQuery,
  escapeDriveQueryValue,
  friendlyDriveCreateError,
  normalizeDriveFile,
} from "../server/google-api";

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
  it("translates Google service account quota 403 errors into friendly Chinese guidance", () => {
    const first = friendlyDriveCreateError(
      new Error("Google API HTTP 403: Service Accounts do not have storage quota."),
    );
    expect(first.message).toBe(SERVICE_ACCOUNT_QUOTA_MESSAGE);
    expect(first.message).toContain("Service Account");
    expect(first.message).toContain("OAuth 2.0");
    expect(first.message).toContain("新建文件");

    const second = friendlyDriveCreateError(
      new Error('Google API HTTP 403: {"error":{"errors":[{"reason":"storageQuotaExceeded"}]}}'),
    );
    expect(second.message).toBe(SERVICE_ACCOUNT_QUOTA_MESSAGE);
  });

  it("keeps unrelated errors unchanged", () => {
    const original = new Error("Google API HTTP 500: backend error");
    expect(friendlyDriveCreateError(original)).toBe(original);
    expect(friendlyDriveCreateError("plain failure").message).toBe("plain failure");
  });
});
