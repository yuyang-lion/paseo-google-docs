export function extractMatchingOAuthCallback(
  rawText: string,
  expectedState: string,
): string | null {
  const trimmed = String(rawText ?? "").trim();
  const state = String(expectedState ?? "").trim();
  if (!trimmed || !state || !/^https?:\/\//i.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.searchParams.get("state") !== state) return null;
  const hasCode = parsed.searchParams.has("code");
  const hasError = parsed.searchParams.has("error");
  if (!hasCode && !hasError) return null;
  return trimmed;
}

export function looksLikeOAuthCallbackUrl(rawText: string): boolean {
  const trimmed = String(rawText ?? "").trim();
  if (!trimmed || !/^https?:\/\//i.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return parsed.searchParams.has("code");
  } catch {
    return false;
  }
}
