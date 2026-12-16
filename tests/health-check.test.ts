import { describe, expect, it, vi } from "vitest";
import { classifyApiProbeResult, extractEnableUrl, runHealthCheck } from "../server/health-check";
import type { GoogleAuthManager } from "../server/google-auth";

vi.mock("../server/http-client", () => ({
  httpRequest: vi.fn(),
}));

import { httpRequest } from "../server/http-client";

describe("classifyApiProbeResult", () => {
  it("treats 200, 404 and 400 placeholder probes as ok", () => {
    for (const status of [200, 404, 400]) {
      const result = classifyApiProbeResult("docs", status, "{}", null);
      expect(result.service).toBe("docs");
      expect(result.status).toBe("ok");
      expect(result.enableUrl).toBeNull();
      expect(result.errorCode).toBeNull();
    }
  });

  it("classifies 403 SERVICE_DISABLED as disabled and extracts the GCP enable URL", () => {
    const body = JSON.stringify({
      error: {
        code: 403,
        message:
          "Google Docs API has not been used in project 123 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/docs.googleapis.com/overview?project=123 then retry.",
        errors: [{ reason: "SERVICE_DISABLED" }],
      },
    });
    const result = classifyApiProbeResult("docs", 403, body, null);
    expect(result.status).toBe("disabled");
    expect(result.errorCode).toBe("SERVICE_DISABLED");
    expect(result.enableUrl).toBe(
      "https://console.developers.google.com/apis/api/docs.googleapis.com/overview?project=123",
    );
  });

  it("falls back to the generic API library URL when enable link extraction fails", () => {
    const result = classifyApiProbeResult(
      "slides",
      403,
      '{"error":{"errors":[{"reason":"accessNotConfigured"}],"message":"API is disabled."}}',
      null,
    );
    expect(result.status).toBe("disabled");
    expect(result.enableUrl).toBe(
      "https://console.cloud.google.com/apis/library/slides.googleapis.com",
    );
    expect(extractEnableUrl("drive", "no url here")).toBe(
      "https://console.cloud.google.com/apis/library/drive.googleapis.com",
    );
  });

  it("classifies 401 and permission 403 as auth_error", () => {
    const unauthorized = classifyApiProbeResult("drive", 401, "unauthorized", null);
    expect(unauthorized.status).toBe("auth_error");
    expect(unauthorized.enableUrl).toBeNull();

    const forbidden = classifyApiProbeResult(
      "sheets",
      403,
      '{"error":{"message":"Insufficient Permission","errors":[{"reason":"insufficientPermissions"}]}}',
      null,
    );
    expect(forbidden.status).toBe("auth_error");
  });

  it("classifies network failures and unexpected HTTP status as network_error", () => {
    const network = classifyApiProbeResult(
      "drive",
      null,
      "",
      new Error("Request timeout (15000ms)"),
    );
    expect(network.status).toBe("network_error");
    expect(network.detail).toContain("timeout");

    const unexpected = classifyApiProbeResult("drive", 503, "unavailable", null);
    expect(unexpected.status).toBe("network_error");
    expect(unexpected.errorCode).toBe("HTTP_503");
  });
});

describe("runHealthCheck", () => {
  it("returns skipped services when not authenticated", async () => {
    const fakeAuth = {
      getStatus: async () => ({
        authenticated: false,
        activeMode: "unconfigured" as const,
        identity: null,
        error: "No credentials",
      }),
    } as unknown as GoogleAuthManager;
    const result = await runHealthCheck(fakeAuth);
    expect(result.authenticated).toBe(false);
    expect(result.services).toHaveLength(4);
    expect(result.services.map((s) => s.service)).toEqual([
      "drive",
      "docs",
      "sheets",
      "slides",
    ]);
    expect(result.services.every((s) => s.status === "skipped")).toBe(true);
  });

  it("probes all four APIs in parallel and records statuses and latency", async () => {
    const fakeAuth = {
      getStatus: async () => ({
        authenticated: true,
        activeMode: "oauth2" as const,
        identity: "user@example.com",
        error: null,
      }),
      getAccessToken: async () => ({
        accessToken: "token-123",
        mode: "oauth2" as const,
        identity: "user@example.com",
      }),
    } as unknown as GoogleAuthManager;

    const mocked = vi.mocked(httpRequest);
    mocked.mockImplementation(async (url: string, options?: { throwOnHttpError?: boolean }) => {
      expect(options?.throwOnHttpError).toBe(false);
      if (url.includes("drive/v3/about")) {
        return { status: 200, headers: {}, body: Buffer.from('{"user":{}}', "utf8") };
      }
      if (url.includes("docs.googleapis.com")) {
        return { status: 404, headers: {}, body: Buffer.from("{}", "utf8") };
      }
      if (url.includes("sheets.googleapis.com")) {
        return {
          status: 403,
          headers: {},
          body: Buffer.from(
            JSON.stringify({
              error: {
                message:
                  "Sheets API has not been used in project 1 or it is disabled. Visit https://console.developers.google.com/apis/api/sheets.googleapis.com/overview?project=1",
                errors: [{ reason: "SERVICE_DISABLED" }],
              },
            }),
            "utf8",
          ),
        };
      }
      throw new Error("connect ETIMEDOUT");
    });

    try {
      const result = await runHealthCheck(fakeAuth);
      expect(result.authenticated).toBe(true);
      expect(result.identity).toBe("user@example.com");
      expect(result.activeMode).toBe("oauth2");
      expect(result.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
      const byService = Object.fromEntries(
        result.services.map((item) => [item.service, item]),
      );
      expect(byService.drive?.status).toBe("ok");
      expect(byService.docs?.status).toBe("ok");
      expect(byService.sheets?.status).toBe("disabled");
      expect(byService.sheets?.enableUrl).toContain(
        "console.developers.google.com/apis/api/sheets.googleapis.com/overview",
      );
      expect(byService.slides?.status).toBe("network_error");
      for (const item of result.services) {
        expect(typeof item.latencyMs).toBe("number");
        expect(item.latencyMs).toBeGreaterThanOrEqual(0);
      }
      expect(mocked).toHaveBeenCalledTimes(4);
    } finally {
      mocked.mockReset();
    }
  });
});
