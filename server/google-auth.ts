/**
 * Cross-platform Google Auth Manager (pure Node.js node:crypto, zero external deps).
 * Supports:
 *  1. Service Account JSON (permanent RS256 JWT auth, never expires)
 *  2. OAuth 2.0 Client + Refresh Token (headless auth URL + code exchange)
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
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
];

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

  constructor(private readonly getSettings: () => GoogleDocsSettings) {}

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

    // Priority 1: Service Account JSON (never expires, zero browser re-login)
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

    // Priority 2: OAuth 2.0 Refresh Token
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

    throw new Error(
      `No Google credentials found. Open Settings → Google Docs to paste your Service Account JSON (recommended, never expires) or configure OAuth 2.0.`,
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
}
