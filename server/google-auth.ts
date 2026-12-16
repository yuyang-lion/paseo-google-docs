/**
 * Cross-platform Google Auth Manager (pure Node.js node:crypto, zero external deps).
 * Supports:
 *  1. OAuth 2.0 personal Google account (RFC 8252 loopback + PKCE + refresh token)
 *  2. Service Account JSON (permanent RS256 JWT auth, never expires)
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { GoogleDocsSettings } from "../shared/settings";
import { httpRequest } from "./http-client";
import {
  GOOGLE_OAUTH_SCOPES,
  OAuthLoopbackController,
  buildOAuthLoopbackAuthUrl,
  generatePkcePair,
  parseLoopbackManualInput,
  type OAuthLoopbackExchangeInput,
  type OAuthLoopbackStatusResult,
} from "./oauth-loopback";

export {
  GOOGLE_OAUTH_SCOPES,
  OAuthLoopbackController,
  buildOAuthLoopbackAuthUrl,
  generatePkcePair,
  parseLoopbackManualInput,
} from "./oauth-loopback";
export type {
  OAuthLoopbackExchangeInput,
  OAuthLoopbackStatus,
  OAuthLoopbackStatusResult,
} from "./oauth-loopback";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPES = GOOGLE_OAUTH_SCOPES;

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
  private signedOutMarkerLoaded = false;
  private readonly loopback: OAuthLoopbackController;

  constructor(
    private readonly getSettings: () => GoogleDocsSettings,
    options: { loopbackTimeoutMs?: number } = {},
  ) {
    this.loopback = new OAuthLoopbackController({
      timeoutMs: options.loopbackTimeoutMs,
      getPort: () => this.getSettings().oauthLoopbackPort,
      resolveClient: async () => {
        const paths = this.resolvePaths();
        const raw = await readJsonFile<OAuthClientJson>(paths.oauthClientPath);
        if (!raw) {
          throw new Error(`OAuth client JSON not found at ${paths.oauthClientPath}`);
        }
        const { clientId, clientSecret } = extractOAuthClient(raw);
        return { clientId, clientSecret };
      },
      exchangeCode: async (input) => {
        const identity = await this.exchangeLoopbackToken(input);
        return { identity };
      },
    });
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

  private signedOutMarkerPath(): string {
    return path.join(path.dirname(this.resolvePaths().oauthTokenPath), ".signed-out");
  }

  private async loadSignedOutMarker(): Promise<void> {
    if (this.signedOutMarkerLoaded) return;
    this.signedOutMarkerLoaded = true;
    try {
      await fs.access(this.signedOutMarkerPath());
      this.signedOut = true;
    } catch {
      // Marker absent: not signed out.
    }
  }

  private async persistSignedOut(value: boolean): Promise<void> {
    this.signedOut = value;
    this.signedOutMarkerLoaded = true;
    const markerPath = this.signedOutMarkerPath();
    if (!value) {
      try {
        await fs.rm(markerPath, { force: true });
      } catch {}
      return;
    }
    try {
      await fs.mkdir(path.dirname(markerPath), { recursive: true, mode: 0o700 });
      await fs.writeFile(markerPath, "1\n", { encoding: "utf8", mode: 0o600 });
      try {
        await fs.chmod(markerPath, 0o600);
      } catch {}
    } catch {
      // Best effort persistence; the in-memory flag still applies for this process.
    }
  }

  resolvePaths() {
    const s = this.getSettings();
    return {
      serviceAccountPath: expandHomePath(s.serviceAccountPath),
      oauthClientPath: expandHomePath(s.oauthClientPath),
      oauthTokenPath: expandHomePath(s.oauthTokenPath),
    };
  }

  private async authenticateServiceAccount(
    sa: ServiceAccountJson,
    fingerprint: string,
    now: number,
  ): Promise<{
    accessToken: string;
    mode: "service_account";
    identity: string;
  }> {
    if (!sa.client_email || !sa.private_key) {
      throw new Error("Invalid Service Account JSON: missing client_email or private_key.");
    }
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

  async getAccessToken(forceRefresh = false): Promise<{
    accessToken: string;
    mode: "service_account" | "oauth2";
    identity: string;
  }> {
    await this.loadSignedOutMarker();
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

      let resp;
      try {
        resp = await httpRequest(TOKEN_URL, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: form,
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (
          /invalid_grant/i.test(message) ||
          /Token has been expired or revoked/i.test(message)
        ) {
          try {
            await fs.rm(paths.oauthTokenPath, { force: true });
          } catch {}
          this.invalidateCache();
          throw new Error("Google OAuth 登录已过期或被撤销，请重新点击登录。");
        }
        throw error;
      }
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
      return this.authenticateServiceAccount(sa, fingerprint, now);
    }

    throw new Error(
      `No Google credentials found. Sign in with Google OAuth 2.0 or paste your Service Account JSON in Settings → Google Docs.`,
    );
  }

  async getStatus(forceRefresh = false) {
    await this.loadSignedOutMarker();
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
      await this.persistSignedOut(false);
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

  private async exchangeLoopbackToken(input: OAuthLoopbackExchangeInput): Promise<string> {
    const form = new URLSearchParams({
      code: input.code,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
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
    await this.persistSignedOut(false);
    this.invalidateCache();
    return email ?? "OAuth 2.0 User";
  }

  successHtml(identity?: string | null): string {
    return this.loopback.successHtml(identity);
  }

  async startOAuthLoopback(): Promise<{
    sessionId: string;
    authUrl: string;
    redirectUri: string;
  }> {
    return this.loopback.start();
  }

  getOAuthLoopbackStatus(sessionId: string): OAuthLoopbackStatusResult {
    return this.loopback.getStatus(sessionId);
  }

  async completeOAuthLoopbackManual(
    sessionId: string,
    callbackUrlOrCode: string,
  ): Promise<{ ok: boolean; identity: string | null; message: string }> {
    return this.loopback.completeManual(sessionId, callbackUrlOrCode);
  }

  cancelOAuthLoopback(): void {
    this.loopback.cancel();
  }

  async signOut(): Promise<void> {
    this.invalidateCache();
    await this.persistSignedOut(true);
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
    await this.persistSignedOut(false);
    this.invalidateCache();
    const paths = this.resolvePaths();
    const sa = await readJsonFile<ServiceAccountJson>(paths.serviceAccountPath);
    if (!(sa && sa.type === "service_account" && sa.private_key && sa.client_email)) {
      throw new Error(
        `Service Account JSON not found or invalid at ${paths.serviceAccountPath}.`,
      );
    }
    const fingerprint = `${paths.serviceAccountPath}|${paths.oauthClientPath}|${paths.oauthTokenPath}`;
    return this.authenticateServiceAccount(sa, fingerprint, Date.now());
  }
}
