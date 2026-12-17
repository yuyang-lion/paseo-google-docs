import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  createElement,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ComponentType,
  type ReactElement,
  type ReactNode,
} from "react";
import { Platform, Pressable, Text, View, useWindowDimensions } from "react-native";
import {
  accountSwitchRpc,
  accountsListRpc,
  createDocRpc,
  createFolderRpc,
  driveAboutRpc,
  fileActionRpc,
  listFilesRpc,
  moveFileRpc,
  signOutRpc,
  uploadFileRpc,
  UPLOAD_MAX_BYTES,
  type CreatableFileKind,
  type DriveFile,
  type DriveSection,
  type DriveSortBy,
  type DriveSortOrder,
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
import { readDrivePrefs, saveDrivePrefs, type DrivePrefs } from "./drive-prefs";
import {
  DeleteForeverModal,
  MoveFileModal,
  NewFolderModal,
  RenameModal,
} from "./drive-modals";
import { DriveSidebar } from "./drive-sidebar";
import { ShareModal } from "./share-modal";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { copyToClipboard, openExternal } from "./web";

const domEl = createElement as unknown as (
  tag: string,
  props: Record<string, unknown>,
  ...children: unknown[]
) => ReactElement;

const DropAreaView = View as unknown as ComponentType<{
  style?: Record<string, unknown>;
  children?: ReactNode;
  [key: string]: unknown;
}>;

function driveBg(g: ReturnType<typeof getGooglePalette>): string {
  return g.isDark ? "#1B1C1E" : "#F8FAFD";
}

function readFileAsBase64(file: {
  arrayBuffer?: () => Promise<ArrayBuffer>;
}): Promise<string | null> {
  return new Promise((resolve) => {
    const Reader = (
      globalThis as unknown as {
        FileReader?: new () => {
          result?: string | ArrayBuffer | null;
          onload: (() => void) | null;
          onerror: (() => void) | null;
          readAsDataURL(input: unknown): void;
        };
      }
    ).FileReader;
    if (!Reader) {
      resolve(null);
      return;
    }
    try {
      const reader = new Reader();
      reader.onload = () => {
        const result = String(reader.result ?? "");
        const comma = result.indexOf(",");
        resolve(comma >= 0 ? result.slice(comma + 1) : result);
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    } catch {
      resolve(null);
    }
  });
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
  const uploadFile = useRpc(uploadFileRpc);
  const moveFile = useRpc(moveFileRpc);
  const signOut = useRpc(signOutRpc);
  const getAccounts = useRpc(accountsListRpc);
  const switchAccount = useRpc(accountSwitchRpc);

  const [section, setSection] = useState<DriveSection>("my-drive");
  const [folderStack, setFolderStack] = useState<Array<{ id: string; name: string }>>([]);
  const [searchText, setSearchText] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [filterKind, setFilterKind] = useState<DriveFilterKind>("all");
  const [initialPrefs] = useState<DrivePrefs>(() => readDrivePrefs());
  const [viewMode, setViewMode] = useState<"list" | "grid">(initialPrefs.viewMode);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [newFolderOpen, setNewFolderOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState("");
  const [renameFile, setRenameFile] = useState<DriveFile | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [moveFileTarget, setMoveFileTarget] = useState<DriveFile | null>(null);
  const [shareFile, setShareFile] = useState<DriveFile | null>(null);
  const [deleteForeverFile, setDeleteForeverFile] = useState<DriveFile | null>(null);
  const [sortBy, setSortBy] = useState<DriveSortBy>(initialPrefs.sortBy);
  const [sortOrder, setSortOrder] = useState<DriveSortOrder>(initialPrefs.sortOrder);
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);
  const [batchMoveOpen, setBatchMoveOpen] = useState(false);
  const [batchDeleteForeverOpen, setBatchDeleteForeverOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [dragUploading, setDragUploading] = useState(false);
  const fileInputRef = useRef<{ click?: () => void } | null>(null);
  const appliedDefaultFolderRef = useRef("");

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchText.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  useEffect(() => {
    saveDrivePrefs({ viewMode, sortBy, sortOrder });
  }, [viewMode, sortBy, sortOrder]);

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

  useEffect(() => {
    setSelectedIds([]);
  }, [section, currentFolderId, debouncedSearch, filterKind, viewMode]);

  useEffect(() => {
    setDragActive(false);
  }, [section]);

  const filesQuery = useInfiniteQuery({
    queryKey: [
      "paseo-gdocs",
      "files",
      section,
      currentFolderId,
      debouncedSearch,
      filterKind,
      sortBy,
      sortOrder,
    ],
    queryFn: ({ pageParam }) =>
      listFiles({
        section,
        folderId: currentFolderId || undefined,
        query: debouncedSearch || undefined,
        fileKind: filterKind,
        sortBy,
        sortOrder,
        pageToken: pageParam || undefined,
      }),
    initialPageParam: "",
    getNextPageParam: (lastPage) => lastPage.nextPageToken ?? undefined,
  });

  const aboutQuery = useQuery({
    queryKey: ["paseo-gdocs", "about"],
    queryFn: () => getAbout({}),
  });

  const accountsQuery = useQuery({
    queryKey: ["paseo-gdocs", "accounts"],
    queryFn: () => getAccounts({}),
  });

  const switchAccountMutation = useMutation({
    mutationFn: (accountId: string) => switchAccount({ accountId }),
    onSuccess: async (res) => {
      setUserMenuOpen(false);
      setFolderStack([]);
      setSelectMode(false);
      setSelectedIds([]);
      toast.show(`${t.browserAccountSwitched}: ${res.identity}`, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs"] });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.browserAccountSwitchFailed));
    },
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
      action:
        | "rename"
        | "star"
        | "unstar"
        | "trash"
        | "restore"
        | "copy"
        | "delete_forever";
      name?: string;
    }) => fileAction(input),
    onSuccess: async (_res, variables) => {
      setRenameFile(null);
      setRenameDraft("");
      if (variables.action === "delete_forever") setDeleteForeverFile(null);
      const labels: Record<typeof variables.action, string> = {
        rename: t.browserRenamed,
        star: t.browserStarred,
        unstar: t.browserUnstarred,
        trash: t.browserTrashed,
        restore: t.browserRestored,
        copy: t.browserCopySuccess,
        delete_forever: t.browserDeleteForeverSuccess,
      };
      toast.show(labels[variables.action], { variant: "success" });
      await refreshAll();
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.browserFileActionFailed));
    },
  });

  const uploadFileMutation = useMutation({
    mutationFn: (input: {
      name: string;
      mimeType?: string;
      base64Data: string;
      parentId?: string;
    }) => uploadFile(input),
    onSuccess: async () => {
      toast.show(t.browserUploadSuccess, { variant: "success" });
      await refreshAll();
    },
    onError: (err) => {
      if (hasErrorCode(err, "ERR_UPLOAD_TOO_LARGE")) {
        toast.error(t.browserUploadTooLarge);
        return;
      }
      toast.error(formatServerError(err, t, t.browserUploadFailed));
    },
  });

  const moveFileMutation = useMutation({
    mutationFn: (input: { fileId: string; targetFolderId: string }) => moveFile(input),
    onSuccess: async () => {
      setMoveFileTarget(null);
      toast.show(t.browserMoveSuccess, { variant: "success" });
      await refreshAll();
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.browserMoveFailed));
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

  async function handleCopyLink(file: DriveFile) {
    const ok = await copyToClipboard(file.webViewLink);
    if (ok) {
      toast.show(t.browserLinkCopied, { variant: "success" });
    } else {
      toast.error(t.browserCopyLinkFailed);
    }
  }

  function triggerUpload() {
    fileInputRef.current?.click?.();
  }

  async function handleFileInputChange(event: unknown) {
    const target = (event as {
      target?: { files?: ArrayLike<unknown>; value?: string };
    } | null)?.target;
    const files = target?.files;
    const picked = files && files.length > 0 ? files[0] : undefined;
    if (target) target.value = "";
    if (!picked) return;
    const pickedFile = picked as {
      name?: string;
      type?: string;
      size?: number;
      arrayBuffer?: () => Promise<ArrayBuffer>;
    };
    if (Number(pickedFile.size ?? 0) > UPLOAD_MAX_BYTES) {
      toast.error(t.browserUploadTooLarge);
      return;
    }
    const base64 = await readFileAsBase64(pickedFile);
    if (!base64) {
      toast.error(t.browserUploadFailed);
      return;
    }
    uploadFileMutation.mutate({
      name: String(pickedFile.name ?? "file"),
      mimeType: pickedFile.type ? String(pickedFile.type) : undefined,
      base64Data: base64,
      parentId: targetFolderId,
    });
  }

  function toggleSelectMode() {
    setSelectMode((prev) => {
      const next = !prev;
      setSelectedIds([]);
      return next;
    });
  }

  function toggleSelected(file: DriveFile) {
    setSelectedIds((prev) =>
      prev.includes(file.id) ? prev.filter((id) => id !== file.id) : [...prev, file.id],
    );
  }

  async function runBatchFileAction(
    action: "star" | "trash" | "restore" | "delete_forever",
  ) {
    if (batchBusy || selectedIds.length === 0) return;
    setBatchBusy(true);
    try {
      const ids = [...selectedIds];
      const results = await Promise.allSettled(
        ids.map((fileId) => fileAction({ fileId, action })),
      );
      const success = results.filter((item) => item.status === "fulfilled").length;
      const failed = results.length - success;
      const message = t.batchComplete
        .replace("{success}", String(success))
        .replace("{failed}", String(failed));
      if (failed > 0) {
        toast.error(message);
      } else {
        toast.show(message, { variant: "success" });
      }
      setSelectedIds([]);
      await refreshAll();
    } catch (err) {
      toast.error(formatServerError(err, t, t.batchFailed));
    } finally {
      setBatchBusy(false);
    }
  }

  async function runBatchMove(folderId: string) {
    setBatchMoveOpen(false);
    if (batchBusy || selectedIds.length === 0) return;
    setBatchBusy(true);
    try {
      const ids = [...selectedIds];
      const results = await Promise.allSettled(
        ids.map((fileId) => moveFile({ fileId, targetFolderId: folderId })),
      );
      const success = results.filter((item) => item.status === "fulfilled").length;
      const failed = results.length - success;
      const message = t.batchComplete
        .replace("{success}", String(success))
        .replace("{failed}", String(failed));
      if (failed > 0) {
        toast.error(message);
      } else {
        toast.show(message, { variant: "success" });
      }
      setSelectedIds([]);
      await refreshAll();
    } catch (err) {
      toast.error(formatServerError(err, t, t.batchFailed));
    } finally {
      setBatchBusy(false);
    }
  }

  async function uploadDroppedFiles(files: ArrayLike<unknown>) {
    const list = Array.from({ length: files.length }, (_, index) => files[index]);
    if (list.length === 0) return;
    setDragUploading(true);
    let success = 0;
    let failed = 0;
    try {
      for (const item of list) {
        const picked = item as {
          name?: string;
          type?: string;
          size?: number;
          arrayBuffer?: () => Promise<ArrayBuffer>;
        };
        if (Number(picked.size ?? 0) > UPLOAD_MAX_BYTES) {
          failed += 1;
          continue;
        }
        const base64 = await readFileAsBase64(picked);
        if (!base64) {
          failed += 1;
          continue;
        }
        try {
          await uploadFile({
            name: String(picked.name ?? "file"),
            mimeType: picked.type ? String(picked.type) : undefined,
            base64Data: base64,
            parentId: targetFolderId,
          });
          success += 1;
        } catch {
          failed += 1;
        }
      }
    } finally {
      setDragUploading(false);
    }
    const summary = t.browserUploadBatchResult
      .replace("{success}", String(success))
      .replace("{failed}", String(failed));
    if (success > 0) {
      toast.show(summary, { variant: failed > 0 ? "info" : "success" });
      await refreshAll();
    } else {
      toast.error(failed > 0 ? summary : t.browserUploadFailed);
    }
  }

  const canDropUpload = Platform.OS === "web" && section !== "trash";

  function handleDragOver(event: unknown) {
    const dragEvent = event as {
      preventDefault?: () => void;
      dataTransfer?: { dropEffect?: string };
    };
    dragEvent.preventDefault?.();
    if (dragEvent.dataTransfer) {
      try {
        dragEvent.dataTransfer.dropEffect = "copy";
      } catch {
        // ignore readonly dropEffect
      }
    }
    if (canDropUpload && !dragActive) setDragActive(true);
  }

  function handleDragLeave(event: unknown) {
    const dragEvent = event as {
      preventDefault?: () => void;
      currentTarget?: { contains?(node: unknown): boolean };
      relatedTarget?: unknown;
    };
    dragEvent.preventDefault?.();
    if (
      dragEvent.currentTarget?.contains &&
      dragEvent.relatedTarget &&
      dragEvent.currentTarget.contains(dragEvent.relatedTarget)
    ) {
      return;
    }
    setDragActive(false);
  }

  function handleDrop(event: unknown) {
    const dragEvent = event as {
      preventDefault?: () => void;
      dataTransfer?: { files?: ArrayLike<unknown> };
    };
    dragEvent.preventDefault?.();
    setDragActive(false);
    if (!canDropUpload) return;
    const files = dragEvent.dataTransfer?.files;
    if (files && files.length > 0) {
      void uploadDroppedFiles(files);
    }
  }

  const dropProps: Record<string, unknown> = canDropUpload
    ? {
        onDragOver: handleDragOver,
        onDragLeave: handleDragLeave,
        onDrop: handleDrop,
      }
    : {};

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
    onMove: (file) => setMoveFileTarget(file),
    onCopyLink: (file) => void handleCopyLink(file),
    onShare: (file) => setShareFile(file),
    onCopyFile: (file) => fileActionMutation.mutate({ fileId: file.id, action: "copy" }),
    onDeleteForever: (file) => setDeleteForeverFile(file),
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

  const pages = filesQuery.data?.pages ?? [];
  const folders = pages[0]?.folders ?? [];
  const files = pages.flatMap((page) => page.files);
  const selectedItems = [...folders, ...files].filter((item) =>
    selectedIds.includes(item.id),
  );
  const batchSyntheticFile: DriveFile | null = selectedItems[0]
    ? {
        ...selectedItems[0],
        name: t.batchSelectedCount.replace("{count}", String(selectedItems.length)),
      }
    : null;
  const hasNextPage = Boolean(filesQuery.hasNextPage);
  const loadingMore = filesQuery.isFetchingNextPage;
  const loadMore = () => {
    if (filesQuery.hasNextPage && !filesQuery.isFetchingNextPage) {
      void filesQuery.fetchNextPage();
    }
  };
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
        onUploadFile={Platform.OS === "web" ? triggerUpload : undefined}
        uploadPending={uploadFileMutation.isPending || dragUploading}
        signOutPending={signOutMutation.isPending}
        onSignOut={() => signOutMutation.mutate()}
        accounts={accountsQuery.data?.accounts}
        activeAccountId={accountsQuery.data?.activeAccountId}
        onSwitchAccount={(accountId) => switchAccountMutation.mutate(accountId)}
        switchingAccountId={
          switchAccountMutation.isPending ? (switchAccountMutation.variables ?? null) : null
        }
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
          onUploadFile={Platform.OS === "web" ? triggerUpload : undefined}
          storageUsage={storageUsage}
          storageLimit={storageLimit}
        />

        <DropAreaView
          {...dropProps}
          style={{ flex: 1, minWidth: 0, minHeight: 0, position: "relative" }}
        >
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
            sortBy={sortBy}
            sortOrder={sortOrder}
            onSortByChange={setSortBy}
            onSortOrderChange={setSortOrder}
            hasNextPage={hasNextPage}
            loadingMore={loadingMore}
            onLoadMore={loadMore}
            selectMode={selectMode}
            onToggleSelectMode={toggleSelectMode}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelected}
            onSelectAll={() =>
              setSelectedIds([...folders, ...files].map((item) => item.id))
            }
            onClearSelection={() => setSelectedIds([])}
            batchBusy={batchBusy}
            onBatchMove={() => setBatchMoveOpen(true)}
            onBatchStar={() => void runBatchFileAction("star")}
            onBatchTrash={() => void runBatchFileAction("trash")}
            onBatchRestore={() => void runBatchFileAction("restore")}
            onBatchDeleteForever={() => setBatchDeleteForeverOpen(true)}
          />
          {dragActive ? (
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                right: 12,
                bottom: 12,
                zIndex: 40,
                borderRadius: 16,
                borderWidth: 2,
                borderStyle: "dashed",
                borderColor: g.docsBlue,
                backgroundColor: g.isDark
                  ? "rgba(26,115,232,0.18)"
                  : "rgba(26,115,232,0.08)",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 14, fontWeight: "600", color: g.docsBlueDark }}>
                {t.browserDropUploadHint}
              </Text>
            </View>
          ) : null}
        </DropAreaView>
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

      <MoveFileModal
        file={moveFileTarget}
        g={g}
        t={t}
        onCancel={() => setMoveFileTarget(null)}
        onConfirm={(targetFolderId) => {
          if (!moveFileTarget) return;
          moveFileMutation.mutate({ fileId: moveFileTarget.id, targetFolderId });
        }}
      />

      <MoveFileModal
        file={batchMoveOpen ? batchSyntheticFile : null}
        g={g}
        t={t}
        excludedIds={selectedIds}
        onCancel={() => setBatchMoveOpen(false)}
        onConfirm={(folderId) => void runBatchMove(folderId)}
      />

      <DeleteForeverModal
        file={deleteForeverFile}
        g={g}
        t={t}
        deleting={fileActionMutation.isPending}
        onCancel={() => setDeleteForeverFile(null)}
        onConfirm={() => {
          if (!deleteForeverFile) return;
          fileActionMutation.mutate({
            fileId: deleteForeverFile.id,
            action: "delete_forever",
          });
        }}
      />

      <DeleteForeverModal
        file={batchDeleteForeverOpen ? batchSyntheticFile : null}
        g={g}
        t={t}
        deleting={batchBusy}
        onCancel={() => setBatchDeleteForeverOpen(false)}
        onConfirm={() => {
          setBatchDeleteForeverOpen(false);
          void runBatchFileAction("delete_forever");
        }}
      />

      <ShareModal
        file={shareFile}
        g={g}
        t={t}
        onClose={() => setShareFile(null)}
        onShareChanged={() => void refreshAll()}
      />

      {Platform.OS === "web"
        ? domEl("input", {
            ref: fileInputRef,
            type: "file",
            style: { display: "none" },
            onChange: (event: unknown) => void handleFileInputChange(event),
          })
        : null}
    </View>
  );
}
