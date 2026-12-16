import { describe, expect, it } from "vitest";
import {
  classifyGoogleUrl,
  extractWorkspaceDocId,
  formatCompactHostLabel,
  isGoogleAuthUrl,
  isInterceptableWorkspaceDocUrl,
  sanitizeDriveHomeUrl,
} from "../client/google-url-utils";

describe("UT-02 google-url-utils", () => {
  it("classifies Google URLs accurately", () => {
    expect(classifyGoogleUrl("https://accounts.google.com/v3/signin")).toBe("auth");
    expect(classifyGoogleUrl("https://drive.google.com/drive/my-drive")).toBe("drive");
    expect(classifyGoogleUrl("https://docs.google.com/document/d/abc123/edit")).toBe("doc");
    expect(classifyGoogleUrl("https://docs.google.com/spreadsheets/d/abc123/edit")).toBe("sheet");
    expect(classifyGoogleUrl("https://docs.google.com/presentation/d/abc123/edit")).toBe("slide");
    expect(classifyGoogleUrl("https://docs.google.com/forms/d/abc123/viewform")).toBe("form");
    expect(classifyGoogleUrl("https://example.com/")).toBe("other");
    expect(classifyGoogleUrl("not a url")).toBe("other");
  });

  it("detects Google auth domains", () => {
    expect(isGoogleAuthUrl("https://accounts.google.com/ServiceLogin")).toBe(true);
    expect(isGoogleAuthUrl("https://myaccount.google.com/")).toBe(true);
    expect(isGoogleAuthUrl("https://consent.google.com/m")).toBe(true);
    expect(isGoogleAuthUrl("https://drive.google.com/")).toBe(false);
    expect(isGoogleAuthUrl("http://accounts.google.com/")).toBe(false);
  });

  it("only intercepts whitelisted HTTPS workspace document URLs", () => {
    expect(isInterceptableWorkspaceDocUrl("https://docs.google.com/document/d/abc/edit")).toBe(true);
    expect(isInterceptableWorkspaceDocUrl("https://docs.google.com/spreadsheets/d/abc/edit")).toBe(true);
    expect(isInterceptableWorkspaceDocUrl("https://docs.google.com/presentation/d/abc/edit")).toBe(true);
    expect(isInterceptableWorkspaceDocUrl("https://docs.google.com/forms/d/abc/viewform")).toBe(true);
    expect(isInterceptableWorkspaceDocUrl("https://drive.google.com/file/d/abc/view")).toBe(true);
    expect(isInterceptableWorkspaceDocUrl("https://drive.google.com/open?id=abc")).toBe(true);
    expect(isInterceptableWorkspaceDocUrl("https://docs.google.com/document/u/0/d/abc/edit")).toBe(true);
    expect(
      isInterceptableWorkspaceDocUrl("https://docs.google.com/document/create?usp=drive_web"),
    ).toBe(true);
    expect(
      isInterceptableWorkspaceDocUrl("https://docs.google.com/document/u/0/create?usp=drive_web"),
    ).toBe(true);
    expect(isInterceptableWorkspaceDocUrl("https://drive.google.com/file/u/1/d/xyz/view")).toBe(true);

    expect(isInterceptableWorkspaceDocUrl("https://drive.google.com/open")).toBe(false);
    expect(isInterceptableWorkspaceDocUrl("https://drive.google.com/open?id=")).toBe(false);
    expect(isInterceptableWorkspaceDocUrl("https://accounts.google.com/ServiceLogin")).toBe(false);
    expect(isInterceptableWorkspaceDocUrl("javascript:alert(1)")).toBe(false);
    expect(isInterceptableWorkspaceDocUrl("http://docs.google.com/document/d/abc/edit")).toBe(false);
    expect(isInterceptableWorkspaceDocUrl("http://evil.com")).toBe(false);
    expect(isInterceptableWorkspaceDocUrl("file:///etc/passwd")).toBe(false);
    expect(isInterceptableWorkspaceDocUrl("https://docs.google.com/document/u/0/")).toBe(false);
  });

  it("sanitizes drive home URL and falls back to default", () => {
    expect(sanitizeDriveHomeUrl("https://drive.google.com/drive/folders/intellihub")).toBe(
      "https://drive.google.com/drive/folders/intellihub",
    );
    expect(sanitizeDriveHomeUrl("https://docs.google.com/document/d/abc/edit")).toBe(
      "https://docs.google.com/document/d/abc/edit",
    );
    expect(sanitizeDriveHomeUrl("http://drive.google.com/drive/my-drive")).toBe(
      "https://drive.google.com/drive/my-drive",
    );
    expect(sanitizeDriveHomeUrl("https://evil.com/phish")).toBe(
      "https://drive.google.com/drive/my-drive",
    );
    expect(sanitizeDriveHomeUrl("javascript:alert(1)")).toBe(
      "https://drive.google.com/drive/my-drive",
    );
    expect(sanitizeDriveHomeUrl("")).toBe("https://drive.google.com/drive/my-drive");
  });

  it("formats compact host labels and extracts document ids", () => {
    expect(formatCompactHostLabel("https://accounts.google.com/v3/signin")).toBe(
      "accounts.google.com",
    );
    expect(formatCompactHostLabel("https://drive.google.com/drive/my-drive")).toBe(
      "drive.google.com",
    );
    expect(formatCompactHostLabel("invalid")).toBe("未连接");
    expect(extractWorkspaceDocId("https://docs.google.com/document/d/abc123/edit?usp=sharing")).toBe(
      "abc123",
    );
    expect(extractWorkspaceDocId("https://drive.google.com/open?id=xyz789")).toBe("xyz789");
    expect(extractWorkspaceDocId("https://docs.google.com/document/u/0/d/abc123/edit")).toBe(
      "abc123",
    );
    expect(extractWorkspaceDocId("https://drive.google.com/file/u/1/d/xyz789/view")).toBe("xyz789");
    expect(extractWorkspaceDocId("https://docs.google.com/document/u/0/create?usp=drive_web")).toBeNull();
    expect(extractWorkspaceDocId("https://accounts.google.com/")).toBeNull();
  });
});
