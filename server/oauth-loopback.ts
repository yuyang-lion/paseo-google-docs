import crypto from "node:crypto";
import http from "node:http";
import { createCodedError } from "../shared/errors";
import type { OAuthAuthStrategy } from "../shared/rpc";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";

export const GOOGLE_OAUTH_SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/presentations",
  "https://www.googleapis.com/auth/userinfo.email",
];

export const GOOGLE_OAUTH_MINIMAL_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/userinfo.email",
];

export type OAuthScopeMode = "full" | "minimal";

export function resolveOAuthScopes(scopeMode: OAuthScopeMode = "full"): string[] {
  return scopeMode === "minimal" ? [...GOOGLE_OAUTH_MINIMAL_SCOPES] : [...GOOGLE_OAUTH_SCOPES];
}

export function validateOAuthCallbackUrl(raw: string): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) {
    throw createCodedError("ERR_OAUTH_CALLBACK_URL_INVALID");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw createCodedError("ERR_OAUTH_CALLBACK_URL_INVALID");
  }
  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  if ((!isHttps && !isLocalHttp) || !parsed.hostname || parsed.username || parsed.password) {
    throw createCodedError("ERR_OAUTH_CALLBACK_URL_INVALID");
  }
  return trimmed;
}

export type OAuthLoopbackStatus = "pending" | "completed" | "error" | "expired" | "idle";

export interface OAuthLoopbackStatusResult {
  status: OAuthLoopbackStatus;
  identity: string | null;
  error: string | null;
}

export interface OAuthLoopbackExchangeInput {
  code: string;
  codeVerifier: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
  scopeMode?: OAuthScopeMode;
}

export interface OAuthLoopbackControllerOptions {
  timeoutMs?: number;
  getPort?: () => number;
  resolveClient: () => Promise<{ clientId: string; clientSecret: string }>;
  exchangeCode: (input: OAuthLoopbackExchangeInput) => Promise<{ identity: string | null }>;
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function generatePkcePair(): { codeVerifier: string; codeChallenge: string } {
  const codeVerifier = base64Url(crypto.randomBytes(32));
  const codeChallenge = base64Url(crypto.createHash("sha256").update(codeVerifier).digest());
  return { codeVerifier, codeChallenge };
}

export function parseLoopbackManualInput(raw: string, expectedState: string): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) {
    throw createCodedError("ERR_OAUTH_CALLBACK_EMPTY");
  }
  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw createCodedError("ERR_OAUTH_CALLBACK_INVALID_URL");
    }
    const oauthError = parsed.searchParams.get("error");
    if (oauthError) {
      const description = parsed.searchParams.get("error_description");
      throw createCodedError("ERR_OAUTH_PROVIDER_ERROR", {
        error: description || oauthError,
      });
    }
    if (parsed.searchParams.has("state") && parsed.searchParams.get("state") !== expectedState) {
      throw createCodedError("ERR_OAUTH_STATE_MISMATCH");
    }
    const code = (parsed.searchParams.get("code") ?? "").trim();
    if (!code) {
      throw createCodedError("ERR_OAUTH_CODE_MISSING");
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
  scopes?: string[];
}): string {
  const params = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: (input.scopes ?? GOOGLE_OAUTH_SCOPES).join(" "),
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
  scopes: string[];
  scopeMode: OAuthScopeMode;
}

export class OAuthLoopbackController {
  private session: LoopbackSession | null = null;
  private readonly timeoutMs: number;

  constructor(private readonly options: OAuthLoopbackControllerOptions) {
    this.timeoutMs = options.timeoutMs ?? OAUTH_LOOPBACK_TIMEOUT_MS;
  }

  private clearTimer(session: LoopbackSession): void {
    if (session.timeoutTimer !== null) {
      clearTimeout(session.timeoutTimer);
      session.timeoutTimer = null;
    }
  }

  private closeServer(session: LoopbackSession): void {
    this.clearTimer(session);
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

  private sendHtml(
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

  failureHtml(message: string): string {
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Google 认证未完成 / Sign-in not completed</title></head><body style="font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#F8FAFD;color:#1F1F1F;margin:0"><div style="max-width:460px;background:#fff;border:1px solid #E0E3E7;border-radius:16px;padding:28px;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.05)"><div style="font-size:40px;line-height:1">⚠️</div><h1 style="font-size:20px;margin:14px 0 4px">Google 认证未完成</h1><h2 style="font-size:15px;font-weight:500;color:#5F6368;margin:0 0 12px">Sign-in not completed</h2><p style="font-size:13px;color:#5F6368;line-height:1.6;margin:0;word-break:break-word">${escapeHtml(message)}</p><p style="font-size:13px;color:#5F6368;line-height:1.6;margin:16px 0 0">请返回 Paseo 重试。</p><p style="font-size:12.5px;color:#80868B;line-height:1.6;margin:4px 0 0">Return to Paseo and try again.</p></div></body></html>`;
  }

  private async exchangeSessionCode(session: LoopbackSession, code: string): Promise<void> {
    const result = await this.options.exchangeCode({
      code,
      codeVerifier: session.codeVerifier,
      redirectUri: session.redirectUri,
      clientId: session.clientId,
      clientSecret: session.clientSecret,
      scopeMode: session.scopeMode,
    });
    session.identity = result.identity ?? "OAuth 2.0 User";
    session.error = null;
  }

  private async handleRequest(
    session: LoopbackSession,
    req: http.IncomingMessage,
    res: http.ServerResponse,
  ): Promise<void> {
    let reqUrl: URL;
    try {
      reqUrl = new URL(req.url ?? "/", "http://127.0.0.1");
    } catch {
      this.sendHtml(res, 400, this.failureHtml("Invalid request."));
      return;
    }
    let expectedPath = "/oauth/callback";
    try {
      expectedPath = new URL(session.redirectUri).pathname || "/";
    } catch {
      expectedPath = "/oauth/callback";
    }
    if (reqUrl.pathname !== expectedPath) {
      this.sendHtml(res, 404, this.failureHtml("Not found."));
      return;
    }

    const receivedState = reqUrl.searchParams.get("state") ?? "";
    if (!receivedState || receivedState !== session.state) {
      this.sendHtml(res, 400, this.failureHtml("Invalid OAuth state. Request rejected."));
      return;
    }

    const oauthError = reqUrl.searchParams.get("error");
    if (oauthError) {
      session.status = "error";
      session.error = reqUrl.searchParams.get("error_description") || oauthError;
      session.identity = null;
      this.clearTimer(session);
      this.sendHtml(res, 200, this.failureHtml(session.error), () => {
        this.closeServer(session);
      });
      return;
    }

    const code = (reqUrl.searchParams.get("code") ?? "").trim();
    if (!code) {
      session.status = "error";
      session.error = createCodedError("ERR_OAUTH_CODE_MISSING").message;
      session.identity = null;
      this.clearTimer(session);
      this.sendHtml(res, 400, this.failureHtml(session.error), () => {
        this.closeServer(session);
      });
      return;
    }

    try {
      await this.exchangeSessionCode(session, code);
      session.status = "completed";
      this.clearTimer(session);
      this.sendHtml(res, 200, this.successHtml(session.identity), () => {
        this.closeServer(session);
      });
    } catch (error) {
      session.status = "error";
      session.error = error instanceof Error ? error.message : String(error);
      session.identity = null;
      this.clearTimer(session);
      this.sendHtml(res, 200, this.failureHtml(session.error), () => {
        this.closeServer(session);
      });
    }
  }

  async start(options: {
    scopeMode?: OAuthScopeMode;
    scopes?: string[];
    customRedirectUri?: string;
  } = {}): Promise<{
    sessionId: string;
    authUrl: string;
    redirectUri: string;
    state: string;
    strategy: OAuthAuthStrategy;
  }> {
    const customRedirectUri =
      options.customRedirectUri && options.customRedirectUri.trim()
        ? validateOAuthCallbackUrl(options.customRedirectUri)
        : "";
    const { clientId, clientSecret } = await this.options.resolveClient();
    const scopeMode: OAuthScopeMode = options.scopeMode === "minimal" ? "minimal" : "full";
    const scopes =
      Array.isArray(options.scopes) && options.scopes.length > 0
        ? [...options.scopes]
        : resolveOAuthScopes(scopeMode);

    if (this.session) {
      if (this.session.status === "pending") {
        this.session.status = "expired";
        this.session.error = "Superseded by a new OAuth login session.";
      }
      this.closeServer(this.session);
      this.session = null;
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
      scopes,
      scopeMode,
    };

    const server = http.createServer((req, res) => {
      void this.handleRequest(session, req, res);
    });

    const rawPort = Number(this.options.getPort?.() ?? 0);
    const requestedPort =
      Number.isInteger(rawPort) && rawPort >= 0 && rawPort <= 65535 ? rawPort : 0;

    await new Promise<void>((resolve, reject) => {
      const onError = (error: NodeJS.ErrnoException) => {
        server.removeListener("listening", onListening);
        if (error.code === "EADDRINUSE") {
          reject(
            createCodedError("ERR_OAUTH_PORT_IN_USE", { port: requestedPort }),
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
      throw createCodedError("ERR_OAUTH_PORT_UNKNOWN");
    }

    session.server = server;
    session.redirectUri =
      customRedirectUri || `http://127.0.0.1:${address.port}/oauth/callback`;
    const strategy: OAuthAuthStrategy = customRedirectUri ? "custom_callback" : "loopback";
    const authUrl = buildOAuthLoopbackAuthUrl({
      clientId,
      redirectUri: session.redirectUri,
      state,
      codeChallenge,
      scopes,
    });

    session.timeoutTimer = setTimeout(() => {
      if (session.status !== "pending") return;
      session.status = "expired";
      session.error = "OAuth login timed out. Please try again.";
      session.identity = null;
      this.closeServer(session);
    }, this.timeoutMs);
    try {
      (session.timeoutTimer as NodeJS.Timeout & { unref?: () => void }).unref?.();
    } catch {}

    this.session = session;
    return {
      sessionId,
      authUrl,
      redirectUri: session.redirectUri,
      state,
      strategy,
    };
  }

  async startSession(options: {
    scopeMode?: OAuthScopeMode;
    scopes?: string[];
    customRedirectUri?: string;
  } = {}): Promise<{
    sessionId: string;
    authUrl: string;
    redirectUri: string;
    state: string;
    strategy: OAuthAuthStrategy;
  }> {
    return this.start(options);
  }

  getStatus(sessionId: string): OAuthLoopbackStatusResult {
    const session = this.session;
    if (!session || session.sessionId !== sessionId) {
      return { status: "idle", identity: null, error: null };
    }
    return {
      status: session.status,
      identity: session.identity,
      error: session.error,
    };
  }

  async completeManual(
    sessionId: string,
    callbackUrlOrCode: string,
  ): Promise<{ ok: boolean; identity: string | null; message: string }> {
    const session = this.session;
    if (!session || session.sessionId !== sessionId) {
      throw createCodedError("ERR_OAUTH_SESSION_EXPIRED");
    }
    if (session.status !== "pending") {
      throw createCodedError("ERR_OAUTH_SESSION_ENDED");
    }
    const code = parseLoopbackManualInput(callbackUrlOrCode, session.state);
    try {
      await this.exchangeSessionCode(session, code);
    } catch (error) {
      session.status = "error";
      session.error = error instanceof Error ? error.message : String(error);
      session.identity = null;
      this.closeServer(session);
      throw error;
    }
    session.status = "completed";
    this.closeServer(session);
    return {
      ok: true,
      identity: session.identity,
      message: session.identity
        ? `Signed in to Google: ${session.identity}`
        : "Signed in to Google successfully",
    };
  }

  cancel(): void {
    const session = this.session;
    this.session = null;
    if (session) {
      this.closeServer(session);
      if (session.status === "pending") {
        session.status = "expired";
        session.error = "OAuth login cancelled.";
        session.identity = null;
      }
    }
  }
}
