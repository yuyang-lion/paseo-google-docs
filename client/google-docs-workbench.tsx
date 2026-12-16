import {
  useRpc,
  useSettings,
  type PluginScreenProps,
  type PluginWorkspacePanelProps,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  authStatusRpc,
  commentsRpc,
  createDocRpc,
  listFilesRpc,
  readDocRpc,
  saveDocRpc,
  saveSheetRpc,
  type CreatableFileKind,
  type DriveFile,
} from "../shared/rpc";
import { DEFAULT_SETTINGS, pluginSettings } from "../shared/settings";
import { getFileKindMeta, getGooglePalette } from "./google-theme";
import { MarkdownPreview } from "./markdown-preview";
import { GoogleSheetEditor } from "./sheet-editor";
import { GoogleNativeIframe, isWebPlatform, openExternal } from "./web";

type WorkbenchProps = {
  theme: PluginScreenProps["theme"];
  layout: PluginScreenProps["layout"];
  openSettings?: (id: string) => void;
  initialDocId?: string;
};

type ViewMode = "split" | "edit" | "preview" | "native";
type FilterKind = "all" | CreatableFileKind;

const FILTER_OPTIONS: Array<{ id: FilterKind; label: string }> = [
  { id: "all", label: "全部" },
  { id: "doc", label: "Docs" },
  { id: "sheet", label: "Sheets" },
  { id: "slide", label: "Slides" },
  { id: "markdown", label: "MD" },
];

const CREATE_OPTIONS: Array<{
  kind: CreatableFileKind;
  title: string;
  subtitle: string;
  color: string;
  badge: string;
}> = [
  { kind: "doc", title: "Google Docs", subtitle: "在线文档 (Word)", color: "#2684FC", badge: "D" },
  { kind: "sheet", title: "Google Sheets", subtitle: "电子表格 (Excel)", color: "#0F9D58", badge: "S" },
  { kind: "slide", title: "Google Slides", subtitle: "演示文稿 (PPT)", color: "#F4B400", badge: "P" },
  { kind: "markdown", title: "Markdown (.md)", subtitle: "纯文本 .md 文件", color: "#7B1FA2", badge: "M" },
];

const FORMAT_SNIPPETS: Array<{ label: string; snippet: string }> = [
  { label: "H1", snippet: "\n# 标题\n" },
  { label: "H2", snippet: "\n## 二级标题\n" },
  { label: "H3", snippet: "\n### 三级标题\n" },
  { label: "粗体", snippet: "**重点内容**" },
  { label: "• 列表", snippet: "\n- 列表项 1\n- 列表项 2\n" },
  { label: "1. 编号", snippet: "\n1. 步骤一\n2. 步骤二\n" },
  { label: "引用", snippet: "\n> 引用说明\n" },
  { label: "代码块", snippet: "\n```\n// code\n```\n" },
  { label: "表格", snippet: "\n| 列1 | 列2 | 列3 |\n| --- | --- | --- |\n| 内容 | 内容 | 内容 |\n" },
  { label: "分割线", snippet: "\n---\n" },
];

function formatTime(iso: string | null): string {
  if (!iso) return "";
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

export function GoogleDocsWorkbench({ theme, layout, openSettings, initialDocId }: WorkbenchProps) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const toast = useToast();
  const queryClient = useQueryClient();
  const settingsState = useSettings(pluginSettings);
  const defaultMode: ViewMode =
    settingsState.status === "ready"
      ? settingsState.values.defaultViewMode
      : DEFAULT_SETTINGS.defaultViewMode;

  const getStatus = useRpc(authStatusRpc);
  const listFiles = useRpc(listFilesRpc);
  const readDoc = useRpc(readDocRpc);
  const saveDoc = useRpc(saveDocRpc);
  const saveSheet = useRpc(saveSheetRpc);
  const createDoc = useRpc(createDocRpc);
  const getComments = useRpc(commentsRpc);

  const [searchText, setSearchText] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [selectedFolderId, setSelectedFolderId] = useState<string>("");
  const [filterKind, setFilterKind] = useState<FilterKind>("all");
  const [selectedFileId, setSelectedFileId] = useState<string | null>(initialDocId ?? null);

  const [viewMode, setViewMode] = useState<ViewMode>(
    layout.compact && defaultMode === "split" ? "edit" : defaultMode,
  );
  const [minimalNative, setMinimalNative] = useState(false);
  const [frameKey, setFrameKey] = useState(0);
  const [showComments, setShowComments] = useState(false);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);

  // Inline editor state (Docs & Markdown)
  const [draftTitle, setDraftTitle] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [loadedDocId, setLoadedDocId] = useState<string | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);

  // Create form state
  const [newKind, setNewKind] = useState<CreatableFileKind>("doc");
  const [newTitle, setNewTitle] = useState("");
  const [newContent, setNewContent] = useState("");
  const [newFolderId, setNewFolderId] = useState("");

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchText.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchText]);

  const statusQuery = useQuery({
    queryKey: ["paseo-gdocs", "status"],
    queryFn: () => getStatus({}),
  });

  const authenticated = statusQuery.data?.authenticated ?? false;

  const filesQuery = useQuery({
    queryKey: ["paseo-gdocs", "list", selectedFolderId, filterKind, debouncedSearch],
    queryFn: () =>
      listFiles({
        folderId: selectedFolderId || undefined,
        fileKind: filterKind,
        query: debouncedSearch || undefined,
        pageSize: 80,
      }),
    enabled: authenticated,
  });

  const folders = filesQuery.data?.folders ?? [];
  const files = filesQuery.data?.files ?? [];

  useEffect(() => {
    if (!selectedFileId && files.length > 0 && files[0]) {
      setSelectedFileId(files[0].id);
    }
  }, [files, selectedFileId]);

  useEffect(() => {
    if (!newFolderId) {
      if (selectedFolderId) {
        setNewFolderId(selectedFolderId);
      } else if (folders[0]) {
        setNewFolderId(folders[0].id);
      }
    }
  }, [folders, selectedFolderId, newFolderId]);

  const activeFileFromList = useMemo(
    () => files.find((f) => f.id === selectedFileId) ?? null,
    [files, selectedFileId],
  );

  const docQuery = useQuery({
    queryKey: ["paseo-gdocs", "doc", selectedFileId],
    queryFn: () => readDoc({ documentId: selectedFileId! }),
    enabled: authenticated && Boolean(selectedFileId),
  });

  const commentsQuery = useQuery({
    queryKey: ["paseo-gdocs", "comments", selectedFileId],
    queryFn: () => getComments({ documentId: selectedFileId! }),
    enabled: authenticated && Boolean(selectedFileId) && showComments,
  });

  useEffect(() => {
    const doc = docQuery.data;
    if (doc && doc.documentId !== loadedDocId) {
      setDraftTitle(doc.title);
      setDraftContent(doc.plainText);
      setLoadedDocId(doc.documentId);
      setLastSavedAt(null);
    }
  }, [docQuery.data, loadedDocId]);

  const activeKind: CreatableFileKind =
    docQuery.data?.fileKind ??
    (activeFileFromList && activeFileFromList.fileKind !== "folder" ? activeFileFromList.fileKind : "doc");

  const activeTitle = docQuery.data?.title ?? activeFileFromList?.name ?? "Untitled";
  const activeWebLink = docQuery.data?.webViewLink ?? activeFileFromList?.webViewLink ?? "";
  const activeEmbedUrl = docQuery.data?.embedUrl ?? activeFileFromList?.embedUrl ?? "";
  const activeEmbedMinimalUrl =
    docQuery.data?.embedMinimalUrl ?? activeFileFromList?.embedMinimalUrl ?? activeEmbedUrl;
  const isTextEditable = activeKind === "doc" || activeKind === "markdown";

  const isDirty = Boolean(
    isTextEditable &&
      docQuery.data &&
      loadedDocId === docQuery.data.documentId &&
      (draftContent !== docQuery.data.plainText || draftTitle.trim() !== docQuery.data.title),
  );

  const saveDocMutation = useMutation({
    mutationFn: () =>
      saveDoc({
        documentId: selectedFileId!,
        content: draftContent,
        title: draftTitle.trim() || undefined,
      }),
    onSuccess: async (res) => {
      setLastSavedAt(res.savedAt);
      toast.show(
        res.fileKind === "markdown" ? "已保存 .md 文件到 Google Drive" : "已保存到 Google Docs",
        { variant: "success" },
      );
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "doc", selectedFileId] });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "list"] });
      setLoadedDocId(null);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "保存失败");
    },
  });

  const saveSheetMutation = useMutation({
    mutationFn: ({ sheetTitle, rows }: { sheetTitle: string; rows: string[][] }) =>
      saveSheet({
        documentId: selectedFileId!,
        sheetTitle,
        rows,
        title: draftTitle.trim() || undefined,
      }),
    onSuccess: async (res) => {
      setLastSavedAt(res.savedAt);
      toast.show(`已保存 ${res.updatedRows} 行到 Google Sheets (${res.sheetTitle})`, {
        variant: "success",
      });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "doc", selectedFileId] });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "list"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "保存表格失败");
    },
  });

  const createMutation = useMutation({
    mutationFn: () =>
      createDoc({
        title: newTitle.trim(),
        fileKind: newKind,
        content: newContent,
        folderId: newFolderId || undefined,
      }),
    onSuccess: async (created) => {
      toast.show(`已创建「${created.title}」`, { variant: "success" });
      setShowCreateForm(false);
      setNewTitle("");
      setNewContent("");
      setLoadedDocId(null);
      setSelectedFileId(created.documentId);
      setFilterKind("all");
      if (created.fileKind === "doc" || created.fileKind === "markdown") {
        setViewMode(layout.compact ? "edit" : "split");
      } else {
        setViewMode("edit");
      }
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "list"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "创建文件失败");
    },
  });

  const handleSelectFile = (file: DriveFile) => {
    setShowCreateForm(false);
    if (file.id === selectedFileId) return;
    setSelectedFileId(file.id);
    setLoadedDocId(null);
    setFrameKey((k) => k + 1);
    if (viewMode === "native") {
      setViewMode(layout.compact ? "edit" : "split");
    }
  };

  const handleRefresh = async () => {
    void filesQuery.refetch();
    if (viewMode === "native") {
      setFrameKey((k) => k + 1);
    }
    if (selectedFileId) {
      setLoadedDocId(null);
      await docQuery.refetch();
      toast.show("已从 Google Drive 同步最新版本");
    }
  };

  const insertSnippet = (snippet: string) => {
    setDraftContent((prev) => `${prev}${snippet}`);
  };

  const activeMeta = getFileKindMeta(activeKind, g);

  const styles = useMemo(
    () => ({
      root: {
        flex: 1,
        backgroundColor: g.canvasBg,
      },
      topBar: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        flexWrap: "wrap" as const,
        gap: 8,
        paddingHorizontal: layout.compact ? 10 : 14,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: g.border,
        backgroundColor: g.headerBg,
      },
      brandRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
        flexShrink: 1,
      },
      docsBadge: {
        width: 26,
        height: 26,
        borderRadius: 6,
        backgroundColor: g.docsBlue,
        alignItems: "center" as const,
        justifyContent: "center" as const,
      },
      brandTitle: {
        fontSize: 15,
        fontWeight: "600" as const,
        color: g.textPrimary,
      },
      statusPill: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
        backgroundColor: g.toolbarPillBg,
      },
      statusDot: {
        width: 7,
        height: 7,
        borderRadius: 99,
      },
      statusText: {
        fontSize: 11,
        color: g.textSecondary,
      },
      actionRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        flexWrap: "wrap" as const,
        gap: 6,
      },
      btn: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: g.border,
        backgroundColor: g.headerBg,
      },
      btnPrimary: {
        borderColor: g.docsBlue,
        backgroundColor: g.docsBlue,
      },
      btnTonal: {
        borderColor: g.docsBlueContainer,
        backgroundColor: g.docsBlueContainer,
      },
      btnText: {
        fontSize: 12,
        fontWeight: "600" as const,
        color: g.textPrimary,
      },
      btnPrimaryText: {
        color: g.textOnPrimary,
      },
      btnTonalText: {
        color: g.docsBlueOnContainer,
      },
      body: {
        flex: 1,
        flexDirection: layout.compact ? ("column" as const) : ("row" as const),
      },
      sidebar: {
        width: layout.compact ? undefined : 244,
        maxHeight: layout.compact ? 220 : undefined,
        borderRightWidth: layout.compact ? 0 : 1,
        borderBottomWidth: layout.compact ? 1 : 0,
        borderColor: g.border,
        backgroundColor: g.sidebarBg,
        padding: 10,
        gap: 8,
      },
      searchBox: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 999,
        backgroundColor: g.toolbarPillBg,
      },
      searchInput: {
        flex: 1,
        fontSize: 12,
        color: g.textPrimary,
        paddingVertical: 1,
      },
      chipRow: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        gap: 4,
      },
      chip: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 3.5,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: g.border,
        backgroundColor: g.headerBg,
      },
      chipActive: {
        borderColor: g.docsBlueContainer,
        backgroundColor: g.docsBlueContainer,
      },
      chipText: {
        fontSize: 11,
        color: g.textSecondary,
        fontWeight: "500" as const,
      },
      chipTextActive: {
        color: g.docsBlueOnContainer,
        fontWeight: "700" as const,
      },
      docItem: {
        paddingHorizontal: 9,
        paddingVertical: 7,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: "transparent",
        gap: 2,
      },
      docItemActive: {
        backgroundColor: g.docsBlueSoft,
        borderColor: g.docsBlueContainer,
      },
      miniBadge: {
        width: 20,
        height: 20,
        borderRadius: 5,
        alignItems: "center" as const,
        justifyContent: "center" as const,
      },
      docName: {
        flex: 1,
        fontSize: 12.5,
        fontWeight: "600" as const,
        color: g.textPrimary,
      },
      docMeta: {
        fontSize: 10.5,
        color: g.textSecondary,
        paddingLeft: 26,
      },
      mainPane: {
        flex: 1,
        backgroundColor: g.canvasBg,
      },
      docHeaderArea: {
        paddingHorizontal: layout.compact ? 10 : 14,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: g.border,
        backgroundColor: g.headerBg,
        gap: 6,
      },
      docToolbarRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        flexWrap: "wrap" as const,
        gap: 6,
      },
      pillToolbar: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        flexWrap: "wrap" as const,
        gap: 6,
        paddingHorizontal: 8,
        paddingVertical: 5,
        borderRadius: 18,
        backgroundColor: g.toolbarPillBg,
      },
      formatBar: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        flexWrap: "wrap" as const,
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 12,
        backgroundColor: g.canvasBg,
        borderWidth: 1,
        borderColor: g.border,
      },
      formatChip: {
        paddingHorizontal: 7,
        paddingVertical: 3,
        borderRadius: 6,
        backgroundColor: g.headerBg,
        borderWidth: 1,
        borderColor: g.border,
      },
      titleInput: {
        flex: 1,
        minWidth: 160,
        fontSize: 15,
        fontWeight: "600" as const,
        color: g.textPrimary,
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: g.border,
        backgroundColor: g.inputBg,
      },
      paperContainer: {
        width: "100%" as const,
        maxWidth: 840,
        alignSelf: "center" as const,
        backgroundColor: g.paperBg,
        borderWidth: 1,
        borderColor: g.border,
        borderRadius: 8,
        paddingHorizontal: layout.compact ? 14 : 28,
        paddingVertical: layout.compact ? 16 : 22,
        minHeight: 420,
      },
      editorBox: {
        flex: 1,
        minHeight: 380,
        fontSize: 14,
        lineHeight: 23,
        color: g.textPrimary,
        backgroundColor: g.paperBg,
        padding: 0,
        textAlignVertical: "top" as const,
      },
      footerBar: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        flexWrap: "wrap" as const,
        gap: 8,
        paddingHorizontal: layout.compact ? 10 : 14,
        paddingVertical: 6,
        borderTopWidth: 1,
        borderTopColor: g.border,
        backgroundColor: g.headerBg,
      },
      card: {
        padding: 16,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: g.border,
        backgroundColor: g.paperBg,
        gap: 12,
      },
    }),
    [g, layout.compact],
  );

  // Onboarding screen when unconfigured
  if (statusQuery.data && !statusQuery.data.authenticated) {
    return (
      <ScrollView style={styles.root}>
        <View style={{ padding: layout.compact ? 14 : 24, maxWidth: 680, gap: 14 }}>
          <View style={styles.card}>
            <View style={styles.brandRow}>
              <View style={styles.docsBadge}>
                <Icon name="FileText" size={15} color="#FFFFFF" />
              </View>
              <Text style={{ fontSize: 17, fontWeight: "700", color: g.textPrimary }}>
                Google Docs & Drive · 首次配置
              </Text>
            </View>
            <Text style={{ fontSize: 13.5, lineHeight: 21, color: g.textSecondary }}>
              连接 Google Cloud 服务账号 JSON 后，无需浏览器登录，即可在 Paseo 桌面端与网页端直接浏览、编辑、保存 Google Docs、Google Sheets、Google Slides 与 Markdown (.md) 文件。
            </Text>
            {statusQuery.data.error ? (
              <Text style={{ fontSize: 12.5, color: g.googleRed }}>
                当前状态：{statusQuery.data.error}
              </Text>
            ) : null}
            <View style={styles.actionRow}>
              {openSettings ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => openSettings("google-docs")}
                  style={[styles.btn, styles.btnPrimary]}
                >
                  <Icon name="Settings2" size={13} color={g.textOnPrimary} />
                  <Text style={[styles.btnText, styles.btnPrimaryText]}>打开插件设置并粘贴密钥</Text>
                </Pressable>
              ) : null}
              <Pressable
                accessibilityRole="button"
                onPress={() => void statusQuery.refetch()}
                style={styles.btn}
              >
                <Icon name="RotateCw" size={13} color={g.docsBlue} />
                <Text style={styles.btnText}>重新检测</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </ScrollView>
    );
  }

  return (
    <View style={styles.root}>
      {/* Top Google Workspace Header */}
      <View style={styles.topBar}>
        <View style={styles.brandRow}>
          {!layout.compact ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setSidebarCollapsed((v) => !v)}
              style={{ padding: 4 }}
            >
              <Icon
                name={sidebarCollapsed ? "ChevronRight" : "ChevronLeft"}
                size={15}
                color={g.textSecondary}
              />
            </Pressable>
          ) : null}
          <View style={styles.docsBadge}>
            <Icon name="FileText" size={15} color="#FFFFFF" />
          </View>
          <Text style={styles.brandTitle}>Google Docs</Text>
          <View style={styles.statusPill}>
            <View
              style={[
                styles.statusDot,
                { backgroundColor: authenticated ? g.sheetsGreen : g.textSecondary },
              ]}
            />
            <Text style={styles.statusText} numberOfLines={1}>
              {statusQuery.isLoading
                ? "连接中..."
                : statusQuery.data?.identity
                  ? statusQuery.data.identity.split("@")[0]
                  : "未连接"}
            </Text>
          </View>
        </View>

        <View style={styles.actionRow}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowCreateForm((v) => !v)}
            style={[styles.btn, styles.btnPrimary]}
          >
            <Icon name="Plus" size={13} color={g.textOnPrimary} />
            <Text style={[styles.btnText, styles.btnPrimaryText]}>新建</Text>
          </Pressable>
          <Pressable accessibilityRole="button" onPress={() => void handleRefresh()} style={styles.btn}>
            <Icon name="RotateCw" size={13} color={g.docsBlue} />
            <Text style={styles.btnText}>刷新</Text>
          </Pressable>
          {openSettings ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => openSettings("google-docs")}
              style={styles.btn}
            >
              <Icon name="Settings2" size={13} color={g.textSecondary} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {/* Main Split Body */}
      <View style={styles.body}>
        {/* Left Sidebar */}
        {!sidebarCollapsed ? (
          <View style={styles.sidebar}>
            <View style={styles.searchBox}>
              <Icon name="Search" size={12} color={g.textSecondary} />
              <TextInput
                value={searchText}
                onChangeText={setSearchText}
                placeholder="搜索 Docs / Sheets / MD..."
                placeholderTextColor={g.textSecondary}
                style={styles.searchInput}
              />
              {searchText ? (
                <Pressable accessibilityRole="button" onPress={() => setSearchText("")}>
                  <Icon name="X" size={12} color={g.textSecondary} />
                </Pressable>
              ) : null}
            </View>

            <View style={styles.chipRow}>
              {FILTER_OPTIONS.map((opt) => {
                const active = filterKind === opt.id;
                return (
                  <Pressable
                    key={opt.id}
                    accessibilityRole="button"
                    onPress={() => setFilterKind(opt.id)}
                    style={[styles.chip, active ? styles.chipActive : null]}
                  >
                    <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>
                      {opt.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            {folders.length > 0 ? (
              <View style={styles.chipRow}>
                {folders.map((folder) => {
                  const active = selectedFolderId === folder.id;
                  return (
                    <Pressable
                      key={folder.id}
                      accessibilityRole="button"
                      onPress={() => setSelectedFolderId(active ? "" : folder.id)}
                      style={[styles.chip, active ? styles.chipActive : null]}
                    >
                      <Icon
                        name="Folder"
                        size={11}
                        color={active ? g.docsBlueOnContainer : g.textSecondary}
                      />
                      <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>
                        {folder.name}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            ) : null}

            <ScrollView style={{ flex: 1 }}>
              <View style={{ gap: 4 }}>
                {filesQuery.isLoading ? (
                  <Text style={{ fontSize: 12, color: g.textSecondary, padding: 8 }}>
                    正在加载文件列表...
                  </Text>
                ) : filesQuery.error ? (
                  <Text style={{ fontSize: 12, color: g.googleRed, padding: 8 }}>
                    加载失败：{filesQuery.error instanceof Error ? filesQuery.error.message : "未知错误"}
                  </Text>
                ) : files.length === 0 ? (
                  <View style={{ padding: 10, gap: 6 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
                      暂无匹配文件
                    </Text>
                    <Text style={{ fontSize: 11.5, lineHeight: 18, color: g.textSecondary }}>
                      点击右上角「+ 新建」可创建 Google Docs、Sheets、Slides 或 .md 文件。
                    </Text>
                  </View>
                ) : (
                  files.map((file) => {
                    const active = file.id === selectedFileId;
                    const meta = getFileKindMeta(file.fileKind, g);
                    return (
                      <Pressable
                        key={file.id}
                        accessibilityRole="button"
                        onPress={() => handleSelectFile(file)}
                        style={[styles.docItem, active ? styles.docItemActive : null]}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <View style={[styles.miniBadge, { backgroundColor: meta.badgeColor }]}>
                            <Text style={{ color: "#FFFFFF", fontSize: 10.5, fontWeight: "800" }}>
                              {meta.badgeText}
                            </Text>
                          </View>
                          <Text
                            style={[styles.docName, active ? { color: g.docsBlueDark } : null]}
                            numberOfLines={1}
                          >
                            {file.name}
                          </Text>
                        </View>
                        <Text style={styles.docMeta} numberOfLines={1}>
                          {meta.shortLabel} · {formatTime(file.modifiedTime)}
                        </Text>
                      </Pressable>
                    );
                  })
                )}
              </View>
            </ScrollView>
          </View>
        ) : null}

        {/* Right Main Pane */}
        <View style={styles.mainPane}>
          {showCreateForm ? (
            <ScrollView style={{ flex: 1 }}>
              <View
                style={{
                  padding: layout.compact ? 12 : 24,
                  maxWidth: 740,
                  alignSelf: "center",
                  width: "100%",
                  gap: 12,
                }}
              >
                <View style={styles.card}>
                  <View style={styles.docToolbarRow}>
                    <Text style={{ fontSize: 16, fontWeight: "700", color: g.textPrimary }}>
                      在 Google Drive 中新建文件
                    </Text>
                    <Pressable accessibilityRole="button" onPress={() => setShowCreateForm(false)}>
                      <Icon name="X" size={16} color={g.textSecondary} />
                    </Pressable>
                  </View>

                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    {CREATE_OPTIONS.map((opt) => {
                      const selected = newKind === opt.kind;
                      return (
                        <Pressable
                          key={opt.kind}
                          accessibilityRole="button"
                          onPress={() => setNewKind(opt.kind)}
                          style={{
                            flexGrow: 1,
                            minWidth: 145,
                            padding: 10,
                            borderRadius: 10,
                            borderWidth: selected ? 2 : 1,
                            borderColor: selected ? opt.color : g.border,
                            backgroundColor: selected ? g.toolbarPillBg : g.headerBg,
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 8,
                          }}
                        >
                          <View
                            style={{
                              width: 28,
                              height: 28,
                              borderRadius: 6,
                              backgroundColor: opt.color,
                              alignItems: "center",
                              justifyContent: "center",
                            }}
                          >
                            <Text style={{ color: "#FFFFFF", fontSize: 13, fontWeight: "800" }}>
                              {opt.badge}
                            </Text>
                          </View>
                          <View style={{ flex: 1 }}>
                            <Text style={{ fontSize: 12.5, fontWeight: "700", color: g.textPrimary }}>
                              {opt.title}
                            </Text>
                            <Text style={{ fontSize: 11, color: g.textSecondary }}>
                              {opt.subtitle}
                            </Text>
                          </View>
                        </Pressable>
                      );
                    })}
                  </View>

                  <View style={{ gap: 6 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
                      {newKind === "markdown" ? "文件名（自动补齐 .md 后缀）" : "文件标题"}
                    </Text>
                    <TextInput
                      value={newTitle}
                      onChangeText={setNewTitle}
                      placeholder={
                        newKind === "sheet"
                          ? "例如：IntelliHub 接口清单与排期表"
                          : newKind === "slide"
                            ? "例如：IntelliHub v4.1 架构汇报"
                            : newKind === "markdown"
                              ? "例如：architecture-review.md"
                              : "例如：IntelliHub 需求评审纪要"
                      }
                      placeholderTextColor={g.textSecondary}
                      style={{
                        borderWidth: 1,
                        borderColor: g.border,
                        borderRadius: 8,
                        backgroundColor: g.inputBg,
                        color: g.textPrimary,
                        paddingHorizontal: 10,
                        paddingVertical: 8,
                        fontSize: 13.5,
                      }}
                    />
                  </View>

                  {folders.length > 0 ? (
                    <View style={{ gap: 6 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
                        存放到已共享文件夹（创建后立即同步到你的 Google Drive）
                      </Text>
                      <View style={styles.chipRow}>
                        {folders.map((folder) => {
                          const active = newFolderId === folder.id;
                          return (
                            <Pressable
                              key={folder.id}
                              accessibilityRole="button"
                              onPress={() => setNewFolderId(folder.id)}
                              style={[styles.chip, active ? styles.chipActive : null]}
                            >
                              <Icon
                                name="Folder"
                                size={11}
                                color={active ? g.docsBlueOnContainer : g.textSecondary}
                              />
                              <Text style={[styles.chipText, active ? styles.chipTextActive : null]}>
                                {folder.name}
                              </Text>
                            </Pressable>
                          );
                        })}
                      </View>
                    </View>
                  ) : null}

                  {newKind === "doc" || newKind === "markdown" ? (
                    <View style={{ gap: 6 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
                        初始正文（可选）
                      </Text>
                      <TextInput
                        value={newContent}
                        onChangeText={setNewContent}
                        multiline
                        placeholder={
                          newKind === "markdown"
                            ? "# 标题\n\n在这里输入初始 Markdown 内容..."
                            : "输入初始文档内容..."
                        }
                        placeholderTextColor={g.textSecondary}
                        style={{
                          minHeight: 140,
                          borderWidth: 1,
                          borderColor: g.border,
                          borderRadius: 8,
                          backgroundColor: g.inputBg,
                          color: g.textPrimary,
                          padding: 10,
                          fontSize: 13,
                          textAlignVertical: "top",
                          fontFamily: newKind === "markdown" ? "monospace" : undefined,
                        }}
                      />
                    </View>
                  ) : null}

                  <View style={styles.actionRow}>
                    <Pressable
                      accessibilityRole="button"
                      disabled={!newTitle.trim() || createMutation.isPending}
                      onPress={() => createMutation.mutate()}
                      style={[
                        styles.btn,
                        styles.btnPrimary,
                        !newTitle.trim() || createMutation.isPending ? { opacity: 0.5 } : null,
                      ]}
                    >
                      <Icon name="Check" size={13} color={g.textOnPrimary} />
                      <Text style={[styles.btnText, styles.btnPrimaryText]}>
                        {createMutation.isPending ? "创建中..." : "创建并打开"}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setShowCreateForm(false)}
                      style={styles.btn}
                    >
                      <Text style={styles.btnText}>取消</Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            </ScrollView>
          ) : !selectedFileId ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 10 }}>
              <View style={styles.docsBadge}>
                <Icon name="FileText" size={15} color="#FFFFFF" />
              </View>
              <Text style={{ fontSize: 14, fontWeight: "600", color: g.textPrimary }}>
                从左侧选择一个文档、表格、幻灯片或 .md 文件
              </Text>
            </View>
          ) : (
            <View style={{ flex: 1 }}>
              {/* Active File Header & Toolbar */}
              <View style={styles.docHeaderArea}>
                <View style={styles.docToolbarRow}>
                  <View style={styles.brandRow}>
                    <View style={[styles.miniBadge, { backgroundColor: activeMeta.badgeColor }]}>
                      <Text style={{ color: "#FFFFFF", fontSize: 10.5, fontWeight: "800" }}>
                        {activeMeta.badgeText}
                      </Text>
                    </View>
                    {isTextEditable && (viewMode === "edit" || viewMode === "split") ? (
                      <TextInput
                        value={draftTitle}
                        onChangeText={setDraftTitle}
                        placeholder="文件标题"
                        placeholderTextColor={g.textSecondary}
                        style={styles.titleInput}
                      />
                    ) : (
                      <Text
                        style={{ fontSize: 15.5, fontWeight: "600", color: g.textPrimary, flexShrink: 1 }}
                        numberOfLines={1}
                      >
                        {activeTitle}
                      </Text>
                    )}
                    {isDirty ? (
                      <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.slidesAmber }}>
                        ● 未保存
                      </Text>
                    ) : null}
                  </View>

                  <View style={styles.actionRow}>
                    {isDirty ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={saveDocMutation.isPending}
                        onPress={() => saveDocMutation.mutate()}
                        style={[
                          styles.btn,
                          styles.btnPrimary,
                          saveDocMutation.isPending ? { opacity: 0.6 } : null,
                        ]}
                      >
                        <Icon name="Check" size={12} color={g.textOnPrimary} />
                        <Text style={[styles.btnText, styles.btnPrimaryText]}>
                          {saveDocMutation.isPending ? "保存中..." : "保存到云端"}
                        </Text>
                      </Pressable>
                    ) : null}
                    {activeWebLink ? (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => {
                            void copyText(activeWebLink);
                            toast.show("已复制 Google 链接");
                          }}
                          style={styles.btn}
                        >
                          <Icon name="Copy" size={12} color={g.textSecondary} />
                        </Pressable>
                        <Pressable
                          accessibilityRole="link"
                          onPress={() => void openExternal(activeWebLink)}
                          style={styles.btn}
                        >
                          <Icon name="ExternalLink" size={12} color={g.docsBlue} />
                          <Text style={[styles.btnText, { color: g.docsBlueDark }]}>浏览器打开</Text>
                        </Pressable>
                      </>
                    ) : null}
                  </View>
                </View>

                {/* Mode Switcher Bar */}
                <View style={styles.pillToolbar}>
                  <View style={styles.actionRow}>
                    {activeKind === "sheet" ? (
                      <>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setViewMode("edit")}
                          style={[styles.btn, viewMode !== "native" ? styles.btnTonal : null]}
                        >
                          <Icon
                            name="Pencil"
                            size={12}
                            color={viewMode !== "native" ? g.docsBlueOnContainer : g.textSecondary}
                          />
                          <Text
                            style={[styles.btnText, viewMode !== "native" ? styles.btnTonalText : null]}
                          >
                            表格网格编辑器
                          </Text>
                        </Pressable>
                      </>
                    ) : isTextEditable ? (
                      <>
                        {!layout.compact ? (
                          <Pressable
                            accessibilityRole="button"
                            onPress={() => setViewMode("split")}
                            style={[styles.btn, viewMode === "split" ? styles.btnTonal : null]}
                          >
                            <Icon
                              name="Pencil"
                              size={12}
                              color={viewMode === "split" ? g.docsBlueOnContainer : g.textSecondary}
                            />
                            <Text
                              style={[styles.btnText, viewMode === "split" ? styles.btnTonalText : null]}
                            >
                              分屏编辑
                            </Text>
                          </Pressable>
                        ) : null}
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setViewMode("edit")}
                          style={[styles.btn, viewMode === "edit" ? styles.btnTonal : null]}
                        >
                          <Icon
                            name="Pencil"
                            size={12}
                            color={viewMode === "edit" ? g.docsBlueOnContainer : g.textSecondary}
                          />
                          <Text
                            style={[styles.btnText, viewMode === "edit" ? styles.btnTonalText : null]}
                          >
                            纯编辑
                          </Text>
                        </Pressable>
                        <Pressable
                          accessibilityRole="button"
                          onPress={() => setViewMode("preview")}
                          style={[styles.btn, viewMode === "preview" ? styles.btnTonal : null]}
                        >
                          <Icon
                            name="Eye"
                            size={12}
                            color={viewMode === "preview" ? g.docsBlueOnContainer : g.textSecondary}
                          />
                          <Text
                            style={[styles.btnText, viewMode === "preview" ? styles.btnTonalText : null]}
                          >
                            阅读预览
                          </Text>
                        </Pressable>
                      </>
                    ) : (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setViewMode("preview")}
                        style={[styles.btn, viewMode !== "native" ? styles.btnTonal : null]}
                      >
                        <Icon
                          name="Eye"
                          size={12}
                          color={viewMode !== "native" ? g.docsBlueOnContainer : g.textSecondary}
                        />
                        <Text
                          style={[styles.btnText, viewMode !== "native" ? styles.btnTonalText : null]}
                        >
                          内容大纲
                        </Text>
                      </Pressable>
                    )}

                    {isWebPlatform ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setViewMode("native")}
                        style={[styles.btn, viewMode === "native" ? styles.btnTonal : null]}
                      >
                        <Icon
                          name="ExternalLink"
                          size={12}
                          color={viewMode === "native" ? g.docsBlueOnContainer : g.textSecondary}
                        />
                        <Text
                          style={[styles.btnText, viewMode === "native" ? styles.btnTonalText : null]}
                        >
                          Google 嵌入
                        </Text>
                      </Pressable>
                    ) : null}

                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setShowComments((v) => !v)}
                      style={[styles.btn, showComments ? styles.btnTonal : null]}
                    >
                      <Icon
                        name="MessageCircle"
                        size={12}
                        color={showComments ? g.docsBlueOnContainer : g.textSecondary}
                      />
                      <Text style={[styles.btnText, showComments ? styles.btnTonalText : null]}>
                        评论
                      </Text>
                    </Pressable>
                  </View>

                  {viewMode === "native" && activeKind !== "markdown" ? (
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => {
                        setMinimalNative((v) => !v);
                        setFrameKey((k) => k + 1);
                      }}
                      style={styles.btn}
                    >
                      <Text style={styles.btnText}>
                        {minimalNative ? "完整栏" : "极简栏"}
                      </Text>
                    </Pressable>
                  ) : null}
                </View>

                {/* Quick Formatting Toolbar for Docs & Markdown */}
                {isTextEditable && (viewMode === "edit" || viewMode === "split") ? (
                  <View style={styles.formatBar}>
                    {FORMAT_SNIPPETS.map((item) => (
                      <Pressable
                        key={item.label}
                        accessibilityRole="button"
                        onPress={() => insertSnippet(item.snippet)}
                        style={styles.formatChip}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "600", color: g.textPrimary }}>
                          {item.label}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>

              {/* Main Content Area + Optional Comments */}
              <View style={{ flex: 1, flexDirection: layout.compact ? "column" : "row" }}>
                {viewMode === "native" ? (
                  <View style={{ flex: 1 }}>
                    <GoogleNativeIframe
                      url={minimalNative ? activeEmbedMinimalUrl : activeEmbedUrl}
                      title={activeTitle}
                      frameKey={frameKey}
                    />
                  </View>
                ) : docQuery.isLoading ? (
                  <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
                    <Text style={{ fontSize: 13.5, color: g.textSecondary }}>
                      正在从 Google Drive 读取内容...
                    </Text>
                  </View>
                ) : docQuery.error ? (
                  <View style={{ padding: 20, gap: 10 }}>
                    <Text style={{ fontSize: 14, fontWeight: "600", color: g.googleRed }}>
                      读取失败
                    </Text>
                    <Text style={{ fontSize: 12.5, color: g.textSecondary }}>
                      {docQuery.error instanceof Error ? docQuery.error.message : String(docQuery.error)}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void docQuery.refetch()}
                      style={styles.btn}
                    >
                      <Text style={styles.btnText}>重试</Text>
                    </Pressable>
                  </View>
                ) : docQuery.data && activeKind === "sheet" ? (
                  <GoogleSheetEditor
                    theme={theme}
                    tabs={docQuery.data.sheetTabs ?? [{ title: "Sheet1", sheetId: 0, rows: [] }]}
                    sheetsApiEnabled={Boolean(docQuery.data.sheetsApiEnabled)}
                    sheetsApiHint={docQuery.data.sheetsApiHint}
                    saving={saveSheetMutation.isPending}
                    onSave={(sheetTitle, rows) => saveSheetMutation.mutate({ sheetTitle, rows })}
                  />
                ) : docQuery.data && viewMode === "split" && !layout.compact && isTextEditable ? (
                  /* Dual-pane Split Editor + Live Preview */
                  <View style={{ flex: 1, flexDirection: "row" }}>
                    <ScrollView
                      style={{
                        flex: 1,
                        borderRightWidth: 1,
                        borderRightColor: g.border,
                        backgroundColor: g.paperBg,
                      }}
                    >
                      <View style={{ padding: 18, flex: 1 }}>
                        <TextInput
                          value={draftContent}
                          onChangeText={setDraftContent}
                          multiline
                          placeholder="在这里直接编写内容，右侧实时预览排版，点击「保存到云端」同步回 Google Drive..."
                          placeholderTextColor={g.textSecondary}
                          style={{
                            ...styles.editorBox,
                            fontFamily: activeKind === "markdown" ? "monospace" : undefined,
                          }}
                        />
                      </View>
                    </ScrollView>
                    <ScrollView style={{ flex: 1, backgroundColor: g.canvasBg }}>
                      <View style={{ padding: 18 }}>
                        <View style={styles.paperContainer}>
                          <MarkdownPreview
                            content={isDirty ? draftContent : docQuery.data.markdown}
                            theme={theme}
                          />
                        </View>
                      </View>
                    </ScrollView>
                  </View>
                ) : docQuery.data ? (
                  <ScrollView style={{ flex: 1, backgroundColor: g.canvasBg }}>
                    <View style={{ padding: layout.compact ? 10 : 18, flex: 1 }}>
                      <View style={styles.paperContainer}>
                        {viewMode === "edit" && isTextEditable ? (
                          <TextInput
                            value={draftContent}
                            onChangeText={setDraftContent}
                            multiline
                            placeholder="在这里直接编辑内容，点击「保存到云端」写回 Google Drive..."
                            placeholderTextColor={g.textSecondary}
                            style={{
                              ...styles.editorBox,
                              fontFamily: activeKind === "markdown" ? "monospace" : undefined,
                            }}
                          />
                        ) : (
                          <MarkdownPreview
                            content={isDirty ? draftContent : docQuery.data.markdown}
                            theme={theme}
                          />
                        )}
                      </View>
                    </View>
                  </ScrollView>
                ) : null}

                {showComments ? (
                  <View
                    style={{
                      width: layout.compact ? undefined : 268,
                      maxHeight: layout.compact ? 220 : undefined,
                      borderLeftWidth: layout.compact ? 0 : 1,
                      borderTopWidth: layout.compact ? 1 : 0,
                      borderColor: g.border,
                      backgroundColor: g.sidebarBg,
                      padding: 12,
                      gap: 8,
                    }}
                  >
                    <View style={styles.docToolbarRow}>
                      <Text style={{ fontSize: 13, fontWeight: "700", color: g.textPrimary }}>
                        评论 ({commentsQuery.data?.comments.length ?? 0})
                      </Text>
                      <Pressable accessibilityRole="button" onPress={() => setShowComments(false)}>
                        <Icon name="X" size={14} color={g.textSecondary} />
                      </Pressable>
                    </View>
                    <ScrollView style={{ flex: 1 }}>
                      <View style={{ gap: 8 }}>
                        {commentsQuery.isLoading ? (
                          <Text style={{ fontSize: 12, color: g.textSecondary }}>加载评论中...</Text>
                        ) : (commentsQuery.data?.comments.length ?? 0) === 0 ? (
                          <Text style={{ fontSize: 12, color: g.textSecondary }}>暂无评论。</Text>
                        ) : (
                          commentsQuery.data!.comments.map((c) => (
                            <View
                              key={c.id}
                              style={{
                                padding: 10,
                                borderRadius: 10,
                                borderWidth: 1,
                                borderColor: g.border,
                                backgroundColor: g.paperBg,
                                gap: 4,
                              }}
                            >
                              <View style={styles.docToolbarRow}>
                                <Text style={{ fontSize: 12, fontWeight: "700", color: g.textPrimary }}>
                                  {c.author}
                                </Text>
                                {c.resolved ? (
                                  <Text style={{ fontSize: 10.5, color: g.sheetsGreen, fontWeight: "600" }}>
                                    已解决
                                  </Text>
                                ) : null}
                              </View>
                              {c.quotedText ? (
                                <Text
                                  style={{
                                    fontSize: 11.5,
                                    color: g.textSecondary,
                                    borderLeftWidth: 2,
                                    borderLeftColor: g.slidesAmber,
                                    paddingLeft: 6,
                                  }}
                                >
                                  {c.quotedText}
                                </Text>
                              ) : null}
                              <Text style={{ fontSize: 12.5, color: g.textPrimary, lineHeight: 18 }}>
                                {c.content}
                              </Text>
                              {c.replies.map((r, rIdx) => (
                                <View
                                  key={rIdx}
                                  style={{
                                    marginTop: 4,
                                    paddingTop: 4,
                                    borderTopWidth: 1,
                                    borderTopColor: g.border,
                                  }}
                                >
                                  <Text style={{ fontSize: 11, fontWeight: "600", color: g.textSecondary }}>
                                    {r.author}
                                  </Text>
                                  <Text style={{ fontSize: 12, color: g.textPrimary }}>
                                    {r.content}
                                  </Text>
                                </View>
                              ))}
                            </View>
                          ))
                        )}
                      </View>
                    </ScrollView>
                  </View>
                ) : null}
              </View>

              {/* Footer */}
              {activeKind !== "sheet" ? (
                <View style={styles.footerBar}>
                  {viewMode === "native" ? (
                    <Text style={{ fontSize: 11, color: g.textSecondary }}>
                      提示：Paseo 桌面端 WebView 与浏览器 Cookie 隔离，仅公开共享文档可直接在嵌入页免登编辑；私有文档请使用「分屏编辑 / 纯编辑」或点右上角「浏览器打开」。
                    </Text>
                  ) : (
                    <>
                      <Text style={{ fontSize: 11.5, color: g.textSecondary }}>
                        {activeMeta.label} · 字符数：{draftContent.length} · 行数：
                        {draftContent ? draftContent.split("\n").length : 0}
                        {lastSavedAt ? ` · 上次保存 ${formatTime(lastSavedAt)}` : ""}
                      </Text>
                      {isTextEditable && (viewMode === "edit" || viewMode === "split") ? (
                        <View style={styles.actionRow}>
                          {isDirty ? (
                            <Pressable
                              accessibilityRole="button"
                              onPress={() => {
                                setDraftTitle(docQuery.data!.title);
                                setDraftContent(docQuery.data!.plainText);
                              }}
                              style={styles.btn}
                            >
                              <Text style={styles.btnText}>放弃修改</Text>
                            </Pressable>
                          ) : null}
                          <Pressable
                            accessibilityRole="button"
                            disabled={!isDirty || saveDocMutation.isPending}
                            onPress={() => saveDocMutation.mutate()}
                            style={[
                              styles.btn,
                              styles.btnPrimary,
                              !isDirty || saveDocMutation.isPending ? { opacity: 0.5 } : null,
                            ]}
                          >
                            <Icon name="Check" size={12} color={g.textOnPrimary} />
                            <Text style={[styles.btnText, styles.btnPrimaryText]}>
                              {saveDocMutation.isPending ? "保存中..." : "保存到云端"}
                            </Text>
                          </Pressable>
                        </View>
                      ) : null}
                    </>
                  )}
                </View>
              ) : null}
            </View>
          )}
        </View>
      </View>
    </View>
  );
}

export function GoogleDocsScreen(props: PluginScreenProps) {
  return (
    <GoogleDocsWorkbench
      theme={props.theme}
      layout={props.layout}
      openSettings={props.openSettings}
      initialDocId={typeof props.params?.docId === "string" ? props.params.docId : undefined}
    />
  );
}

export function GoogleDocsWorkspacePanel(props: PluginWorkspacePanelProps) {
  return (
    <GoogleDocsWorkbench
      theme={props.theme}
      layout={props.layout}
      openSettings={props.openSettings}
    />
  );
}
