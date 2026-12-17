import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { PluginAttachmentSearchPayloadSchema } from "@getpaseo/plugin";
import { DEFAULT_SETTINGS, type GoogleDocsSettings } from "../shared/settings";
import { hasErrorCode, parseCodedError } from "../shared/errors";
import { checkAgentToolPermission, createGoogleDocsAgentTools } from "../server/agent-tools";
import { searchDriveAttachments } from "../server/api-drive";
import {
  GOOGLE_OAUTH_MINIMAL_SCOPES,
  GOOGLE_OAUTH_SCOPES,
  GoogleAuthManager,
  resolveOAuthScopes,
} from "../server/google-auth";

vi.mock("../server/http-client", () => ({
  httpRequest: vi.fn(),
}));

import { httpRequest } from "../server/http-client";
import type { GoogleDocsApi } from "../server/google-api";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "paseo-gdocs-v010-"));
  tempDirs.push(dir);
  return dir;
}

function settingsForDir(dir: string): GoogleDocsSettings {
  return {
    ...DEFAULT_SETTINGS,
    serviceAccountPath: path.join(dir, "service-account.json"),
    oauthClientPath: path.join(dir, "oauth-client.json"),
    oauthTokenPath: path.join(dir, "oauth-token.json"),
  };
}

async function writeOAuthClient(dir: string) {
  await fs.writeFile(
    path.join(dir, "oauth-client.json"),
    JSON.stringify({
      installed: {
        client_id: "client-id-123.apps.googleusercontent.com",
        client_secret: "client-secret-xyz",
        redirect_uris: ["http://127.0.0.1"],
      },
    }),
    "utf8",
  );
}

async function writeLegacyToken(
  dir: string,
  overrides: Record<string, unknown> = {},
) {
  await fs.writeFile(
    path.join(dir, "oauth-token.json"),
    JSON.stringify({
      access_token: "legacy-access",
      refresh_token: "refresh-legacy",
      expires_at: Date.now() + 3600_000,
      email: "legacy@example.com",
      ...overrides,
    }),
    "utf8",
  );
}

function jsonResponse(data: unknown, status = 200) {
  return {
    status,
    headers: {},
    body: Buffer.from(JSON.stringify(data), "utf8"),
  };
}

function mockOAuthExchangeFor(email: string, refreshToken: string) {
  vi.mocked(httpRequest).mockImplementation(async (url: string) => {
    if (url.includes("oauth2.googleapis.com/token")) {
      return jsonResponse({
        access_token: `access-${email}`,
        refresh_token: refreshToken,
        expires_in: 3600,
      });
    }
    if (url.includes("userinfo")) {
      return jsonResponse({ email });
    }
    throw new Error(`unexpected URL: ${url}`);
  });
}

async function loginViaLoopback(manager: GoogleAuthManager, email: string, refreshToken: string) {
  mockOAuthExchangeFor(email, refreshToken);
  const started = await manager.startOAuthLoopback();
  try {
    const state = new URL(started.authUrl).searchParams.get("state") ?? "";
    const result = await manager.completeOAuthLoopbackManual(
      started.sessionId,
      `http://127.0.0.1:43210/oauth/callback?state=${state}&code=code-ok`,
    );
    return result;
  } finally {
    manager.cancelOAuthLoopback();
  }
}

afterEach(async () => {
  vi.mocked(httpRequest).mockReset();
  delete process.env.PASEO_GDOCS_OAUTH_CLIENT_ID;
  delete process.env.PASEO_GDOCS_OAUTH_CLIENT_SECRET;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("v0.1.0 multi-account OAuth engine", () => {
  it("migrates legacy oauth-token.json into the first active account with 0600 storage", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    await writeLegacyToken(dir);
    const manager = new GoogleAuthManager(() => settingsForDir(dir));

    const accounts = await manager.listAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.email).toBe("legacy@example.com");
    expect(accounts[0]?.active).toBe(true);
    expect(accounts[0]?.scopeMode).toBe("full");
    expect(accounts[0]?.scopes).toEqual(GOOGLE_OAUTH_SCOPES);
    expect("refreshToken" in (accounts[0] as object)).toBe(false);

    const accountsPath = path.join(dir, "oauth-accounts.json");
    const stat = await fs.stat(accountsPath);
    expect(stat.mode & 0o777).toBe(0o600);
    const persisted = JSON.parse(await fs.readFile(accountsPath, "utf8")) as {
      accounts: Array<{ refreshToken: string; active: boolean }>;
    };
    expect(persisted.accounts[0]?.refreshToken).toBe("refresh-legacy");
    expect(persisted.accounts[0]?.active).toBe(true);
  });

  it("adds a second account, preserves labels, hides refresh tokens and makes the new account active", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    await writeLegacyToken(dir);
    const manager = new GoogleAuthManager(() => settingsForDir(dir));

    const initial = await manager.listAccounts();
    const legacyId = initial[0]!.id;
    await manager.setAccountLabel(legacyId, "Personal");

    const login = await loginViaLoopback(manager, "work@company.com", "refresh-work");
    expect(login.ok).toBe(true);
    expect(login.identity).toBe("work@company.com");

    const accounts = await manager.listAccounts();
    expect(accounts).toHaveLength(2);
    expect(JSON.stringify(accounts)).not.toContain("refreshToken");
    expect(JSON.stringify(accounts)).not.toContain("refresh-work");
    const legacy = accounts.find((account) => account.id === legacyId);
    const work = accounts.find((account) => account.email === "work@company.com");
    expect(legacy?.active).toBe(false);
    expect(legacy?.label).toBe("Personal");
    expect(work?.active).toBe(true);
    expect(work?.label).toBe("");

    const compat = JSON.parse(
      await fs.readFile(path.join(dir, "oauth-token.json"), "utf8"),
    ) as { email: string; refresh_token: string };
    expect(compat.email).toBe("work@company.com");
    expect(compat.refresh_token).toBe("refresh-work");
  });

  it("sets labels, switches active account, syncs legacy token and rejects unknown accounts", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    await writeLegacyToken(dir);
    const manager = new GoogleAuthManager(() => settingsForDir(dir));
    const legacyId = (await manager.listAccounts())[0]!.id;

    await loginViaLoopback(manager, "work@company.com", "refresh-work");
    const accounts = await manager.listAccounts();
    const workId = accounts.find((account) => account.email === "work@company.com")!.id;

    const labelled = await manager.setAccountLabel(workId, "  Work  ");
    expect(labelled.ok).toBe(true);
    expect(labelled.account.label).toBe("Work");

    const switched = await manager.switchAccount(legacyId);
    expect(switched).toEqual({
      ok: true,
      activeAccountId: legacyId,
      identity: "legacy@example.com",
    });
    const afterSwitch = await manager.listAccounts();
    expect(afterSwitch.find((account) => account.active)?.email).toBe("legacy@example.com");
    const compat = JSON.parse(
      await fs.readFile(path.join(dir, "oauth-token.json"), "utf8"),
    ) as { email: string; refresh_token: string };
    expect(compat.email).toBe("legacy@example.com");
    expect(compat.refresh_token).toBe("refresh-legacy");

    await expect(manager.switchAccount("missing-id")).rejects.toSatisfy((err: unknown) =>
      hasErrorCode(err, "ERR_ACCOUNT_NOT_FOUND"),
    );
    await expect(manager.setAccountLabel("missing-id", "X")).rejects.toSatisfy((err: unknown) =>
      hasErrorCode(err, "ERR_ACCOUNT_NOT_FOUND"),
    );
  });

  it("removes non-last accounts by auto-activating the remaining one, and last removal writes .signed-out", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    await writeLegacyToken(dir);
    const manager = new GoogleAuthManager(() => settingsForDir(dir));
    const legacyId = (await manager.listAccounts())[0]!.id;
    await loginViaLoopback(manager, "work@company.com", "refresh-work");
    const workId = (
      await manager.listAccounts()
    ).find((account) => account.email === "work@company.com")!.id;

    await expect(manager.removeAccount("not-there")).rejects.toSatisfy((err: unknown) =>
      hasErrorCode(err, "ERR_ACCOUNT_NOT_FOUND"),
    );

    const afterFirst = await manager.removeAccount(workId);
    expect(afterFirst).toEqual({
      ok: true,
      remainingCount: 1,
      activeAccountId: legacyId,
    });
    const remaining = await manager.listAccounts();
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.email).toBe("legacy@example.com");
    expect(remaining[0]?.active).toBe(true);
    const compat = JSON.parse(
      await fs.readFile(path.join(dir, "oauth-token.json"), "utf8"),
    ) as { email: string };
    expect(compat.email).toBe("legacy@example.com");

    const afterLast = await manager.removeAccount(legacyId);
    expect(afterLast).toEqual({
      ok: true,
      remainingCount: 0,
      activeAccountId: null,
    });
    await expect(fs.access(path.join(dir, ".signed-out"))).resolves.toBeUndefined();
    await expect(fs.access(path.join(dir, "oauth-token.json"))).rejects.toThrow();
  });

  it("preserves the currently active account when removing a different non-active account", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    await writeLegacyToken(dir);
    const manager = new GoogleAuthManager(() => settingsForDir(dir));
    const firstId = (await manager.listAccounts())[0]!.id;
    await loginViaLoopback(manager, "second@example.com", "refresh-second");
    await loginViaLoopback(manager, "third@example.com", "refresh-third");
    const accountsBefore = await manager.listAccounts();
    const thirdId = accountsBefore.find((account) => account.email === "third@example.com")!.id;
    expect(accountsBefore.find((account) => account.active)?.id).toBe(thirdId);

    const res = await manager.removeAccount(firstId);
    expect(res).toEqual({
      ok: true,
      remainingCount: 2,
      activeAccountId: thirdId,
    });
    const accountsAfter = await manager.listAccounts();
    expect(accountsAfter.find((account) => account.active)?.email).toBe("third@example.com");
  });

  it("self-heals invalid_grant by removing only the failing account and falling back to a healthy one", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    await writeLegacyToken(dir);
    const manager = new GoogleAuthManager(() => settingsForDir(dir));
    const legacyId = (await manager.listAccounts())[0]!.id;
    await loginViaLoopback(manager, "work@company.com", "refresh-work");
    await manager.switchAccount(legacyId);

    const mocked = vi.mocked(httpRequest);
    mocked.mockReset();
    mocked.mockImplementation(async (_url: string, options?: { body?: string | Buffer }) => {
      const body = String(options?.body ?? "");
      if (body.includes("refresh-legacy")) {
        throw new Error(
          "Google API HTTP 400: invalid_grant: Token has been expired or revoked.",
        );
      }
      if (body.includes("refresh-work")) {
        return jsonResponse({
          access_token: "fresh-work-access",
          refresh_token: "refresh-work",
          expires_in: 3600,
        });
      }
      throw new Error(`unexpected body: ${body}`);
    });

    const auth = await manager.getAccessToken(true);
    expect(auth.mode).toBe("oauth2");
    expect(auth.identity).toBe("work@company.com");
    expect(auth.accessToken).toBe("fresh-work-access");
    const accounts = await manager.listAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.email).toBe("work@company.com");
    expect(accounts[0]?.active).toBe(true);
  });

  it("resolves full vs minimal OAuth scopes", () => {
    expect(resolveOAuthScopes()).toEqual(GOOGLE_OAUTH_SCOPES);
    expect(resolveOAuthScopes("full")).toEqual(GOOGLE_OAUTH_SCOPES);
    const minimal = resolveOAuthScopes("minimal");
    expect(minimal).toEqual(GOOGLE_OAUTH_MINIMAL_SCOPES);
    expect(minimal).toEqual([
      "https://www.googleapis.com/auth/drive.file",
      "https://www.googleapis.com/auth/userinfo.email",
    ]);
    expect(minimal).not.toContain("https://www.googleapis.com/auth/drive");
  });

  it("builds a minimal-scope authorization URL when scopeMode is minimal", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    const manager = new GoogleAuthManager(() => settingsForDir(dir));
    const started = await manager.startOAuthLoopback({ scopeMode: "minimal" });
    try {
      const authUrl = new URL(started.authUrl);
      const scopes = (authUrl.searchParams.get("scope") ?? "").split(" ");
      expect(scopes).toEqual(GOOGLE_OAUTH_MINIMAL_SCOPES);
    } finally {
      manager.cancelOAuthLoopback();
    }
  });

  it("recognizes PASEO_GDOCS_OAUTH_CLIENT_ID as builtin OAuth client source", async () => {
    const dir = await makeTempDir();
    process.env.PASEO_GDOCS_OAUTH_CLIENT_ID = "env-client-id.apps.googleusercontent.com";
    process.env.PASEO_GDOCS_OAUTH_CLIENT_SECRET = "env-secret";
    const manager = new GoogleAuthManager(() => settingsForDir(dir));

    const overview = await manager.getAccountsOverview();
    expect(overview.oauthClientSource).toBe("builtin");
    expect(overview.domains).toEqual([
      "www.googleapis.com",
      "docs.googleapis.com",
      "sheets.googleapis.com",
      "slides.googleapis.com",
    ]);

    const started = await manager.startOAuthLoopback();
    try {
      const authUrl = new URL(started.authUrl);
      expect(authUrl.searchParams.get("client_id")).toBe(
        "env-client-id.apps.googleusercontent.com",
      );
      expect(authUrl.searchParams.get("scope")).toContain(
        "https://www.googleapis.com/auth/drive",
      );
    } finally {
      manager.cancelOAuthLoopback();
    }
  });

  it("reports oauthClientSource none and unconfigured status without credentials", async () => {
    const dir = await makeTempDir();
    const manager = new GoogleAuthManager(() => settingsForDir(dir));
    const overview = await manager.getAccountsOverview();
    expect(overview.oauthClientSource).toBe("none");
    expect(overview.activeMode).toBe("unconfigured");
    expect(overview.accounts).toEqual([]);
    const status = await manager.getStatus();
    expect(status.authenticated).toBe(false);
    expect(status.activeMode).toBe("unconfigured");
  });
});

describe("v0.1.0 graded Agent write permissions", () => {
  function makeApi() {
    return {
      listFiles: vi.fn(async () => ({ folders: [], files: [], nextPageToken: null })),
      readDocument: vi.fn(async () => ({
        title: "Doc",
        fileKind: "doc",
        webViewLink: "https://docs.google.com/document/d/doc-1/edit",
        markdown: "# Doc",
      })),
      listComments: vi.fn(async () => ({ documentId: "doc-1", comments: [] })),
      listRevisions: vi.fn(async () => ({ documentId: "doc-1", revisions: [] })),
      saveDocument: vi.fn(async () => ({})),
      appendDocument: vi.fn(async () => ({})),
      createDocument: vi.fn(async () => ({})),
      saveSheet: vi.fn(async () => ({})),
      saveSlide: vi.fn(async () => ({})),
      addSlide: vi.fn(async () => ({})),
      createComment: vi.fn(async () => ({})),
      replyComment: vi.fn(async () => ({})),
      listPermissions: vi.fn(async () => ({})),
      createPermission: vi.fn(async () => ({})),
      deletePermission: vi.fn(async () => ({})),
    };
  }

  async function runTool(
    tools: ReturnType<typeof createGoogleDocsAgentTools>,
    name: string,
    args: Record<string, unknown>,
  ) {
    const tool = tools.find((item) => item.name === name);
    if (!tool) throw new Error(`missing tool ${name}`);
    return (await tool.execute(args as never, {} as never)) as {
      isError?: boolean;
      text?: string;
      structuredContent?: unknown;
    };
  }

  it("maps read-only tools as always allowed and maps each write tool to the right group", () => {
    const readOnly = {
      ...DEFAULT_SETTINGS,
      permCreate: false,
      permEdit: false,
      permComment: false,
      permShare: false,
    };
    for (const name of [
      "google_docs_list",
      "google_docs_read",
      "google_docs_comments",
      "google_docs_revisions",
    ]) {
      expect(checkAgentToolPermission(name, readOnly)).toEqual({ allowed: true });
    }
    expect(checkAgentToolPermission("google_docs_create", { ...DEFAULT_SETTINGS, permCreate: false })).toEqual({
      allowed: false,
      permissionGroup: "create",
    });
    expect(checkAgentToolPermission("google_docs_append", { ...DEFAULT_SETTINGS, permEdit: false })).toEqual({
      allowed: false,
      permissionGroup: "edit",
    });
    expect(checkAgentToolPermission("google_docs_comment_add", { ...DEFAULT_SETTINGS, permComment: false })).toEqual({
      allowed: false,
      permissionGroup: "comment",
    });
    expect(checkAgentToolPermission("google_drive_share", { ...DEFAULT_SETTINGS, permShare: false })).toEqual({
      allowed: false,
      permissionGroup: "share",
    });
  });

  it("blocks create tools when permCreate is off with zero API calls", async () => {
    const api = makeApi();
    const settings = { ...DEFAULT_SETTINGS, permCreate: false };
    const tools = createGoogleDocsAgentTools(api as unknown as GoogleDocsApi, () => settings);

    for (const [name, args] of [
      ["google_docs_create", { title: "New" }],
      ["google_slides_add", { documentId: "pres-1" }],
    ] as const) {
      const res = await runTool(tools, name, args as Record<string, unknown>);
      expect(res.isError).toBe(true);
      const parsed = parseCodedError(res.text);
      expect(parsed?.code).toBe("ERR_AGENT_PERMISSION_DENIED");
      expect(parsed?.params.permission).toBe("create");
    }
    expect(api.createDocument).not.toHaveBeenCalled();
    expect(api.addSlide).not.toHaveBeenCalled();
  });

  it("blocks edit tools when permEdit is off with zero API calls", async () => {
    const api = makeApi();
    const settings = { ...DEFAULT_SETTINGS, permEdit: false };
    const tools = createGoogleDocsAgentTools(api as unknown as GoogleDocsApi, () => settings);

    const calls: Array<[string, Record<string, unknown>]> = [
      ["google_docs_save", { documentId: "doc-1", content: "x" }],
      ["google_docs_append", { documentId: "doc-1", content: "x" }],
      ["google_sheets_save", { documentId: "sheet-1", sheetTitle: "Sheet1", rows: [["a"]] }],
      ["google_slides_save", { documentId: "pres-1", slideId: "s-1", title: "T", body: "B" }],
    ];
    for (const [name, args] of calls) {
      const res = await runTool(tools, name, args);
      expect(res.isError).toBe(true);
      const parsed = parseCodedError(res.text);
      expect(parsed?.code).toBe("ERR_AGENT_PERMISSION_DENIED");
      expect(parsed?.params.permission).toBe("edit");
    }
    expect(api.saveDocument).not.toHaveBeenCalled();
    expect(api.appendDocument).not.toHaveBeenCalled();
    expect(api.saveSheet).not.toHaveBeenCalled();
    expect(api.saveSlide).not.toHaveBeenCalled();
  });

  it("blocks comment writes when permComment is off with zero API calls", async () => {
    const api = makeApi();
    const settings = { ...DEFAULT_SETTINGS, permComment: false };
    const tools = createGoogleDocsAgentTools(api as unknown as GoogleDocsApi, () => settings);

    const res = await runTool(tools, "google_docs_comment_add", {
      documentId: "doc-1",
      content: "Hello",
    });
    expect(res.isError).toBe(true);
    expect(parseCodedError(res.text)?.code).toBe("ERR_AGENT_PERMISSION_DENIED");
    expect(parseCodedError(res.text)?.params.permission).toBe("comment");
    expect(api.createComment).not.toHaveBeenCalled();
    expect(api.replyComment).not.toHaveBeenCalled();
  });

  it("blocks share tool when permShare is off with zero API calls", async () => {
    const api = makeApi();
    const settings = { ...DEFAULT_SETTINGS, permShare: false };
    const tools = createGoogleDocsAgentTools(api as unknown as GoogleDocsApi, () => settings);

    const res = await runTool(tools, "google_drive_share", {
      fileId: "file-1",
      action: "list",
    });
    expect(res.isError).toBe(true);
    expect(parseCodedError(res.text)?.code).toBe("ERR_AGENT_PERMISSION_DENIED");
    expect(parseCodedError(res.text)?.params.permission).toBe("share");
    expect(api.listPermissions).not.toHaveBeenCalled();
    expect(api.createPermission).not.toHaveBeenCalled();
    expect(api.deletePermission).not.toHaveBeenCalled();
  });

  it("still allows all four read-only tools when every write permission is disabled", async () => {
    const api = makeApi();
    const settings = {
      ...DEFAULT_SETTINGS,
      permCreate: false,
      permEdit: false,
      permComment: false,
      permShare: false,
    };
    const tools = createGoogleDocsAgentTools(api as unknown as GoogleDocsApi, () => settings);

    const listRes = await runTool(tools, "google_docs_list", {});
    const readRes = await runTool(tools, "google_docs_read", { documentId: "doc-1" });
    const commentsRes = await runTool(tools, "google_docs_comments", { documentId: "doc-1" });
    const revisionsRes = await runTool(tools, "google_docs_revisions", {
      documentId: "doc-1",
    });

    for (const res of [listRes, readRes, commentsRes, revisionsRes]) {
      expect(res.isError).toBeUndefined();
      expect(res.structuredContent).toBeDefined();
    }
    expect(api.listFiles).toHaveBeenCalledTimes(1);
    expect(api.readDocument).toHaveBeenCalledWith("doc-1");
    expect(api.listComments).toHaveBeenCalledWith("doc-1");
    expect(api.listRevisions).toHaveBeenCalledWith({ documentId: "doc-1", pageSize: undefined });
  });
});

describe("v0.1.0 native @drive attachment source", () => {
  beforeEach(() => {
    vi.mocked(httpRequest).mockReset();
  });

  it("maps authenticated Drive files into a schema-valid attachment payload", async () => {
    vi.mocked(httpRequest).mockResolvedValue(
      jsonResponse({
        files: [
          {
            id: "doc-1",
            name: "Roadmap",
            mimeType: "application/vnd.google-apps.document",
            modifiedTime: "2026-05-06T12:00:00.000Z",
            webViewLink: "https://docs.google.com/document/d/doc-1/edit",
          },
          {
            id: "doc-2",
            name: "No link",
            mimeType: "application/vnd.google-apps.document",
            modifiedTime: "2026-05-07T12:00:00.000Z",
            webViewLink: "",
          },
          {
            id: "folder-1",
            name: "Folder",
            mimeType: "application/vnd.google-apps.folder",
          },
        ],
      }),
    );

    const authHeaders = async () => ({ Authorization: "Bearer token" });
    const getAuthInfo = async () => ({ accessToken: "token", mode: "oauth2" });
    const payload = await searchDriveAttachments(authHeaders, "roadmap", getAuthInfo);

    expect(() => PluginAttachmentSearchPayloadSchema.parse(payload)).not.toThrow();
    expect(payload.items).toHaveLength(2);
    const first = payload.items[0]!;
    expect(first.id).toBe("doc-1");
    expect(first.identifier).toBe("Roadmap");
    expect(first.title).toBe("Roadmap");
    expect(first.subtitle).toBe("DOC · 2026-05-06");
    expect(first.url).toBe("https://docs.google.com/document/d/doc-1/edit");
    expect(first.text).toBe(
      "[Google Drive] Roadmap (doc)\nID: doc-1\nURL: https://docs.google.com/document/d/doc-1/edit",
    );
    expect(first.resourceType).toBe("doc");
    expect(payload.items[1]?.url).toMatch(/^https:\/\//);
    expect(payload.items[1]?.url).toContain("doc-2");

    const url = String(vi.mocked(httpRequest).mock.calls[0]?.[0] ?? "");
    expect(url).toContain("/drive/v3/files?");
    expect(url).toContain("pageSize=15");
    expect(url).toContain("roadmap");
  });

  it("safely returns an empty list when unauthenticated without throwing", async () => {
    const authHeaders = async (): Promise<Record<string, string>> => {
      throw new Error("[GDOCS_ERR:ERR_NO_CREDENTIALS] No Google credentials found.");
    };
    const payload = await searchDriveAttachments(authHeaders, "roadmap");
    expect(payload).toEqual({ items: [] });
    expect(() => PluginAttachmentSearchPayloadSchema.parse(payload)).not.toThrow();
    expect(vi.mocked(httpRequest)).not.toHaveBeenCalled();
  });

  it("safely returns an empty list when getAuthInfo fails", async () => {
    const authHeaders = async () => ({ Authorization: "Bearer token" });
    const getAuthInfo = async (): Promise<{ accessToken: string; mode: string }> => {
      throw new Error("refresh failed");
    };
    const payload = await searchDriveAttachments(authHeaders, "", getAuthInfo);
    expect(payload).toEqual({ items: [] });
    expect(vi.mocked(httpRequest)).not.toHaveBeenCalled();
  });
});
