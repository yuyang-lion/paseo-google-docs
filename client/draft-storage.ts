export interface DraftRecord {
  documentId: string;
  title: string;
  content: string;
  baseRevisionId: string | null;
  savedAt: number;
}

export interface SaveDraftInput {
  documentId: string;
  title: string;
  content: string;
  baseRevisionId: string | null;
  savedAt?: number;
}

export const DRAFT_KEY_PREFIX = "paseo-gdocs:draft:v1:";
export const DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  key?(index: number): string | null;
  readonly length?: number;
}

function getStorage(): StorageLike | null {
  try {
    const state = globalThis as unknown as { localStorage?: StorageLike };
    const storage = state.localStorage;
    if (!storage) return null;
    if (
      typeof storage.getItem !== "function" ||
      typeof storage.setItem !== "function" ||
      typeof storage.removeItem !== "function"
    ) {
      return null;
    }
    return storage;
  } catch {
    return null;
  }
}

export function buildDraftKey(documentId: string): string {
  return `${DRAFT_KEY_PREFIX}${documentId}`;
}

function parseRecord(raw: string): DraftRecord | null {
  try {
    const parsed = JSON.parse(raw) as Partial<DraftRecord> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.documentId !== "string" || !parsed.documentId) return null;
    if (typeof parsed.content !== "string") return null;
    if (typeof parsed.savedAt !== "number" || !Number.isFinite(parsed.savedAt)) return null;
    return {
      documentId: parsed.documentId,
      title: typeof parsed.title === "string" ? parsed.title : "",
      content: parsed.content,
      baseRevisionId: typeof parsed.baseRevisionId === "string" ? parsed.baseRevisionId : null,
      savedAt: parsed.savedAt,
    };
  } catch {
    return null;
  }
}

export function saveDraft(input: SaveDraftInput): DraftRecord | null {
  const storage = getStorage();
  if (!storage) return null;
  const record: DraftRecord = {
    documentId: input.documentId,
    title: input.title ?? "",
    content: input.content ?? "",
    baseRevisionId: input.baseRevisionId ?? null,
    savedAt: input.savedAt ?? Date.now(),
  };
  try {
    storage.setItem(buildDraftKey(record.documentId), JSON.stringify(record));
    return record;
  } catch {
    return null;
  }
}

export function readDraft(documentId: string, now: number = Date.now()): DraftRecord | null {
  const storage = getStorage();
  if (!storage) return null;
  const key = buildDraftKey(documentId);
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const record = parseRecord(raw);
    if (!record) {
      storage.removeItem(key);
      return null;
    }
    if (now - record.savedAt > DRAFT_TTL_MS) {
      storage.removeItem(key);
      return null;
    }
    return record;
  } catch {
    return null;
  }
}

export function clearDraft(documentId: string): void {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.removeItem(buildDraftKey(documentId));
  } catch {
    // ignore storage failures
  }
}

export function pruneExpiredDrafts(now: number = Date.now()): number {
  const storage = getStorage();
  if (!storage) return 0;
  let removed = 0;
  try {
    const keys: string[] = [];
    if (typeof storage.key === "function" && typeof storage.length === "number") {
      for (let i = 0; i < storage.length; i += 1) {
        const key = storage.key(i);
        if (key) keys.push(key);
      }
    }
    for (const key of keys) {
      if (!key.startsWith(DRAFT_KEY_PREFIX)) continue;
      const raw = storage.getItem(key);
      if (!raw) continue;
      const record = parseRecord(raw);
      if (!record || now - record.savedAt > DRAFT_TTL_MS) {
        storage.removeItem(key);
        removed += 1;
      }
    }
  } catch {
    return removed;
  }
  return removed;
}
