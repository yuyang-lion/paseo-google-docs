import { afterEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import net from "node:net";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  GOOGLE_OAUTH_SCOPES,
  GoogleAuthManager,
  buildOAuthLoopbackAuthUrl,
  generatePkcePair,
  parseLoopbackManualInput,
} from "../server/google-auth";
import { DEFAULT_SETTINGS, type GoogleDocsSettings } from "../shared/settings";
import { httpRequest } from "../server/http-client";

vi.mock("../server/http-client", () => ({
  httpRequest: vi.fn(),
}));

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "paseo-gdocs-auth-"));
  tempDirs.push(dir);
  return dir;
}

async function getFreePort(): Promise<number> {
  const server = net.createServer();
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve());
  });
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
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

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("google-auth OAuth loopback (Route A)", () => {
  it("generates RFC 7636 PKCE S256 verifier/challenge pair", () => {
    const { codeVerifier, codeChallenge } = generatePkcePair();
    expect(codeVerifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(codeChallenge).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(codeChallenge).toBe(
      crypto.createHash("sha256").update(codeVerifier).digest("base64url"),
    );
    const again = generatePkcePair();
    expect(again.codeVerifier).not.toBe(codeVerifier);
  });

  it("builds a complete OAuth authorization URL", () => {
    const urlStr = buildOAuthLoopbackAuthUrl({
      clientId: "client-abc",
      redirectUri: "http://127.0.0.1:43123/oauth/callback",
      state: "state-xyz",
      codeChallenge: "challenge-123",
    });
    const url = new URL(urlStr);
    expect(url.origin).toBe("https://accounts.google.com");
    expect(url.pathname).toBe("/o/oauth2/v2/auth");
    expect(url.searchParams.get("client_id")).toBe("client-abc");
    expect(url.searchParams.get("redirect_uri")).toBe(
      "http://127.0.0.1:43123/oauth/callback",
    );
    expect(url.searchParams.get("response_type")).toBe("code");
    expect(url.searchParams.get("access_type")).toBe("offline");
    expect(url.searchParams.get("prompt")).toBe("consent");
    expect(url.searchParams.get("state")).toBe("state-xyz");
    expect(url.searchParams.get("code_challenge")).toBe("challenge-123");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    const scope = url.searchParams.get("scope") ?? "";
    for (const expected of GOOGLE_OAUTH_SCOPES) {
      expect(scope.split(" ")).toContain(expected);
    }
    expect(scope).toContain("https://www.googleapis.com/auth/userinfo.email");
    expect(scope).toContain("https://www.googleapis.com/auth/presentations");
  });

  it("starts loopback server bound to 127.0.0.1 and rejects forged state", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    const manager = new GoogleAuthManager(() => settingsForDir(dir), {
      loopbackTimeoutMs: 5000,
    });

    const started = await manager.startOAuthLoopback();
    expect(started.sessionId).toMatch(/^[a-f0-9]{32}$/);
    const redirect = new URL(started.redirectUri);
    expect(redirect.protocol).toBe("http:");
    expect(redirect.hostname).toBe("127.0.0.1");
    expect(redirect.pathname).toBe("/oauth/callback");
    expect(Number(redirect.port)).toBeGreaterThan(0);

    const authUrl = new URL(started.authUrl);
    expect(authUrl.searchParams.get("redirect_uri")).toBe(started.redirectUri);
    expect(authUrl.searchParams.get("client_id")).toBe(
      "client-id-123.apps.googleusercontent.com",
    );
    const state = authUrl.searchParams.get("state") ?? "";
    expect(state).toMatch(/^[a-f0-9]{48}$/);
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authUrl.searchParams.get("code_challenge")?.length).toBeGreaterThan(30);

    expect(manager.getOAuthLoopbackStatus(started.sessionId)).toEqual({
      status: "pending",
      identity: null,
      error: null,
    });

    const forged = await fetch(
      `${started.redirectUri}?state=forged-state&code=fake-code`,
    );
    expect(forged.status).toBe(400);
    expect(await forged.text()).toContain("Invalid OAuth state");
    expect(manager.getOAuthLoopbackStatus(started.sessionId).status).toBe("pending");

    manager.cancelOAuthLoopback();
    expect(manager.getOAuthLoopbackStatus(started.sessionId).status).toBe("idle");
  });

  it("expires pending sessions after the timeout and closes the server", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    const manager = new GoogleAuthManager(() => settingsForDir(dir), {
      loopbackTimeoutMs: 60,
    });
    const started = await manager.startOAuthLoopback();
    await new Promise((resolve) => setTimeout(resolve, 140));
    const status = manager.getOAuthLoopbackStatus(started.sessionId);
    expect(status.status).toBe("expired");
    expect(status.error).toBeTruthy();
    await expect(fetch(`${started.redirectUri}?state=x&code=y`)).rejects.toThrow();
  });

  it("signs out, deletes only the OAuth token, and resumeServiceAccount clears signedOut", async () => {
    const dir = await makeTempDir();
    const settings = settingsForDir(dir);
    await writeOAuthClient(dir);
    await fs.writeFile(
      settings.serviceAccountPath,
      JSON.stringify({
        type: "service_account",
        client_email: "svc@paseo.iam.gserviceaccount.com",
        private_key: "not-a-valid-private-key",
      }),
      "utf8",
    );
    await fs.writeFile(
      settings.oauthTokenPath,
      JSON.stringify({
        access_token: "access",
        refresh_token: "refresh-token-value",
        expires_at: Date.now() + 3600_000,
        email: "user@example.com",
      }),
      "utf8",
    );

    const manager = new GoogleAuthManager(() => settings);
    await manager.signOut();

    await expect(fs.access(settings.oauthTokenPath)).rejects.toThrow();
    await expect(fs.access(settings.oauthClientPath)).resolves.toBeUndefined();
    await expect(fs.access(settings.serviceAccountPath)).resolves.toBeUndefined();

    const signedOutStatus = await manager.getStatus();
    expect(signedOutStatus.authenticated).toBe(false);
    expect(signedOutStatus.activeMode).toBe("unconfigured");
    expect(signedOutStatus.serviceAccountPresent).toBe(true);
    expect(signedOutStatus.oauthClientPresent).toBe(true);
    expect(signedOutStatus.oauthTokenPresent).toBe(false);

    await expect(manager.resumeServiceAccount()).rejects.toThrow();
    const resumedStatus = await manager.getStatus();
    expect(resumedStatus.activeMode).toBe("error");
    expect(resumedStatus.authenticated).toBe(false);
  });
});

describe("remote loopback manual callback fallback", () => {
  it("parses callback URLs and bare authorization codes", () => {
    expect(
      parseLoopbackManualInput(
        "http://127.0.0.1:49152/oauth/callback?state=state-ok&code=4%2F0Abc123&scope=drive",
        "state-ok",
      ),
    ).toBe("4/0Abc123");
    expect(
      parseLoopbackManualInput(
        "https://example.test/callback?state=state-ok&code=code-xyz",
        "state-ok",
      ),
    ).toBe("code-xyz");
    expect(parseLoopbackManualInput("  bare-code-123  ", "state-ok")).toBe("bare-code-123");
  });

  it("rejects state mismatch, OAuth errors, missing code and empty input", () => {
    expect(() =>
      parseLoopbackManualInput(
        "http://127.0.0.1:49152/oauth/callback?state=wrong&code=abc",
        "expected-state",
      ),
    ).toThrow("OAuth state 校验失败，请重新发起登录。");
    expect(() =>
      parseLoopbackManualInput(
        "http://127.0.0.1:49152/oauth/callback?error=access_denied&error_description=User+denied",
        "expected-state",
      ),
    ).toThrow(/User denied|access_denied/);
    expect(() =>
      parseLoopbackManualInput(
        "http://127.0.0.1:49152/oauth/callback?state=expected-state",
        "expected-state",
      ),
    ).toThrow(/缺少授权码/);
    expect(() => parseLoopbackManualInput("   ", "expected-state")).toThrow();
  });

  it("completeOAuthLoopbackManual rejects invalid sessionId and mismatched state", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    const manager = new GoogleAuthManager(() => settingsForDir(dir), {
      loopbackTimeoutMs: 5000,
    });
    const started = await manager.startOAuthLoopback();
    try {
      await expect(
        manager.completeOAuthLoopbackManual("nonexistent-session", "bare-code"),
      ).rejects.toThrow(/会话不存在|已失效/);

      const authUrl = new URL(started.authUrl);
      const state = authUrl.searchParams.get("state") ?? "";
      await expect(
        manager.completeOAuthLoopbackManual(
          started.sessionId,
          `http://127.0.0.1:1234/oauth/callback?state=forged&code=fake-code`,
        ),
      ).rejects.toThrow("OAuth state 校验失败，请重新发起登录。");
      expect(manager.getOAuthLoopbackStatus(started.sessionId).status).toBe("pending");
      expect(state).not.toBe("forged");
    } finally {
      manager.cancelOAuthLoopback();
    }
  });
});

describe("getAccessToken auth priority", () => {
  it("prefers OAuth 2.0 over Service Account when both credential sets exist", async () => {
    const dir = await makeTempDir();
    const settings = settingsForDir(dir);
    await writeOAuthClient(dir);
    await fs.writeFile(
      settings.serviceAccountPath,
      JSON.stringify({
        type: "service_account",
        client_email: "svc@paseo.iam.gserviceaccount.com",
        private_key: "intentionally-invalid-key-so-sa-path-would-fail",
      }),
      "utf8",
    );
    await fs.writeFile(
      settings.oauthTokenPath,
      JSON.stringify({
        access_token: "old-access-token",
        refresh_token: "refresh-token-priority",
        expires_at: Date.now() + 3600_000,
        email: "oauth-user@example.com",
      }),
      "utf8",
    );

    const mockedHttpRequest = vi.mocked(httpRequest);
    mockedHttpRequest.mockImplementation(async (url: string, options?: { body?: string | Buffer }) => {
      expect(url).toBe("https://oauth2.googleapis.com/token");
      const body = String(options?.body ?? "");
      expect(body).toContain("grant_type=refresh_token");
      expect(body).toContain("refresh_token=refresh-token-priority");
      return {
        status: 200,
        headers: {},
        body: Buffer.from(
          JSON.stringify({
            access_token: "fresh-oauth-access-token",
            refresh_token: "refresh-token-priority",
            expires_in: 3600,
          }),
          "utf8",
        ),
      };
    });

    try {
      const manager = new GoogleAuthManager(() => settings);
      const auth = await manager.getAccessToken(true);
      expect(auth.mode).toBe("oauth2");
      expect(auth.identity).toBe("oauth-user@example.com");
      expect(auth.accessToken).toBe("fresh-oauth-access-token");
      expect(mockedHttpRequest).toHaveBeenCalledTimes(1);
    } finally {
      mockedHttpRequest.mockReset();
    }
  });
});

describe("OAuth loopback port and bilingual success page", () => {
  it("binds a configured fixed oauthLoopbackPort on 127.0.0.1", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    const fixedPort = await getFreePort();
    const settings = { ...settingsForDir(dir), oauthLoopbackPort: fixedPort };
    const manager = new GoogleAuthManager(() => settings, { loopbackTimeoutMs: 5000 });
    const started = await manager.startOAuthLoopback();
    try {
      const redirect = new URL(started.redirectUri);
      expect(redirect.hostname).toBe("127.0.0.1");
      expect(Number(redirect.port)).toBe(fixedPort);
      expect(new URL(started.authUrl).searchParams.get("redirect_uri")).toBe(
        `http://127.0.0.1:${fixedPort}/oauth/callback`,
      );
    } finally {
      manager.cancelOAuthLoopback();
    }
  });

  it("renders bilingual successHtml with identity and close-tab guidance", async () => {
    const dir = await makeTempDir();
    const manager = new GoogleAuthManager(() => settingsForDir(dir));
    const html = manager.successHtml("user@example.com");
    expect(html).toContain("登录成功");
    expect(html).toContain("Signed in successfully");
    expect(html).toContain("user@example.com");
    expect(html).toContain("您可以关闭此标签页并返回 Paseo");
    expect(html).toContain("You can close this tab and return to Paseo.");
    expect(html).toContain("#0F9D58");
    expect(manager.successHtml(null)).not.toContain("user@example.com");
  });
});

describe("auth persistence and self-healing", () => {
  it("persists signedOut across new GoogleAuthManager instances and clears it on resumeServiceAccount", async () => {
    const dir = await makeTempDir();
    const settings = settingsForDir(dir);
    await writeOAuthClient(dir);
    const { privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
    await fs.writeFile(
      settings.serviceAccountPath,
      JSON.stringify({
        type: "service_account",
        client_email: "persist-sa@paseo.iam.gserviceaccount.com",
        private_key: privateKey.export({ type: "pkcs1", format: "pem" }).toString(),
      }),
      "utf8",
    );

    const first = new GoogleAuthManager(() => settings);
    await first.signOut();
    const markerPath = path.join(dir, ".signed-out");
    const markerStat = await fs.stat(markerPath);
    expect(markerStat.mode & 0o777).toBe(0o600);

    // Even if an old token file reappears, a restarted manager must stay signed out.
    await fs.writeFile(
      settings.oauthTokenPath,
      JSON.stringify({
        access_token: "stale-access",
        refresh_token: "stale-refresh",
        expires_at: Date.now() + 3600_000,
        email: "stale@example.com",
      }),
      "utf8",
    );
    const restarted = new GoogleAuthManager(() => settings);
    const restartedStatus = await restarted.getStatus();
    expect(restartedStatus.authenticated).toBe(false);
    expect(restartedStatus.activeMode).toBe("unconfigured");
    expect(restartedStatus.identity).toBeNull();
    await expect(restarted.getAccessToken()).rejects.toThrow(/signed out/i);

    const mockedHttpRequest = vi.mocked(httpRequest);
    mockedHttpRequest.mockImplementation(async (url: string) => {
      expect(url).toContain("oauth2.googleapis.com/token");
      return {
        status: 200,
        headers: {},
        body: Buffer.from(
          JSON.stringify({ access_token: "resumed-sa-token", expires_in: 3600 }),
          "utf8",
        ),
      };
    });
    try {
      const resumed = await restarted.resumeServiceAccount();
      expect(resumed.mode).toBe("service_account");
      expect(resumed.identity).toBe("persist-sa@paseo.iam.gserviceaccount.com");
      await expect(fs.access(markerPath)).rejects.toThrow();
      const afterResume = await restarted.getStatus();
      expect(afterResume.authenticated).toBe(true);
      expect(afterResume.activeMode).toBe("service_account");
    } finally {
      mockedHttpRequest.mockReset();
    }
  });

  it("clears the persisted signedOut marker after a successful OAuth login", async () => {
    const dir = await makeTempDir();
    const settings = settingsForDir(dir);
    await writeOAuthClient(dir);
    const manager = new GoogleAuthManager(() => settings);
    await manager.signOut();
    const markerPath = path.join(dir, ".signed-out");
    await expect(fs.access(markerPath)).resolves.toBeUndefined();

    const mockedHttpRequest = vi.mocked(httpRequest);
    mockedHttpRequest.mockImplementation(async (url: string) => {
      if (url.includes("oauth2.googleapis.com/token")) {
        return {
          status: 200,
          headers: {},
          body: Buffer.from(
            JSON.stringify({
              access_token: "oauth-access",
              refresh_token: "oauth-refresh",
              expires_in: 3600,
            }),
            "utf8",
          ),
        };
      }
      if (url.includes("userinfo")) {
        return {
          status: 200,
          headers: {},
          body: Buffer.from(JSON.stringify({ email: "oauth-login@example.com" }), "utf8"),
        };
      }
      throw new Error(`unexpected URL: ${url}`);
    });

    const started = await manager.startOAuthLoopback();
    try {
      const state = new URL(started.authUrl).searchParams.get("state") ?? "";
      const result = await manager.completeOAuthLoopbackManual(
        started.sessionId,
        `http://127.0.0.1:43210/oauth/callback?state=${state}&code=code-ok`,
      );
      expect(result.ok).toBe(true);
      expect(result.identity).toBe("oauth-login@example.com");
      await expect(fs.access(markerPath)).rejects.toThrow();
      await expect(fs.access(settings.oauthTokenPath)).resolves.toBeUndefined();
    } finally {
      manager.cancelOAuthLoopback();
      mockedHttpRequest.mockReset();
    }
  });

  it("auto-clears oauth-token.json on invalid_grant and throws a friendly relogin error", async () => {
    const dir = await makeTempDir();
    const settings = settingsForDir(dir);
    await writeOAuthClient(dir);
    await fs.writeFile(
      settings.oauthTokenPath,
      JSON.stringify({
        access_token: "expired-access",
        refresh_token: "revoked-refresh",
        expires_at: Date.now() - 1000,
        email: "expired@example.com",
      }),
      "utf8",
    );
    const manager = new GoogleAuthManager(() => settings);
    const mockedHttpRequest = vi.mocked(httpRequest);
    mockedHttpRequest.mockRejectedValue(
      new Error("Google API HTTP 400: invalid_grant: Token has been expired or revoked."),
    );
    try {
      await expect(manager.getAccessToken(true)).rejects.toThrow(
        "Google OAuth 登录已过期或被撤销，请重新点击登录。",
      );
      await expect(fs.access(settings.oauthTokenPath)).rejects.toThrow();
      await expect(manager.getAccessToken()).rejects.toThrow(/No Google credentials found/);
    } finally {
      mockedHttpRequest.mockReset();
    }
  });
});
