import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  GDOCS_ERROR_FALLBACKS,
  createCodedError,
  hasErrorCode,
  parseCodedError,
  type GDocsErrorCode,
} from "../shared/errors";
import { formatServerError } from "../client/error-i18n";
import { getStrings } from "../client/i18n";
import { OAuthLoopbackController } from "../server/oauth-loopback";

const ALL_CODES = Object.keys(GDOCS_ERROR_FALLBACKS) as GDocsErrorCode[];

const SAMPLE_PARAMS = {
  images: 2,
  tables: 1,
  equations: 1,
  other: 1,
  path: "/tmp/oauth-client.json",
  error: "access_denied",
  kind: "sheet",
  port: 53682,
  service: "docs",
  permission: "create",
};

describe("coded error protocol", () => {
  it("creates and parses errors with and without params", () => {
    const withParams = createCodedError("ERR_OAUTH_PORT_IN_USE", { port: 53682 });
    expect(withParams.message).toMatch(/^\[GDOCS_ERR:ERR_OAUTH_PORT_IN_USE\|/);
    expect(withParams.message).toContain("53682");
    const parsed = parseCodedError(withParams);
    expect(parsed?.code).toBe("ERR_OAUTH_PORT_IN_USE");
    expect(parsed?.params).toEqual({ port: 53682 });
    expect(parsed?.fallbackMessage).toContain("53682");
    expect(hasErrorCode(withParams, "ERR_OAUTH_PORT_IN_USE")).toBe(true);
    expect(hasErrorCode(withParams, "ERR_OAUTH_EXPIRED")).toBe(false);

    const noParams = createCodedError("ERR_DOC_REVISION_CONFLICT");
    expect(noParams.message.startsWith("[GDOCS_ERR:ERR_DOC_REVISION_CONFLICT]")).toBe(true);
    const parsedNoParams = parseCodedError(noParams.message);
    expect(parsedNoParams?.code).toBe("ERR_DOC_REVISION_CONFLICT");
    expect(parsedNoParams?.params).toEqual({});
  });

  it("round-trips rich params safely including quotes and unicode", () => {
    const err = createCodedError("ERR_OAUTH_PROVIDER_ERROR", {
      error: '用户拒绝 "access_denied"',
    });
    const parsed = parseCodedError(err);
    expect(parsed?.code).toBe("ERR_OAUTH_PROVIDER_ERROR");
    expect(parsed?.params.error).toBe('用户拒绝 "access_denied"');
  });

  it("returns null for non-coded errors and passes them through formatServerError", () => {
    expect(parseCodedError(new Error("plain failure"))).toBeNull();
    expect(hasErrorCode(new Error("plain failure"), "ERR_OAUTH_EXPIRED")).toBe(false);
    const t = getStrings("en");
    expect(formatServerError(new Error("Google API HTTP 500: backend"), t)).toBe(
      "Google API HTTP 500: backend",
    );
    expect(formatServerError({}, t, "fallback text")).toBe("fallback text");
  });
});

describe("bilingual rendering for all GDocsErrorCode", () => {
  it("renders every code in zh-CN and en without residual markers or placeholders", () => {
    const en = getStrings("en");
    const zh = getStrings("zh-CN");
    for (const code of ALL_CODES) {
      const err = createCodedError(code, SAMPLE_PARAMS);
      const enText = formatServerError(err, en);
      const zhText = formatServerError(err, zh);

      for (const text of [enText, zhText]) {
        expect(text.trim().length).toBeGreaterThan(0);
        expect(text).not.toContain("[GDOCS_ERR");
        expect(text).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
      }
      expect(zhText).toMatch(/[\u4e00-\u9fff]/);
    }
  });

  it("renders newly added v0.0.4 error codes in both languages without residual markers", () => {
    const en = getStrings("en");
    const zh = getStrings("zh-CN");
    const newCodes: GDocsErrorCode[] = [
      "ERR_COMMENT_CONTENT_REQUIRED",
      "ERR_COMMENT_ID_REQUIRED",
      "ERR_UPLOAD_TOO_LARGE",
      "ERR_UPLOAD_NAME_REQUIRED",
      "ERR_MOVE_INVALID_TARGET",
      "ERR_SLIDE_DELETE_LAST",
      "ERR_SHARE_EMAIL_REQUIRED",
      "ERR_PERMISSION_ID_REQUIRED",
      "ERR_EXPORT_TOO_LARGE",
      "ERR_EXPORT_UNSUPPORTED",
      "ERR_SHEET_TAB_TITLE_REQUIRED",
      "ERR_SHEET_DELETE_LAST",
    ];
    for (const code of newCodes) {
      expect(ALL_CODES).toContain(code);
      const err = createCodedError(code);
      const enText = formatServerError(err, en);
      const zhText = formatServerError(err, zh);
      expect(enText).not.toContain("[GDOCS_ERR");
      expect(zhText).not.toContain("[GDOCS_ERR");
      expect(zhText).toMatch(/[\u4e00-\u9fff]/);
      expect(enText).not.toBe(zhText);
    }
  });


  it("renders v0.1.0 account and agent permission error codes in both languages", () => {
    const en = getStrings("en");
    const zh = getStrings("zh-CN");
    const newCodes: GDocsErrorCode[] = [
      "ERR_ACCOUNT_NOT_FOUND",
      "ERR_AGENT_PERMISSION_DENIED",
    ];
    for (const code of newCodes) {
      expect(ALL_CODES).toContain(code);
      const err = createCodedError(code, SAMPLE_PARAMS);
      const enText = formatServerError(err, en);
      const zhText = formatServerError(err, zh);
      expect(enText).not.toContain("[GDOCS_ERR");
      expect(zhText).not.toContain("[GDOCS_ERR");
      expect(enText).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
      expect(zhText).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
      expect(zhText).toMatch(/[\u4e00-\u9fff]/);
      expect(enText).not.toBe(zhText);
      if (code === "ERR_AGENT_PERMISSION_DENIED") {
        expect(enText).toContain("create");
        expect(zhText).toContain("create");
      }
    }
  });


  it("renders v0.2.0 broker and callback error codes in both languages", () => {
    const en = getStrings("en");
    const zh = getStrings("zh-CN");
    const newCodes: GDocsErrorCode[] = [
      "ERR_OAUTH_BROKER_INVALID_URL",
      "ERR_OAUTH_BROKER_REQUEST_FAILED",
      "ERR_OAUTH_CALLBACK_URL_INVALID",
    ];
    for (const code of newCodes) {
      expect(ALL_CODES).toContain(code);
      const err = createCodedError(code, SAMPLE_PARAMS);
      const enText = formatServerError(err, en);
      const zhText = formatServerError(err, zh);
      expect(enText).not.toContain("[GDOCS_ERR");
      expect(zhText).not.toContain("[GDOCS_ERR");
      expect(enText).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
      expect(zhText).not.toMatch(/\{[a-zA-Z0-9_]+\}/);
      expect(zhText).toMatch(/[\u4e00-\u9fff]/);
      expect(enText).not.toBe(zhText);
      if (code === "ERR_OAUTH_BROKER_REQUEST_FAILED") {
        expect(enText).toContain("access_denied");
        expect(zhText).toContain("access_denied");
      }
    }
  });

  it("uses the fallback message when a template is missing from the dictionary", () => {
    const err = createCodedError("ERR_OAUTH_EXPIRED", undefined, "Fallback text");
    const emptyT = { errorUnknown: "Unknown error" } as unknown as ReturnType<typeof getStrings>;
    expect(formatServerError(err, emptyT)).toBe("Fallback text");
  });

  it("server oauth failure page is bilingual", () => {
    const controller = new OAuthLoopbackController({
      resolveClient: async () => ({ clientId: "c", clientSecret: "s" }),
      exchangeCode: async () => ({ identity: null }),
    });
    const html = controller.failureHtml("<b>bad</b>");
    expect(html).toContain("Google 认证未完成");
    expect(html).toContain("Sign-in not completed");
    expect(html).toContain("请返回 Paseo 重试");
    expect(html).toContain("Return to Paseo and try again");
    expect(html).toContain("&lt;b&gt;bad&lt;/b&gt;");
  });
});

describe("server source has no residual hardcoded Chinese exceptions", () => {
  it("keeps server TypeScript files free of Chinese except bilingual OAuth HTML pages", () => {
    const root = process.cwd();
    const files = [
      path.join(root, "index.server.ts"),
      ...fs
        .readdirSync(path.join(root, "server"))
        .filter((name) => name.endsWith(".ts"))
        .map((name) => path.join(root, "server", name)),
      ...fs
        .readdirSync(path.join(root, "broker"))
        .filter((name) => name.endsWith(".ts"))
        .map((name) => path.join(root, "broker", name)),
    ];
    const cjk = /[\u4e00-\u9fff]/;
    for (const file of files) {
      let content = fs.readFileSync(file, "utf8");
      if (
        path.basename(file) === "oauth-loopback.ts" ||
        path.basename(file) === "core.ts"
      ) {
        content = content
          .split("\n")
          .filter(
            (line) =>
              !line.includes("<!doctype html>") &&
              !line.includes("<h1") &&
              !line.includes("登录成功") &&
              !line.includes("认证未完成"),
          )
          .join("\n");
      }
      expect(cjk.test(content), `Found hardcoded Chinese in ${path.relative(root, file)}`).toBe(
        false,
      );
    }
  });
});
