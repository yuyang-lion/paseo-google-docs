/**
 * Cross-platform Google Auth Manager (pure Node.js node:crypto, zero external deps).
 * Supports:
 *  1. Multi-account OAuth 2.0 personal Google accounts (RFC 8252 loopback + PKCE + refresh token)
 *  2. Service Account JSON (permanent RS256 JWT auth, never expires)
 */
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { GoogleDocsSettings } from "../shared/settings";
import { createCodedError } from "../shared/errors";
import type { GoogleAccountSummary, OAuthAuthStrategy } from "../shared/rpc";
import { httpRequest } from "./http-client";
import {
  OAuthBrokerController,
  refreshBrokerAccessToken,
  type BrokerSignInResult,
} from "./oauth-broker";
import {
  GOOGLE_OAUTH_MINIMAL_SCOPES,
  GOOGLE_OAUTH_SCOPES,
  OAuthLoopbackController,
  buildOAuthLoopbackAuthUrl,
  generatePkcePair,
  parseLoopbackManualInput,
  resolveOAuthScopes,
  type OAuthLoopbackExchangeInput,
  type OAuthLoopbackStatusResult,
  type OAuthScopeMode,
} from "./oauth-loopback";

export {
  GOOGLE_OAUTH_MINIMAL_SCOPES,
  GOOGLE_OAUTH_SCOPES,
  OAuthLoopbackController,
  buildOAuthLoopbackAuthUrl,
  generatePkcePair,
  parseLoopbackManualInput,
  resolveOAuthScopes,
  validateOAuthCallbackUrl,
} from "./oauth-loopback";
export type {
  OAuthLoopbackExchangeInput,
  OAuthLoopbackStatus,
  OAuthLoopbackStatusResult,
  OAuthScopeMode,
} from "./oauth-loopback";

const TOKEN_URL = "https://oauth2.googleapis.com/token";
const SCOPES = GOOGLE_OAUTH_SCOPES;
const OAUTH_ACCOUNTS_FILE_NAME = "oauth-accounts.json";

export const GOOGLE_DRIVE_DOMAINS = [
  "www.googleapis.com",
  "docs.googleapis.com",
  "sheets.googleapis.com",
  "slides.googleapis.com",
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

interface OAuthAccountRecord {
  id: string;
  email: string;
  label: string;
  active: boolean;
  scopeMode: OAuthScopeMode;
  scopes: string[];
  refreshToken: string;
  authProvider?: "local" | "broker";
  brokerUrl?: string;
  accessToken?: string;
  expiresAt?: number;
  addedAt: string;
}

interface OAuthAccountsFile {
  version?: number;
  accounts?: OAuthAccountRecord[];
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
    throw createCodedError("ERR_OAUTH_CLIENT_INVALID");
  }
  return { clientId, clientSecret, redirectUri };
}

function isInvalidGrantError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /invalid_grant/i.test(message) || /Token has been expired or revoked/i.test(message);
}

function toAccountSummary(account: OAuthAccountRecord): GoogleAccountSummary {
  return {
    id: account.id,
    email: account.email,
    label: account.label,
    active: account.active,
    scopeMode: account.scopeMode,
    scopes: [...account.scopes],
    addedAt: account.addedAt,
  };
}

function normalizeAccount(raw: Partial<OAuthAccountRecord>, index: number): OAuthAccountRecord {
  const scopeMode: OAuthScopeMode = raw.scopeMode === "minimal" ? "minimal" : "full";
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id : `acct-${index + 1}`,
    email: typeof raw.email === "string" && raw.email.trim() ? raw.email.trim() : "OAuth 2.0 User",
    label: typeof raw.label === "string" ? raw.label : "",
    active: Boolean(raw.active),
    scopeMode,
    scopes:
      Array.isArray(raw.scopes) && raw.scopes.length > 0
        ? raw.scopes.filter((scope): scope is string => typeof scope === "string")
        : resolveOAuthScopes(scopeMode),
    refreshToken: typeof raw.refreshToken === "string" ? raw.refreshToken : "",
    authProvider: raw.authProvider === "broker" ? "broker" : "local",
    ...(typeof raw.brokerUrl === "string" && raw.brokerUrl.trim()
      ? { brokerUrl: raw.brokerUrl.trim() }
      : {}),
    ...(typeof raw.accessToken === "string" ? { accessToken: raw.accessToken } : {}),
    ...(typeof raw.expiresAt === "number" ? { expiresAt: raw.expiresAt } : {}),
    addedAt:
      typeof raw.addedAt === "string" && raw.addedAt
        ? raw.addedAt
        : new Date().toISOString(),
  };
}

function normalizeActiveAccounts(accounts: OAuthAccountRecord[]): OAuthAccountRecord[] {
  if (accounts.length === 0) return accounts;
  let activeIndex = accounts.findIndex((account) => account.active);
  if (activeIndex < 0) activeIndex = 0;
  return accounts.map((account, index) => ({
    ...account,
    active: index === activeIndex,
  }));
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
  private accounts: OAuthAccountRecord[] | null = null;
  private readonly loopback: OAuthLoopbackController;
  private readonly broker: OAuthBrokerController;

  constructor(
    private readonly getSettings: () => GoogleDocsSettings,
    options: { loopbackTimeoutMs?: number } = {},
  ) {
    this.loopback = new OAuthLoopbackController({
      timeoutMs: options.loopbackTimeoutMs,
      getPort: () => this.getSettings().oauthLoopbackPort,
      resolveClient: async () => {
        const resolved = await this.resolveOAuthClient();
        if (!resolved.client) {
          throw createCodedError("ERR_OAUTH_CLIENT_NOT_FOUND", {
            path: this.resolvePaths().oauthClientPath,
          });
        }
        return resolved.client;
      },
      exchangeCode: async (input) => {
        const identity = await this.exchangeLoopbackToken(input);
        return { identity };
      },
    });
    this.broker = new OAuthBrokerController({
      timeoutMs: options.loopbackTimeoutMs,
      onCompleted: async (result) => {
        await this.persistBrokerAccount(result);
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
    const oauthTokenPath = expandHomePath(s.oauthTokenPath);
    return {
      serviceAccountPath: expandHomePath(s.serviceAccountPath),
      oauthClientPath: expandHomePath(s.oauthClientPath),
      oauthTokenPath,
      oauthAccountsPath: path.join(path.dirname(oauthTokenPath), OAUTH_ACCOUNTS_FILE_NAME),
    };
  }

  private effectiveBrokerUrl(): string {
    const settings = this.getSettings();
    return (
      (settings.oauthBrokerUrl ?? "").trim() ||
      (process.env.PASEO_GDOCS_OAUTH_BROKER_URL ?? "").trim() ||
      ""
    );
  }

  private async effectiveCallbackUrl(): Promise<string> {
    const settings = this.getSettings();
    const configured = (settings.oauthCallbackUrl ?? "").trim();
    if (configured) return configured;
    const fromEnv = (process.env.PASEO_GDOCS_OAUTH_CALLBACK_URL ?? "").trim();
    if (fromEnv) return fromEnv;
    const raw = await readJsonFile<OAuthClientJson>(this.resolvePaths().oauthClientPath);
    const first = raw?.web?.redirect_uris?.[0]?.trim();
    if (!first) return "";
    try {
      const parsed = new URL(first);
      const local =
        parsed.hostname === "localhost" ||
        parsed.hostname === "127.0.0.1" ||
        parsed.hostname === "::1" ||
        parsed.hostname === "[::1]";
      if (parsed.protocol === "https:" && parsed.hostname && !local) {
        return first;
      }
    } catch {}
    return "";
  }

  private async resolveAuthStrategy(): Promise<OAuthAuthStrategy> {
    if (this.effectiveBrokerUrl()) return "broker";
    if (await this.effectiveCallbackUrl()) return "custom_callback";
    return "loopback";
  }

  private async resolveOAuthClient(): Promise<{
    source: "custom" | "builtin" | "none";
    client: { clientId: string; clientSecret: string } | null;
  }> {
    const paths = this.resolvePaths();
    let rawText: string | null = null;
    try {
      rawText = await fs.readFile(paths.oauthClientPath, "utf8");
    } catch {
      rawText = null;
    }
    if (rawText !== null) {
      let parsed: OAuthClientJson;
      try {
        parsed = JSON.parse(rawText) as OAuthClientJson;
      } catch {
        throw createCodedError("ERR_OAUTH_CLIENT_INVALID");
      }
      const { clientId, clientSecret } = extractOAuthClient(parsed);
      return { source: "custom", client: { clientId, clientSecret } };
    }
    const envClientId = (process.env.PASEO_GDOCS_OAUTH_CLIENT_ID ?? "").trim();
    if (envClientId) {
      return {
        source: "builtin",
        client: {
          clientId: envClientId,
          clientSecret: (process.env.PASEO_GDOCS_OAUTH_CLIENT_SECRET ?? "").trim(),
        },
      };
    }
    return { source: "none", client: null };
  }

  private async persistAccounts(accounts: OAuthAccountRecord[]): Promise<void> {
    this.accounts = accounts;
    const paths = this.resolvePaths();
    if (accounts.length === 0) {
      try {
        await fs.rm(paths.oauthAccountsPath, { force: true });
      } catch {}
      return;
    }
    await writeSecretJsonFile(paths.oauthAccountsPath, {
      version: 1,
      accounts,
    });
  }

  private async syncCompatToken(activeAccount: OAuthAccountRecord | undefined): Promise<void> {
    const paths = this.resolvePaths();
    if (!activeAccount || !activeAccount.refreshToken) {
      try {
        await fs.rm(paths.oauthTokenPath, { force: true });
      } catch {}
      return;
    }
    const tokenData: OAuthTokenJson = {
      ...(activeAccount.accessToken ? { access_token: activeAccount.accessToken } : {}),
      refresh_token: activeAccount.refreshToken,
      ...(activeAccount.expiresAt ? { expires_at: activeAccount.expiresAt } : {}),
      email: activeAccount.email,
    };
    await writeSecretJsonFile(paths.oauthTokenPath, tokenData);
  }

  private async ensureAccountsLoaded(): Promise<OAuthAccountRecord[]> {
    if (this.accounts) return this.accounts;
    const paths = this.resolvePaths();
    const rawFile = await readJsonFile<OAuthAccountsFile>(paths.oauthAccountsPath);
    if (rawFile && Array.isArray(rawFile.accounts) && rawFile.accounts.length > 0) {
      const normalized = normalizeActiveAccounts(
        rawFile.accounts.map((account, index) => normalizeAccount(account, index)),
      );
      this.accounts = normalized;
      return normalized;
    }

    const legacyToken = await readJsonFile<OAuthTokenJson>(paths.oauthTokenPath);
    if (legacyToken?.refresh_token) {
      const now = new Date().toISOString();
      const migrated: OAuthAccountRecord = {
        id: crypto.randomBytes(8).toString("hex"),
        email: legacyToken.email?.trim() || "OAuth 2.0 User",
        label: "",
        active: true,
        scopeMode: "full",
        scopes: [...GOOGLE_OAUTH_SCOPES],
        refreshToken: legacyToken.refresh_token,
        authProvider: "local",
        ...(legacyToken.access_token ? { accessToken: legacyToken.access_token } : {}),
        ...(typeof legacyToken.expires_at === "number"
          ? { expiresAt: legacyToken.expires_at }
          : {}),
        addedAt: now,
      };
      const accounts = [migrated];
      this.accounts = accounts;
      await this.persistAccounts(accounts);
      return accounts;
    }

    this.accounts = [];
    return this.accounts;
  }

  private getActiveAccount(accounts: OAuthAccountRecord[]): OAuthAccountRecord | undefined {
    return accounts.find((account) => account.active) ?? accounts[0];
  }

  private authFingerprint(paths: ReturnType<GoogleAuthManager["resolvePaths"]>): string {
    return `${paths.serviceAccountPath}|${paths.oauthClientPath}|${paths.oauthTokenPath}|${process.env.PASEO_GDOCS_OAUTH_CLIENT_ID ?? ""}|${this.effectiveBrokerUrl()}|${process.env.PASEO_GDOCS_OAUTH_CALLBACK_URL ?? ""}`;
  }

  private buildRefreshForm(input: {
    clientId: string;
    clientSecret: string;
    refreshToken: string;
  }): string {
    const form = new URLSearchParams({
      client_id: input.clientId,
      refresh_token: input.refreshToken,
      grant_type: "refresh_token",
    });
    if (input.clientSecret) form.set("client_secret", input.clientSecret);
    return form.toString();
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
      throw createCodedError("ERR_SA_INVALID");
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
      throw createCodedError("ERR_SIGNED_OUT");
    }
    const paths = this.resolvePaths();
    const fingerprint = this.authFingerprint(paths);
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

    // Priority 1: Active OAuth 2.0 account from multi-account storage
    const accounts = await this.ensureAccountsLoaded();
    const resolvedClient = await this.resolveOAuthClient();
    const effectiveBroker = this.effectiveBrokerUrl();
    let active = this.getActiveAccount(accounts);

    while (active) {
      try {
        let refreshed: {
          accessToken: string;
          expiresIn: number;
          refreshToken?: string;
        };
        if (active.authProvider === "broker") {
          const brokerUrl = (active.brokerUrl ?? "").trim() || effectiveBroker;
          if (!brokerUrl) {
            break;
          }
          const result = await refreshBrokerAccessToken({
            brokerUrl,
            refreshToken: active.refreshToken,
          });
          refreshed = {
            accessToken: result.accessToken,
            expiresIn: result.expiresIn,
            refreshToken: result.refreshToken,
          };
        } else {
          if (!resolvedClient.client) {
            break;
          }
          const client = resolvedClient.client;
          const resp = await httpRequest(TOKEN_URL, {
            method: "POST",
            headers: { "Content-Type": "application/x-www-form-urlencoded" },
            body: this.buildRefreshForm({
              clientId: client.clientId,
              clientSecret: client.clientSecret,
              refreshToken: active.refreshToken,
            }),
          });
          const parsed = JSON.parse(resp.body.toString("utf8")) as {
            access_token: string;
            expires_in?: number;
            refresh_token?: string;
          };
          refreshed = {
            accessToken: parsed.access_token,
            expiresIn: Number(parsed.expires_in ?? 3600),
            refreshToken: parsed.refresh_token,
          };
        }

        const expiresAt = now + Number(refreshed.expiresIn ?? 3600) * 1000;
        const updatedAccounts = accounts.map((account) =>
          account.id === active!.id
            ? {
                ...account,
                accessToken: refreshed.accessToken,
                expiresAt,
                ...(refreshed.refreshToken
                  ? { refreshToken: refreshed.refreshToken }
                  : {}),
              }
            : account,
        );
        await this.persistAccounts(updatedAccounts);
        const updatedActive = updatedAccounts.find((account) => account.id === active!.id);
        await this.syncCompatToken(updatedActive);
        const identity = updatedActive?.email || "OAuth 2.0 User";
        this.cache = {
          accessToken: refreshed.accessToken,
          expiresAt,
          mode: "oauth2",
          identity,
          keyFingerprint: fingerprint,
        };
        return {
          accessToken: refreshed.accessToken,
          mode: "oauth2",
          identity,
        };
      } catch (error) {
        if (!isInvalidGrantError(error)) throw error;
        const remaining = accounts.filter((account) => account.id !== active!.id);
        if (remaining.length > 0) {
          const promoted = normalizeActiveAccounts(
            remaining.map((account, index) =>
              index === 0 ? { ...account, active: true } : { ...account, active: false },
            ),
          );
          accounts.splice(0, accounts.length, ...promoted);
          await this.persistAccounts(accounts);
          active = this.getActiveAccount(accounts);
          await this.syncCompatToken(active);
          continue;
        }
        await this.persistAccounts([]);
        await this.syncCompatToken(undefined);
        this.invalidateCache();
        throw createCodedError("ERR_OAUTH_EXPIRED");
      }
    }

    // Priority 2: Service Account JSON (used when no active OAuth token exists)
    const sa = await readJsonFile<ServiceAccountJson>(paths.serviceAccountPath);
    if (sa && sa.type === "service_account" && sa.private_key && sa.client_email) {
      return this.authenticateServiceAccount(sa, fingerprint, now);
    }

    throw createCodedError("ERR_NO_CREDENTIALS");
  }

  async getStatus(forceRefresh = false) {
    await this.loadSignedOutMarker();
    const paths = this.resolvePaths();
    const sa = await readJsonFile<ServiceAccountJson>(paths.serviceAccountPath);
    let oauthClientSource: "custom" | "builtin" | "none" = "none";
    try {
      oauthClientSource = (await this.resolveOAuthClient()).source;
    } catch {
      oauthClientSource = "custom";
    }
    const accounts = this.signedOut ? [] : await this.ensureAccountsLoaded();
    const activeOAuth = this.signedOut ? undefined : this.getActiveAccount(accounts);

    const serviceAccountPresent = Boolean(
      sa && sa.type === "service_account" && sa.client_email && sa.private_key,
    );
    const oauthClientPresent = oauthClientSource !== "none";
    const oauthTokenPresent = Boolean(activeOAuth?.refreshToken);
    const effectiveBroker = this.effectiveBrokerUrl();
    const activeOAuthReady = Boolean(
      activeOAuth?.refreshToken &&
        (activeOAuth.authProvider === "broker"
          ? Boolean((activeOAuth.brokerUrl ?? "").trim() || effectiveBroker)
          : oauthClientPresent),
    );

    if (this.signedOut) {
      return {
        authenticated: false,
        activeMode: "unconfigured" as const,
        identity: null,
        serviceAccountPath: paths.serviceAccountPath,
        serviceAccountPresent,
        oauthClientPresent,
        oauthTokenPresent: false,
        error: null,
      };
    }

    if (!serviceAccountPresent && !activeOAuthReady) {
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
      throw createCodedError("ERR_INVALID_JSON");
    }

    const paths = this.resolvePaths();
    if (kind === "service_account") {
      if (
        parsed.type !== "service_account" ||
        typeof parsed.private_key !== "string" ||
        typeof parsed.client_email !== "string"
      ) {
        throw createCodedError("ERR_SA_INVALID");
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
      message:
        "OAuth 2.0 client credentials saved. Click 'Generate Auth URL' to complete one-time authorization.",
    };
  }

  private async upsertOAuthAccount(input: {
    email: string;
    refreshToken?: string;
    accessToken: string;
    expiresIn: number;
    scopeMode: OAuthScopeMode;
    scopes: string[];
    authProvider: "local" | "broker";
    brokerUrl?: string;
    legacyRefreshToken?: string;
  }): Promise<string> {
    const accounts = await this.ensureAccountsLoaded();
    const emailValue = input.email.trim() || "OAuth 2.0 User";
    const emailKey = emailValue.toLowerCase();
    const existing = accounts.find((account) => account.email.toLowerCase() === emailKey);
    const refreshToken =
      input.refreshToken ??
      existing?.refreshToken ??
      input.legacyRefreshToken ??
      "";
    const now = Date.now();

    const nextAccount: OAuthAccountRecord = {
      id: existing?.id ?? crypto.randomBytes(8).toString("hex"),
      email: emailValue,
      label: existing?.label ?? "",
      active: true,
      scopeMode: input.scopeMode,
      scopes: [...input.scopes],
      refreshToken,
      authProvider: input.authProvider,
      ...(input.authProvider === "broker" && input.brokerUrl
        ? { brokerUrl: input.brokerUrl }
        : {}),
      accessToken: input.accessToken,
      expiresAt: now + Number(input.expiresIn ?? 3600) * 1000,
      addedAt: existing?.addedAt ?? new Date().toISOString(),
    };

    const others = accounts
      .filter((account) => account.id !== nextAccount.id)
      .map((account) => ({ ...account, active: false }));
    const updatedAccounts = [...others, nextAccount];
    await this.persistAccounts(updatedAccounts);
    await this.syncCompatToken(nextAccount);
    await this.persistSignedOut(false);
    this.invalidateCache();
    return emailValue;
  }

  private async exchangeLoopbackToken(input: OAuthLoopbackExchangeInput): Promise<string> {
    const formParams = new URLSearchParams({
      code: input.code,
      client_id: input.clientId,
      code_verifier: input.codeVerifier,
      redirect_uri: input.redirectUri,
      grant_type: "authorization_code",
    });
    if (input.clientSecret) formParams.set("client_secret", input.clientSecret);
    const resp = await httpRequest(TOKEN_URL, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: formParams.toString(),
    });
    const tokenResp = JSON.parse(resp.body.toString("utf8")) as {
      access_token?: string;
      refresh_token?: string;
      expires_in?: number;
    };
    if (!tokenResp.access_token) {
      throw createCodedError("ERR_OAUTH_TOKEN_MISSING");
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

    const accounts = await this.ensureAccountsLoaded();
    const emailValue = email ?? "OAuth 2.0 User";
    const existing = accounts.find(
      (account) => account.email.toLowerCase() === emailValue.toLowerCase(),
    );
    const legacyToken = existing
      ? null
      : await readJsonFile<OAuthTokenJson>(this.resolvePaths().oauthTokenPath);
    const scopeMode: OAuthScopeMode = input.scopeMode === "minimal" ? "minimal" : "full";
    type PersistInput = Parameters<GoogleAuthManager["upsertOAuthAccount"]>[0];
    const persistInput: PersistInput = {
      email: emailValue,
      refreshToken: tokenResp.refresh_token ?? existing?.refreshToken,
      legacyRefreshToken: legacyToken?.refresh_token,
      accessToken: tokenResp.access_token,
      expiresIn: Number(tokenResp.expires_in ?? 3600),
      scopeMode,
      scopes: resolveOAuthScopes(scopeMode),
      authProvider: "local",
    };
    return this.upsertOAuthAccount(persistInput);
  }

  private async persistBrokerAccount(result: BrokerSignInResult): Promise<void> {
    await this.upsertOAuthAccount({
      email: result.email,
      refreshToken: result.refreshToken,
      accessToken: result.accessToken,
      expiresIn: result.expiresIn,
      scopeMode: result.scopeMode,
      scopes: result.scopes,
      authProvider: "broker",
      brokerUrl: result.brokerUrl,
    });
  }

  async listAccounts(): Promise<GoogleAccountSummary[]> {
    const accounts = await this.ensureAccountsLoaded();
    return normalizeActiveAccounts(accounts).map(toAccountSummary);
  }

  async switchAccount(accountId: string): Promise<{
    ok: boolean;
    activeAccountId: string;
    identity: string;
  }> {
    const accounts = await this.ensureAccountsLoaded();
    const target = accounts.find((account) => account.id === accountId);
    if (!target) {
      throw createCodedError("ERR_ACCOUNT_NOT_FOUND");
    }
    const updated = accounts.map((account) => ({
      ...account,
      active: account.id === accountId,
    }));
    await this.persistAccounts(updated);
    const active = updated.find((account) => account.id === accountId)!;
    await this.persistSignedOut(false);
    await this.syncCompatToken(active);
    this.invalidateCache();
    return { ok: true, activeAccountId: active.id, identity: active.email };
  }

  async setAccountLabel(
    accountId: string,
    label: string,
  ): Promise<{ ok: boolean; account: GoogleAccountSummary }> {
    const accounts = await this.ensureAccountsLoaded();
    const target = accounts.find((account) => account.id === accountId);
    if (!target) {
      throw createCodedError("ERR_ACCOUNT_NOT_FOUND");
    }
    const updated = accounts.map((account) =>
      account.id === accountId ? { ...account, label: label.trim() } : account,
    );
    await this.persistAccounts(updated);
    const account = updated.find((item) => item.id === accountId)!;
    return { ok: true, account: toAccountSummary(account) };
  }

  async removeAccount(accountId: string): Promise<{
    ok: boolean;
    remainingCount: number;
    activeAccountId: string | null;
  }> {
    const accounts = await this.ensureAccountsLoaded();
    const target = accounts.find((account) => account.id === accountId);
    if (!target) {
      throw createCodedError("ERR_ACCOUNT_NOT_FOUND");
    }
    const remaining = accounts.filter((account) => account.id !== accountId);
    if (remaining.length > 0) {
      const normalized = normalizeActiveAccounts(remaining);
      await this.persistAccounts(normalized);
      const active = normalized.find((account) => account.active)!;
      await this.syncCompatToken(active);
      await this.persistSignedOut(false);
      this.invalidateCache();
      return {
        ok: true,
        remainingCount: normalized.length,
        activeAccountId: active.id,
      };
    }
    await this.persistAccounts([]);
    await this.syncCompatToken(undefined);
    await this.persistSignedOut(true);
    this.invalidateCache();
    return { ok: true, remainingCount: 0, activeAccountId: null };
  }

  async getAccountsOverview(): Promise<{
    accounts: GoogleAccountSummary[];
    activeAccountId: string | null;
    activeMode: "service_account" | "oauth2" | "unconfigured" | "error";
    domains: string[];
    scopes: string[];
    scopeMode: OAuthScopeMode;
    serviceAccountPresent: boolean;
    serviceAccountEmail: string | null;
    oauthClientSource: "custom" | "builtin" | "none";
    oauthAuthStrategy: OAuthAuthStrategy;
    oauthBrokerConfigured: boolean;
    effectiveCallbackUrl: string | null;
  }> {
    await this.loadSignedOutMarker();
    const paths = this.resolvePaths();
    const sa = await readJsonFile<ServiceAccountJson>(paths.serviceAccountPath);
    let oauthClientSource: "custom" | "builtin" | "none" = "none";
    try {
      oauthClientSource = (await this.resolveOAuthClient()).source;
    } catch {
      oauthClientSource = "custom";
    }
    const effectiveBroker = this.effectiveBrokerUrl();
    const effectiveCallback = await this.effectiveCallbackUrl();
    const oauthAuthStrategy: OAuthAuthStrategy = effectiveBroker
      ? "broker"
      : effectiveCallback
        ? "custom_callback"
        : "loopback";
    const accounts = await this.ensureAccountsLoaded();
    const normalized = normalizeActiveAccounts(accounts);
    const activeOAuth = this.signedOut ? undefined : this.getActiveAccount(normalized);
    const serviceAccountPresent = Boolean(
      sa && sa.type === "service_account" && sa.client_email && sa.private_key,
    );
    const activeOAuthRefreshable = Boolean(
      activeOAuth &&
        (activeOAuth.authProvider === "broker"
          ? Boolean((activeOAuth.brokerUrl ?? "").trim() || effectiveBroker)
          : oauthClientSource !== "none"),
    );

    let activeMode: "service_account" | "oauth2" | "unconfigured" | "error" = "unconfigured";
    if (this.signedOut) {
      activeMode = "unconfigured";
    } else if (activeOAuth && activeOAuthRefreshable) {
      activeMode = "oauth2";
    } else if (serviceAccountPresent) {
      activeMode = "service_account";
    } else if (activeOAuth && !activeOAuthRefreshable) {
      activeMode = "error";
    }

    const settings = this.getSettings();
    const activeScopeMode: OAuthScopeMode =
      activeOAuth?.scopeMode ?? (settings.oauthScopeMode === "minimal" ? "minimal" : "full");
    const activeScopes = activeOAuth
      ? [...activeOAuth.scopes]
      : resolveOAuthScopes(activeScopeMode);

    return {
      accounts: normalized.map((account) => ({
        ...toAccountSummary(account),
        active: account.id === activeOAuth?.id,
      })),
      activeAccountId: activeOAuth?.id ?? null,
      activeMode,
      domains: [...GOOGLE_DRIVE_DOMAINS],
      scopes: activeScopes,
      scopeMode: activeScopeMode,
      serviceAccountPresent,
      serviceAccountEmail: sa?.client_email ?? null,
      oauthClientSource,
      oauthAuthStrategy,
      oauthBrokerConfigured: Boolean(effectiveBroker),
      effectiveCallbackUrl: effectiveCallback || null,
    };
  }

  successHtml(identity?: string | null): string {
    return this.loopback.successHtml(identity);
  }

  async startOAuthLoopback(options: { scopeMode?: OAuthScopeMode } = {}): Promise<{
    sessionId: string;
    authUrl: string;
    redirectUri: string;
    state: string;
    strategy: OAuthAuthStrategy;
  }> {
    const settings = this.getSettings();
    const scopeMode: OAuthScopeMode =
      options.scopeMode ?? (settings.oauthScopeMode === "minimal" ? "minimal" : "full");
    const scopes = resolveOAuthScopes(scopeMode);
    const brokerUrl = this.effectiveBrokerUrl();
    if (brokerUrl) {
      return this.broker.start({ brokerUrl, scopeMode, scopes });
    }
    const callbackUrl = await this.effectiveCallbackUrl();
    return this.loopback.start({
      scopeMode,
      scopes,
      ...(callbackUrl ? { customRedirectUri: callbackUrl } : {}),
    });
  }

  getOAuthLoopbackStatus(sessionId: string): OAuthLoopbackStatusResult;
  getOAuthLoopbackStatus(sessionId: string): Promise<OAuthLoopbackStatusResult>;
  getOAuthLoopbackStatus(
    sessionId: string,
  ): OAuthLoopbackStatusResult | Promise<OAuthLoopbackStatusResult>;
  getOAuthLoopbackStatus(
    sessionId: string,
  ): OAuthLoopbackStatusResult | Promise<OAuthLoopbackStatusResult> {
    if (this.broker.hasSession(sessionId)) {
      return this.broker.poll(sessionId);
    }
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
    this.broker.cancel();
  }

  async signOut(): Promise<void> {
    this.invalidateCache();
    await this.persistAccounts([]);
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
      throw createCodedError("ERR_SA_NOT_FOUND", {
        path: paths.serviceAccountPath,
      });
    }
    const fingerprint = this.authFingerprint(paths);
    return this.authenticateServiceAccount(sa, fingerprint, Date.now());
  }
}
