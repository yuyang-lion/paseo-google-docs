/**
 * Cross-platform Google Auth Manager (pure Node.js node:crypto, zero external deps).
 * Supports:
 *  1. Service Account JSON (permanent RS256 JWT auth, never expires)
 *  2. OAuth 2.0 Client + Refresh Token (headless auth URL + code exchange)
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { GoogleDocsSettings } from "../shared/settings";
import { httpRequest } from "./http-client";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/userinfo.email",
];
export const GOOGLE_OAUTH_SCOPES = SCOPES;

interface ServiceAccountJson {
  type?: string;
  client_email?: string;
  private_key?: string;
  token_uri?: string;
}

interface OAuthClientJson {
  installed?: { client_id?: string; client_secret?: string; redirect_uris?: string[] };
  web?: { client_id?: string; client_secret?: string; redirect_uris?: string[] };
  client_id?: string;
  client_secret?: string;
  redirect_uris?: string[];
}

interface OAuthTokenJson {
  access_token?: string;
  refresh_token?: string;
  expires_at?: number;
  email?: string;
}

interface TokenCache {
  accessToken: string | null;
  expiresAt: number;
  mode: "service_account" | "oauth2" | null;
  identity: string | null;
  keyFingerprint: string | null;
}

export function expandHomePath(p: string): string {
  const trimmed = p.trim();
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/") || trimmed.startsWith("~\\")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return path.resolve(trimmed);
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export type OAuthLoopbackStatus = "pending" | "completed" | "error" | "expired" | "idle";

export interface OAuthLoopbackStatusResult {
  status: OAuthLoopbackStatus;
  identity: string | null;
  error: string | null;
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = base64Url(crypto.createHash("sha256").update(codeVerifier).digest());
  return { codeVerifier, codeChallenge };
}

export function parseLoopbackManualInput(raw: string, expectedState: string): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) {
    throw new Error("请输入 Google OAuth 回调链接或授权码。");
  }
  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error("无效的回调链接，请粘贴浏览器地址栏中的完整 URL。");
    }
    const oauthError = parsed.searchParams.get("error");
    if (oauthError) {
      const description = parsed.searchParams.get("error_description");
      throw new Error(
        `Google 授权失败：${description || oauthError}`,
      );
    }
    if (parsed.searchParams.has("state") && parsed.searchParams.get("state") !== expectedState) {
      throw new Error("OAuth state 校验失败，请重新发起登录。");
    }
    const code = (parsed.searchParams.get("code") ?? "").trim();
    if (!code) {
      throw new Error("回调链接中缺少授权码 code，请确认已复制完整地址栏链接。");
    }
    return code;
  }
  return trimmed;
}

export function buildOAuthLoopbackAuthUrl(input: {
  clientId: string;
  redirectUri: string;
  state: string;
  codeChallenge: string;
}): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    state: input.state,
    code_challenge: input.codeChallenge,
    code_challenge_method: "S256",
  });
  return `${AUTH_URL}?${params.toString()}`;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const OAUTH_LOOPBACK_TIMEOUT_MS = 5 * 60 * 1000;

interface LoopbackSession {
  sessionId: string;
  status: OAuthLoopbackStatus;
  identity: string | null;
  error: string | null;
  server: http.Server | null;
  timeoutTimer: ReturnType<typeof setTimeout> | null;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
  state: string;
  codeVerifier: string;
}

export function signRs256Jwt(payload: Record<string, unknown>, privateKeyPem: string): string {
  const header = { alg: "RS256", typ: "JWT" };
  const encodedHeader = base64Url(JSON.stringify(header));
  const encodedPayload = base64Url(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signer = crypto.createSign("RSA-SHA256");
  signer.update(signingInput, "utf8");
  signer.end();
  const signature = signer.sign(privateKeyPem);

  return `${signingInput}.${base64Url(signature)}`;
}

async function readJsonFile<T>(filePath: string): Promise<T | null> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

async function writeSecretJsonFile(filePath: string, data: unknown): Promise<void> {
  const dir = path.dirname(filePath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  const serialized = JSON.stringify(data, null, 2);
  await fs.writeFile(tmpPath, serialized, { encoding: "utf8", mode: 0o600 });
  try {
    await fs.chmod(tmpPath, 0o600);
  } catch {
    // Ignore chmod failures on Windows filesystems
  }
  await fs.rename(tmpPath, filePath);
}

function extractOAuthClient(raw: OAuthClientJson): {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
} {
  const section = raw.installed ?? raw.web ?? raw;
  const clientId = section.client_id?.trim();
  const clientSecret = section.client_secret?.trim();
  const redirectUri =
    Array.isArray(section.redirect_uris) && section.redirect_uris[0]
      ? section.redirect_uris[0]
      : "http://localhost";
  if (!clientId || !clientSecret) {
    throw new Error("Invalid OAuth client JSON: missing client_id or client_secret.");
  }
  return { clientId, clientSecret, redirectUri };
}

export class GoogleAuthManager {
  private cache: TokenCache = {
    accessToken: null,
    expiresAt: 0,
    mode: null,
    identity: null,
    keyFingerprint: null,
  };
  private signedOut = false;
  private loopbackSession: LoopbackSession | null = null;
  private readonly loopbackTimeoutMs: number;

  constructor(
    private readonly getSettings: () => GoogleDocsSettings,
    options: { loopbackTimeoutMs?: number } = {},
  ) {
    this.loopbackTimeoutMs = options.loopbackTimeoutMs ?? OAUTH_LOOPBACK_TIMEOUT_MS;
  }

  invalidateCache(): void {
    this.cache = {
      accessToken: null,
      expiresAt: 0,
      mode: null,
      identity: null,
      keyFingerprint: null,
    };
  }

  resolvePaths() {
    const s = this.getSettings();
    return {
      serviceAccountPath: expandHomePath(s.serviceAccountPath),
      oauthClientPath: expandHomePath(s.oauthClientPath),
      oauthTokenPath: expandHomePath(s.oauthTokenPath),
    };
  }

  async getAccessToken(forceRefresh = false): Promise<{
    accessToken: string;
    mode: "service_account" | "oauth2";
    identity: string;
  }> {
    if (this.signedOut) {
      throw new Error("Google account is signed out. Please sign in again.");
    }
    const paths = this.resolvePaths();
    const fingerprint = `${paths.serviceAccountPath}|${paths.oauthClientPath}|${paths.oauthTokenPath}`;
    const now = Date.now();

    if (
      !forceRefresh &&
      this.cache.accessToken &&
      this.cache.mode &&
      this.cache.identity &&
      this.cache.keyFingerprint === fingerprint &&
      now < this.cache.expiresAt - 5 * 60 * 1000
    ) {
      return {
        accessToken: this.cache.accessToken,
        mode: this.cache.mode,
        identity: this.cache.identity,
      };
    }

    // Priority 1: OAuth 2.0 Refresh Token (personal Google account login takes precedence)
    const oauthClient = await readJsonFile<OAuthClientJson>(paths.oauthClientPath);
    const oauthToken = await readJsonFile<OAuthTokenJson>(paths.oauthTokenPath);
    if (oauthClient && oauthToken?.refresh_token) {
      const { clientId, clientSecret } = extractOAuthClient(oauthClient);
      const form = new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: oauthToken.refresh_token,
        grant_type: "refresh_token",
      }).toString();

      const resp = await httpRequest(TOKEN_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
      });
      const refreshed = JSON.parse(resp.body.toString("utf8")) as {
        access_token: string;
        expires_in?: number;
        refresh_token?: string;
      };
      const expiresAt = now + Number(refreshed.expires_in ?? 3600) * 1000;
      const updatedToken: OAuthTokenJson = {
        ...oauthToken,
        access_token: refreshed.access_token,
        expires_at: expiresAt,
        ...(refreshed.refresh_token ? { refresh_token: refreshed.refresh_token } : {}),
      };
      await writeSecretJsonFile(paths.oauthTokenPath, updatedToken);
      const identity = updatedToken.email || "OAuth 2.0 User";
      this.cache = {
        accessToken: refreshed.access_token,
        expiresAt,
        mode: "oauth2",
        identity,
        keyFingerprint: fingerprint,
      };
      return {
        accessToken: refreshed.access_token,
        mode: "oauth2",
        identity,
      };
    }

    // Priority 2: Service Account JSON (used when no active OAuth token exists)
    const sa = await readJsonFile<ServiceAccountJson>(paths.serviceAccountPath);
    if (sa && sa.type === "service_account" && sa.private_key && sa.client_email) {
      const iat = Math.floor(now / 1000);
      const tokenUri = sa.token_uri || TOKEN_URL;
      const assertion = signRs256Jwt(
        {
          iss: sa.client_email,
          scope: SCOPES.join(" "),
          aud: tokenUri,
          iat,
          exp: iat + 3600,
        },
        sa.private_key,
      );

      const form = new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString();

      const resp = await httpRequest(tokenUri, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: form,
      });
      const parsed = JSON.parse(resp.body.toString("utf8")) as {
        access_token: string;
        expires_in?: number;
      };
      const expiresAt = now + Number(parsed.expires_in ?? 3600) * 1000;
      this.cache = {
        accessToken: parsed.access_token,
        expiresAt,
        mode: "service_account",
        identity: sa.client_email,
        keyFingerprint: fingerprint,
      };
      return {
        accessToken: parsed.access_token,
        mode: "service_account",
        identity: sa.client_email,
      };
    }

    throw new Error(
      `No Google credentials found. Sign in with Google OAuth 2.0 or paste your Service Account JSON in Settings → Google Docs.`,
    );
  }

  async getStatus(forceRefresh = false) {
    const paths = this.resolvePaths();
    const sa = await readJsonFile<ServiceAccountJson>(paths.serviceAccountPath);
    const oauthClient = await readJsonFile<OAuthClientJson>(paths.oauthClientPath);
    const oauthToken = await readJsonFile<OAuthTokenJson>(paths.oauthTokenPath);

    const serviceAccountPresent = Boolean(sa && sa.type === "service_account" && sa.client_email && sa.private_key);
    const oauthClientPresent = Boolean(oauthClient);
    const oauthTokenPresent = Boolean(oauthToken?.refresh_token);

    if (this.signedOut) {
      return {
        authenticated: false,
        activeMode: "unconfigured" as const,
        identity: null,
        serviceAccountPath: paths.serviceAccountPath,
        serviceAccountPresent,
        oauthClientPresent,
        oauthTokenPresent,
        error: null,
      };
    }

    if (!serviceAccountPresent && !(oauthClientPresent && oauthTokenPresent)) {
      return {
        authenticated: false,
        activeMode: "unconfigured" as const,
        identity: sa?.client_email ?? null,
        serviceAccountPath: paths.serviceAccountPath,
        serviceAccountPresent,
        oauthClientPresent,
        oauthTokenPresent,
        error: null,
      };
    }

    try {
      const { mode, identity } = await this.getAccessToken(forceRefresh);
      return {
        authenticated: true,
        activeMode: mode,
        identity,
        serviceAccountPath: paths.serviceAccountPath,
        serviceAccountPresent,
        oauthClientPresent,
        oauthTokenPresent,
        error: null,
      };
    } catch (error) {
      return {
        authenticated: false,
        activeMode: "error" as const,
        identity: sa?.client_email ?? null,
        serviceAccountPath: paths.serviceAccountPath,
        serviceAccountPresent,
        oauthClientPresent,
        oauthTokenPresent,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async saveCredentials(kind: "service_account" | "oauth_client", jsonText: string) {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(jsonText) as Record<string, unknown>;
    } catch {
      throw new Error("Invalid JSON format. Please paste the complete JSON downloaded from Google Cloud Console.");
    }

    const paths = this.resolvePaths();
    if (kind === "service_account") {
      if (parsed.type !== "service_account" || typeof parsed.private_key !== "string" || typeof parsed.client_email !== "string") {
        throw new Error('Not a valid Google Service Account JSON (requires "type": "service_account", "client_email", and "private_key").');
      }
      await writeSecretJsonFile(paths.serviceAccountPath, parsed);
      this.signedOut = false;
      this.invalidateCache();
      // Immediately test live token issuance
      const auth = await this.getAccessToken(true);
      return {
        ok: true,
        savedPath: paths.serviceAccountPath,
        identity: auth.identity,
        message: `Service Account verified (${auth.identity}). Share your Google Drive folders with this email.`,
      };
    }

    const client = extractOAuthClient(parsed as OAuthClientJson);
    await writeSecretJsonFile(paths.oauthClientPath, parsed);
    this.invalidateCache();
    return {
      ok: true,
      savedPath: paths.oauthClientPath,
      identity: client.clientId,
      message: "OAuth 2.0 client credentials saved. Click 'Generate Auth URL' to complete one-time authorization.",
    };
  }

  async buildOAuthUrl(): Promise<string> {
    const paths = this.resolvePaths();
    const raw = await readJsonFile<OAuthClientJson>(paths.oauthClientPath);
    if (!raw) {
      throw new Error(`OAuth client JSON not found at ${paths.oauthClientPath}`);
    }
    const { clientId, redirectUri } = extractOAuthClient(raw);
    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: SCOPES.join(" "),
      access_type: "offline",
      prompt: "consent",
    });
    return `${AUTH_URL}?${params.toString()}`;
  }

  async exchangeOAuthCode(codeOrUrl: string) {
    const paths = this.resolvePaths();
    const raw = await readJsonFile<OAuthClientJson>(paths.oauthClientPath);
    if (!raw) {
      throw new Error(`OAuth client JSON not found at ${paths.oauthClientPath}`);
    }
    const { clientId, clientSecret, redirectUri } = extractOAuthClient(raw);
    let code = codeOrUrl.trim();
    if (code.startsWith("http://") || code.startsWith("https://")) {
      const parsed = new URL(code);
      code = parsed.searchParams.get("code") ?? "";
    }
    if (!code) {
      throw new Error("Could not extract authorization code from the pasted URL or text.");
    }

    const form = new URLSearchParams({
      code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }).toString();

    const resp = await httpRequest(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    const tokenResp = JSON.parse(resp.body.toString("utf8")) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
    };

    const tokenData: OAuthTokenJson = {
      access_token: tokenResp.access_token,
      refresh_token: tokenResp.refresh_token,
      expires_at: Date.now() + Number(tokenResp.expires_in ?? 3600) * 1000,
    };
    await writeSecretJsonFile(paths.oauthTokenPath, tokenData);
    this.invalidateCache();

    return {
      ok: true,
      hasRefreshToken: Boolean(tokenResp.refresh_token),
      message: tokenResp.refresh_token
        ? "OAuth 2.0 authorized with persistent refresh token."
        : "Authorized, but Google did not return a refresh_token (revoke prior app access and retry if needed).",
    };
  }

  private clearLoopbackTimer(session: LoopbackSession): void {
    if (session.timeoutTimer !== null) {
      clearTimeout(session.timeoutTimer);
      session.timeoutTimer = null;
    }
  }

  private closeLoopbackServer(session: LoopbackSession): void {
    this.clearLoopbackTimer(session);
    const server = session.server;
    session.server = null;
    if (!server) return;
    try {
      server.close();
    } catch {}
    try {
      (server as http.Server & { closeAllConnections?: () => void }).closeAllConnections?.();
    } catch {}
  }

  private sendLoopbackHtml(
    res: http.ServerResponse,
    statusCode: number,
    html: string,
    onFinished?: () => void,
  ): void {
    try {
      res.writeHead(statusCode, {
        "Content-Type": "text/html; charset=utf-8",
        Connection: "close",
      });
      res.end(html, () => {
        onFinished?.();
      });
    } catch {
      onFinished?.();
    }
  }

  successHtml(identity?: string | null): string {
    const identityHtml =
      identity && identity.trim()
        ? `<p style="font-size:13px;color:#1F1F1F;line-height:1.6;margin:10px 0 0;font-weight:500">${escapeHtml(identity.trim())}</p>`
        : "";
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>登录成功 / Signed in successfully</title></head><body style="font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#F8FAFD;color:#1F1F1F;margin:0"><div style="max-width:460px;background:#fff;border:1px solid #E0E3E7;border-radius:16px;padding:28px;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.05)"><div style="width:64px;height:64px;border-radius:32px;background:#E6F4EA;color:#0F9D58;font-size:38px;line-height:64px;font-weight:700;margin:0 auto 14px">✓</div><h1 style="font-size:20px;margin:0 0 4px">登录成功</h1><h2 style="font-size:15px;font-weight:500;color:#5F6368;margin:0">Signed in successfully</h2>${identityHtml}<p style="font-size:13px;color:#5F6368;line-height:1.6;margin:16px 0 0">您可以关闭此标签页并返回 Paseo</p><p style="font-size:12.5px;color:#80868B;line-height:1.6;margin:4px 0 0">You can close this tab and return to Paseo.</p></div></body></html>`;
  }

  private failureHtml(message: string): string {
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google 认证未完成</title></head><body style="font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#F8FAFD;color:#1F1F1F;margin:0"><div style="max-width:460px;background:#fff;border:1px solid #E0E3E7;border-radius:16px;padding:28px;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.05)"><div style="font-size:40px;line-height:1">⚠️</div><h1 style="font-size:18px;margin:14px 0 8px">Google 认证未完成</h1><p style="font-size:13px;color:#5F6368;line-height:1.6;margin:0">${escapeHtml(message)}</p><p style="font-size:12px;color:#80868B;margin:12px 0 0">请返回 Paseo 重试。</p></div></body></html>`;
  }

  private async exchangeLoopbackCode(session: LoopbackSession, code: string): Promise<void> {
    const form = new URLSearchParams({
      code,
      client_id: session.clientId,
      client_secret: session.clientSecret,
      code_verifier: session.codeVerifier,
      redirect_uri: session.redirectUri,
      grant_type: "authorization_code",
    }).toString();
    const resp = await httpRequest(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: form,
    });
    const tokenResp = JSON.parse(resp.body.toString("utf8")) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!tokenResp.access_token) {
      throw new Error("Google token response did not include an access token.");
    }

    let email: string | undefined;
    try {
      const infoResp = await httpRequest("https://www.googleapis.com/oauth2/v3/userinfo", {
        headers: { Authorization: `Bearer ${tokenResp.access_token}` },
      });
      const info = JSON.parse(infoResp.body.toString("utf8")) as { email?: unknown };
      if (typeof info.email === "string" && info.email.trim()) {
        email = info.email.trim();
      }
    } catch {
      // Email is best-effort metadata; token persistence must still succeed.
    }

    const paths = this.resolvePaths();
    const existing = await readJsonFile<OAuthTokenJson>(paths.oauthTokenPath);
    const refreshToken = tokenResp.refresh_token ?? existing?.refresh_token;
    const tokenData: OAuthTokenJson = {
      access_token: tokenResp.access_token,
      ...(refreshToken ? { refresh_token: refreshToken } : {}),
      expires_at: Date.now() + Number(tokenResp.expires_in ?? 3600) * 1000,
      ...(email ? { email } : {}),
    };
    await writeSecretJsonFile(paths.oauthTokenPath, tokenData);
    this.signedOut = false;
    this.invalidateCache();
    session.identity = email ?? "OAuth 2.0 User";
    session.error = null;
  }

  private async handleLoopbackRequest(
    session: LoopbackSession,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    let reqUrl: URL;
    try {
      reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      this.sendLoopbackHtml(res, 400, this.failureHtml("Invalid request."));
      return;
    }
    if (reqUrl.pathname !== "/oauth/callback") {
      this.sendLoopbackHtml(res, 404, this.failureHtml("Not found."));
      return;
    }

    const receivedState = reqUrl.searchParams.get("state") ?? "";
    if (!receivedState || receivedState !== session.state) {
      this.sendLoopbackHtml(res, 400, this.failureHtml("Invalid OAuth state. Request rejected."));
      return;
    }

    const oauthError = reqUrl.searchParams.get("error");
    if (oauthError) {
      session.status = "error";
      session.error = reqUrl.searchParams.get("error_description") || oauthError;
      session.identity = null;
      this.clearLoopbackTimer(session);
      this.sendLoopbackHtml(res, 200, this.failureHtml(session.error), () => {
        this.closeLoopbackServer(session);
      });
      return;
    }

    const code = (reqUrl.searchParams.get("code") ?? "").trim();
    if (!code) {
      session.status = "error";
      session.error = "Missing authorization code.";
      session.identity = null;
      this.clearLoopbackTimer(session);
      this.sendLoopbackHtml(res, 400, this.failureHtml(session.error), () => {
        this.closeLoopbackServer(session);
      });
      return;
    }

    try {
      await this.exchangeLoopbackCode(session, code);
      session.status = "completed";
      this.clearLoopbackTimer(session);
      this.sendLoopbackHtml(res, 200, this.successHtml(session.identity), () => {
        this.closeLoopbackServer(session);
      });
    } catch (error) {
      session.status = "error";
      session.error = error instanceof Error ? error.message : String(error);
      session.identity = null;
      this.clearLoopbackTimer(session);
      this.sendLoopbackHtml(res, 200, this.failureHtml(session.error), () => {
        this.closeLoopbackServer(session);
      });
    }
  }

  async startOAuthLoopback(): Promise<{
    sessionId: string;
    authUrl: string;
    redirectUri: string;
  }> {
    const paths = this.resolvePaths();
    const raw = await readJsonFile<OAuthClientJson>(paths.oauthClientPath);
    if (!raw) {
      throw new Error(`OAuth client JSON not found at ${paths.oauthClientPath}`);
    }
    const { clientId, clientSecret } = extractOAuthClient(raw);

    if (this.loopbackSession) {
      if (this.loopbackSession.status === "pending") {
        this.loopbackSession.status = "expired";
        this.loopbackSession.error = "Superseded by a new OAuth login session.";
      }
      this.closeLoopbackServer(this.loopbackSession);
      this.loopbackSession = null;
    }

    const sessionId = crypto.randomBytes(16).toString("hex");
    const state = crypto.randomBytes(24).toString("hex");
    const { codeVerifier, codeChallenge } = generatePkcePair();

    const session: LoopbackSession = {
      sessionId,
      status: "pending",
      identity: null,
      error: null,
      server: null,
      timeoutTimer: null,
      clientId,
      clientSecret,
      redirectUri: "",
      state,
      codeVerifier,
    };

    const server = http.createServer((req, res) => {
      void this.handleLoopbackRequest(session, req, res);
    });

    const rawPort = Number(this.getSettings().oauthLoopbackPort ?? 0);
    const requestedPort =
      Number.isInteger(rawPort) && rawPort >= 0 && rawPort <= 65535 ? rawPort : 0;

    await new Promise<void>((resolve, reject) => {
      const onError = (error: NodeJS.ErrnoException) => {
        server.removeListener("listening", onListening);
        if (error.code === "EADDRINUSE") {
          reject(
            new Error(
              `OAuth 回调端口 ${requestedPort} 已被占用，请关闭占用该端口的程序，或在设置中将 OAuth 回调端口改为 0（自动随机端口）。`,
            ),
          );
          return;
        }
        reject(error);
      };
      const onListening = () => {
        server.removeListener("error", onError);
        resolve();
      };
      server.once("error", onError);
      server.once("listening", onListening);
      server.listen(requestedPort, "127.0.0.1");
    });

    const address = server.address();
    if (!address || typeof address === "string") {
      try {
        server.close();
      } catch {}
      throw new Error("Unable to determine OAuth loopback server port.");
    }

    session.server = server;
    session.redirectUri = `http://127.0.0.1:${address.port}/oauth/callback`;
    const authUrl = buildOAuthLoopbackAuthUrl({
      clientId,
      redirectUri: session.redirectUri,
      state,
      codeChallenge,
    });

    session.timeoutTimer = setTimeout(() => {
      if (session.status !== "pending") return;
      session.status = "expired";
      session.error = "OAuth login timed out. Please try again.";
      session.identity = null;
      this.closeLoopbackServer(session);
    }, this.loopbackTimeoutMs);
    try {
      (session.timeoutTimer as NodeJS.Timeout & { unref?: () => void }).unref?.();
    } catch {}

    this.loopbackSession = session;
    return { sessionId, authUrl, redirectUri: session.redirectUri };
  }

  getOAuthLoopbackStatus(sessionId: string): OAuthLoopbackStatusResult {
    const session = this.loopbackSession;
    if (!session || session.sessionId !== sessionId) {
      return { status: "idle", identity: null, error: null };
    }
    return {
      status: session.status,
      identity: session.identity,
      error: session.error,
    };
  }

  async completeOAuthLoopbackManual(
    sessionId: string,
    callbackUrlOrCode: string,
  ): Promise<{ ok: boolean; identity: string | null; message: string }> {
    const session = this.loopbackSession;
    if (!session || session.sessionId !== sessionId) {
      throw new Error("OAuth 登录会话不存在或已失效，请重新发起登录。");
    }
    if (session.status !== "pending") {
      throw new Error("当前 OAuth 登录会话已结束，请重新发起登录。");
    }
    const code = parseLoopbackManualInput(callbackUrlOrCode, session.state);
    try {
      await this.exchangeLoopbackCode(session, code);
    } catch (error) {
      session.status = "error";
      session.error = error instanceof Error ? error.message : String(error);
      session.identity = null;
      this.closeLoopbackServer(session);
      throw error;
    }
    session.status = "completed";
    this.closeLoopbackServer(session);
    return {
      ok: true,
      identity: session.identity,
      message: session.identity
        ? `Google 登录成功：${session.identity}`
        : "Google 登录成功",
    };
  }

  cancelOAuthLoopback(): void {
    const session = this.loopbackSession;
    this.loopbackSession = null;
    if (session) {
      this.closeLoopbackServer(session);
      if (session.status === "pending") {
        session.status = "expired";
        session.error = "OAuth login cancelled.";
        session.identity = null;
      }
    }
  }

  async signOut(): Promise<void> {
    this.invalidateCache();
    this.signedOut = true;
    const paths = this.resolvePaths();
    try {
      await fs.rm(paths.oauthTokenPath, { force: true });
    } catch {
      // Token file may not exist; sign-out still revokes in-memory access.
    }
  }

  async resumeServiceAccount(): Promise<{
    accessToken: string;
    mode: "service_account" | "oauth2";
    identity: string;
  }> {
    this.signedOut = false;
    this.invalidateCache();
    const paths = this.resolvePaths();
    const sa = await readJsonFile<ServiceAccountJson>(paths.serviceAccountPath);
    if (!(sa && sa.type === "service_account" && sa.private_key && sa.client_email)) {
      throw new Error(
        `Service Account JSON not found or invalid at ${paths.serviceAccountPath}.`,
      );
    }
    return this.getAccessToken(true);
  }
}
