import { parseCodedError, type GDocsErrorCode } from "../shared/errors";
import type { Strings } from "./i18n";

type ErrorTemplateKey = `errorCode_${GDocsErrorCode}`;

function interpolate(template: string, params: Record<string, unknown>): string {
  let result = template.replace(/\{([a-zA-Z0-9_]+)\}/g, (_match, key: string) => {
    if (!(key in params)) return "";
    const value = params[key];
    return value === null || value === undefined ? "" : String(value);
  });
  result = result.replace(/\{[a-zA-Z0-9_]+\}/g, "");
  return result;
}

export function formatServerError(
  error: unknown,
  t: Strings,
  fallback?: string,
): string {
  const parsed = parseCodedError(error);
  if (parsed) {
    const key = `errorCode_${parsed.code}` as ErrorTemplateKey;
    const templates = t as unknown as Record<string, string | undefined>;
    const template = templates[key];
    if (template) {
      return interpolate(template, parsed.params);
    }
    return parsed.fallbackMessage || t.errorUnknown || fallback || parsed.code;
  }

  if (error instanceof Error) {
    const message = error.message.trim();
    if (message) return message;
  } else if (typeof error === "string") {
    const message = error.trim();
    if (message) return message;
  } else if (error && typeof error === "object" && "message" in error) {
    const message = String((error as { message?: unknown }).message ?? "").trim();
    if (message) return message;
  }
  return fallback ?? t.errorUnknown ?? "";
}
