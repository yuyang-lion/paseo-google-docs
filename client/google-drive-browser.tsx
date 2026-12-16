import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View, useWindowDimensions } from "react-native";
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
import { hasErrorCode } from "../shared/errors";
import { pluginSettings } from "../shared/settings";
import { formatServerError } from "./error-i18n";
import {
  DriveContentArea,
  type DriveFileActionHandlers,
  type DriveFilterKind,
} from "./drive-file-views";
import { DriveHeader } from "./drive-header";
import { NewFolderModal, RenameModal } from "./drive-modals";
import { DriveSidebar } from "./drive-sidebar";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { openExternal } from "./web";

function driveBg(g: ReturnType<typeof getGooglePalette>): string {
  return g.isDark ? "#1B1C1E" : "#F8FAFD";
}

function mimeForKind(kind: CreatableFileKind): string {
  if (kind === "sheet") return "application/vnd.google-apps.spreadsheet";
  if (kind === "slide") return "application/vnd.google-apps.presentation";
  if (kind === "markdown") return "text/markdown";
  return "application/vnd.google-apps.document";
}

export function GoogleDriveBrowser({
  theme,
  layout,
  identity,
  onOpenFile,
  onSignedOut,
  onOpenSettings,
  onOpenHealthCheck,
}: {
  theme: PluginSurfaceProps["theme"];
  layout?: PluginSurfaceProps["layout"];
  identity: string | null;
  onOpenFile(file: DriveFile): void;
  onSignedOut(): void;
  onOpenSettings?(): void;
  onOpenHealthCheck?(): void;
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
  const [filterKind, setFilterKind] = useState<DriveFilterKind>("all");
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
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
      const message = err instanceof Error ? err.message : String(err ?? "");
      if (
        hasErrorCode(err, "ERR_SA_STORAGE_QUOTA") ||
        /Service Account|storageQuotaExceeded|Service Accounts do not have storage quota/i.test(
          message,
        )
      ) {
        toast.error(t.browserServiceAccountCreateHint);
      } else {
        toast.error(formatServerError(err, t, t.browserCreateFailedDoc));
      }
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
      const message = err instanceof Error ? err.message : String(err ?? "");
      if (
        hasErrorCode(err, "ERR_SA_STORAGE_QUOTA") ||
        /Service Account|storageQuotaExceeded|Service Accounts do not have storage quota/i.test(
          message,
        )
      ) {
        toast.error(t.browserServiceAccountCreateHint);
      } else {
        toast.error(formatServerError(err, t, t.browserCreateFailedFolder));
      }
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
      toast.error(formatServerError(err, t, t.browserFileActionFailed));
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
      toast.error(formatServerError(err, t, t.browserSignOutFailed));
    },
  });

  function selectSection(next: DriveSection) {
    setSection(next);
    setFolderStack([]);
    setSearchText("");
    setDebouncedSearch("");
    setSidebarOpen(false);
  }

  function openFolder(folder: DriveFile) {
    if (section === "trash") return;
    if (section === "my-drive") {
      setFolderStack((prev) => [...prev, { id: folder.id, name: folder.name }]);
    } else {
      setSection("my-drive");
      setFolderStack([{ id: folder.id, name: folder.name }]);
    }
  }

  const handlers: DriveFileActionHandlers = {
    onOpenItem: (file) => {
      if (file.isFolder) {
        openFolder(file);
      } else {
        onOpenFile(file);
      }
    },
    onOpenExternal: (file) => {
      void openExternal(file.webViewLink);
    },
    onRename: (file) => {
      setRenameDraft(file.name);
      setRenameFile(file);
    },
    onSetStar: (file, starred) => {
      fileActionMutation.mutate({
        fileId: file.id,
        action: starred ? "star" : "unstar",
      });
    },
    onTrash: (file) => fileActionMutation.mutate({ fileId: file.id, action: "trash" }),
    onRestore: (file) => fileActionMutation.mutate({ fileId: file.id, action: "restore" }),
  };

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
  const about = aboutQuery.data;
  const storageUsage = about?.storageUsage ?? null;
  const storageLimit = about?.storageLimit ?? null;

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: driveBg(g), position: "relative" }}>
      <DriveHeader
        g={g}
        t={t}
        compact={compact}
        searchText={searchText}
        onSearchChange={setSearchText}
        onRefresh={() => {
          void filesQuery.refetch();
          void aboutQuery.refetch();
        }}
        identityLabel={identityLabel}
        userMenuOpen={userMenuOpen}
        onToggleUserMenu={() => setUserMenuOpen((value) => !value)}
        onOpenSettings={onOpenSettings}
        onOpenHealthCheck={onOpenHealthCheck}
        signOutPending={signOutMutation.isPending}
        onSignOut={() => signOutMutation.mutate()}
      />

      {userMenuOpen ? (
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
      ) : null}

      <View style={{ flex: 1, minHeight: 0, flexDirection: "row", position: "relative" }}>
        <DriveSidebar
          g={g}
          t={t}
          compact={compact}
          open={sidebarOpen}
          onClose={() => setSidebarOpen(false)}
          section={section}
          onSelectSection={selectSection}
          createDocPending={createDocMutation.isPending}
          onCreateDoc={(item) => createDocMutation.mutate(item)}
          onOpenNewFolder={() => {
            setNewFolderName("");
            setNewFolderOpen(true);
          }}
          storageUsage={storageUsage}
          storageLimit={storageLimit}
        />

        <DriveContentArea
          g={g}
          t={t}
          compact={compact}
          section={section}
          folderStack={folderStack}
          onOpenRoot={() => setFolderStack([])}
          onCrumbClick={(idx) => setFolderStack(folderStack.slice(0, idx + 1))}
          onOpenDrawer={() => setSidebarOpen(true)}
          viewMode={viewMode}
          onViewModeChange={setViewMode}
          filterKind={filterKind}
          onFilterChange={setFilterKind}
          isLoading={filesQuery.isLoading}
          isError={filesQuery.isError}
          errorMessage={
            filesQuery.error
              ? formatServerError(filesQuery.error, t, t.browserLoadErrorFallback)
              : undefined
          }
          onRetry={() => void filesQuery.refetch()}
          emptySearch={Boolean(debouncedSearch)}
          folders={folders}
          files={files}
          handlers={handlers}
        />
      </View>

      <NewFolderModal
        visible={newFolderOpen}
        g={g}
        t={t}
        value={newFolderName}
        onChangeText={setNewFolderName}
        creating={createFolderMutation.isPending}
        onCancel={() => {
          setNewFolderOpen(false);
          setNewFolderName("");
        }}
        onConfirm={() => createFolderMutation.mutate()}
      />

      <RenameModal
        file={renameFile}
        g={g}
        t={t}
        value={renameDraft}
        onChangeText={setRenameDraft}
        saving={fileActionMutation.isPending}
        onCancel={() => {
          setRenameFile(null);
          setRenameDraft("");
        }}
        onConfirm={submitRename}
      />
    </View>
  );
}
