export interface BrokerHttpRequest {
  method?: string;
  url?: string;
  path?: string;
  headers?: Record<string, string | undefined>;
  body?: string;
}

export interface BrokerHttpResponse {
  status: number;
  headers: Record<string, string>;
  body: string;
}

export interface BrokerFetchResponse {
  ok?: boolean;
  status: number;
  text?: () => Promise<string>;
  json?: () => Promise<unknown>;
}

export type BrokerFetch = (
  url: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<BrokerFetchResponse>;

export interface BrokerConfig {
  clientId: string;
  clientSecret: string;
  publicUrl: string;
  redirectUri?: string;
  fetchImpl?: BrokerFetch;
  now?: () => number;
  ticketTtlMs?: number;
  codeTtlMs?: number;
}

export interface BrokerTicket {
  ticketId: string;
  ticketSecretHash: string;
  codeChallenge: string;
  scopeMode: "full" | "minimal";
  scopes: string[];
  createdAt: number;
  expiresAt: number;
  code?: string;
  oauthError?: string;
  codeExpiresAt?: number;
}

export interface TicketStore {
  get(ticketId: string): BrokerTicket | undefined | Promise<BrokerTicket | undefined>;
  set(ticket: BrokerTicket): void | Promise<void>;
  delete(ticketId: string): void | Promise<void>;
}

export class MemoryTicketStore implements TicketStore {
  private readonly tickets = new Map<string, BrokerTicket>();

  constructor(private readonly now: () => number = () => Date.now()) {}

  private prune(): void {
    const current = this.now();
    for (const [ticketId, ticket] of this.tickets) {
      if (ticket.expiresAt <= current) this.tickets.delete(ticketId);
    }
  }

  get(ticketId: string): BrokerTicket | undefined {
    this.prune();
    return this.tickets.get(ticketId);
  }

  set(ticket: BrokerTicket): void {
    this.prune();
    this.tickets.set(ticket.ticketId, ticket);
  }

  delete(ticketId: string): void {
    this.tickets.delete(ticketId);
  }

  size(): number {
    this.prune();
    return this.tickets.size;
  }
}

interface SubtleCryptoLike {
  digest(algorithm: string, data: Uint8Array): Promise<ArrayBuffer>;
}

interface CryptoLike {
  getRandomValues?: (array: Uint8Array) => Uint8Array;
  subtle?: SubtleCryptoLike;
}

function getCryptoApi(): CryptoLike {
  const cryptoApi = (globalThis as unknown as { crypto?: CryptoLike }).crypto;
  if (!cryptoApi) throw new Error("Web Crypto API is unavailable.");
  return cryptoApi;
}

function utf8Encode(input: string): Uint8Array {
  const Encoder = (
    globalThis as unknown as {
      TextEncoder?: new () => { encode(value: string): Uint8Array };
    }
  ).TextEncoder;
  if (Encoder) return new Encoder().encode(input);
  const bytes: number[] = [];
  for (let i = 0; i < input.length; i += 1) {
    let code = input.charCodeAt(i);
    if (code < 0x80) {
      bytes.push(code);
    } else if (code < 0x800) {
      bytes.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
    } else if (code >= 0xd800 && code <= 0xdbff && i + 1 < input.length) {
      const next = input.charCodeAt(i + 1);
      code = 0x10000 + ((code - 0xd800) << 10) + (next - 0xdc00);
      i += 1;
      bytes.push(
        0xf0 | (code >> 18),
        0x80 | ((code >> 12) & 0x3f),
        0x80 | ((code >> 6) & 0x3f),
        0x80 | (code & 0x3f),
      );
    } else {
      bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
    }
  }
  return new Uint8Array(bytes);
}

function toHex(bytes: Uint8Array): string {
  let out = "";
  for (const byte of bytes) out += byte.toString(16).padStart(2, "0");
  return out;
}

function toBase64Url(bytes: Uint8Array): string {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] ?? 0;
    const b1 = bytes[i + 1] ?? 0;
    const b2 = bytes[i + 2] ?? 0;
    out += alphabet[b0 >> 2];
    out += alphabet[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += alphabet[((b1 & 15) << 2) | (b2 >> 6)];
    if (i + 2 < bytes.length) out += alphabet[b2 & 63];
  }
  return out;
}

async function sha256Bytes(input: string | Uint8Array): Promise<Uint8Array> {
  const subtle = getCryptoApi().subtle;
  if (!subtle) throw new Error("Web Crypto subtle API is unavailable.");
  const data = typeof input === "string" ? utf8Encode(input) : input;
  const digest = await subtle.digest("SHA-256", data);
  return new Uint8Array(digest);
}

async function sha256Hex(input: string): Promise<string> {
  return toHex(await sha256Bytes(input));
}

function randomHex(byteLength: number): string {
  const cryptoApi = getCryptoApi();
  const bytes = new Uint8Array(byteLength);
  if (cryptoApi.getRandomValues) {
    cryptoApi.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return toHex(bytes);
}

function constantTimeEqual(a: string, b: string): boolean {
  const max = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < max; i += 1) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function parseJson(text: string): Record<string, unknown> | null {
  try {
    const parsed = JSON.parse(text) as unknown;
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function jsonResponse(status: number, payload: unknown): BrokerHttpResponse {
  return {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
    body: JSON.stringify(payload),
  };
}

function htmlResponse(status: number, html: string): BrokerHttpResponse {
  return {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
      "X-Content-Type-Options": "nosniff",
    },
    body: html,
  };
}

function successHtml(): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>✓ 登录成功 / Signed in successfully</title></head><body style="font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#F8FAFD;color:#1F1F1F;margin:0"><div style="max-width:460px;background:#fff;border:1px solid #E0E3E7;border-radius:16px;padding:28px;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.05)"><div style="width:64px;height:64px;border-radius:32px;background:#E6F4EA;color:#0F9D58;font-size:38px;line-height:64px;font-weight:700;margin:0 auto 14px">✓</div><h1 style="font-size:20px;margin:0 0 4px">登录成功</h1><h2 style="font-size:15px;font-weight:500;color:#5F6368;margin:0">Signed in successfully</h2><p style="font-size:13px;color:#5F6368;line-height:1.6;margin:16px 0 0">您可以关闭此标签页并返回 Paseo 完成登录</p><p style="font-size:12.5px;color:#80868B;line-height:1.6;margin:4px 0 0">You can close this tab and return to Paseo to finish sign-in.</p></div></body></html>`;
}

function failureHtml(message: string): string {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>⚠️ 认证未完成 / Sign-in not completed</title></head><body style="font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;display:flex;min-height:100vh;align-items:center;justify-content:center;background:#F8FAFD;color:#1F1F1F;margin:0"><div style="max-width:460px;background:#fff;border:1px solid #E0E3E7;border-radius:16px;padding:28px;text-align:center;box-shadow:0 2px 10px rgba(0,0,0,.05)"><div style="font-size:40px;line-height:1">⚠️</div><h1 style="font-size:20px;margin:14px 0 4px">认证未完成</h1><h2 style="font-size:15px;font-weight:500;color:#5F6368;margin:0 0 12px">Sign-in not completed</h2><p style="font-size:13px;color:#5F6368;line-height:1.6;margin:0;word-break:break-word">${escapeHtml(message)}</p><p style="font-size:13px;color:#5F6368;line-height:1.6;margin:16px 0 0">请返回 Paseo 重试。</p><p style="font-size:12.5px;color:#80868B;line-height:1.6;margin:4px 0 0">Return to Paseo and try again.</p></div></body></html>`;
}

const FULL_SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/documents",
  "https://www.googleapis.com/auth/spreadsheets",
  "https://www.googleapis.com/auth/presentations",
  "https://www.googleapis.com/auth/userinfo.email",
];

const MINIMAL_SCOPES = [
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/userinfo.email",
];

const ALLOWED_SCOPES = new Set<string>([...FULL_SCOPES, ...MINIMAL_SCOPES]);

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";
const DEFAULT_TICKET_TTL_MS = 5 * 60 * 1000;
const DEFAULT_CODE_TTL_MS = 60 * 1000;

function parseRequestUrl(request: BrokerHttpRequest): URL {
  const raw = request.url || request.path || "/";
  return new URL(raw, "http://broker.local");
}

async function readResponseBody(response: BrokerFetchResponse): Promise<{
  data: Record<string, unknown> | null;
  text: string;
}> {
  let text = "";
  if (typeof response.text === "function") {
    try {
      text = await response.text();
    } catch {
      text = "";
    }
  }
  if (text) {
    return { data: parseJson(text), text };
  }
  if (typeof response.json === "function") {
    try {
      const parsed = await response.json();
      return {
        data: isRecord(parsed) ? parsed : null,
        text: parsed === undefined ? "" : JSON.stringify(parsed),
      };
    } catch {
      return { data: null, text: "" };
    }
  }
  return { data: null, text };
}

function responseOk(response: BrokerFetchResponse): boolean {
  if (typeof response.ok === "boolean") return response.ok;
  return response.status >= 200 && response.status < 300;
}

function normalizePublicUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/g, "");
  if (!trimmed) throw new Error("OAuth broker config requires publicUrl.");
  return trimmed;
}

export function createOAuthBrokerHandler(
  config: BrokerConfig,
  store: TicketStore = new MemoryTicketStore(),
): (request: BrokerHttpRequest) => Promise<BrokerHttpResponse> {
  const clientId = config.clientId.trim();
  const clientSecret = config.clientSecret.trim();
  const publicUrl = normalizePublicUrl(config.publicUrl);
  if (!clientId || !clientSecret) {
    throw new Error("OAuth broker config requires clientId and clientSecret.");
  }
  const redirectUri =
    config.redirectUri?.trim() || `${publicUrl}/v1/google/callback`;
  const now = config.now ?? (() => Date.now());
  const ticketTtlMs = config.ticketTtlMs ?? DEFAULT_TICKET_TTL_MS;
  const codeTtlMs = config.codeTtlMs ?? DEFAULT_CODE_TTL_MS;
  const fetchImpl: BrokerFetch =
    config.fetchImpl ??
    ((globalThis as unknown as { fetch?: BrokerFetch }).fetch?.bind(globalThis) as BrokerFetch);

  const requireFetch = (): BrokerFetch => {
    if (typeof fetchImpl !== "function") {
      throw new Error("Fetch API is unavailable.");
    }
    return fetchImpl;
  };

  async function handleTicket(request: BrokerHttpRequest): Promise<BrokerHttpResponse> {
    const body = parseJson(request.body ?? "");
    if (!body) return jsonResponse(400, { error: "invalid_json" });
    const ticketSecretHash =
      typeof body.ticketSecretHash === "string" ? body.ticketSecretHash.trim() : "";
    const codeChallenge =
      typeof body.codeChallenge === "string" ? body.codeChallenge.trim() : "";
    if (!/^[0-9a-f]{64}$/i.test(ticketSecretHash)) {
      return jsonResponse(400, { error: "invalid_ticket_secret_hash" });
    }
    if (!codeChallenge) {
      return jsonResponse(400, { error: "missing_code_challenge" });
    }
    const scopeMode: "full" | "minimal" =
      body.scopeMode === "minimal" ? "minimal" : "full";
    const scopesInput = Array.isArray(body.scopes)
      ? body.scopes
          .filter((scope): scope is string => typeof scope === "string")
          .map((scope) => scope.trim())
          .filter((scope) => scope.length > 0)
      : [];
    if (scopesInput.some((scope) => !ALLOWED_SCOPES.has(scope))) {
      return jsonResponse(400, { error: "invalid_scope" });
    }
    const scopes =
      scopesInput.length > 0
        ? scopesInput
        : [...(scopeMode === "minimal" ? MINIMAL_SCOPES : FULL_SCOPES)];

    const ticketId = randomHex(16);
    const createdAt = now();
    const ticket: BrokerTicket = {
      ticketId,
      ticketSecretHash: ticketSecretHash.toLowerCase(),
      codeChallenge,
      scopeMode,
      scopes,
      createdAt,
      expiresAt: createdAt + ticketTtlMs,
    };
    await store.set(ticket);

    const authParams = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: scopes.join(" "),
      access_type: "offline",
      prompt: "consent",
      state: ticketId,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
    });
    return jsonResponse(200, {
      ticketId,
      authUrl: `${GOOGLE_AUTH_URL}?${authParams.toString()}`,
      redirectUri,
      expiresIn: Math.ceil(ticketTtlMs / 1000),
    });
  }

  async function handleCallback(request: BrokerHttpRequest): Promise<BrokerHttpResponse> {
    const url = parseRequestUrl(request);
    const state = (url.searchParams.get("state") ?? "").trim();
    const ticket = state ? await store.get(state) : undefined;
    const current = now();
    if (!state || !ticket) {
      return htmlResponse(400, failureHtml("Invalid OAuth state. Request rejected."));
    }
    if (ticket.expiresAt <= current) {
      await store.delete(state);
      return htmlResponse(400, failureHtml("OAuth session expired. Please sign in again."));
    }
    const oauthError = (url.searchParams.get("error") ?? "").trim();
    if (oauthError) {
      const description = (url.searchParams.get("error_description") ?? "").trim();
      const detail = description || oauthError;
      await store.set({
        ...ticket,
        oauthError: detail,
        code: undefined,
        codeExpiresAt: undefined,
      });
      return htmlResponse(200, failureHtml(detail));
    }
    const code = (url.searchParams.get("code") ?? "").trim();
    if (!code) {
      return htmlResponse(400, failureHtml("Missing authorization code."));
    }
    await store.set({
      ...ticket,
      code,
      codeExpiresAt: current + codeTtlMs,
      oauthError: undefined,
    });
    return htmlResponse(200, successHtml());
  }

  async function handleClaim(request: BrokerHttpRequest): Promise<BrokerHttpResponse> {
    const body = parseJson(request.body ?? "");
    if (!body) return jsonResponse(400, { error: "invalid_json" });
    const ticketId = typeof body.ticketId === "string" ? body.ticketId.trim() : "";
    const ticketSecret =
      typeof body.ticketSecret === "string" ? body.ticketSecret.trim() : "";
    const codeVerifier =
      typeof body.codeVerifier === "string" ? body.codeVerifier.trim() : "";
    if (!ticketId || !ticketSecret || !codeVerifier) {
      return jsonResponse(400, { error: "invalid_request" });
    }
    const ticket = await store.get(ticketId);
    const current = now();
    if (!ticket) {
      return jsonResponse(404, { status: "expired", error: "ticket_not_found" });
    }
    if (ticket.expiresAt <= current) {
      await store.delete(ticketId);
      return jsonResponse(410, { status: "expired", error: "ticket_expired" });
    }
    const secretHash = await sha256Hex(ticketSecret);
    if (!constantTimeEqual(secretHash.toLowerCase(), ticket.ticketSecretHash.toLowerCase())) {
      return jsonResponse(403, { error: "invalid_ticket_secret" });
    }
    if (ticket.oauthError) {
      await store.delete(ticketId);
      return jsonResponse(200, { status: "error", error: ticket.oauthError });
    }
    if (!ticket.code) {
      return jsonResponse(200, { status: "pending" });
    }
    if (ticket.codeExpiresAt !== undefined && ticket.codeExpiresAt <= current) {
      await store.delete(ticketId);
      return jsonResponse(410, { status: "expired", error: "code_expired" });
    }

    // Atomically consume the ticket before any network I/O (single-use, no replay).
    await store.delete(ticketId);

    const fetchFn = requireFetch();
    let tokenResponse: BrokerFetchResponse;
    try {
      const form = new URLSearchParams({
        code: ticket.code,
        client_id: clientId,
        client_secret: clientSecret,
        code_verifier: codeVerifier,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      });
      tokenResponse = await fetchFn(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form.toString(),
      });
    } catch (error) {
      return jsonResponse(502, {
        status: "error",
        error: error instanceof Error ? error.message : "token_exchange_failed",
      });
    }
    const tokenBody = await readResponseBody(tokenResponse);
    if (!responseOk(tokenResponse)) {
      const detail =
        (typeof tokenBody.data?.error_description === "string"
          ? tokenBody.data.error_description
          : "") ||
        (typeof tokenBody.data?.error === "string" ? tokenBody.data.error : "") ||
        tokenBody.text.slice(0, 200) ||
        "token_exchange_failed";
      return jsonResponse(400, { status: "error", error: detail });
    }
    const accessToken =
      typeof tokenBody.data?.access_token === "string" ? tokenBody.data.access_token : "";
    if (!accessToken) {
      return jsonResponse(502, { status: "error", error: "missing_access_token" });
    }
    const refreshToken =
      typeof tokenBody.data?.refresh_token === "string" ? tokenBody.data.refresh_token : "";
    const expiresRaw = Number(tokenBody.data?.expires_in ?? 3600);
    const expiresIn = Number.isFinite(expiresRaw) && expiresRaw > 0 ? expiresRaw : 3600;

    let email: string | null = null;
    try {
      const userInfoResponse = await fetchFn(GOOGLE_USERINFO_URL, {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}`, Accept: "application/json" },
      });
      const userInfoBody = await readResponseBody(userInfoResponse);
      if (responseOk(userInfoResponse) && typeof userInfoBody.data?.email === "string") {
        email = userInfoBody.data.email.trim() || null;
      }
    } catch {
      email = null;
    }

    return jsonResponse(200, {
      status: "completed",
      accessToken,
      refreshToken,
      expiresIn,
      email,
      scopeMode: ticket.scopeMode,
      scopes: ticket.scopes,
    });
  }

  async function handleRefresh(request: BrokerHttpRequest): Promise<BrokerHttpResponse> {
    const body = parseJson(request.body ?? "");
    if (!body) return jsonResponse(400, { error: "invalid_json" });
    const refreshToken =
      typeof body.refreshToken === "string"
        ? body.refreshToken.trim()
        : typeof body.refresh_token === "string"
          ? body.refresh_token.trim()
          : "";
    if (!refreshToken) {
      return jsonResponse(400, { error: "invalid_request" });
    }
    const fetchFn = requireFetch();
    let response: BrokerFetchResponse;
    try {
      const form = new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: refreshToken,
        client_id: clientId,
        client_secret: clientSecret,
      });
      response = await fetchFn(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          Accept: "application/json",
        },
        body: form.toString(),
      });
    } catch (error) {
      return jsonResponse(502, {
        error: "refresh_failed",
        error_description: error instanceof Error ? error.message : "refresh_failed",
      });
    }
    const parsed = await readResponseBody(response);
    if (!responseOk(response)) {
      const error =
        typeof parsed.data?.error === "string" ? parsed.data.error : "refresh_failed";
      const description =
        (typeof parsed.data?.error_description === "string"
          ? parsed.data.error_description
          : "") ||
        parsed.text.slice(0, 300) ||
        error;
      return jsonResponse(response.status >= 400 ? response.status : 400, {
        error,
        error_description: description,
        errorDescription: description,
      });
    }
    const accessToken =
      typeof parsed.data?.access_token === "string" ? parsed.data.access_token : "";
    if (!accessToken) {
      return jsonResponse(502, {
        error: "missing_access_token",
        error_description: "Google token refresh response had no access token.",
      });
    }
    const expiresRaw = Number(parsed.data?.expires_in ?? 3600);
    const expiresIn = Number.isFinite(expiresRaw) && expiresRaw > 0 ? expiresRaw : 3600;
    const newRefresh =
      typeof parsed.data?.refresh_token === "string" ? parsed.data.refresh_token : "";
    return jsonResponse(200, {
      accessToken,
      expiresIn,
      ...(newRefresh ? { refreshToken: newRefresh } : {}),
    });
  }

  return async function handle(request: BrokerHttpRequest): Promise<BrokerHttpResponse> {
    try {
      const method = (request.method ?? "GET").toUpperCase();
      const url = parseRequestUrl(request);
      if (method === "GET" && url.pathname === "/health") {
        return jsonResponse(200, {
          ok: true,
          service: "paseo-google-docs-oauth-broker",
        });
      }
      if (method === "POST" && url.pathname === "/v1/google/ticket") {
        return await handleTicket(request);
      }
      if (method === "GET" && url.pathname === "/v1/google/callback") {
        return await handleCallback(request);
      }
      if (method === "POST" && url.pathname === "/v1/google/claim") {
        return await handleClaim(request);
      }
      if (method === "POST" && url.pathname === "/v1/google/refresh") {
        return await handleRefresh(request);
      }
      return jsonResponse(404, { error: "not_found" });
    } catch {
      return jsonResponse(500, { error: "internal_error" });
    }
  };
}
