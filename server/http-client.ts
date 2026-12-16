/**
 * Zero-dependency cross-platform HTTPS client with native HTTP_PROXY / HTTPS_PROXY
 * CONNECT tunneling (including Basic Proxy-Authorization) and redirect handling.
 * Works identically on macOS, Windows, and Linux without external npm packages.
 */
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import { URL } from "node:url";

export interface HttpRequestOptions {
  method?: string;
  headers?: Record<string, string>;
  body?: string | Buffer;
  timeoutMs?: number;
  /** When false, HTTP >= 400 responses are returned instead of thrown. Defaults to true. */
  throwOnHttpError?: boolean;
}

export interface HttpResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: Buffer;
}

function shouldBypassProxy(hostname: string): boolean {
  const raw = process.env.NO_PROXY || process.env.no_proxy || "";
  if (!raw.trim()) return false;
  const host = hostname.toLowerCase();
  for (const token of raw.split(",")) {
    const entry = token.trim().toLowerCase();
    if (!entry) continue;
    if (entry === "*") return true;
    const clean = entry.startsWith(".") ? entry.slice(1) : entry;
    if (host === clean || host.endsWith(`.${clean}`)) return true;
  }
  return false;
}

function resolveProxyUrl(target: URL): URL | null {
  if (shouldBypassProxy(target.hostname)) return null;
  const raw =
    target.protocol === "https:"
      ? process.env.HTTPS_PROXY || process.env.https_proxy || process.env.ALL_PROXY || process.env.all_proxy
      : process.env.HTTP_PROXY || process.env.http_proxy || process.env.ALL_PROXY || process.env.all_proxy;
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.includes("://") ? raw.trim() : `http://${raw.trim()}`);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function buildProxyAuthHeader(proxyUrl: URL): string | undefined {
  if (!proxyUrl.username && !proxyUrl.password) return undefined;
  const creds = `${decodeURIComponent(proxyUrl.username)}:${decodeURIComponent(proxyUrl.password)}`;
  return `Basic ${Buffer.from(creds, "utf8").toString("base64")}`;
}

function openProxyTunnel(proxyUrl: URL, targetHost: string, targetPort: number, timeoutMs: number): Promise<tls.TLSSocket> {
  return new Promise((resolve, reject) => {
    const proxyPort = proxyUrl.port ? Number(proxyUrl.port) : proxyUrl.protocol === "https:" ? 443 : 80;
    const connectHeaders: Record<string, string> = {
      Host: `${targetHost}:${targetPort}`,
    };
    const proxyAuth = buildProxyAuthHeader(proxyUrl);
    if (proxyAuth) {
      connectHeaders["Proxy-Authorization"] = proxyAuth;
    }

    const req = (proxyUrl.protocol === "https:" ? https : http).request({
      host: proxyUrl.hostname,
      port: proxyPort,
      method: "CONNECT",
      path: `${targetHost}:${targetPort}`,
      headers: connectHeaders,
      timeout: timeoutMs,
    });

    req.on("connect", (res, socket) => {
      if (res.statusCode !== 200) {
        socket.destroy();
        reject(new Error(`Proxy CONNECT to ${targetHost}:${targetPort} failed with HTTP ${res.statusCode}`));
        return;
      }
      const tlsSocket = tls.connect({
        socket,
        servername: targetHost,
      });
      tlsSocket.once("error", (err) => reject(err));
      resolve(tlsSocket);
    });

    req.on("timeout", () => {
      req.destroy(new Error(`Proxy CONNECT timeout (${timeoutMs}ms)`));
    });
    req.on("error", (err) => reject(err));
    req.end();
  });
}

async function rawRequest(urlStr: string, options: HttpRequestOptions): Promise<HttpResponse> {
  const target = new URL(urlStr);
  const method = (options.method ?? "GET").toUpperCase();
  const timeoutMs = options.timeoutMs ?? 30_000;
  const bodyBuf =
    options.body === undefined
      ? undefined
      : Buffer.isBuffer(options.body)
        ? options.body
        : Buffer.from(options.body, "utf8");

  const headers: Record<string, string> = {
    "User-Agent": "paseo-plugin-google-docs/1.0.0",
    ...(options.headers ?? {}),
  };
  if (bodyBuf !== undefined && !Object.keys(headers).some((k) => k.toLowerCase() === "content-length")) {
    headers["Content-Length"] = String(bodyBuf.length);
  }

  const proxyUrl = resolveProxyUrl(target);
  const targetPort = target.port ? Number(target.port) : target.protocol === "https:" ? 443 : 80;

  let customAgent: https.Agent | undefined;
  let tunnelSocket: tls.TLSSocket | undefined;

  if (proxyUrl && target.protocol === "https:") {
    tunnelSocket = await openProxyTunnel(proxyUrl, target.hostname, targetPort, timeoutMs);
    customAgent = new https.Agent({ keepAlive: false });
  }

  return new Promise<HttpResponse>((resolve, reject) => {
    const cleanup = () => {
      if (customAgent) customAgent.destroy();
      if (tunnelSocket && !tunnelSocket.destroyed) tunnelSocket.destroy();
    };

    const reqOptions: https.RequestOptions =
      proxyUrl && target.protocol === "http:"
        ? {
            host: proxyUrl.hostname,
            port: proxyUrl.port ? Number(proxyUrl.port) : 80,
            method,
            path: target.toString(),
            headers: {
              ...headers,
              Host: target.host,
              ...(buildProxyAuthHeader(proxyUrl) ? { "Proxy-Authorization": buildProxyAuthHeader(proxyUrl)! } : {}),
            },
            timeout: timeoutMs,
          }
        : {
            protocol: target.protocol,
            hostname: target.hostname,
            port: targetPort,
            method,
            path: `${target.pathname}${target.search}`,
            headers,
            timeout: timeoutMs,
            ...(tunnelSocket
              ? {
                  createConnection: () => tunnelSocket!,
                  agent: false,
                }
              : {}),
          };

    const transport = target.protocol === "https:" ? https : http;
    const req = transport.request(reqOptions, (res) => {
      const chunks: Buffer[] = [];
      res.on("data", (chunk: Buffer) => chunks.push(chunk));
      res.on("end", () => {
        cleanup();
        resolve({
          status: res.statusCode ?? 0,
          headers: res.headers,
          body: Buffer.concat(chunks),
        });
      });
      res.on("error", (err) => {
        cleanup();
        reject(err);
      });
    });

    req.on("timeout", () => {
      cleanup();
      req.destroy(new Error(`Request timeout (${timeoutMs}ms) calling ${target.hostname}`));
    });
    req.on("error", (err) => {
      cleanup();
      reject(err);
    });

    if (bodyBuf !== undefined) {
      req.write(bodyBuf);
    }
    req.end();
  });
}

export async function httpRequest(urlStr: string, options: HttpRequestOptions = {}, maxRedirects = 3): Promise<HttpResponse> {
  let currentUrl = urlStr;
  for (let i = 0; i <= maxRedirects; i += 1) {
    const resp = await rawRequest(currentUrl, options);
    const location = resp.headers.location;
    if ([301, 302, 303, 307, 308].includes(resp.status) && typeof location === "string" && i < maxRedirects) {
      currentUrl = new URL(location, currentUrl).toString();
      continue;
    }
    if (resp.status >= 400 && options.throwOnHttpError !== false) {
      const text = resp.body.toString("utf8");
      let detail = text.slice(0, 600);
      try {
        const parsed = JSON.parse(text) as { error?: { message?: string } | string; error_description?: string };
        if (typeof parsed.error === "object" && parsed.error?.message) {
          detail = parsed.error.message;
        } else if (parsed.error_description) {
          detail = parsed.error_description;
        } else if (typeof parsed.error === "string") {
          detail = parsed.error;
        }
      } catch {
        // keep raw snippet
      }
      throw new Error(`Google API HTTP ${resp.status}: ${detail}`);
    }
    return resp;
  }
  throw new Error(`Too many redirects calling ${urlStr}`);
}
