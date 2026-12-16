import { useState } from "react";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import type {
  DriveFile,
  DriveSection,
  DriveSortBy,
  DriveSortOrder,
} from "../shared/rpc";
import { GoogleFileIcon, GoogleNavIcon } from "./google-icons";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";

const popupShadow =
  Platform.OS === "web"
    ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
    : { elevation: 10 };

function SelectionCheckbox({
  checked,
  g,
}: {
  checked: boolean;
  g: GooglePalette;
}) {
  return (
    <View
      style={{
        width: 18,
        height: 18,
        borderRadius: 4,
        borderWidth: 1.5,
        borderColor: checked ? g.docsBlue : g.borderStrong,
        backgroundColor: checked ? g.docsBlue : "transparent",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {checked ? (
        <Text style={{ fontSize: 11, fontWeight: "700", color: g.textOnPrimary, lineHeight: 13 }}>
          ✓
        </Text>
      ) : null}
    </View>
  );
}

function subtleFill(g: GooglePalette): string {
  return g.isDark ? "#282A2C" : "#F0F4F9";
}

function hoverFill(g: GooglePalette): string {
  return g.isDark ? "#2D2F31" : "#F0F4F9";
}

function formatDriveTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${mm}-${dd} ${hh}:${mi}`;
  } catch {
    return iso.slice(0, 16);
  }
}

function formatDriveBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "—";
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export interface DriveFileActionHandlers {
  onOpenItem(file: DriveFile): void;
  onOpenExternal(file: DriveFile): void;
  onRename(file: DriveFile): void;
  onSetStar(file: DriveFile, starred: boolean): void;
  onTrash(file: DriveFile): void;
  onRestore(file: DriveFile): void;
  onMove(file: DriveFile): void;
  onCopyLink(file: DriveFile): void;
  onShare(file: DriveFile): void;
  onCopyFile(file: DriveFile): void;
  onDeleteForever(file: DriveFile): void;
}

function ownerInitial(file: DriveFile, g: GooglePalette, t: Strings): string {
  const name = file.ownerName || file.ownerEmail || t.browserOwnerMe;
  void g;
  return name.trim().charAt(0).toUpperCase() || t.browserOwnerMe;
}

function fileKindLabel(kind: DriveFile["fileKind"], t: Strings): string {
  switch (kind) {
    case "doc":
      return t.filterDoc;
    case "sheet":
      return t.filterSheet;
    case "slide":
      return t.filterSlide;
    case "markdown":
      return t.filterMarkdown;
    case "pdf":
      return t.filterPdf;
    case "image":
      return t.filterImage;
    case "office":
      return t.filterOffice;
    case "other":
      return t.fileKindOther;
    default:
      return "";
  }
}

function MenuActions({
  file,
  g,
  t,
  section,
  handlers,
  onClose,
}: {
  file: DriveFile;
  g: GooglePalette;
  t: Strings;
  section: DriveSection;
  handlers: DriveFileActionHandlers;
  onClose(): void;
}) {
  const actionStyle = {
    height: 34,
    paddingHorizontal: 12,
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 8,
  };
  return (
    <View
      style={{
        width: 200,
        borderRadius: 10,
        backgroundColor: g.paperBg,
        borderWidth: 1,
        borderColor: g.border,
        paddingVertical: 4,
        ...popupShadow,
      }}
    >
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          onClose();
          handlers.onOpenItem(file);
        }}
        style={actionStyle}
      >
        <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
          {file.isFolder ? t.browserMenuOpenFolder : t.browserMenuOpen}
        </Text>
      </Pressable>
      {!file.isFolder ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onClose();
            handlers.onOpenExternal(file);
          }}
          style={actionStyle}
        >
          <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
            {t.commonOpenInChrome}
          </Text>
        </Pressable>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          onClose();
          handlers.onShare(file);
        }}
        style={actionStyle}
      >
        <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
          {t.browserMenuShare}
        </Text>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          onClose();
          handlers.onCopyLink(file);
        }}
        style={actionStyle}
      >
        <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
          {t.browserMenuCopyLink}
        </Text>
      </Pressable>
      {section !== "trash" ? (
        <>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              handlers.onMove(file);
            }}
            style={actionStyle}
          >
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
              {t.browserMenuMoveTo}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              handlers.onCopyFile(file);
            }}
            style={actionStyle}
          >
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
              {t.browserMenuMakeCopy}
            </Text>
          </Pressable>
        </>
      ) : null}
      <Pressable
        accessibilityRole="button"
        onPress={() => {
          onClose();
          handlers.onRename(file);
        }}
        style={actionStyle}
      >
        <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.browserMenuRename}</Text>
      </Pressable>
      {file.starred ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onClose();
            handlers.onSetStar(file, false);
          }}
          style={actionStyle}
        >
          <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.browserMenuUnstar}</Text>
        </Pressable>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onClose();
            handlers.onSetStar(file, true);
          }}
          style={actionStyle}
        >
          <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.browserMenuStar}</Text>
        </Pressable>
      )}
      {section === "trash" ? (
        <>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              handlers.onRestore(file);
            }}
            style={actionStyle}
          >
            <Text style={{ fontSize: 12.5, color: g.sheetsGreen }}>{t.browserMenuRestore}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              onClose();
              handlers.onDeleteForever(file);
            }}
            style={actionStyle}
          >
            <Text style={{ fontSize: 12.5, color: g.googleRed }}>
              {t.browserMenuDeleteForever}
            </Text>
          </Pressable>
        </>
      ) : (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            onClose();
            handlers.onTrash(file);
          }}
          style={actionStyle}
        >
          <Text style={{ fontSize: 12.5, color: g.googleRed }}>{t.browserMenuTrash}</Text>
        </Pressable>
      )}
    </View>
  );
}

export function DriveListView({
  g,
  t,
  compact,
  folders,
  files,
  section,
  handlers,
  hasNextPage,
  loadingMore,
  onLoadMore,
  selectMode,
  selectedIds,
  onToggleSelect,
}: {
  g: GooglePalette;
  t: Strings;
  compact: boolean;
  folders: DriveFile[];
  files: DriveFile[];
  section: DriveSection;
  handlers: DriveFileActionHandlers;
  hasNextPage?: boolean;
  loadingMore?: boolean;
  onLoadMore?(): void;
  selectMode?: boolean;
  selectedIds?: string[];
  onToggleSelect?(file: DriveFile): void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const items = [...folders, ...files];

  return (
    <View style={{ flex: 1, minHeight: 0 }}>
      <View style={{ paddingHorizontal: 18 }}>
        <View
          style={{
            height: 36,
            flexDirection: "row",
            alignItems: "center",
            borderBottomWidth: 1,
            borderBottomColor: g.border,
          }}
        >
          <Text style={{ flex: 1, fontSize: 12.5, color: g.textSecondary }}>
            {t.browserColName}
          </Text>
          {!compact ? (
            <Text style={{ width: 150, fontSize: 12.5, color: g.textSecondary }}>
              {t.browserColOwner}
            </Text>
          ) : null}
          <Text style={{ width: 110, fontSize: 12.5, color: g.textSecondary }}>
            {t.browserColModified}
          </Text>
          {!compact ? (
            <Text style={{ width: 78, fontSize: 12.5, color: g.textSecondary }}>
              {t.browserColSize}
            </Text>
          ) : null}
          <View style={{ width: 38 }} />
        </View>
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 32 }}
      >
        {items.map((file) => {
          const menuOpen = menuId === file.id;
          const hovered = hoveredId === file.id;
          const selected = Boolean(selectedIds?.includes(file.id));
          const ownerDisplay = file.ownerName || file.ownerEmail || t.browserOwnerMe;
          const iconKind = file.isFolder ? "folder" : file.fileKind;
          return (
            <View
              key={file.id}
              style={{
                borderBottomWidth: 1,
                borderBottomColor: g.isDark ? "#2D2F31" : "#ECEFF1",
              }}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  if (selectMode) {
                    onToggleSelect?.(file);
                    return;
                  }
                  setMenuId(null);
                  handlers.onOpenItem(file);
                }}
                onHoverIn={() => setHoveredId(file.id)}
                onHoverOut={() => setHoveredId((cur) => (cur === file.id ? null : cur))}
                style={{
                  height: 46,
                  flexDirection: "row",
                  alignItems: "center",
                  backgroundColor: selected
                    ? g.isDark
                      ? g.docsBlueContainer
                      : g.docsBlueSoft
                    : hovered
                      ? hoverFill(g)
                      : "transparent",
                }}
              >
                <View
                  style={{
                    flex: 1,
                    minWidth: 0,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  {selectMode ? <SelectionCheckbox checked={selected} g={g} /> : null}
                  <GoogleFileIcon kind={iconKind} size={18} dark={g.isDark} />
                  <Text
                    numberOfLines={1}
                    style={{
                      fontSize: 13.5,
                      fontWeight: "500",
                      color: g.textPrimary,
                      flexShrink: 1,
                    }}
                  >
                    {file.name}
                  </Text>
                  {file.shared ? (
                    <GoogleNavIcon name="people" size={14} color={g.textSecondary} />
                  ) : null}
                  {file.starred ? (
                    <Text style={{ fontSize: 13, color: "#F4B400" }}>★</Text>
                  ) : null}
                  {!file.isFolder ? (
                    <Text style={{ fontSize: 10.5, color: g.textSecondary }}>
                      {fileKindLabel(file.fileKind, t)}
                    </Text>
                  ) : null}
                </View>

                {!compact ? (
                  <View
                    style={{
                      width: 150,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                    }}
                  >
                    <View
                      style={{
                        width: 22,
                        height: 22,
                        borderRadius: 11,
                        backgroundColor: "#5E35B1",
                        alignItems: "center",
                        justifyContent: "center",
                      }}
                    >
                      <Text style={{ fontSize: 10, fontWeight: "700", color: "#FFFFFF" }}>
                        {ownerInitial(file, g, t)}
                      </Text>
                    </View>
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 12.5, color: g.textSecondary, flexShrink: 1 }}
                    >
                      {ownerDisplay}
                    </Text>
                  </View>
                ) : null}

                <Text style={{ width: 110, fontSize: 13, color: g.textSecondary }}>
                  {formatDriveTime(file.modifiedTime)}
                </Text>

                {!compact ? (
                  <Text style={{ width: 78, fontSize: 13, color: g.textSecondary }}>
                    {!file.isFolder && file.size !== null ? formatDriveBytes(file.size) : "—"}
                  </Text>
                ) : null}

                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={`${file.name} — ${t.browserMoreActions}`}
                  onPress={(event) => {
                    const withStop = event as unknown as { stopPropagation?: () => void };
                    withStop.stopPropagation?.();
                    setMenuId(menuOpen ? null : file.id);
                  }}
                  style={{ width: 38, height: 46, alignItems: "center", justifyContent: "center" }}
                >
                  <GoogleNavIcon name="more" size={18} color={g.textSecondary} />
                </Pressable>
              </Pressable>

              {menuOpen ? (
                <View style={{ alignItems: "flex-end", paddingRight: 10, paddingBottom: 8 }}>
                  <MenuActions
                    file={file}
                    g={g}
                    t={t}
                    section={section}
                    handlers={handlers}
                    onClose={() => setMenuId(null)}
                  />
                </View>
              ) : null}
            </View>
          );
        })}
        {hasNextPage ? (
          <View style={{ alignItems: "center", paddingTop: 16 }}>
            <Pressable
              accessibilityRole="button"
              disabled={Boolean(loadingMore)}
              onPress={onLoadMore}
              style={{
                height: 34,
                paddingHorizontal: 16,
                borderRadius: 17,
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.paperBg,
                alignItems: "center",
                justifyContent: "center",
                opacity: loadingMore ? 0.5 : 1,
              }}
            >
              <Text style={{ fontSize: 12.5, fontWeight: "500", color: g.textPrimary }}>
                {loadingMore ? t.browserLoadingMore : t.browserLoadMore}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

export function DriveGridView({
  g,
  t,
  compact,
  folders,
  files,
  section,
  handlers,
  hasNextPage,
  loadingMore,
  onLoadMore,
  selectMode,
  selectedIds,
  onToggleSelect,
}: {
  g: GooglePalette;
  t: Strings;
  compact: boolean;
  folders: DriveFile[];
  files: DriveFile[];
  section: DriveSection;
  handlers: DriveFileActionHandlers;
  hasNextPage?: boolean;
  loadingMore?: boolean;
  onLoadMore?(): void;
  selectMode?: boolean;
  selectedIds?: string[];
  onToggleSelect?(file: DriveFile): void;
}) {
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);

  return (
    <ScrollView
      style={{ flex: 1 }}
      contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 32 }}
    >
      {folders.map((folder) => {
        const menuOpen = menuId === folder.id;
        const hovered = hoveredId === folder.id;
        const selected = Boolean(selectedIds?.includes(folder.id));
        return (
          <View key={folder.id} style={{ marginBottom: 8 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (selectMode) {
                  onToggleSelect?.(folder);
                  return;
                }
                setMenuId(null);
                handlers.onOpenItem(folder);
              }}
              onHoverIn={() => setHoveredId(folder.id)}
              onHoverOut={() => setHoveredId((cur) => (cur === folder.id ? null : cur))}
              style={{
                height: 48,
                borderRadius: 12,
                backgroundColor: selected
                  ? g.isDark
                    ? g.docsBlueContainer
                    : g.docsBlueSoft
                  : hovered
                    ? g.isDark
                      ? "#323538"
                      : "#E7ECF3"
                    : subtleFill(g),
                paddingHorizontal: 12,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              }}
            >
              {selectMode ? <SelectionCheckbox checked={selected} g={g} /> : null}
              <GoogleFileIcon kind="folder" size={18} dark={g.isDark} />
              <Text
                numberOfLines={1}
                style={{ fontSize: 13, fontWeight: "500", color: g.textPrimary, flex: 1 }}
              >
                {folder.name}
              </Text>
              {folder.shared ? (
                <GoogleNavIcon name="people" size={14} color={g.textSecondary} />
              ) : null}
              {folder.starred ? <Text style={{ fontSize: 13, color: "#F4B400" }}>★</Text> : null}
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${folder.name} — ${t.browserMoreActions}`}
                onPress={(event) => {
                  const withStop = event as unknown as { stopPropagation?: () => void };
                  withStop.stopPropagation?.();
                  setMenuId(menuOpen ? null : folder.id);
                }}
                style={{ width: 30, height: 30, alignItems: "center", justifyContent: "center" }}
              >
                <GoogleNavIcon name="more" size={18} color={g.textSecondary} />
              </Pressable>
            </Pressable>
            {menuOpen ? (
              <View style={{ alignItems: "flex-end", paddingTop: 4 }}>
                <MenuActions
                  file={folder}
                  g={g}
                  t={t}
                  section={section}
                  handlers={handlers}
                  onClose={() => setMenuId(null)}
                />
              </View>
            ) : null}
          </View>
        );
      })}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {files.map((file) => {
          const menuOpen = menuId === file.id;
          const hovered = hoveredId === file.id;
          const selected = Boolean(selectedIds?.includes(file.id));
          const ownerDisplay = file.ownerName || file.ownerEmail || t.browserOwnerMe;
          return (
            <View
              key={file.id}
              style={{
                flexBasis: compact ? "46%" : 170,
                flexGrow: 1,
                maxWidth: compact ? "48%" : 230,
              }}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  if (selectMode) {
                    onToggleSelect?.(file);
                    return;
                  }
                  setMenuId(null);
                  handlers.onOpenItem(file);
                }}
                onHoverIn={() => setHoveredId(file.id)}
                onHoverOut={() => setHoveredId((cur) => (cur === file.id ? null : cur))}
                style={{
                  borderRadius: 12,
                  backgroundColor: selected
                    ? g.isDark
                      ? g.docsBlueContainer
                      : g.docsBlueSoft
                    : hovered
                      ? g.isDark
                        ? "#323538"
                        : "#E7ECF3"
                      : subtleFill(g),
                  padding: 10,
                  gap: 8,
                }}
              >
                <View
                  style={{
                    height: 104,
                    borderRadius: 8,
                    backgroundColor: g.paperBg,
                    alignItems: "center",
                    justifyContent: "center",
                    flexDirection: "row",
                    gap: 10,
                  }}
                >
                  {selectMode ? <SelectionCheckbox checked={selected} g={g} /> : null}
                  <GoogleFileIcon kind={file.fileKind} size={44} dark={g.isDark} />
                </View>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 12.5, fontWeight: "500", color: g.textPrimary }}
                    >
                      {file.name}
                    </Text>
                    <Text numberOfLines={1} style={{ fontSize: 10.5, color: g.textSecondary }}>
                      {fileKindLabel(file.fileKind, t)} · {ownerDisplay} · {formatDriveTime(file.modifiedTime)}
                      {file.size !== null ? ` · ${formatDriveBytes(file.size)}` : ""}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${file.name} — ${t.browserMoreActions}`}
                    onPress={(event) => {
                      const withStop = event as unknown as { stopPropagation?: () => void };
                      withStop.stopPropagation?.();
                      setMenuId(menuOpen ? null : file.id);
                    }}
                    style={{
                      width: 28,
                      height: 28,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <GoogleNavIcon name="more" size={17} color={g.textSecondary} />
                  </Pressable>
                </View>
              </Pressable>
              {menuOpen ? (
                <View style={{ alignItems: "flex-end", paddingTop: 4 }}>
                  <MenuActions
                    file={file}
                    g={g}
                    t={t}
                    section={section}
                    handlers={handlers}
                    onClose={() => setMenuId(null)}
                  />
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
      {hasNextPage ? (
        <View style={{ alignItems: "center", paddingTop: 16 }}>
          <Pressable
            accessibilityRole="button"
            disabled={Boolean(loadingMore)}
            onPress={onLoadMore}
            style={{
              height: 34,
              paddingHorizontal: 16,
              borderRadius: 17,
              borderWidth: 1,
              borderColor: g.border,
              backgroundColor: g.paperBg,
              alignItems: "center",
              justifyContent: "center",
              opacity: loadingMore ? 0.5 : 1,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: g.textPrimary }}>
              {loadingMore ? t.browserLoadingMore : t.browserLoadMore}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </ScrollView>
  );
}

export type DriveFilterKind =
  | "all"
  | "doc"
  | "sheet"
  | "slide"
  | "markdown"
  | "pdf"
  | "image"
  | "office";

export function DriveContentToolbar({
  g,
  t,
  compact,
  section,
  folderStack,
  onOpenRoot,
  onCrumbClick,
  onOpenDrawer,
  viewMode,
  onViewModeChange,
  filterKind,
  onFilterChange,
  sortBy,
  sortOrder,
  onSortByChange,
  onSortOrderChange,
  selectMode,
  onToggleSelectMode,
}: {
  g: GooglePalette;
  t: Strings;
  compact: boolean;
  section: DriveSection;
  folderStack: Array<{ id: string; name: string }>;
  onOpenRoot(): void;
  onCrumbClick(index: number): void;
  onOpenDrawer(): void;
  viewMode: "list" | "grid";
  onViewModeChange(mode: "list" | "grid"): void;
  filterKind: DriveFilterKind;
  onFilterChange(kind: DriveFilterKind): void;
  sortBy: DriveSortBy;
  sortOrder: DriveSortOrder;
  onSortByChange(sortBy: DriveSortBy): void;
  onSortOrderChange(sortOrder: DriveSortOrder): void;
  selectMode: boolean;
  onToggleSelectMode(): void;
}) {
  const filterItems: Array<{ id: DriveFilterKind; label: string }> = [
    { id: "all", label: t.filterAll },
    { id: "doc", label: t.filterDoc },
    { id: "sheet", label: t.filterSheet },
    { id: "slide", label: t.filterSlide },
    { id: "markdown", label: t.filterMarkdown },
    { id: "pdf", label: t.filterPdf },
    { id: "image", label: t.filterImage },
    { id: "office", label: t.filterOffice },
  ];
  const sectionLabels: Record<DriveSection, string> = {
    "my-drive": t.navMyDrive,
    shared: t.navShared,
    recent: t.navRecent,
    starred: t.navStarred,
    trash: t.navTrash,
  };
  return (
    <>
      <View
        style={{
          paddingHorizontal: 18,
          paddingTop: 16,
          paddingBottom: 8,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        {compact ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.browserOpenDrawer}
            onPress={onOpenDrawer}
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <GoogleNavIcon name="menu" size={20} color={g.textSecondary} />
          </Pressable>
        ) : null}

        <View
          style={{
            flex: 1,
            minWidth: 0,
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 6,
          }}
        >
          {section === "my-drive" ? (
            <>
              <Pressable accessibilityRole="button" onPress={onOpenRoot} style={{ paddingVertical: 2 }}>
                <Text style={{ fontSize: 18, fontWeight: "400", color: g.textPrimary }}>
                  {t.browserRootMyDrive}
                </Text>
              </Pressable>
              {folderStack.map((crumb, idx) => (
                <View
                  key={`${crumb.id}-${idx}`}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                >
                  <Text style={{ fontSize: 16, color: g.textSecondary }}>›</Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => onCrumbClick(idx)}
                    style={{ paddingVertical: 2 }}
                  >
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 18, fontWeight: "400", color: g.textPrimary }}
                    >
                      {crumb.name}
                    </Text>
                  </Pressable>
                </View>
              ))}
            </>
          ) : (
            <Text style={{ fontSize: 18, fontWeight: "400", color: g.textPrimary }}>
              {sectionLabels[section]}
            </Text>
          )}
        </View>

        <View
          style={{
            height: 30,
            borderRadius: 15,
            borderWidth: 1,
            borderColor: g.isDark ? "#5F6368" : "#747775",
            flexDirection: "row",
            overflow: "hidden",
          }}
        >
          {(["list", "grid"] as const).map((mode) => {
            const active = viewMode === mode;
            const activeBg = g.isDark ? g.docsBlueContainer : "#C2E7FF";
            const activeColor = g.isDark ? g.docsBlueOnContainer : "#001D35";
            return (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={mode === "list" ? t.browserViewListLabel : t.browserViewGridLabel}
                key={mode}
                onPress={() => onViewModeChange(mode)}
                style={{
                  height: 28,
                  paddingHorizontal: 9,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 4,
                  backgroundColor: active ? activeBg : "transparent",
                }}
              >
                {active ? (
                  <Text style={{ fontSize: 11, fontWeight: "700", color: activeColor }}>✓</Text>
                ) : null}
                <GoogleNavIcon name={mode} size={16} color={active ? activeColor : g.textSecondary} />
              </Pressable>
            );
          })}
        </View>
        <Pressable
          accessibilityRole="button"
          onPress={onToggleSelectMode}
          style={{
            height: 30,
            paddingHorizontal: 10,
            borderRadius: 15,
            borderWidth: 1,
            borderColor: selectMode ? g.docsBlue : g.isDark ? "#5F6368" : "#747775",
            backgroundColor: selectMode ? (g.isDark ? g.docsBlueContainer : "#C2E7FF") : "transparent",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text
            style={{
              fontSize: 12,
              fontWeight: selectMode ? "600" : "500",
              color: selectMode
                ? g.isDark
                  ? g.docsBlueOnContainer
                  : "#001D35"
                : g.textPrimary,
            }}
          >
            {selectMode ? t.batchSelectDone : t.batchSelect}
          </Text>
        </Pressable>
      </View>

      <View
        style={{
          paddingHorizontal: 18,
          paddingBottom: 12,
          flexDirection: "row",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        {filterItems.map((item) => {
          const active = filterKind === item.id;
          const activeBg = g.isDark ? g.docsBlueContainer : "#C2E7FF";
          const activeText = g.isDark ? g.docsBlueOnContainer : "#001D35";
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => onFilterChange(item.id)}
              style={{
                height: 30,
                paddingHorizontal: 12,
                borderRadius: 8,
                borderWidth: active ? 0 : 1,
                borderColor: g.isDark ? "#5F6368" : "#747775",
                backgroundColor: active ? activeBg : "transparent",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  fontSize: 12.5,
                  fontWeight: active ? "500" : "400",
                  color: active ? activeText : g.textSecondary,
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View
        style={{
          paddingHorizontal: 18,
          paddingBottom: 12,
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
        }}
      >
        <Text style={{ fontSize: 12, color: g.textSecondary }}>
          {t.browserSortLabel}:
        </Text>
        {(
          [
            { id: "modifiedTime" as const, label: t.browserSortModified },
            { id: "name" as const, label: t.browserSortName },
            { id: "size" as const, label: t.browserSortSize },
          ]
        ).map((item) => {
          const active = sortBy === item.id;
          const activeBg = g.isDark ? g.docsBlueContainer : "#C2E7FF";
          const activeText = g.isDark ? g.docsBlueOnContainer : "#001D35";
          return (
            <Pressable
              key={item.id}
              accessibilityRole="button"
              onPress={() => onSortByChange(item.id)}
              style={{
                height: 26,
                paddingHorizontal: 10,
                borderRadius: 13,
                borderWidth: active ? 0 : 1,
                borderColor: g.border,
                backgroundColor: active ? activeBg : "transparent",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text
                style={{
                  fontSize: 11.5,
                  fontWeight: active ? "600" : "400",
                  color: active ? activeText : g.textSecondary,
                }}
              >
                {item.label}
              </Text>
            </Pressable>
          );
        })}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={sortOrder === "asc" ? t.browserSortAsc : t.browserSortDesc}
          onPress={() => onSortOrderChange(sortOrder === "asc" ? "desc" : "asc")}
          style={{
            height: 26,
            paddingHorizontal: 10,
            borderRadius: 13,
            borderWidth: 1,
            borderColor: g.border,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
            {sortOrder === "asc" ? "↑" : "↓"}{" "}
            {sortOrder === "asc" ? t.browserSortAsc : t.browserSortDesc}
          </Text>
        </Pressable>
      </View>
    </>
  );
}

export function DriveContentState({
  g,
  t,
  kind,
  searchActive,
  errorMessage,
  onRetry,
}: {
  g: GooglePalette;
  t: Strings;
  kind: "loading" | "error" | "empty";
  searchActive?: boolean;
  errorMessage?: string;
  onRetry?(): void;
}) {
  if (kind === "loading") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <Text style={{ fontSize: 13, color: g.textSecondary }}>{t.browserLoading}</Text>
      </View>
    );
  }
  if (kind === "error") {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
        <View
          style={{
            maxWidth: 420,
            width: "100%",
            borderRadius: 16,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            padding: 20,
            alignItems: "center",
            gap: 10,
          }}
        >
          <Text style={{ fontSize: 15, fontWeight: "600", color: g.textPrimary }}>
            {t.browserLoadErrorTitle}
          </Text>
          <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary, textAlign: "center" }}>
            {errorMessage || t.browserLoadErrorFallback}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={onRetry}
            style={{
              height: 34,
              paddingHorizontal: 16,
              borderRadius: 17,
              backgroundColor: g.docsBlue,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textOnPrimary }}>
              {t.commonRetry}
            </Text>
          </Pressable>
        </View>
      </View>
    );
  }
  return (
    <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 8 }}>
      <GoogleNavIcon name="cloud" size={42} color={g.isDark ? "#5F6368" : "#C4C7C5"} />
      <Text style={{ fontSize: 15, fontWeight: "500", color: g.textPrimary }}>
        {searchActive ? t.browserEmptySearchTitle : t.browserEmptyTitle}
      </Text>
      <Text style={{ fontSize: 12.5, color: g.textSecondary, textAlign: "center" }}>
        {searchActive ? t.browserEmptySearchDesc : t.browserEmptyDesc}
      </Text>
    </View>
  );
}

export function DriveContentArea({
  g,
  t,
  compact,
  section,
  folderStack,
  onOpenRoot,
  onCrumbClick,
  onOpenDrawer,
  viewMode,
  onViewModeChange,
  filterKind,
  onFilterChange,
  isLoading,
  isError,
  errorMessage,
  onRetry,
  emptySearch,
  folders,
  files,
  handlers,
  sortBy,
  sortOrder,
  onSortByChange,
  onSortOrderChange,
  hasNextPage,
  loadingMore,
  onLoadMore,
  selectMode,
  onToggleSelectMode,
  selectedIds,
  onToggleSelect,
  onSelectAll,
  onClearSelection,
  batchBusy,
  onBatchMove,
  onBatchStar,
  onBatchTrash,
  onBatchRestore,
  onBatchDeleteForever,
}: {
  g: GooglePalette;
  t: Strings;
  compact: boolean;
  section: DriveSection;
  folderStack: Array<{ id: string; name: string }>;
  onOpenRoot(): void;
  onCrumbClick(index: number): void;
  onOpenDrawer(): void;
  viewMode: "list" | "grid";
  onViewModeChange(mode: "list" | "grid"): void;
  filterKind: DriveFilterKind;
  onFilterChange(kind: DriveFilterKind): void;
  isLoading: boolean;
  isError: boolean;
  errorMessage?: string;
  onRetry(): void;
  emptySearch: boolean;
  folders: DriveFile[];
  files: DriveFile[];
  handlers: DriveFileActionHandlers;
  sortBy: DriveSortBy;
  sortOrder: DriveSortOrder;
  onSortByChange(sortBy: DriveSortBy): void;
  onSortOrderChange(sortOrder: DriveSortOrder): void;
  hasNextPage: boolean;
  loadingMore: boolean;
  onLoadMore(): void;
  selectMode: boolean;
  onToggleSelectMode(): void;
  selectedIds: string[];
  onToggleSelect(file: DriveFile): void;
  onSelectAll(): void;
  onClearSelection(): void;
  batchBusy?: boolean;
  onBatchMove(): void;
  onBatchStar(): void;
  onBatchTrash(): void;
  onBatchRestore(): void;
  onBatchDeleteForever(): void;
}) {
  const hasItems = folders.length > 0 || files.length > 0;
  return (
    <View
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        backgroundColor: g.paperBg,
        borderRadius: 16,
        marginRight: 12,
        marginBottom: 12,
        overflow: "hidden",
      }}
    >
      <DriveContentToolbar
        g={g}
        t={t}
        compact={compact}
        section={section}
        folderStack={folderStack}
        onOpenRoot={onOpenRoot}
        onCrumbClick={onCrumbClick}
        onOpenDrawer={onOpenDrawer}
        viewMode={viewMode}
        onViewModeChange={onViewModeChange}
        filterKind={filterKind}
        onFilterChange={onFilterChange}
        sortBy={sortBy}
        sortOrder={sortOrder}
        onSortByChange={onSortByChange}
        onSortOrderChange={onSortOrderChange}
        selectMode={selectMode}
        onToggleSelectMode={onToggleSelectMode}
      />
      {selectMode ? (
        <View
          style={{
            marginHorizontal: 18,
            marginBottom: 10,
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 12,
            backgroundColor: g.isDark ? g.docsBlueContainer : "#E8F0FE",
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
            {t.batchSelectedCount.replace("{count}", String(selectedIds.length))}
          </Text>
          <Pressable accessibilityRole="button" onPress={onSelectAll} style={{ paddingHorizontal: 6, paddingVertical: 3 }}>
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.docsBlueDark }}>
              {t.batchSelectAll}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={selectedIds.length === 0}
            onPress={onClearSelection}
            style={{ paddingHorizontal: 6, paddingVertical: 3, opacity: selectedIds.length === 0 ? 0.4 : 1 }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textSecondary }}>
              {t.batchClearSelection}
            </Text>
          </Pressable>
          {section === "trash" ? (
            <>
              <Pressable
                accessibilityRole="button"
                disabled={selectedIds.length === 0 || Boolean(batchBusy)}
                onPress={onBatchRestore}
                style={{ paddingHorizontal: 6, paddingVertical: 3, opacity: selectedIds.length === 0 || batchBusy ? 0.4 : 1 }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.sheetsGreen }}>
                  {t.batchRestore}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={selectedIds.length === 0 || Boolean(batchBusy)}
                onPress={onBatchDeleteForever}
                style={{ paddingHorizontal: 6, paddingVertical: 3, opacity: selectedIds.length === 0 || batchBusy ? 0.4 : 1 }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.googleRed }}>
                  {t.batchDeleteForever}
                </Text>
              </Pressable>
            </>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                disabled={selectedIds.length === 0 || Boolean(batchBusy)}
                onPress={onBatchMove}
                style={{ paddingHorizontal: 6, paddingVertical: 3, opacity: selectedIds.length === 0 || batchBusy ? 0.4 : 1 }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.docsBlueDark }}>
                  {t.batchMove}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={selectedIds.length === 0 || Boolean(batchBusy)}
                onPress={onBatchStar}
                style={{ paddingHorizontal: 6, paddingVertical: 3, opacity: selectedIds.length === 0 || batchBusy ? 0.4 : 1 }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
                  {t.batchStar}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={selectedIds.length === 0 || Boolean(batchBusy)}
                onPress={onBatchTrash}
                style={{ paddingHorizontal: 6, paddingVertical: 3, opacity: selectedIds.length === 0 || batchBusy ? 0.4 : 1 }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.googleRed }}>
                  {t.batchTrash}
                </Text>
              </Pressable>
            </>
          )}
        </View>
      ) : null}
      {isLoading ? (
        <DriveContentState g={g} t={t} kind="loading" />
      ) : isError ? (
        <DriveContentState
          g={g}
          t={t}
          kind="error"
          errorMessage={errorMessage}
          onRetry={onRetry}
        />
      ) : !hasItems ? (
        <DriveContentState g={g} t={t} kind="empty" searchActive={emptySearch} />
      ) : viewMode === "list" ? (
        <DriveListView
          g={g}
          t={t}
          compact={compact}
          folders={folders}
          files={files}
          section={section}
          handlers={handlers}
          hasNextPage={hasNextPage}
          loadingMore={loadingMore}
          onLoadMore={onLoadMore}
          selectMode={selectMode}
          selectedIds={selectedIds}
          onToggleSelect={onToggleSelect}
        />
      ) : (
        <DriveGridView
          g={g}
          t={t}
          compact={compact}
          folders={folders}
          files={files}
          section={section}
          handlers={handlers}
          hasNextPage={hasNextPage}
          loadingMore={loadingMore}
          onLoadMore={onLoadMore}
          selectMode={selectMode}
          selectedIds={selectedIds}
          onToggleSelect={onToggleSelect}
        />
      )}
    </View>
  );
}
