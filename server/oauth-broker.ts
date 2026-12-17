import crypto from "node:crypto";
import { createCodedError } from "../shared/errors";
import type { OAuthAuthStrategy } from "../shared/rpc";
import { httpRequest } from "./http-client";
import {
  generatePkcePair,
  resolveOAuthScopes,
  type OAuthLoopbackStatusResult,
  type OAuthScopeMode,
} from "./oauth-loopback";

export interface BrokerSignInResult {
  brokerUrl: string;
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  email: string;
  scopeMode: OAuthScopeMode;
  scopes: string[];
}

export interface OAuthBrokerStartResult {
  sessionId: string;
  authUrl: string;
  redirectUri: string;
  state: string;
  strategy: OAuthAuthStrategy;
}

export interface OAuthBrokerControllerOptions {
  timeoutMs?: number;
  onCompleted?: (result: BrokerSignInResult) => Promise<void> | void;
}

interface BrokerSession {
  sessionId: string;
  status: "pending" | "completed" | "error" | "expired";
  identity: string | null;
  error: string | null;
  brokerUrl: string;
  ticketId: string;
  ticketSecret: string;
  codeVerifier: string;
  scopeMode: OAuthScopeMode;
  scopes: string[];
  expiresAt: number;
  timeoutTimer: ReturnType<typeof setTimeout> | null;
}

interface BrokerJsonResponse {
  status: number;
  data: Record<string, unknown> | null;
  text: string;
}

const BROKER_TIMEOUT_MS = 5 * 60 * 1000;

function base64Url(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

export function validateBrokerUrl(raw: string): string {
  const trimmed = String(raw ?? "").trim();
  if (!trimmed) {
    throw createCodedError("ERR_OAUTH_BROKER_INVALID_URL");
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw createCodedError("ERR_OAUTH_BROKER_INVALID_URL");
  }
  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  if ((!isHttps && !isLocalHttp) || !parsed.hostname) {
    throw createCodedError("ERR_OAUTH_BROKER_INVALID_URL");
  }
  if (parsed.username || parsed.password) {
    throw createCodedError("ERR_OAUTH_BROKER_INVALID_URL");
  }
  const pathname = parsed.pathname.replace(/\/+$/g, "");
  return `${parsed.origin}${pathname}`;
}

function parseJsonBody(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function extractErrorDetail(data: Record<string, unknown> | null, text: string, status: number): string {
  if (data) {
    const errorCode = typeof data.error === "string" ? data.error.trim() : "";
    const description =
      typeof data.error_description === "string"
        ? data.error_description.trim()
        : typeof data.errorDescription === "string"
          ? data.errorDescription.trim()
          : "";
    if (errorCode && description && !description.toLowerCase().includes(errorCode.toLowerCase())) {
      return `${errorCode}: ${description}`;
    }
    if (description) return description;
    if (errorCode) return errorCode;
    if (typeof data.message === "string" && data.message.trim()) return data.message.trim();
  }
  const snippet = text.trim().slice(0, 300);
  return snippet || `HTTP ${status}`;
}

async function postBrokerJson(
  url: string,
  payload: Record<string, unknown>,
): Promise<BrokerJsonResponse> {
  let resp;
  try {
    resp = await httpRequest(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        Accept: "application/json",
      },
      body: JSON.stringify(payload),
      throwOnHttpError: false,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw createCodedError("ERR_OAUTH_BROKER_REQUEST_FAILED", { error: message });
  }
  const text = resp.body.toString("utf8");
  return { status: resp.status, data: parseJsonBody(text), text };
}

export class OAuthBrokerController {
  private session: BrokerSession | null = null;
  private readonly timeoutMs: number;

  constructor(private readonly options: OAuthBrokerControllerOptions = {}) {
    this.timeoutMs = options.timeoutMs ?? BROKER_TIMEOUT_MS;
  }

  private clearTimer(session: BrokerSession): void {
    if (session.timeoutTimer !== null) {
      clearTimeout(session.timeoutTimer);
      session.timeoutTimer = null;
    }
  }

  private clearSensitive(session: BrokerSession): void {
    session.ticketSecret = "";
    session.codeVerifier = "";
    session.ticketId = "";
  }

  private expireSession(session: BrokerSession, message?: string): void {
    session.status = "expired";
    session.error = message ?? createCodedError("ERR_OAUTH_SESSION_EXPIRED").message;
    session.identity = null;
    this.clearTimer(session);
    this.clearSensitive(session);
  }

  async start(input: {
    brokerUrl: string;
    scopeMode?: OAuthScopeMode;
    scopes?: string[];
  }): Promise<OAuthBrokerStartResult> {
    const brokerUrl = validateBrokerUrl(input.brokerUrl);
    const scopeMode: OAuthScopeMode = input.scopeMode === "minimal" ? "minimal" : "full";
    const scopes =
      Array.isArray(input.scopes) && input.scopes.length > 0
        ? [...input.scopes]
        : resolveOAuthScopes(scopeMode);
    const { codeVerifier, codeChallenge } = generatePkcePair();
    const ticketSecret = base64Url(crypto.randomBytes(32));
    const ticketSecretHash = crypto
      .createHash("sha256")
      .update(ticketSecret)
      .digest("hex");

    const response = await postBrokerJson(`${brokerUrl}/v1/google/ticket`, {
      ticketSecretHash,
      codeChallenge,
      scopeMode,
      scopes,
    });
    if (response.status < 200 || response.status >= 300) {
      throw createCodedError("ERR_OAUTH_BROKER_REQUEST_FAILED", {
        error: extractErrorDetail(response.data, response.text, response.status),
      });
    }
    const ticketId =
      typeof response.data?.ticketId === "string" ? response.data.ticketId.trim() : "";
    const authUrl =
      typeof response.data?.authUrl === "string" ? response.data.authUrl.trim() : "";
    if (!ticketId || !authUrl) {
      throw createCodedError("ERR_OAUTH_BROKER_REQUEST_FAILED", {
        error: "Invalid broker ticket response (missing ticketId or authUrl).",
      });
    }
    const redirectUri =
      typeof response.data?.redirectUri === "string" && response.data.redirectUri.trim()
        ? response.data.redirectUri.trim()
        : `${brokerUrl}/v1/google/callback`;

    if (this.session) {
      this.clearTimer(this.session);
      this.clearSensitive(this.session);
      if (this.session.status === "pending") {
        this.session.status = "expired";
        this.session.error = "Superseded by a new OAuth login session.";
      }
      this.session = null;
    }

    const sessionId = crypto.randomBytes(16).toString("hex");
    const session: BrokerSession = {
      sessionId,
      status: "pending",
      identity: null,
      error: null,
      brokerUrl,
      ticketId,
      ticketSecret,
      codeVerifier,
      scopeMode,
      scopes,
      expiresAt: Date.now() + this.timeoutMs,
      timeoutTimer: null,
    };

    session.timeoutTimer = setTimeout(() => {
      if (session.status !== "pending") return;
      this.expireSession(session);
    }, this.timeoutMs);
    try {
      (session.timeoutTimer as NodeJS.Timeout & { unref?: () => void }).unref?.();
    } catch {}

    this.session = session;
    return {
      sessionId,
      authUrl,
      redirectUri,
      state: ticketId,
      strategy: "broker",
    };
  }

  hasSession(sessionId: string): boolean {
    return this.session?.sessionId === sessionId;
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

  async poll(sessionId: string): Promise<OAuthLoopbackStatusResult> {
    const session = this.session;
    if (!session || session.sessionId !== sessionId) {
      return { status: "idle", identity: null, error: null };
    }
    if (session.status !== "pending") {
      return {
        status: session.status,
        identity: session.identity,
        error: session.error,
      };
    }
    if (Date.now() >= session.expiresAt) {
      this.expireSession(session);
      return { status: "expired", identity: null, error: session.error };
    }

    const ticketSecret = session.ticketSecret;
    const codeVerifier = session.codeVerifier;
    const ticketId = session.ticketId;
    const response = await postBrokerJson(`${session.brokerUrl}/v1/google/claim`, {
      ticketId,
      ticketSecret,
      codeVerifier,
    });

    if (response.status === 404 || response.status === 410) {
      this.expireSession(session);
      return { status: "expired", identity: null, error: session.error };
    }

    const status = typeof response.data?.status === "string" ? response.data.status : "";
    if (status === "expired") {
      this.expireSession(
        session,
        typeof response.data?.error === "string" && response.data.error.trim()
          ? response.data.error.trim()
          : undefined,
      );
      return { status: "expired", identity: null, error: session.error };
    }
    if (status === "error") {
      session.status = "error";
      session.identity = null;
      session.error =
        typeof response.data?.error === "string" && response.data.error.trim()
          ? response.data.error.trim()
          : "OAuth broker sign-in failed.";
      this.clearTimer(session);
      this.clearSensitive(session);
      return { status: "error", identity: null, error: session.error };
    }
    if (response.status < 200 || response.status >= 300) {
      throw createCodedError("ERR_OAUTH_BROKER_REQUEST_FAILED", {
        error: extractErrorDetail(response.data, response.text, response.status),
      });
    }
    if (status === "pending") {
      return { status: "pending", identity: null, error: null };
    }
    if (status !== "completed") {
      throw createCodedError("ERR_OAUTH_BROKER_REQUEST_FAILED", {
        error: "Unexpected broker claim status.",
      });
    }

    const accessToken =
      typeof response.data?.accessToken === "string" ? response.data.accessToken : "";
    if (!accessToken) {
      throw createCodedError("ERR_OAUTH_BROKER_REQUEST_FAILED", {
        error: "Broker claim response did not include an access token.",
      });
    }
    const refreshToken =
      typeof response.data?.refreshToken === "string" ? response.data.refreshToken : "";
    const email =
      typeof response.data?.email === "string" && response.data.email.trim()
        ? response.data.email.trim()
        : "OAuth 2.0 User";
    const expiresInRaw = Number(response.data?.expiresIn ?? 3600);
    const expiresIn = Number.isFinite(expiresInRaw) && expiresInRaw > 0 ? expiresInRaw : 3600;
    const resolvedScopeMode: OAuthScopeMode =
      response.data?.scopeMode === "minimal" || response.data?.scopeMode === "full"
        ? response.data.scopeMode
        : session.scopeMode;
    const resolvedScopes = Array.isArray(response.data?.scopes)
      ? response.data.scopes.filter((scope): scope is string => typeof scope === "string")
      : [];
    const scopes = resolvedScopes.length > 0 ? resolvedScopes : session.scopes;

    try {
      await this.options.onCompleted?.({
        brokerUrl: session.brokerUrl,
        accessToken,
        refreshToken,
        expiresIn,
        email,
        scopeMode: resolvedScopeMode,
        scopes,
      });
    } catch (error) {
      session.status = "error";
      session.identity = null;
      session.error = error instanceof Error ? error.message : String(error);
      this.clearTimer(session);
      this.clearSensitive(session);
      throw error;
    }

    session.status = "completed";
    session.identity = email;
    session.error = null;
    this.clearTimer(session);
    this.clearSensitive(session);
    return { status: "completed", identity: email, error: null };
  }

  cancel(): void {
    const session = this.session;
    if (!session) return;
    this.clearTimer(session);
    this.clearSensitive(session);
    if (session.status === "pending") {
      session.status = "expired";
      session.error = "OAuth login cancelled.";
      session.identity = null;
    }
    this.session = null;
  }
}

export async function refreshBrokerAccessToken(input: {
  brokerUrl: string;
  refreshToken: string;
}): Promise<{
  accessToken: string;
  expiresIn: number;
  refreshToken?: string;
}> {
  const brokerUrl = validateBrokerUrl(input.brokerUrl);
  const response = await postBrokerJson(`${brokerUrl}/v1/google/refresh`, {
    refreshToken: input.refreshToken,
  });
  if (response.status < 200 || response.status >= 300) {
    throw createCodedError("ERR_OAUTH_BROKER_REQUEST_FAILED", {
      error: extractErrorDetail(response.data, response.text, response.status),
    });
  }
  const accessToken =
    typeof response.data?.accessToken === "string"
      ? response.data.accessToken
      : typeof response.data?.access_token === "string"
        ? response.data.access_token
        : "";
  if (!accessToken) {
    throw createCodedError("ERR_OAUTH_BROKER_REQUEST_FAILED", {
      error: "Broker refresh response did not include an access token.",
    });
  }
  const expiresRaw = Number(response.data?.expiresIn ?? response.data?.expires_in ?? 3600);
  const expiresIn = Number.isFinite(expiresRaw) && expiresRaw > 0 ? expiresRaw : 3600;
  const refreshTokenRaw =
    response.data?.refreshToken ?? response.data?.refresh_token;
  return {
    accessToken,
    expiresIn,
    ...(typeof refreshTokenRaw === "string" && refreshTokenRaw
      ? { refreshToken: refreshTokenRaw }
      : {}),
  };
}
