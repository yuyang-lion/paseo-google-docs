import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createOAuthBrokerHandler,
  MemoryTicketStore,
  type BrokerConfig,
  type BrokerHttpRequest,
  type TicketStore,
} from "./core";

const MAX_BODY_BYTES = 64 * 1024;

class PayloadTooLargeError extends Error {
  constructor() {
    super("payload_too_large");
  }
}

function readRequestBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;
    req.on("data", (chunk: Buffer) => {
      if (settled) return;
      totalBytes += chunk.length;
      if (totalBytes > MAX_BODY_BYTES) {
        settled = true;
        req.destroy();
        reject(new PayloadTooLargeError());
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks).toString("utf8"));
    });
    req.on("error", (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    });
  });
}

export function createBrokerNodeServer(
  config: BrokerConfig,
  store: TicketStore = new MemoryTicketStore(),
): http.Server {
  const handler = createOAuthBrokerHandler(config, store);
  return http.createServer((req, res) => {
    void (async () => {
      try {
        const body = req.method === "POST" ? await readRequestBody(req) : undefined;
        const headers: Record<string, string | undefined> = {};
        for (const [key, value] of Object.entries(req.headers)) {
          headers[key] = Array.isArray(value) ? value.join(", ") : value;
        }
        const request: BrokerHttpRequest = {
          method: req.method ?? "GET",
          url: req.url ?? "/",
          headers,
          body,
        };
        const result = await handler(request);
        res.writeHead(result.status, result.headers);
        res.end(result.body);
      } catch (error) {
        if (error instanceof PayloadTooLargeError) {
          res.writeHead(413, {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
            "X-Content-Type-Options": "nosniff",
          });
          res.end(JSON.stringify({ error: "payload_too_large" }));
          return;
        }
        const payload = JSON.stringify({ error: "internal_error" });
        res.writeHead(500, {
          "Content-Type": "application/json; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(payload);
      }
    })();
  });
}

const currentFile = fileURLToPath(import.meta.url);
const entryFile = process.argv[1] ? path.resolve(process.argv[1]) : "";

if (entryFile === currentFile) {
  const clientId = (process.env.GOOGLE_CLIENT_ID ?? "").trim();
  const clientSecret = (process.env.GOOGLE_CLIENT_SECRET ?? "").trim();
  const publicUrl = (process.env.BROKER_PUBLIC_URL ?? "").trim();
  const port = Number(process.env.PORT ?? "8787");
  if (!clientId || !clientSecret || !publicUrl) {
    throw new Error(
      "GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and BROKER_PUBLIC_URL are required.",
    );
  }
  const server = createBrokerNodeServer({
    clientId,
    clientSecret,
    publicUrl,
  });
  server.listen(Number.isInteger(port) && port > 0 ? port : 8787, "0.0.0.0", () => {
    const address = server.address();
    const boundPort = address && typeof address === "object" ? address.port : port;
    process.stdout.write(`Paseo Google Docs OAuth Broker listening on port ${boundPort}\n`);
  });
}
