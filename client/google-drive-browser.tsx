import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import {
  createDocRpc,
  createFolderRpc,
  driveAboutRpc,
  fileActionRpc,
  listFilesRpc,
  signOutRpc,
  type CreatableFileKind,
  type DriveFile,
  type DriveSection,
} from "../shared/rpc";
import { pluginSettings } from "../shared/settings";
import {
  GoogleDriveLogo,
  GoogleFileIcon,
  GoogleNavIcon,
  GooglePlusIcon,
  type GoogleNavIconName,
} from "./google-icons";
import { getGooglePalette, type GooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { openExternal } from "./web";

type FilterKind = "all" | "doc" | "sheet" | "slide" | "markdown";

const softButtonShadow =
  Platform.OS === "web"
    ? { boxShadow: "0 1px 3px rgba(0,0,0,0.16), 0 1px 2px rgba(0,0,0,0.1)" }
    : { elevation: 3 };
const popupShadow =
  Platform.OS === "web"
    ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
    : { elevation: 10 };
const accountShadow =
  Platform.OS === "web"
    ? { boxShadow: "0 4px 18px rgba(0,0,0,0.18)" }
    : { elevation: 8 };

function formatTime(iso: string | null): string {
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

function formatBytes(bytes: number | null): string {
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

function mimeForKind(kind: CreatableFileKind): string {
  if (kind === "sheet") return "application/vnd.google-apps.spreadsheet";
  if (kind === "slide") return "application/vnd.google-apps.presentation";
  if (kind === "markdown") return "text/markdown";
  return "application/vnd.google-apps.document";
}

function friendlyCreateErrorMessage(err: unknown, fallback: string, quotaHint: string): string {
  const message = err instanceof Error ? err.message : String(err ?? "");
  if (
    /Service Account|storageQuotaExceeded|Service Accounts do not have storage quota|\u65b0\u5efa\u914d\u989d/i.test(
      message,
    )
  ) {
    return quotaHint;
  }
  return message || fallback;
}

function driveBg(g: GooglePalette): string {
  return g.isDark ? "#1B1C1E" : "#F8FAFD";
}

function subtleFill(g: GooglePalette): string {
  return g.isDark ? "#282A2C" : "#F0F4F9";
}

function hoverFill(g: GooglePalette): string {
  return g.isDark ? "#2D2F31" : "#F0F4F9";
}

export function GoogleDriveBrowser({
  theme,
  layout,
  identity,
  onOpenFile,
  onSignedOut,
  onOpenSettings,
}: {
  theme: PluginSurfaceProps["theme"];
  layout?: PluginSurfaceProps["layout"];
  identity: string | null;
  onOpenFile(file: DriveFile): void;
  onSignedOut(): void;
  onOpenSettings?(): void;
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const toast = useToast();
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();
  const compact = width < 720 || Boolean(layout?.compact);
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);
  const defaultFolderId =
    settingsState.status === "ready" ? settingsState.values.defaultFolderId.trim() : "";
  const sectionItems: Array<{
    id: DriveSection;
    label: string;
    icon: GoogleNavIconName;
  }> = [
    { id: "my-drive", label: t.navMyDrive, icon: "my-drive" },
    { id: "shared", label: t.navShared, icon: "shared" },
    { id: "recent", label: t.navRecent, icon: "recent" },
    { id: "starred", label: t.navStarred, icon: "starred" },
    { id: "trash", label: t.navTrash, icon: "trash" },
  ];
  const sectionLabels: Record<DriveSection, string> = {
    "my-drive": t.navMyDrive,
    shared: t.navShared,
    recent: t.navRecent,
    starred: t.navStarred,
    trash: t.navTrash,
  };
  const filterItems: Array<{ id: FilterKind; label: string }> = [
    { id: "all", label: t.filterAll },
    { id: "doc", label: t.filterDoc },
    { id: "sheet", label: t.filterSheet },
    { id: "slide", label: t.filterSlide },
    { id: "markdown", label: t.filterMarkdown },
  ];
  const createItems: Array<{ id: CreatableFileKind; label: string; defaultTitle: string }> = [
    { id: "doc", label: t.createDocLabel, defaultTitle: t.untitledDoc },
    { id: "sheet", label: t.createSheetLabel, defaultTitle: t.untitledSheet },
    { id: "slide", label: t.createSlideLabel, defaultTitle: t.untitledSlide },
    { id: "markdown", label: t.createMarkdownLabel, defaultTitle: t.untitledMarkdown },
  ];

  const listFiles = useRpc(listFilesRpc);
  const getAbout = useRpc(driveAboutRpc);
  const createDoc = useRpc(createDocRpc);
  const createFolder = useRpc(createFolderRpc);
  const fileAction = useRpc(fileActionRpc);
  const signOut = useRpc(signOutRpc);

  const [section, setSection] = useState<DriveSection>("my-drive");
  const [folderStack, setFolderStack] = useState<Array<{ id: string; name: string }>>([]);
  const [searchText, setSearchText] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterKind, setFilterKind] = useState<FilterKind>("all");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [createMenuOpen, setCreateMenuOpen] = useState(false);
  const [rowMenuId, setRowMenuId] = useState<string | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renameFile, setRenameFile] = useState<DriveFile | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const appliedDefaultFolderRef = useRef("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchText.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    if (!defaultFolderId || appliedDefaultFolderRef.current === defaultFolderId) return;
    appliedDefaultFolderRef.current = defaultFolderId;
    setSection("my-drive");
    setFolderStack([{ id: defaultFolderId, name: t.browserDefaultFolderName }]);
    setRowMenuId(null);
  }, [defaultFolderId]);

  const currentFolder = folderStack[folderStack.length - 1] ?? null;
  const currentFolderId = section === "my-drive" && currentFolder ? currentFolder.id : "";
  const targetFolderId =
    currentFolderId || (section === "my-drive" ? defaultFolderId : "") || undefined;

  const filesQuery = useQuery({
    queryKey: ["paseo-gdocs", "files", section, currentFolderId, debouncedSearch, filterKind],
    queryFn: () =>
      listFiles({
        section,
        folderId: currentFolderId || undefined,
        query: debouncedSearch || undefined,
        fileKind: filterKind,
      }),
  });

  const aboutQuery = useQuery({
    queryKey: ["paseo-gdocs", "about"],
    queryFn: () => getAbout({}),
  });

  const refreshAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
    await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "about"] });
  };

  const createDocMutation = useMutation({
    mutationFn: (item: { id: CreatableFileKind; defaultTitle: string }) =>
      createDoc({
        title: item.defaultTitle,
        fileKind: item.id,
        folderId: targetFolderId,
      }),
    onSuccess: async (res, item) => {
      setCreateMenuOpen(false);
      setRowMenuId(null);
      await refreshAll();
      const created: DriveFile = {
        id: res.documentId,
        name: res.title,
        mimeType: mimeForKind(item.id),
        fileKind: res.fileKind,
        isFolder: false,
        modifiedTime: new Date().toISOString(),
        webViewLink: res.webViewLink,
        embedUrl: res.embedUrl,
        embedMinimalUrl: res.embedMinimalUrl,
        parents: targetFolderId ? [targetFolderId] : [],
        ownerEmail: null,
        ownerName: null,
        size: null,
        starred: false,
        shared: false,
      };
      onOpenFile(created);
    },
    onError: (err) => {
      toast.error(friendlyCreateErrorMessage(err, t.browserCreateFailedDoc, t.browserServiceAccountCreateHint));
    },
  });

  const createFolderMutation = useMutation({
    mutationFn: () =>
      createFolder({
        name: newFolderName.trim(),
        parentId: targetFolderId,
      }),
    onSuccess: async () => {
      setNewFolderOpen(false);
      setNewFolderName("");
      toast.show(t.browserFolderCreated, { variant: "success" });
      await refreshAll();
    },
    onError: (err) => {
      toast.error(friendlyCreateErrorMessage(err, t.browserCreateFailedFolder, t.browserServiceAccountCreateHint));
    },
  });

  const fileActionMutation = useMutation({
    mutationFn: (input: {
      fileId: string;
      action: "rename" | "star" | "unstar" | "trash" | "restore";
      name?: string;
    }) => fileAction(input),
    onSuccess: async (_res, variables) => {
      setRenameFile(null);
      setRenameDraft("");
      setRowMenuId(null);
      const labels: Record<typeof variables.action, string> = {
        rename: t.browserRenamed,
        star: t.browserStarred,
        unstar: t.browserUnstarred,
        trash: t.browserTrashed,
        restore: t.browserRestored,
      };
      toast.show(labels[variables.action], { variant: "success" });
      await refreshAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t.browserFileActionFailed);
    },
  });

  const signOutMutation = useMutation({
    mutationFn: () => signOut({}),
    onSuccess: async () => {
      setUserMenuOpen(false);
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs"] });
      onSignedOut();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t.browserSignOutFailed);
    },
  });

  function selectSection(next: DriveSection) {
    setSection(next);
    setFolderStack([]);
    setSearchText("");
    setDebouncedSearch("");
    setSidebarOpen(false);
    setRowMenuId(null);
    setCreateMenuOpen(false);
  }

  function openFolder(folder: DriveFile) {
    if (section === "trash") return;
    if (section === "my-drive") {
      setFolderStack((prev) => [...prev, { id: folder.id, name: folder.name }]);
    } else {
      setSection("my-drive");
      setFolderStack([{ id: folder.id, name: folder.name }]);
    }
    setRowMenuId(null);
  }

  function handleOpenItem(file: DriveFile) {
    if (file.isFolder) {
      openFolder(file);
      return;
    }
    setRowMenuId(null);
    onOpenFile(file);
  }

  function handleFileAction(
    file: DriveFile,
    action: "star" | "unstar" | "trash" | "restore",
  ) {
    setRowMenuId(null);
    fileActionMutation.mutate({ fileId: file.id, action });
  }

  function openRenameDialog(file: DriveFile) {
    setRowMenuId(null);
    setRenameDraft(file.name);
    setRenameFile(file);
  }

  function submitRename() {
    if (!renameFile) return;
    const nextName = renameDraft.trim();
    if (!nextName) return;
    fileActionMutation.mutate({
      fileId: renameFile.id,
      action: "rename",
      name: nextName,
    });
  }

  const files = filesQuery.data?.files ?? [];
  const folders = filesQuery.data?.folders ?? [];
  const items = [...folders, ...files];
  const identityLabel = identity || t.browserGoogleUser;
  const avatarLetter = identityLabel.trim().charAt(0).toUpperCase() || "G";
  const about = aboutQuery.data;
  const storageUsage = about?.storageUsage ?? null;
  const storageLimit = about?.storageLimit ?? null;
  const quotaPercent =
    storageUsage !== null && storageLimit !== null && storageLimit > 0
      ? Math.min(100, (storageUsage / storageLimit) * 100)
      : 0;

  function ownerInitial(file: DriveFile): string {
    const name = file.ownerName || file.ownerEmail || t.browserOwnerMe;
    return name.trim().charAt(0).toUpperCase() || t.browserOwnerMe;
  }

  function renderMenuActions(file: DriveFile) {
    const actionStyle = {
      height: 34,
      paddingHorizontal: 12,
      flexDirection: "row" as const,
      alignItems: "center" as const,
      gap: 8,
    };
    return (
      <View>
        <Pressable
          accessibilityRole="button"
          onPress={() => handleOpenItem(file)}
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
              setRowMenuId(null);
              void openExternal(file.webViewLink);
            }}
            style={actionStyle}
          >
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.commonOpenInChrome}</Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => openRenameDialog(file)}
          style={actionStyle}
        >
          <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.browserMenuRename}</Text>
        </Pressable>
        {file.starred ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => handleFileAction(file, "unstar")}
            style={actionStyle}
          >
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.browserMenuUnstar}</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => handleFileAction(file, "star")}
            style={actionStyle}
          >
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.browserMenuStar}</Text>
          </Pressable>
        )}
        {section === "trash" ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => handleFileAction(file, "restore")}
            style={actionStyle}
          >
            <Text style={{ fontSize: 12.5, color: g.sheetsGreen }}>{t.browserMenuRestore}</Text>
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            onPress={() => handleFileAction(file, "trash")}
            style={actionStyle}
          >
            <Text style={{ fontSize: 12.5, color: g.googleRed }}>{t.browserMenuTrash}</Text>
          </Pressable>
        )}
      </View>
    );
  }

  function renderSidebar() {
    return (
      <View style={{ flex: 1, paddingHorizontal: 14, paddingTop: 8, paddingBottom: 12 }}>
        <View style={{ position: "relative", zIndex: 70, alignSelf: "flex-start" }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setCreateMenuOpen((value) => !value)}
            style={{
              width: 110,
              height: 48,
              borderRadius: 14,
              backgroundColor: g.paperBg,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 8,
              ...softButtonShadow,
            }}
          >
            <GooglePlusIcon size={20} />
            <Text style={{ fontSize: 14, fontWeight: "500", color: g.textPrimary }}>{t.browserNew}</Text>
          </Pressable>

          {createMenuOpen ? (
            <View
              style={{
                position: "absolute",
                top: 54,
                left: 0,
                width: 212,
                zIndex: 60,
                backgroundColor: g.paperBg,
                borderRadius: 10,
                paddingVertical: 6,
                ...popupShadow,
              }}
            >
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setCreateMenuOpen(false);
                  setNewFolderName("");
                  setNewFolderOpen(true);
                }}
                style={{
                  height: 38,
                  paddingHorizontal: 14,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                }}
              >
                <GoogleFileIcon kind="folder" size={18} dark={g.isDark} />
                <Text style={{ fontSize: 13, color: g.textPrimary }}>{t.browserNewFolder}</Text>
              </Pressable>
              <View
                style={{
                  height: 1,
                  backgroundColor: g.border,
                  marginVertical: 4,
                  marginHorizontal: 10,
                }}
              />
              {createItems.map((item) => (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  disabled={createDocMutation.isPending}
                  onPress={() => createDocMutation.mutate(item)}
                  style={{
                    height: 38,
                    paddingHorizontal: 14,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                  }}
                >
                  <GoogleFileIcon kind={item.id} size={18} dark={g.isDark} />
                  <Text style={{ fontSize: 13, color: g.textPrimary }}>{item.label}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </View>

        <View style={{ marginTop: 16, gap: 2 }}>
          {sectionItems.map((item) => {
            const active = section === item.id;
            const selectedBg = g.isDark ? g.docsBlueContainer : "#C2E7FF";
            const selectedText = g.isDark ? g.docsBlueOnContainer : "#001D35";
            return (
              <Pressable
                key={item.id}
                accessibilityRole="button"
                onPress={() => selectSection(item.id)}
                style={{
                  height: 34,
                  borderRadius: 17,
                  paddingHorizontal: 14,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  backgroundColor: active ? selectedBg : "transparent",
                }}
              >
                <GoogleNavIcon
                  name={item.icon}
                  size={18}
                  color={active ? selectedText : g.textSecondary}
                />
                <Text
                  style={{
                    fontSize: 13,
                    fontWeight: active ? "500" : "400",
                    color: active ? selectedText : g.textPrimary,
                  }}
                >
                  {item.label}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ flex: 1 }} />

        {about && storageUsage !== null ? (
          <View style={{ paddingHorizontal: 10, gap: 6 }}>
            <View
              style={{
                height: 4,
                borderRadius: 2,
                backgroundColor: g.isDark ? "#3C4043" : "#E1E5EA",
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  width: `${quotaPercent}%`,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: g.docsBlue,
                }}
              />
            </View>
            <Text style={{ fontSize: 11, color: g.textSecondary }}>
              {storageLimit !== null
                ? `${t.browserStorageUsed} ${formatBytes(storageUsage)} / ${formatBytes(storageLimit)}`
                : `${t.browserStorageUsed} ${formatBytes(storageUsage)}`}
            </Text>
          </View>
        ) : null}
      </View>
    );
  }

  const renderListRows = () =>
    items.map((file) => {
      const menuOpen = rowMenuId === file.id;
      const hovered = hoveredId === file.id;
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
            onPress={() => handleOpenItem(file)}
            onHoverIn={() => setHoveredId(file.id)}
            onHoverOut={() => setHoveredId((cur) => (cur === file.id ? null : cur))}
            style={{
              height: 46,
              flexDirection: "row",
              alignItems: "center",
              backgroundColor: hovered ? hoverFill(g) : "transparent",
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
              <GoogleFileIcon kind={iconKind} size={18} dark={g.isDark} />
              <Text
                numberOfLines={1}
                style={{ fontSize: 13.5, fontWeight: "500", color: g.textPrimary, flexShrink: 1 }}
              >
                {file.name}
              </Text>
              {file.shared ? (
                <GoogleNavIcon name="people" size={14} color={g.textSecondary} />
              ) : null}
              {file.starred ? (
                <Text style={{ fontSize: 13, color: "#F4B400" }}>★</Text>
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
                    {ownerInitial(file)}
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
              {formatTime(file.modifiedTime)}
            </Text>

            {!compact ? (
              <Text style={{ width: 78, fontSize: 13, color: g.textSecondary }}>
                {!file.isFolder && file.size !== null ? formatBytes(file.size) : "—"}
              </Text>
            ) : null}

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`${file.name} — ${t.browserMoreActions}`}
              onPress={(event) => {
                const withStop = event as unknown as { stopPropagation?: () => void };
                withStop.stopPropagation?.();
                setRowMenuId(menuOpen ? null : file.id);
              }}
              style={{ width: 38, height: 46, alignItems: "center", justifyContent: "center" }}
            >
              <GoogleNavIcon name="more" size={18} color={g.textSecondary} />
            </Pressable>
          </Pressable>

          {menuOpen ? (
            <View style={{ alignItems: "flex-end", paddingRight: 10, paddingBottom: 8 }}>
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
                {renderMenuActions(file)}
              </View>
            </View>
          ) : null}
        </View>
      );
    });

  const renderGrid = () => (
    <View>
      {folders.map((folder) => {
        const menuOpen = rowMenuId === folder.id;
        const hovered = hoveredId === folder.id;
        return (
          <View key={folder.id} style={{ marginBottom: 8 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => handleOpenItem(folder)}
              onHoverIn={() => setHoveredId(folder.id)}
              onHoverOut={() => setHoveredId((cur) => (cur === folder.id ? null : cur))}
              style={{
                height: 48,
                borderRadius: 12,
                backgroundColor: hovered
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
                  setRowMenuId(menuOpen ? null : folder.id);
                }}
                style={{ width: 30, height: 30, alignItems: "center", justifyContent: "center" }}
              >
                <GoogleNavIcon name="more" size={18} color={g.textSecondary} />
              </Pressable>
            </Pressable>
            {menuOpen ? (
              <View style={{ alignItems: "flex-end", paddingTop: 4 }}>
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
                  {renderMenuActions(folder)}
                </View>
              </View>
            ) : null}
          </View>
        );
      })}

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        {files.map((file) => {
          const menuOpen = rowMenuId === file.id;
          const hovered = hoveredId === file.id;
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
                onPress={() => handleOpenItem(file)}
                onHoverIn={() => setHoveredId(file.id)}
                onHoverOut={() => setHoveredId((cur) => (cur === file.id ? null : cur))}
                style={{
                  borderRadius: 12,
                  backgroundColor: hovered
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
                  }}
                >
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
                    <Text
                      numberOfLines={1}
                      style={{ fontSize: 10.5, color: g.textSecondary }}
                    >
                      {ownerDisplay} · {formatTime(file.modifiedTime)}
                    </Text>
                  </View>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${file.name} — ${t.browserMoreActions}`}
                    onPress={(event) => {
                      const withStop = event as unknown as { stopPropagation?: () => void };
                      withStop.stopPropagation?.();
                      setRowMenuId(menuOpen ? null : file.id);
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
                    {renderMenuActions(file)}
                  </View>
                </View>
              ) : null}
            </View>
          );
        })}
      </View>
    </View>
  );

  return (
    <View
      style={{
        flex: 1,
        minHeight: 0,
        backgroundColor: driveBg(g),
        position: "relative",
      }}
    >
      <View
        style={{
          height: 58,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 14,
          backgroundColor: driveBg(g),
          overflow: "hidden",
        }}
      >
        {compact ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.browserOpenDrawer}
            onPress={() => setSidebarOpen(true)}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <GoogleNavIcon name="menu" size={21} color={g.textSecondary} />
          </Pressable>
        ) : null}

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <GoogleDriveLogo size={28} />
          <Text
            style={{
              fontSize: 19,
              fontWeight: "400",
              color: g.isDark ? "#E3E3E3" : "#444746",
            }}
          >
            Drive
          </Text>
        </View>

        <View
          style={{
            flex: 1,
            minWidth: 0,
            flexShrink: 1,
            alignItems: "center",
            paddingHorizontal: compact ? 0 : 12,
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 680,
              minWidth: 0,
              height: 42,
              borderRadius: 21,
              backgroundColor: g.isDark ? "#282A2C" : "#E9EEF6",
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: 14,
              gap: 8,
            }}
          >
            <GoogleNavIcon name="search" size={18} color={g.textSecondary} />
            <TextInput
              value={searchText}
              onChangeText={setSearchText}
              placeholder={t.browserSearchPlaceholder}
              placeholderTextColor={g.textSecondary}
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 13,
                color: g.textPrimary,
                backgroundColor: "transparent",
                paddingVertical: 0,
              }}
            />
            {searchText ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.browserSearchClear}
                onPress={() => setSearchText("")}
                style={{ padding: 2 }}
              >
                <Text style={{ fontSize: 14, color: g.textSecondary }}>×</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.browserRefresh}
            onPress={() => {
              void filesQuery.refetch();
              void aboutQuery.refetch();
            }}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <GoogleNavIcon name="refresh" size={19} color={g.textSecondary} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.browserAccountMenu}
            onPress={() => setUserMenuOpen((value) => !value)}
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              backgroundColor: "#5E35B1",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: "#FFFFFF" }}>
              {avatarLetter}
            </Text>
          </Pressable>
        </View>
      </View>

      <View style={{ flex: 1, minHeight: 0, flexDirection: "row", position: "relative" }}>
        {compact && sidebarOpen ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.browserCloseDrawer}
            onPress={() => setSidebarOpen(false)}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 55,
              backgroundColor: "rgba(0,0,0,0.28)",
            }}
          />
        ) : null}

        {!compact || sidebarOpen ? (
          <View
            style={{
              width: compact ? 240 : 204,
              backgroundColor: driveBg(g),
              ...(compact
                ? { position: "absolute" as const, top: 0, bottom: 0, left: 0, zIndex: 60 }
                : {}),
            }}
          >
            {renderSidebar()}
          </View>
        ) : null}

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
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setFolderStack([])}
                    style={{ paddingVertical: 2 }}
                  >
                    <Text
                      style={{
                        fontSize: 18,
                        fontWeight: "400",
                        color: g.textPrimary,
                      }}
                    >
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
                        onPress={() => setFolderStack(folderStack.slice(0, idx + 1))}
                        style={{ paddingVertical: 2 }}
                      >
                        <Text
                          numberOfLines={1}
                          style={{
                            fontSize: 18,
                            fontWeight: "400",
                            color: g.textPrimary,
                          }}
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
                    onPress={() => setViewMode(mode)}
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
                    <GoogleNavIcon
                      name={mode}
                      size={16}
                      color={active ? activeColor : g.textSecondary}
                    />
                  </Pressable>
                );
              })}
            </View>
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
                  onPress={() => setFilterKind(item.id)}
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

          {filesQuery.isLoading ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
              <Text style={{ fontSize: 13, color: g.textSecondary }}>{t.browserLoading}</Text>
            </View>
          ) : filesQuery.isError ? (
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
                <Text
                  style={{
                    fontSize: 12,
                    lineHeight: 18,
                    color: g.textSecondary,
                    textAlign: "center",
                  }}
                >
                  {filesQuery.error instanceof Error
                    ? filesQuery.error.message
                    : t.browserLoadErrorFallback}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void filesQuery.refetch()}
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
          ) : items.length === 0 ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 32, gap: 8 }}>
              <GoogleNavIcon name="cloud" size={42} color={g.isDark ? "#5F6368" : "#C4C7C5"} />
              <Text style={{ fontSize: 15, fontWeight: "500", color: g.textPrimary }}>
                {debouncedSearch ? t.browserEmptySearchTitle : t.browserEmptyTitle}
              </Text>
              <Text style={{ fontSize: 12.5, color: g.textSecondary, textAlign: "center" }}>
                {debouncedSearch
                  ? t.browserEmptySearchDesc
                  : t.browserEmptyDesc}
              </Text>
            </View>
          ) : viewMode === "list" ? (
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
                  <Text style={{ flex: 1, fontSize: 12.5, color: g.textSecondary }}>{t.browserColName}</Text>
                  {!compact ? (
                    <Text style={{ width: 150, fontSize: 12.5, color: g.textSecondary }}>{t.browserColOwner}</Text>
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
              <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 32 }}>
                {renderListRows()}
              </ScrollView>
            </View>
          ) : (
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 18, paddingBottom: 32 }}>
              {renderGrid()}
            </ScrollView>
          )}
        </View>
      </View>

      {userMenuOpen ? (
        <>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.browserCloseAccountMenu}
            onPress={() => setUserMenuOpen(false)}
            style={{
              position: "absolute",
              top: 0,
              left: 0,
              right: 0,
              bottom: 0,
              zIndex: 78,
            }}
          />
          <View
            style={{
              position: "absolute",
              top: 54,
              right: 12,
              zIndex: 80,
              width: 280,
              borderRadius: 20,
              backgroundColor: g.isDark ? "#282A2C" : "#E9EEF6",
              padding: 16,
              gap: 10,
              ...accountShadow,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 4 }}>
              <View
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 22,
                  backgroundColor: "#5E35B1",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 18, fontWeight: "600", color: "#FFFFFF" }}>
                  {avatarLetter}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                <Text
                  numberOfLines={1}
                  style={{ fontSize: 13.5, fontWeight: "500", color: g.textPrimary }}
                >
                  {identityLabel}
                </Text>
                <Text style={{ fontSize: 11.5, color: g.textSecondary }}>{t.browserAccountLabel}</Text>
              </View>
            </View>

            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setUserMenuOpen(false);
                if (onOpenSettings) {
                  onOpenSettings();
                } else {
                  toast.show(t.browserOpenSettingsHint, { variant: "info" });
                }
              }}
              style={{
                height: 36,
                borderRadius: 10,
                paddingHorizontal: 10,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              }}
            >
              <GoogleNavIcon name="menu" size={17} color={g.textSecondary} />
              <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.browserSwitchSettings}</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              disabled={signOutMutation.isPending}
              onPress={() => signOutMutation.mutate()}
              style={{
                height: 36,
                borderRadius: 10,
                paddingHorizontal: 10,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
                opacity: signOutMutation.isPending ? 0.5 : 1,
              }}
            >
              <GoogleNavIcon name="external" size={17} color={g.googleRed} />
              <Text style={{ fontSize: 12.5, fontWeight: "500", color: g.googleRed }}>
                {signOutMutation.isPending ? t.browserSigningOut : t.browserSignOut}
              </Text>
            </Pressable>
          </View>
        </>
      ) : null}

      {newFolderOpen ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 90,
            backgroundColor: "rgba(0,0,0,0.28)",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 360,
              borderRadius: 16,
              backgroundColor: g.paperBg,
              padding: 20,
              gap: 12,
              ...popupShadow,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "500", color: g.textPrimary }}>
              {t.browserCreateFolderTitle}
            </Text>
            <TextInput
              value={newFolderName}
              onChangeText={setNewFolderName}
              placeholder={t.browserFolderNamePlaceholder}
              placeholderTextColor={g.textSecondary}
              style={{
                borderWidth: 1,
                borderColor: g.border,
                borderRadius: 10,
                backgroundColor: g.inputBg,
                color: g.textPrimary,
                paddingHorizontal: 12,
                paddingVertical: 9,
                fontSize: 12.5,
              }}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setNewFolderOpen(false);
                  setNewFolderName("");
                }}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  borderWidth: 1,
                  borderColor: g.border,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.commonCancel}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={!newFolderName.trim() || createFolderMutation.isPending}
                onPress={() => createFolderMutation.mutate()}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  backgroundColor: g.docsBlue,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: !newFolderName.trim() || createFolderMutation.isPending ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "500", color: g.textOnPrimary }}>
                  {createFolderMutation.isPending ? t.commonCreating : t.commonCreate}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {renameFile ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 90,
            backgroundColor: "rgba(0,0,0,0.28)",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 360,
              borderRadius: 16,
              backgroundColor: g.paperBg,
              padding: 20,
              gap: 12,
              ...popupShadow,
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "500", color: g.textPrimary }}>{t.browserRenameTitle}</Text>
            <TextInput
              value={renameDraft}
              onChangeText={setRenameDraft}
              placeholder={t.browserRenamePlaceholder}
              placeholderTextColor={g.textSecondary}
              style={{
                borderWidth: 1,
                borderColor: g.border,
                borderRadius: 10,
                backgroundColor: g.inputBg,
                color: g.textPrimary,
                paddingHorizontal: 12,
                paddingVertical: 9,
                fontSize: 12.5,
              }}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setRenameFile(null);
                  setRenameDraft("");
                }}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  borderWidth: 1,
                  borderColor: g.border,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.commonCancel}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={!renameDraft.trim() || fileActionMutation.isPending}
                onPress={submitRename}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  backgroundColor: g.docsBlue,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: !renameDraft.trim() || fileActionMutation.isPending ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "500", color: g.textOnPrimary }}>
                  {fileActionMutation.isPending ? t.commonSaving : t.commonSave}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
