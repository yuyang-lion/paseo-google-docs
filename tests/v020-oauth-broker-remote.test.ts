import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  MemoryTicketStore,
  createOAuthBrokerHandler,
  type BrokerFetch,
  type BrokerHttpRequest,
} from "../broker/core";
import {
  OAuthBrokerController,
  refreshBrokerAccessToken,
  validateBrokerUrl,
  type BrokerSignInResult,
} from "../server/oauth-broker";
import {
  GoogleAuthManager,
  generatePkcePair,
  validateOAuthCallbackUrl,
} from "../server/google-auth";
import { DEFAULT_SETTINGS, type GoogleDocsSettings } from "../shared/settings";
import { hasErrorCode } from "../shared/errors";
import {
  extractMatchingOAuthCallback,
  looksLikeOAuthCallbackUrl,
} from "../client/oauth-clipboard";

vi.mock("../server/http-client", () => ({
  httpRequest: vi.fn(),
}));

import { httpRequest } from "../server/http-client";

const tempDirs: string[] = [];

async function makeTempDir(): Promise<string> {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "paseo-gdocs-v020-"));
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

async function writeOAuthClient(dir: string, body?: Record<string, unknown>) {
  await fs.writeFile(
    path.join(dir, "oauth-client.json"),
    JSON.stringify(
      body ?? {
        installed: {
          client_id: "local-client-id.apps.googleusercontent.com",
          client_secret: "local-client-secret",
          redirect_uris: ["http://127.0.0.1"],
        },
      },
    ),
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

interface FetchCall {
  url: string;
  init?: { method?: string; headers?: Record<string, string>; body?: string };
}

function createFetchMock(
  responder: (url: string, init: FetchCall["init"], index: number) => {
    status: number;
    body: unknown;
    rawText?: string;
  },
): { fetchImpl: BrokerFetch; calls: FetchCall[] } {
  const calls: FetchCall[] = [];
  const fetchImpl: BrokerFetch = async (url, init) => {
    const index = calls.length;
    calls.push({ url, init });
    const result = responder(url, init, index);
    return {
      ok: result.status >= 200 && result.status < 300,
      status: result.status,
      text: async () =>
        result.rawText !== undefined ? result.rawText : JSON.stringify(result.body),
    };
  };
  return { fetchImpl, calls };
}

function ticketHash(secret: string): string {
  return crypto.createHash("sha256").update(secret).digest("hex");
}

const BROKER_CONFIG = {
  clientId: "broker-client-id.apps.googleusercontent.com",
  clientSecret: "broker-client-secret",
  publicUrl: "https://oauth-broker.example.com/",
};

async function issueTicket(
  handler: (req: BrokerHttpRequest) => Promise<{ status: number; body: string }>,
  input: { secret: string; codeChallenge: string; scopeMode?: "full" | "minimal"; scopes?: string[] },
) {
  const res = await handler({
    method: "POST",
    url: "https://oauth-broker.example.com/v1/google/ticket",
    body: JSON.stringify({
      ticketSecretHash: ticketHash(input.secret),
      codeChallenge: input.codeChallenge,
      scopeMode: input.scopeMode ?? "full",
      scopes: input.scopes ?? ["https://www.googleapis.com/auth/drive"],
    }),
  });
  return { status: res.status, body: JSON.parse(res.body) as Record<string, unknown> };
}

beforeEach(() => {
  vi.mocked(httpRequest).mockReset();
});

afterEach(async () => {
  vi.mocked(httpRequest).mockReset();
  delete process.env.PASEO_GDOCS_OAUTH_BROKER_URL;
  delete process.env.PASEO_GDOCS_OAUTH_CALLBACK_URL;
  delete process.env.PASEO_GDOCS_OAUTH_CLIENT_ID;
  delete process.env.PASEO_GDOCS_OAUTH_CLIENT_SECRET;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await fs.rm(dir, { recursive: true, force: true });
  }
});

describe("v0.2.0 broker core (/health, ticket, callback, claim, refresh)", () => {
  it("serves /health with the expected service marker", async () => {
    const handler = createOAuthBrokerHandler(BROKER_CONFIG);
    const res = await handler({
      method: "GET",
      url: "https://oauth-broker.example.com/health",
    });
    expect(res.status).toBe(200);
    expect(JSON.parse(res.body)).toEqual({
      ok: true,
      service: "paseo-google-docs-oauth-broker",
    });
    expect(res.headers["Cache-Control"]).toBe("no-store");
  });

  it("issues a ticket with a Google auth URL, PKCE challenge and 5-minute TTL", async () => {
    const handler = createOAuthBrokerHandler({ ...BROKER_CONFIG, now: () => 1000 });
    const pair = generatePkcePair();
    const res = await issueTicket(handler, {
      secret: "secret-value-1",
      codeChallenge: pair.codeChallenge,
      scopeMode: "minimal",
      scopes: [
        "https://www.googleapis.com/auth/drive.file",
        "https://www.googleapis.com/auth/userinfo.email",
      ],
    });
    expect(res.status).toBe(200);
    expect(typeof res.body.ticketId).toBe("string");
    expect((res.body.ticketId as string).length).toBeGreaterThan(16);
    expect(res.body.redirectUri).toBe(
      "https://oauth-broker.example.com/v1/google/callback",
    );
    expect(res.body.expiresIn).toBe(300);
    const authUrl = new URL(String(res.body.authUrl));
    expect(authUrl.origin).toBe("https://accounts.google.com");
    expect(authUrl.searchParams.get("client_id")).toBe(BROKER_CONFIG.clientId);
    expect(authUrl.searchParams.get("redirect_uri")).toBe(
      "https://oauth-broker.example.com/v1/google/callback",
    );
    expect(authUrl.searchParams.get("state")).toBe(res.body.ticketId);
    expect(authUrl.searchParams.get("code_challenge")).toBe(pair.codeChallenge);
    expect(authUrl.searchParams.get("code_challenge_method")).toBe("S256");
    expect(authUrl.searchParams.get("scope")).toContain(
      "https://www.googleapis.com/auth/drive.file",
    );
    expect(authUrl.searchParams.get("access_type")).toBe("offline");
    expect(authUrl.searchParams.get("prompt")).toBe("consent");
  });

  it("rejects malformed ticket requests (bad hash or missing challenge)", async () => {
    const handler = createOAuthBrokerHandler(BROKER_CONFIG);
    const badHash = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/ticket",
      body: JSON.stringify({
        ticketSecretHash: "not-a-64-hex-hash",
        codeChallenge: "challenge",
      }),
    });
    expect(badHash.status).toBe(400);
    expect(JSON.parse(badHash.body).error).toBe("invalid_ticket_secret_hash");

    const missingChallenge = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/ticket",
      body: JSON.stringify({
        ticketSecretHash: ticketHash("secret"),
        codeChallenge: "",
      }),
    });
    expect(missingChallenge.status).toBe(400);
    expect(JSON.parse(missingChallenge.body).error).toBe("missing_code_challenge");
  });

  it("rejects forged callback state with a hardened bilingual failure page", async () => {
    const handler = createOAuthBrokerHandler(BROKER_CONFIG);
    const res = await handler({
      method: "GET",
      url: "https://oauth-broker.example.com/v1/google/callback?state=forged&code=abc",
    });
    expect(res.status).toBe(400);
    expect(res.body).toContain("⚠️ 认证未完成");
    expect(res.body).toContain("Sign-in not completed");
    expect(res.headers["Cache-Control"]).toBe("no-store");
    expect(res.headers["Referrer-Policy"]).toBe("no-referrer");
    expect(res.headers["X-Content-Type-Options"]).toBe("nosniff");
  });

  it("escapes callback error text and shows success HTML with a single-use code", async () => {
    const store = new MemoryTicketStore();
    const handler = createOAuthBrokerHandler(BROKER_CONFIG, store);
    const pair = generatePkcePair();
    const ticket = await issueTicket(handler, {
      secret: "secret-flow",
      codeChallenge: pair.codeChallenge,
    });

    const success = await handler({
      method: "GET",
      url: `https://oauth-broker.example.com/v1/google/callback?state=${ticket.body.ticketId}&code=auth-code-1`,
    });
    expect(success.status).toBe(200);
    expect(success.body).toContain("✓ 登录成功");
    expect(success.body).toContain("Signed in successfully");
    expect(success.headers["Cache-Control"]).toBe("no-store");
    expect(success.headers["Referrer-Policy"]).toBe("no-referrer");
    expect(success.headers["X-Content-Type-Options"]).toBe("nosniff");

    const secondTicket = await issueTicket(handler, {
      secret: "secret-err",
      codeChallenge: pair.codeChallenge,
    });
    const failed = await handler({
      method: "GET",
      url: `https://oauth-broker.example.com/v1/google/callback?state=${secondTicket.body.ticketId}&error=access_denied&error_description=${encodeURIComponent("<b>denied</b>")}`,
    });
    expect(failed.status).toBe(200);
    expect(failed.body).toContain("⚠️ 认证未完成");
    expect(failed.body).toContain("&lt;b&gt;denied&lt;/b&gt;");
    expect(failed.body).not.toContain("<b>denied</b>");
  });

  it("completes claim with ticketSecret + PKCE, deletes the ticket, and blocks replay", async () => {
    const { fetchImpl, calls } = createFetchMock((url) => {
      if (url === "https://oauth2.googleapis.com/token") {
        return {
          status: 200,
          body: {
            access_token: "google-access",
            refresh_token: "google-refresh",
            expires_in: 3600,
          },
        };
      }
      if (url === "https://www.googleapis.com/oauth2/v3/userinfo") {
        return { status: 200, body: { email: "user@example.com" } };
      }
      return { status: 404, body: {} };
    });
    const handler = createOAuthBrokerHandler({ ...BROKER_CONFIG, fetchImpl });
    const pair = generatePkcePair();
    const secret = "secret-complete";
    const ticket = await issueTicket(handler, {
      secret,
      codeChallenge: pair.codeChallenge,
      scopeMode: "minimal",
      scopes: [
        "https://www.googleapis.com/auth/drive.file",
        "https://www.googleapis.com/auth/userinfo.email",
      ],
    });
    const ticketId = String(ticket.body.ticketId);

    const pending = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/claim",
      body: JSON.stringify({
        ticketId,
        ticketSecret: secret,
        codeVerifier: pair.codeVerifier,
      }),
    });
    expect(pending.status).toBe(200);
    expect(JSON.parse(pending.body)).toEqual({ status: "pending" });

    await handler({
      method: "GET",
      url: `https://oauth-broker.example.com/v1/google/callback?state=${ticketId}&code=code-xyz`,
    });

    const wrongSecret = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/claim",
      body: JSON.stringify({
        ticketId,
        ticketSecret: "wrong-secret",
        codeVerifier: pair.codeVerifier,
      }),
    });
    expect(wrongSecret.status).toBe(403);
    expect(JSON.parse(wrongSecret.body).error).toBe("invalid_ticket_secret");

    const claimed = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/claim",
      body: JSON.stringify({
        ticketId,
        ticketSecret: secret,
        codeVerifier: pair.codeVerifier,
      }),
    });
    expect(claimed.status).toBe(200);
    expect(JSON.parse(claimed.body)).toEqual({
      status: "completed",
      accessToken: "google-access",
      refreshToken: "google-refresh",
      expiresIn: 3600,
      email: "user@example.com",
      scopeMode: "minimal",
      scopes: [
        "https://www.googleapis.com/auth/drive.file",
        "https://www.googleapis.com/auth/userinfo.email",
      ],
    });
    expect(calls).toHaveLength(2);
    const tokenCall = calls[0]!;
    expect(tokenCall.url).toBe("https://oauth2.googleapis.com/token");
    const tokenForm = new URLSearchParams(String(tokenCall.init?.body ?? ""));
    expect(tokenForm.get("code")).toBe("code-xyz");
    expect(tokenForm.get("code_verifier")).toBe(pair.codeVerifier);
    expect(tokenForm.get("client_secret")).toBe(BROKER_CONFIG.clientSecret);
    expect(tokenForm.get("grant_type")).toBe("authorization_code");
    expect(tokenCall.init?.body).toContain("client_secret=broker-client-secret");
    const userInfoCall = calls[1]!;
    expect(userInfoCall.init?.headers?.Authorization).toBe("Bearer google-access");

    const replay = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/claim",
      body: JSON.stringify({
        ticketId,
        ticketSecret: secret,
        codeVerifier: pair.codeVerifier,
      }),
    });
    expect(replay.status).toBe(404);
    expect(JSON.parse(replay.body).status).toBe("expired");
  });

  it("returns pending before callback and terminal error for OAuth callback errors", async () => {
    const handler = createOAuthBrokerHandler(BROKER_CONFIG);
    const pair = generatePkcePair();
    const secret = "secret-error";
    const ticket = await issueTicket(handler, {
      secret,
      codeChallenge: pair.codeChallenge,
    });
    const ticketId = String(ticket.body.ticketId);
    const claimBody = JSON.stringify({
      ticketId,
      ticketSecret: secret,
      codeVerifier: pair.codeVerifier,
    });

    const pending = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/claim",
      body: claimBody,
    });
    expect(JSON.parse(pending.body)).toEqual({ status: "pending" });

    await handler({
      method: "GET",
      url: `https://oauth-broker.example.com/v1/google/callback?state=${ticketId}&error=access_denied`,
    });
    const errorClaim = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/claim",
      body: claimBody,
    });
    expect(errorClaim.status).toBe(200);
    expect(JSON.parse(errorClaim.body)).toEqual({
      status: "error",
      error: "access_denied",
    });
  });

  it("enforces ticket TTL and 60-second code TTL with terminal expired responses", async () => {
    let now = 10_000;
    const store = new MemoryTicketStore(() => now);
    const handler = createOAuthBrokerHandler(
      { ...BROKER_CONFIG, now: () => now, ticketTtlMs: 5_000, codeTtlMs: 1_000 },
      store,
    );
    const pair = generatePkcePair();
    const secret = "secret-ttl";
    const ticket = await issueTicket(handler, {
      secret,
      codeChallenge: pair.codeChallenge,
    });
    const ticketId = String(ticket.body.ticketId);
    const claimBody = JSON.stringify({
      ticketId,
      ticketSecret: secret,
      codeVerifier: pair.codeVerifier,
    });

    await handler({
      method: "GET",
      url: `https://oauth-broker.example.com/v1/google/callback?state=${ticketId}&code=code-ttl`,
    });
    now += 2_000;
    const expiredCode = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/claim",
      body: claimBody,
    });
    expect(expiredCode.status).toBe(410);
    expect(JSON.parse(expiredCode.body)).toEqual({
      status: "expired",
      error: "code_expired",
    });

    const ticket2 = await issueTicket(handler, {
      secret: "secret-ttl-2",
      codeChallenge: pair.codeChallenge,
    });
    now += 10_000;
    const expiredTicket = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/claim",
      body: JSON.stringify({
        ticketId: String(ticket2.body.ticketId),
        ticketSecret: "secret-ttl-2",
        codeVerifier: pair.codeVerifier,
      }),
    });
    expect([404, 410]).toContain(expiredTicket.status);
    expect(JSON.parse(expiredTicket.body).status).toBe("expired");
  });

  it("auto-prunes expired tickets from MemoryTicketStore", () => {
    let now = 100;
    const store = new MemoryTicketStore(() => now);
    store.set({
      ticketId: "t-exp",
      ticketSecretHash: ticketHash("x"),
      codeChallenge: "challenge",
      scopeMode: "full",
      scopes: ["s"],
      createdAt: now,
      expiresAt: now + 50,
    });
    expect(store.size()).toBe(1);
    now += 100;
    expect(store.get("t-exp")).toBeUndefined();
    expect(store.size()).toBe(0);
  });

  it("refreshes tokens statelessly and preserves invalid_grant errors", async () => {
    const { fetchImpl, calls } = createFetchMock((_url, init) => {
      const form = new URLSearchParams(String(init?.body ?? ""));
      if (form.get("refresh_token") === "good-refresh") {
        return {
          status: 200,
          body: {
            access_token: "new-access",
            expires_in: 1800,
            refresh_token: "rotated-refresh",
          },
        };
      }
      return {
        status: 400,
        body: {
          error: "invalid_grant",
          error_description: "Token has been expired or revoked.",
        },
      };
    });
    const handler = createOAuthBrokerHandler({ ...BROKER_CONFIG, fetchImpl });

    const ok = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/refresh",
      body: JSON.stringify({ refreshToken: "good-refresh" }),
    });
    expect(ok.status).toBe(200);
    expect(JSON.parse(ok.body)).toEqual({
      accessToken: "new-access",
      expiresIn: 1800,
      refreshToken: "rotated-refresh",
    });
    const form = new URLSearchParams(String(calls[0]?.init?.body ?? ""));
    expect(form.get("grant_type")).toBe("refresh_token");
    expect(form.get("client_id")).toBe(BROKER_CONFIG.clientId);
    expect(form.get("client_secret")).toBe(BROKER_CONFIG.clientSecret);

    const bad = await handler({
      method: "POST",
      url: "https://oauth-broker.example.com/v1/google/refresh",
      body: JSON.stringify({ refreshToken: "bad-refresh" }),
    });
    expect(bad.status).toBe(400);
    expect(JSON.parse(bad.body).error).toBe("invalid_grant");
    expect(JSON.parse(bad.body).error_description).toContain("expired or revoked");
  });

  it("returns 404 for unknown routes and 400 for callback missing code", async () => {
    const handler = createOAuthBrokerHandler(BROKER_CONFIG);
    const notFound = await handler({
      method: "GET",
      url: "https://oauth-broker.example.com/nope",
    });
    expect(notFound.status).toBe(404);

    const pair = generatePkcePair();
    const ticket = await issueTicket(handler, {
      secret: "secret-nocode",
      codeChallenge: pair.codeChallenge,
    });
    const missing = await handler({
      method: "GET",
      url: `https://oauth-broker.example.com/v1/google/callback?state=${ticket.body.ticketId}`,
    });
    expect(missing.status).toBe(400);
    expect(missing.body).toContain("⚠️ 认证未完成");
  });
});

describe("v0.2.0 server broker client and URL validation", () => {
  it("validates and normalizes broker URLs and callback URLs", () => {
    expect(validateBrokerUrl("https://oauth-broker.example.com/")).toBe(
      "https://oauth-broker.example.com",
    );
    expect(validateBrokerUrl("https://example.com/base///")).toBe(
      "https://example.com/base",
    );
    expect(validateBrokerUrl("http://127.0.0.1:8787/")).toBe("http://127.0.0.1:8787");
    expect(validateBrokerUrl("http://localhost:8787")).toBe("http://localhost:8787");
    for (const bad of [
      "",
      "ftp://example.com",
      "http://example.com",
      "http://localhost.evil.com",
      "https://user:pass@example.com",
    ]) {
      expect(() => validateBrokerUrl(bad)).toThrow(/ERR_OAUTH_BROKER_INVALID_URL/);
    }

    expect(validateOAuthCallbackUrl("https://paseo.example.com/oauth/callback")).toBe(
      "https://paseo.example.com/oauth/callback",
    );
    expect(validateOAuthCallbackUrl("http://127.0.0.1:4321/cb")).toBe(
      "http://127.0.0.1:4321/cb",
    );
    expect(validateOAuthCallbackUrl("http://localhost:4321/cb")).toBe(
      "http://localhost:4321/cb",
    );
    for (const bad of ["", "http://example.com/cb", "javascript:alert(1)", "https://u:p@x.com/cb"]) {
      expect(() => validateOAuthCallbackUrl(bad)).toThrow(/ERR_OAUTH_CALLBACK_URL_INVALID/);
    }
  });

  it("starts a broker session with PKCE + ticketSecret hash and completes via poll", async () => {
    const completed: BrokerSignInResult[] = [];
    const controller = new OAuthBrokerController({
      onCompleted: (result) => {
        completed.push(result);
      },
    });
    const mocked = vi.mocked(httpRequest);
    let claimStage = 0;
    mocked.mockImplementation(async (url: string, options?: { body?: string | Buffer }) => {
      if (url === "https://oauth-broker.example.com/v1/google/ticket") {
        const body = JSON.parse(String(options?.body ?? "{}")) as Record<string, unknown>;
        expect(body.ticketSecretHash).toMatch(/^[0-9a-f]{64}$/);
        expect(typeof body.codeChallenge).toBe("string");
        expect((body.codeChallenge as string).length).toBeGreaterThan(30);
        expect(body.scopeMode).toBe("minimal");
        expect(body.scopes).toEqual([
          "https://www.googleapis.com/auth/drive.file",
          "https://www.googleapis.com/auth/userinfo.email",
        ]);
        return jsonResponse({
          ticketId: "ticket-abc",
          authUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=ticket-abc",
          redirectUri: "https://oauth-broker.example.com/v1/google/callback",
          expiresIn: 300,
        });
      }
      if (url === "https://oauth-broker.example.com/v1/google/claim") {
        const body = JSON.parse(String(options?.body ?? "{}")) as Record<string, unknown>;
        expect(body.ticketId).toBe("ticket-abc");
        expect(typeof body.ticketSecret).toBe("string");
        expect(typeof body.codeVerifier).toBe("string");
        claimStage += 1;
        if (claimStage === 1) return jsonResponse({ status: "pending" });
        return jsonResponse({
          status: "completed",
          accessToken: "broker-access-token",
          refreshToken: "broker-refresh-token",
          expiresIn: 3600,
          email: "broker-user@example.com",
          scopeMode: "minimal",
          scopes: [
            "https://www.googleapis.com/auth/drive.file",
            "https://www.googleapis.com/auth/userinfo.email",
          ],
        });
      }
      throw new Error(`unexpected URL ${url}`);
    });

    const started = await controller.start({
      brokerUrl: "https://oauth-broker.example.com/",
      scopeMode: "minimal",
    });
    expect(started.strategy).toBe("broker");
    expect(started.state).toBe("ticket-abc");
    expect(started.sessionId).toMatch(/^[a-f0-9]{32}$/);
    expect(JSON.stringify(started)).not.toContain("ticketSecret");
    expect((controller as unknown as { session: { ticketSecret: string } }).session.ticketSecret).toMatch(/^[A-Za-z0-9_-]+$/);

    const first = await controller.poll(started.sessionId);
    expect(first).toEqual({ status: "pending", identity: null, error: null });
    const second = await controller.poll(started.sessionId);
    expect(second).toEqual({
      status: "completed",
      identity: "broker-user@example.com",
      error: null,
    });
    expect(completed).toHaveLength(1);
    expect(completed[0]).toEqual({
      brokerUrl: "https://oauth-broker.example.com",
      accessToken: "broker-access-token",
      refreshToken: "broker-refresh-token",
      expiresIn: 3600,
      email: "broker-user@example.com",
      scopeMode: "minimal",
      scopes: [
        "https://www.googleapis.com/auth/drive.file",
        "https://www.googleapis.com/auth/userinfo.email",
      ],
    });
    const internal = controller as unknown as {
      session: { ticketSecret: string; codeVerifier: string };
    };
    expect(internal.session.ticketSecret).toBe("");
    expect(internal.session.codeVerifier).toBe("");

    const callsBefore = mocked.mock.calls.length;
    const third = await controller.poll(started.sessionId);
    expect(third.status).toBe("completed");
    expect(mocked.mock.calls.length).toBe(callsBefore);
  });

  it("marks broker session expired on HTTP 404/410 and clears sensitive data on cancel", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.endsWith("/v1/google/ticket")) {
        return jsonResponse({
          ticketId: "ticket-exp",
          authUrl: "https://accounts.google.com/x",
          redirectUri: "https://oauth-broker.example.com/v1/google/callback",
        });
      }
      if (url.endsWith("/v1/google/claim")) {
        return jsonResponse({ status: "expired", error: "ticket_expired" }, 410);
      }
      throw new Error(`unexpected ${url}`);
    });
    const controller = new OAuthBrokerController();
    const started = await controller.start({
      brokerUrl: "https://oauth-broker.example.com",
    });
    const status = await controller.poll(started.sessionId);
    expect(status.status).toBe("expired");
    expect(status.error).toBeTruthy();

    const mocked2 = vi.mocked(httpRequest);
    mocked2.mockReset();
    mocked2.mockResolvedValueOnce(
      jsonResponse({
        ticketId: "ticket-cancel",
        authUrl: "https://accounts.google.com/y",
        redirectUri: "https://oauth-broker.example.com/v1/google/callback",
      }),
    );
    const started2 = await controller.start({
      brokerUrl: "https://oauth-broker.example.com",
    });
    controller.cancel();
    expect(controller.getStatus(started2.sessionId).status).toBe("idle");
    expect((controller as unknown as { session: unknown }).session).toBeNull();
  });

  it("handles broker claim error payloads", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.endsWith("/v1/google/ticket")) {
        return jsonResponse({
          ticketId: "ticket-err",
          authUrl: "https://accounts.google.com/z",
          redirectUri: "https://oauth-broker.example.com/v1/google/callback",
        });
      }
      return jsonResponse({ status: "error", error: "access_denied" });
    });
    const controller = new OAuthBrokerController();
    const started = await controller.start({
      brokerUrl: "https://oauth-broker.example.com",
    });
    const status = await controller.poll(started.sessionId);
    expect(status).toEqual({
      status: "error",
      identity: null,
      error: "access_denied",
    });
  });

  it("refreshBrokerAccessToken parses tokens and surfaces invalid_grant / request failures", async () => {
    const mocked = vi.mocked(httpRequest);
    mocked.mockResolvedValueOnce(
      jsonResponse({
        accessToken: "refreshed-access",
        expiresIn: 1200,
        refreshToken: "rotated",
      }),
    );
    const ok = await refreshBrokerAccessToken({
      brokerUrl: "https://oauth-broker.example.com/",
      refreshToken: "refresh-1",
    });
    expect(ok).toEqual({
      accessToken: "refreshed-access",
      expiresIn: 1200,
      refreshToken: "rotated",
    });
    expect(mocked.mock.calls[0]?.[0]).toBe(
      "https://oauth-broker.example.com/v1/google/refresh",
    );
    const sent = JSON.parse(String(mocked.mock.calls[0]?.[1]?.body ?? "{}")) as Record<
      string,
      unknown
    >;
    expect(sent).toEqual({ refreshToken: "refresh-1" });

    mocked.mockResolvedValueOnce(
      jsonResponse({ error: "invalid_grant", error_description: "Token revoked" }, 400),
    );
    await expect(
      refreshBrokerAccessToken({
        brokerUrl: "https://oauth-broker.example.com",
        refreshToken: "dead",
      }),
    ).rejects.toSatisfy((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      return message.includes("invalid_grant") && hasErrorCode(err, "ERR_OAUTH_BROKER_REQUEST_FAILED");
    });

    mocked.mockRejectedValueOnce(new Error("network down"));
    await expect(
      refreshBrokerAccessToken({
        brokerUrl: "https://oauth-broker.example.com",
        refreshToken: "any",
      }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_OAUTH_BROKER_REQUEST_FAILED"));
  });

  it("rejects invalid broker URL on controller start", async () => {
    const controller = new OAuthBrokerController();
    await expect(
      controller.start({ brokerUrl: "http://evil.example.com" }),
    ).rejects.toSatisfy((err: unknown) => hasErrorCode(err, "ERR_OAUTH_BROKER_INVALID_URL"));
  });
});

describe("v0.2.0 GoogleAuthManager broker track and refresh routing", () => {
  it("reports broker strategy without oauth-client.json and completes full broker login", async () => {
    const dir = await makeTempDir();
    const settings: GoogleDocsSettings = {
      ...settingsForDir(dir),
      oauthBrokerUrl: "https://oauth-broker.example.com/",
      oauthCallbackUrl: "https://ignored-callback.example.com/cb",
    };
    const manager = new GoogleAuthManager(() => settings);
    const overviewBefore = await manager.getAccountsOverview();
    expect(overviewBefore.oauthAuthStrategy).toBe("broker");
    expect(overviewBefore.oauthBrokerConfigured).toBe(true);
    expect(overviewBefore.effectiveCallbackUrl).toBe(
      "https://ignored-callback.example.com/cb",
    );
    expect(overviewBefore.oauthClientSource).toBe("none");

    const mocked = vi.mocked(httpRequest);
    let claimCount = 0;
    mocked.mockImplementation(async (url: string) => {
      if (url === "https://oauth-broker.example.com/v1/google/ticket") {
        return jsonResponse({
          ticketId: "ticket-manager",
          authUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=ticket-manager",
          redirectUri: "https://oauth-broker.example.com/v1/google/callback",
          expiresIn: 300,
        });
      }
      if (url === "https://oauth-broker.example.com/v1/google/claim") {
        claimCount += 1;
        if (claimCount === 1) return jsonResponse({ status: "pending" });
        return jsonResponse({
          status: "completed",
          accessToken: "mail-access",
          refreshToken: "broker-refresh-1",
          expiresIn: 3600,
          email: "broker@example.com",
          scopeMode: "full",
          scopes: [
            "https://www.googleapis.com/auth/drive",
            "https://www.googleapis.com/auth/userinfo.email",
          ],
        });
      }
      if (url === "https://oauth-broker.example.com/v1/google/refresh") {
        return jsonResponse({
          accessToken: "mail-access-refreshed",
          expiresIn: 3600,
          refreshToken: "broker-refresh-1",
        });
      }
      throw new Error(`unexpected URL ${url}`);
    });

    const started = await manager.startOAuthLoopback();
    expect(started.strategy).toBe("broker");
    expect(started.state).toBe("ticket-manager");
    expect(started.authUrl).toContain("state=ticket-manager");
    expect(started.redirectUri).toBe(
      "https://oauth-broker.example.com/v1/google/callback",
    );

    const pending = await manager.getOAuthLoopbackStatus(started.sessionId);
    expect(pending.status).toBe("pending");
    const completed = await manager.getOAuthLoopbackStatus(started.sessionId);
    expect(completed.status).toBe("completed");
    expect(completed.identity).toBe("broker@example.com");

    const accounts = await manager.listAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.email).toBe("broker@example.com");
    expect(accounts[0]?.active).toBe(true);
    expect(JSON.stringify(accounts)).not.toContain("refreshToken");
    expect(JSON.stringify(accounts)).not.toContain("brokerUrl");
    expect(JSON.stringify(accounts)).not.toContain("authProvider");
    const accountsFile = JSON.parse(
      await fs.readFile(path.join(dir, "oauth-accounts.json"), "utf8"),
    ) as {
      accounts: Array<{ authProvider: string; brokerUrl: string; refreshToken: string }>;
    };
    expect(accountsFile.accounts[0]?.authProvider).toBe("broker");
    expect(accountsFile.accounts[0]?.brokerUrl).toBe("https://oauth-broker.example.com");
    expect(accountsFile.accounts[0]?.refreshToken).toBe("broker-refresh-1");

    const status = await manager.getStatus();
    expect(status.authenticated).toBe(true);
    expect(status.activeMode).toBe("oauth2");
    expect(status.identity).toBe("broker@example.com");
  });

  it("refreshes broker accounts through /v1/google/refresh without local oauth-client.json", async () => {
    const dir = await makeTempDir();
    const settings: GoogleDocsSettings = {
      ...settingsForDir(dir),
      oauthBrokerUrl: "https://oauth-broker.example.com",
    };
    const manager = new GoogleAuthManager(() => settings);
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string) => {
      if (url.endsWith("/v1/google/ticket")) {
        return jsonResponse({
          ticketId: "t-refresh",
          authUrl: "https://accounts.google.com/t",
          redirectUri: "https://oauth-broker.example.com/v1/google/callback",
        });
      }
      if (url.endsWith("/v1/google/claim")) {
        return jsonResponse({
          status: "completed",
          accessToken: "initial-access",
          refreshToken: "broker-refresh-2",
          expiresIn: 3600,
          email: "refresh-broker@example.com",
          scopeMode: "minimal",
          scopes: [
            "https://www.googleapis.com/auth/drive.file",
            "https://www.googleapis.com/auth/userinfo.email",
          ],
        });
      }
      if (url === "https://oauth-broker.example.com/v1/google/refresh") {
        return jsonResponse({
          accessToken: "refreshed-broker-access",
          expiresIn: 1800,
          refreshToken: "broker-refresh-2-rotated",
        });
      }
      throw new Error(`unexpected URL ${url}`);
    });
    const started = await manager.startOAuthLoopback({ scopeMode: "minimal" });
    await manager.getOAuthLoopbackStatus(started.sessionId);

    const beforeRefreshCalls = mocked.mock.calls.length;
    const token = await manager.getAccessToken(true);
    expect(token).toEqual({
      accessToken: "refreshed-broker-access",
      mode: "oauth2",
      identity: "refresh-broker@example.com",
    });
    const newCalls = mocked.mock.calls.slice(beforeRefreshCalls);
    expect(newCalls).toHaveLength(1);
    expect(newCalls[0]?.[0]).toBe(
      "https://oauth-broker.example.com/v1/google/refresh",
    );
    const body = JSON.parse(String(newCalls[0]?.[1]?.body ?? "{}")) as Record<string, unknown>;
    expect(body).toEqual({ refreshToken: "broker-refresh-2" });
    const accounts = await manager.listAccounts();
    expect(accounts[0]?.scopeMode).toBe("minimal");
  });

  it("self-heals a broker invalid_grant by promoting the next healthy local account", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    const settings = settingsForDir(dir);
    await fs.writeFile(
      path.join(dir, "oauth-accounts.json"),
      JSON.stringify({
        version: 1,
        accounts: [
          {
            id: "broker-acct",
            email: "broker-dead@example.com",
            label: "Broker",
            active: true,
            scopeMode: "full",
            scopes: ["https://www.googleapis.com/auth/drive"],
            refreshToken: "broker-dead-refresh",
            authProvider: "broker",
            brokerUrl: "https://oauth-broker.example.com",
            addedAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "local-acct",
            email: "local-healthy@example.com",
            label: "Local",
            active: false,
            scopeMode: "full",
            scopes: ["https://www.googleapis.com/auth/drive"],
            refreshToken: "local-good-refresh",
            authProvider: "local",
            addedAt: "2026-01-02T00:00:00.000Z",
          },
        ],
      }),
      "utf8",
    );
    const manager = new GoogleAuthManager(() => settings);
    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string, options?: { body?: string | Buffer }) => {
      if (url === "https://oauth-broker.example.com/v1/google/refresh") {
        return jsonResponse(
          { error: "invalid_grant", error_description: "Token has been expired or revoked." },
          400,
        );
      }
      if (url === "https://oauth2.googleapis.com/token") {
        expect(String(options?.body ?? "")).toContain("refresh_token=local-good-refresh");
        return jsonResponse({
          access_token: "local-fresh-access",
          refresh_token: "local-good-refresh",
          expires_in: 3600,
        });
      }
      throw new Error(`unexpected URL ${url}`);
    });

    const auth = await manager.getAccessToken(true);
    expect(auth).toEqual({
      accessToken: "local-fresh-access",
      mode: "oauth2",
      identity: "local-healthy@example.com",
    });
    const accounts = await manager.listAccounts();
    expect(accounts).toHaveLength(1);
    expect(accounts[0]?.email).toBe("local-healthy@example.com");
    expect(accounts[0]?.active).toBe(true);
  });

  it("starts custom HTTPS callback mode from settings.oauthCallbackUrl", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir);
    const settings: GoogleDocsSettings = {
      ...settingsForDir(dir),
      oauthCallbackUrl: "https://paseo.example.com/oauth/callback",
    };
    const manager = new GoogleAuthManager(() => settings);
    const overview = await manager.getAccountsOverview();
    expect(overview.oauthAuthStrategy).toBe("custom_callback");
    expect(overview.effectiveCallbackUrl).toBe(
      "https://paseo.example.com/oauth/callback",
    );

    const started = await manager.startOAuthLoopback();
    try {
      expect(started.strategy).toBe("custom_callback");
      expect(started.redirectUri).toBe("https://paseo.example.com/oauth/callback");
      expect(started.state).toMatch(/^[a-f0-9]{48}$/);
      const authUrl = new URL(started.authUrl);
      expect(authUrl.searchParams.get("redirect_uri")).toBe(
        "https://paseo.example.com/oauth/callback",
      );
      expect(authUrl.searchParams.get("state")).toBe(started.state);
    } finally {
      manager.cancelOAuthLoopback();
    }
  });

  it("supports env callback fallback and auto-detects web client HTTPS redirect URI", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir, {
      web: {
        client_id: "web-client-id.apps.googleusercontent.com",
        client_secret: "web-client-secret",
        redirect_uris: ["https://console.example.com/oauth/callback"],
      },
    });
    const settings = settingsForDir(dir);
    const manager = new GoogleAuthManager(() => settings);
    const overview = await manager.getAccountsOverview();
    expect(overview.oauthAuthStrategy).toBe("custom_callback");
    expect(overview.effectiveCallbackUrl).toBe(
      "https://console.example.com/oauth/callback",
    );
    const started = await manager.startOAuthLoopback();
    try {
      expect(started.strategy).toBe("custom_callback");
      expect(started.redirectUri).toBe("https://console.example.com/oauth/callback");
    } finally {
      manager.cancelOAuthLoopback();
    }

    process.env.PASEO_GDOCS_OAUTH_CALLBACK_URL =
      "https://env-callback.example.com/oauth/callback";
    const envManager = new GoogleAuthManager(() => settings);
    const envOverview = await envManager.getAccountsOverview();
    expect(envOverview.effectiveCallbackUrl).toBe(
      "https://env-callback.example.com/oauth/callback",
    );
    expect(envOverview.oauthAuthStrategy).toBe("custom_callback");
  });

  it("does not auto-detect localhost web redirects as custom HTTPS callback", async () => {
    const dir = await makeTempDir();
    await writeOAuthClient(dir, {
      web: {
        client_id: "web-local.apps.googleusercontent.com",
        client_secret: "web-secret",
        redirect_uris: ["https://localhost:8443/oauth/callback"],
      },
    });
    const manager = new GoogleAuthManager(() => settingsForDir(dir));
    const overview = await manager.getAccountsOverview();
    expect(overview.effectiveCallbackUrl).toBeNull();
    expect(overview.oauthAuthStrategy).toBe("loopback");
  });

  it("allows broker env URL to override strategy even when no client file exists", async () => {
    const dir = await makeTempDir();
    process.env.PASEO_GDOCS_OAUTH_BROKER_URL = "http://127.0.0.1:8787/";
    const manager = new GoogleAuthManager(() => settingsForDir(dir));
    const overview = await manager.getAccountsOverview();
    expect(overview.oauthBrokerConfigured).toBe(true);
    expect(overview.oauthAuthStrategy).toBe("broker");
    expect(overview.effectiveCallbackUrl).toBeNull();
  });
});

describe("v0.2.0 client oauth clipboard helpers", () => {
  it("extracts only callbacks matching the exact expected state and carrying code/error", () => {
    const state = "state-abc";
    expect(
      extractMatchingOAuthCallback(
        "  http://127.0.0.1:43210/oauth/callback?state=state-abc&code=4%2F0Abc  ",
        state,
      ),
    ).toBe("http://127.0.0.1:43210/oauth/callback?state=state-abc&code=4%2F0Abc");
    expect(
      extractMatchingOAuthCallback(
        "https://paseo.example.com/oauth/callback?state=state-abc&error=access_denied",
        state,
      ),
    ).toBe(
      "https://paseo.example.com/oauth/callback?state=state-abc&error=access_denied",
    );
    expect(
      extractMatchingOAuthCallback(
        "https://paseo.example.com/oauth/callback?state=other-state&code=abc",
        state,
      ),
    ).toBeNull();
    expect(
      extractMatchingOAuthCallback(
        "https://paseo.example.com/oauth/callback?state=state-abc",
        state,
      ),
    ).toBeNull();
    expect(extractMatchingOAuthCallback("just some unrelated text", state)).toBeNull();
    expect(
      extractMatchingOAuthCallback(
        "javascript:alert(1)?state=state-abc&code=abc",
        state,
      ),
    ).toBeNull();
    expect(
      extractMatchingOAuthCallback(
        "https://paseo.example.com/oauth/callback?code=abc",
        "",
      ),
    ).toBeNull();
  });

  it("detects complete pasted callback URLs without false positives", () => {
    expect(
      looksLikeOAuthCallbackUrl(
        "http://127.0.0.1:43210/oauth/callback?state=abc&code=xyz",
      ),
    ).toBe(true);
    expect(
      looksLikeOAuthCallbackUrl("https://paseo.example.com/cb?code=xyz"),
    ).toBe(true);
    expect(looksLikeOAuthCallbackUrl("https://paseo.example.com/cb?state=abc")).toBe(
      false,
    );
    expect(looksLikeOAuthCallbackUrl("not a url code=xyz")).toBe(false);
    expect(looksLikeOAuthCallbackUrl("ftp://example.com/cb?code=xyz")).toBe(false);
    expect(looksLikeOAuthCallbackUrl("")).toBe(false);
  });
});

describe("v0.2.0 broker security hardening", () => {
  it("rejects unauthorized Google scopes in /v1/google/ticket", async () => {
    const handler = createOAuthBrokerHandler({
      clientId: "cid",
      clientSecret: "csec",
      publicUrl: "https://broker.example.com",
    });
    const res = await handler({
      method: "POST",
      url: "https://broker.example.com/v1/google/ticket",
      body: JSON.stringify({
        ticketSecretHash: "a".repeat(64),
        codeChallenge: "pkce-challenge",
        scopes: ["https://www.googleapis.com/auth/gmail.modify"],
      }),
    });
    expect(res.status).toBe(400);
    expect(JSON.parse(res.body)).toEqual({ error: "invalid_scope" });
  });
});
