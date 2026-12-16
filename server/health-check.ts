import type {
  ApiHealthItem,
  ApiHealthService,
} from "../shared/rpc";
import type { GoogleAuthManager } from "./google-auth";
import { httpRequest } from "./http-client";

export const HEALTH_CHECK_SERVICES: ApiHealthService[] = [
  "drive",
  "docs",
  "sheets",
  "slides",
];

const PROBE_URLS: Record<ApiHealthService, string> = {
  drive: "https://www.googleapis.com/drive/v3/about?fields=user(emailAddress)",
  docs: "https://docs.googleapis.com/v1/documents/__paseo_health_check__",
  sheets: "https://sheets.googleapis.com/v4/spreadsheets/__paseo_health_check__",
  slides: "https://slides.googleapis.com/v1/presentations/__paseo_health_check__",
};

const DISABLED_PATTERN =
  /SERVICE_DISABLED|accessNotConfigured|has not been used in project|is disabled/i;

export function extractEnableUrl(
  service: ApiHealthService,
  bodyText: string,
): string {
  const match = bodyText.match(
    /https:\/\/console\.(?:developers|cloud)\.google\.com\/apis\/[^\s"'<>\\]+/i,
  );
  if (match?.[0]) {
    return match[0].replace(/[),.;]+$/, "");
  }
  return `https://console.cloud.google.com/apis/library/${service}.googleapis.com`;
}

export function classifyApiProbeResult(
  service: ApiHealthService,
  httpStatus: number | null,
  bodyText: string,
  networkError: unknown,
): ApiHealthItem {
  if (networkError !== null && networkError !== undefined) {
    const detail =
      networkError instanceof Error
        ? networkError.message
        : String(networkError);
    return {
      service,
      status: "network_error",
      latencyMs: null,
      enableUrl: null,
      errorCode: "NETWORK_ERROR",
      detail: detail || null,
    };
  }

  if (httpStatus === null) {
    return {
      service,
      status: "network_error",
      latencyMs: null,
      enableUrl: null,
      errorCode: "NETWORK_ERROR",
      detail: null,
    };
  }

  if (httpStatus === 200 || httpStatus === 404 || httpStatus === 400) {
    return {
      service,
      status: "ok",
      latencyMs: null,
      enableUrl: null,
      errorCode: null,
      detail: null,
    };
  }

  if (httpStatus === 403) {
    if (DISABLED_PATTERN.test(bodyText)) {
      return {
        service,
        status: "disabled",
        latencyMs: null,
        enableUrl: extractEnableUrl(service, bodyText),
        errorCode: "SERVICE_DISABLED",
        detail: bodyText ? bodyText.slice(0, 300) : null,
      };
    }
    return {
      service,
      status: "auth_error",
      latencyMs: null,
      enableUrl: null,
      errorCode: "INSUFFICIENT_PERMISSION",
      detail: bodyText ? bodyText.slice(0, 300) : null,
    };
  }

  if (httpStatus === 401) {
    return {
      service,
      status: "auth_error",
      latencyMs: null,
      enableUrl: null,
      errorCode: "UNAUTHENTICATED",
      detail: bodyText ? bodyText.slice(0, 300) : null,
    };
  }

  return {
    service,
    status: "network_error",
    latencyMs: null,
    enableUrl: null,
    errorCode: `HTTP_${httpStatus}`,
    detail: bodyText ? bodyText.slice(0, 300) : null,
  };
}

export interface HealthCheckResult {
  checkedAt: string;
  authenticated: boolean;
  identity: string | null;
  activeMode: "service_account" | "oauth2" | "unconfigured" | "error";
  services: ApiHealthItem[];
}

export async function runHealthCheck(
  auth: GoogleAuthManager,
): Promise<HealthCheckResult> {
  const checkedAt = new Date().toISOString();
  const status = await auth.getStatus();

  if (!status.authenticated) {
    return {
      checkedAt,
      authenticated: false,
      identity: status.identity,
      activeMode: status.activeMode,
      services: HEALTH_CHECK_SERVICES.map((service) => ({
        service,
        status: "skipped",
        latencyMs: null,
        enableUrl: null,
        errorCode: null,
        detail: status.error ?? null,
      })),
    };
  }

  let accessToken: string;
  let identity: string | null = status.identity;
  try {
    const tokenInfo = await auth.getAccessToken();
    accessToken = tokenInfo.accessToken;
    identity = tokenInfo.identity ?? identity;
  } catch (error) {
    const detail = error instanceof Error ? error.message : String(error);
    return {
      checkedAt,
      authenticated: false,
      identity: null,
      activeMode: "error",
      services: HEALTH_CHECK_SERVICES.map((service) => ({
        service,
        status: "skipped",
        latencyMs: null,
        enableUrl: null,
        errorCode: null,
        detail,
      })),
    };
  }

  const headers = { Authorization: `Bearer ${accessToken}` };

  const probe = async (service: ApiHealthService): Promise<ApiHealthItem> => {
    const startedAt = Date.now();
    try {
      const resp = await httpRequest(PROBE_URLS[service], {
        headers,
        timeoutMs: 15_000,
        throwOnHttpError: false,
      });
      const bodyText = resp.body.toString("utf8");
      const result = classifyApiProbeResult(service, resp.status, bodyText, null);
      return { ...result, latencyMs: Date.now() - startedAt };
    } catch (error) {
      const result = classifyApiProbeResult(service, null, "", error);
      return { ...result, latencyMs: Date.now() - startedAt };
    }
  };

  const services = await Promise.all(
    HEALTH_CHECK_SERVICES.map((service) => probe(service)),
  );

  return {
    checkedAt,
    authenticated: true,
    identity,
    activeMode: status.activeMode,
    services,
  };
}
