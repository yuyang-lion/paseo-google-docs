import { createOAuthBrokerHandler, MemoryTicketStore } from "./core";

interface WorkerRequest {
  method?: string;
  url: string;
  text?: () => Promise<string>;
}

interface WorkerEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
  BROKER_PUBLIC_URL?: string;
}

interface WorkerResponseConstructor {
  new (
    body: string,
    init?: { status?: number; headers?: Record<string, string> },
  ): unknown;
}

const sharedStore = new MemoryTicketStore();

function getResponseConstructor(): WorkerResponseConstructor {
  const Ctor = (
    globalThis as unknown as {
      Response?: WorkerResponseConstructor;
    }
  ).Response;
  if (!Ctor) throw new Error("Response constructor is unavailable.");
  return Ctor;
}

const worker = {
  async fetch(request: WorkerRequest, env: WorkerEnv): Promise<unknown> {
    const clientId = (env.GOOGLE_CLIENT_ID ?? "").trim();
    const clientSecret = (env.GOOGLE_CLIENT_SECRET ?? "").trim();
    const publicUrl = (env.BROKER_PUBLIC_URL ?? "").trim();
    const ResponseCtor = getResponseConstructor();
    if (!clientId || !clientSecret || !publicUrl) {
      return new ResponseCtor(
        JSON.stringify({
          error: "broker_misconfigured",
          message: "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and BROKER_PUBLIC_URL.",
        }),
        {
          status: 500,
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": "no-store",
          },
        },
      );
    }
    const handler = createOAuthBrokerHandler(
      { clientId, clientSecret, publicUrl },
      sharedStore,
    );
    const method = (request.method ?? "GET").toUpperCase();
    const body =
      method === "POST" && typeof request.text === "function" ? await request.text() : undefined;
    const result = await handler({
      method,
      url: request.url,
      body,
    });
    return new ResponseCtor(result.body, {
      status: result.status,
      headers: result.headers,
    });
  },
};

export default worker;
