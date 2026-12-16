import type { DriveSortBy, DriveSortOrder } from "../shared/rpc";

export interface DrivePrefs {
  viewMode: "list" | "grid";
  sortBy: DriveSortBy;
  sortOrder: DriveSortOrder;
}

export const DRIVE_PREFS_KEY = "paseo-gdocs:drive-prefs:v1";

const DEFAULT_PREFS: DrivePrefs = {
  viewMode: "list",
  sortBy: "modifiedTime",
  sortOrder: "desc",
};

const VALID_VIEW_MODES = new Set(["list", "grid"]);
const VALID_SORT_BY = new Set(["modifiedTime", "name", "size"]);
const VALID_SORT_ORDER = new Set(["asc", "desc"]);

function getStorage():
  | {
      getItem?: (key: string) => string | null;
      setItem?: (key: string, value: string) => void;
    }
  | undefined {
  try {
    return (globalThis as unknown as {
      localStorage?: {
        getItem?: (key: string) => string | null;
        setItem?: (key: string, value: string) => void;
      };
    }).localStorage;
  } catch {
    return undefined;
  }
}

export function readDrivePrefs(): DrivePrefs {
  try {
    const storage = getStorage();
    if (!storage || typeof storage.getItem !== "function") {
      return { ...DEFAULT_PREFS };
    }
    const raw = storage.getItem(DRIVE_PREFS_KEY);
    if (!raw) return { ...DEFAULT_PREFS };
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ...DEFAULT_PREFS };
    }
    const record = parsed as Record<string, unknown>;
    const viewMode =
      typeof record.viewMode === "string" && VALID_VIEW_MODES.has(record.viewMode)
        ? (record.viewMode as DrivePrefs["viewMode"])
        : DEFAULT_PREFS.viewMode;
    const sortBy =
      typeof record.sortBy === "string" && VALID_SORT_BY.has(record.sortBy)
        ? (record.sortBy as DriveSortBy)
        : DEFAULT_PREFS.sortBy;
    const sortOrder =
      typeof record.sortOrder === "string" && VALID_SORT_ORDER.has(record.sortOrder)
        ? (record.sortOrder as DriveSortOrder)
        : DEFAULT_PREFS.sortOrder;
    return { viewMode, sortBy, sortOrder };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

export function saveDrivePrefs(prefs: DrivePrefs): void {
  try {
    const storage = getStorage();
    if (!storage || typeof storage.setItem !== "function") return;
    storage.setItem(DRIVE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage may be unavailable, full, or blocked; preferences are non-critical.
  }
}
