import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  DRAFT_KEY_PREFIX,
  DRAFT_TTL_MS,
  buildDraftKey,
  clearDraft,
  pruneExpiredDrafts,
  readDraft,
  saveDraft,
} from "../client/draft-storage";

class MemoryStorage {
  private map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function setLocalStorage(value: unknown): void {
  (globalThis as unknown as { localStorage?: unknown }).localStorage = value;
}

function clearLocalStorage(): void {
  delete (globalThis as unknown as { localStorage?: unknown }).localStorage;
}

beforeEach(() => {
  setLocalStorage(new MemoryStorage());
});

afterEach(() => {
  clearLocalStorage();
});

describe("draft-storage", () => {
  it("saves, reads and clears drafts under the versioned key prefix", () => {
    expect(buildDraftKey("doc-1")).toBe(`${DRAFT_KEY_PREFIX}doc-1`);
    expect(DRAFT_KEY_PREFIX).toBe("paseo-gdocs:draft:v1:");

    const now = 5_000_000;
    const saved = saveDraft({
      documentId: "doc-1",
      title: "Draft Title",
      content: "Hello 草稿",
      baseRevisionId: "rev-1",
      savedAt: now - 1000,
    });
    expect(saved).toEqual({
      documentId: "doc-1",
      title: "Draft Title",
      content: "Hello 草稿",
      baseRevisionId: "rev-1",
      savedAt: now - 1000,
    });
    expect(readDraft("doc-1", now)).toEqual(saved);
    expect(readDraft("other-doc", now)).toBeNull();

    clearDraft("doc-1");
    expect(readDraft("doc-1", now)).toBeNull();
  });

  it("expires drafts older than 7 days on read and via pruneExpiredDrafts", () => {
    const now = 10 * DRAFT_TTL_MS;
    saveDraft({
      documentId: "expired",
      title: "",
      content: "old",
      baseRevisionId: null,
      savedAt: now - DRAFT_TTL_MS - 1,
    });
    saveDraft({
      documentId: "fresh",
      title: "",
      content: "new",
      baseRevisionId: null,
      savedAt: now - DRAFT_TTL_MS + 1000,
    });
    const storage = (globalThis as unknown as { localStorage: MemoryStorage }).localStorage;
    storage.setItem("unrelated:key", "keep");

    expect(readDraft("expired", now)).toBeNull();
    expect(storage.getItem(buildDraftKey("expired"))).toBeNull();

    saveDraft({
      documentId: "expired-2",
      title: "",
      content: "old",
      baseRevisionId: null,
      savedAt: now - DRAFT_TTL_MS - 1,
    });
    expect(pruneExpiredDrafts(now)).toBe(1);
    expect(readDraft("fresh", now)?.content).toBe("new");
    expect(storage.getItem("unrelated:key")).toBe("keep");
  });

  it("degrades safely when localStorage is missing", () => {
    clearLocalStorage();
    expect(
      saveDraft({
        documentId: "doc-1",
        title: "t",
        content: "c",
        baseRevisionId: null,
      }),
    ).toBeNull();
    expect(readDraft("doc-1")).toBeNull();
    expect(() => clearDraft("doc-1")).not.toThrow();
    expect(pruneExpiredDrafts()).toBe(0);
  });

  it("degrades safely when localStorage methods throw", () => {
    const throwing = {
      length: 1,
      key(): string | null {
        throw new Error("blocked");
      },
      getItem(): string | null {
        throw new Error("blocked");
      },
      setItem(): void {
        throw new Error("blocked");
      },
      removeItem(): void {
        throw new Error("blocked");
      },
    };
    setLocalStorage(throwing);
    expect(
      saveDraft({
        documentId: "doc-1",
        title: "t",
        content: "c",
        baseRevisionId: null,
      }),
    ).toBeNull();
    expect(readDraft("doc-1")).toBeNull();
    expect(() => clearDraft("doc-1")).not.toThrow();
    expect(pruneExpiredDrafts()).toBe(0);
  });

  it("removes corrupted draft payloads on read", () => {
    const storage = (globalThis as unknown as { localStorage: MemoryStorage }).localStorage;
    storage.setItem(buildDraftKey("bad"), "{not-json");
    expect(readDraft("bad")).toBeNull();
    expect(storage.getItem(buildDraftKey("bad"))).toBeNull();

    storage.setItem(buildDraftKey("bad2"), JSON.stringify({ documentId: "bad2", content: 1 }));
    expect(readDraft("bad2")).toBeNull();
  });
});
