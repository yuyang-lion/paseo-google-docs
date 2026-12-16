import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import {
  addSlideRpc,
  appendDocRpc,
  deleteSlideRpc,
  exportFileRpc,
  readDocRpc,
  reorderSlideRpc,
  saveDocRpc,
  saveSheetRpc,
  saveSlideRpc,
  sheetTabActionRpc,
  type DriveFile,
  type ExportFormat,
  type FileKind,
} from "../shared/rpc";
import { hasErrorCode } from "../shared/errors";
import { pluginSettings } from "../shared/settings";
import { DocCommentsDrawer } from "./doc-comments-drawer";
import {
  AppendModal,
  ConflictModal,
  LeaveConfirmModal,
  RichConfirmModal,
} from "./doc-editor-modals";
import { DocFindBar } from "./doc-find-bar";
import { applyDocFormatSnippet, type DocFormatAction, type DocSelection } from "./doc-format";
import { extractMarkdownHeadings, type DocHeadingItem } from "./doc-outline";
import { DocOutlinePopover } from "./doc-outline-popover";
import {
  clearDraft,
  readDraft,
  saveDraft,
  type DraftRecord,
} from "./draft-storage";
import { formatServerError } from "./error-i18n";
import { GoogleFileIcon } from "./google-icons";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { MarkdownPreview } from "./markdown-preview";
import { DocRevisionsModal } from "./doc-revisions-modal";
import { ShareModal } from "./share-modal";
import { GoogleSheetEditor } from "./sheet-editor";
import { SlideEditor } from "./slide-editor";
import { GoogleNativeIframe, copyToClipboard, downloadBase64File, openExternal } from "./web";

declare const window:
  | {
      addEventListener(type: string, listener: (event: any) => void): void;
      removeEventListener(type: string, listener: (event: any) => void): void;
    }
  | undefined;

type PaperViewMode = "paper" | "split" | "preview" | "embed";

const paperShadow =
  Platform.OS === "web"
    ? { boxShadow: "0 1px 3px rgba(60,64,67,0.15), 0 1px 2px rgba(60,64,67,0.08)" }
    : { elevation: 2 };

function formatDraftClock(savedAt: number): string {
  try {
    const d = new Date(savedAt);
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${hh}:${mi}`;
  } catch {
    return "";
  }
}

export function GoogleDocEditorView({
  theme,
  layout,
  file,
  onBack,
  onTitleChange,
  onDirtyChange,
}: {
  theme: PluginSurfaceProps["theme"];
  layout?: PluginSurfaceProps["layout"];
  file: DriveFile;
  onBack(): void;
  onTitleChange?(title: string): void;
  onDirtyChange?(dirty: boolean): void;
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const toast = useToast();
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();
  const compact = width < 760 || Boolean(layout?.compact);
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);

  const readDoc = useRpc(readDocRpc);
  const saveDoc = useRpc(saveDocRpc);
  const saveSheet = useRpc(saveSheetRpc);
  const saveSlide = useRpc(saveSlideRpc);
  const addSlide = useRpc(addSlideRpc);
  const deleteSlide = useRpc(deleteSlideRpc);
  const reorderSlide = useRpc(reorderSlideRpc);
  const appendDoc = useRpc(appendDocRpc);
  const sheetTabAction = useRpc(sheetTabActionRpc);
  const exportFile = useRpc(exportFileRpc);

  const [titleDraft, setTitleDraft] = useState(file.name);
  const [titleFocused, setTitleFocused] = useState(false);
  const [contentDraft, setContentDraft] = useState("");
  const [selection, setSelection] = useState<DocSelection>({ start: 0, end: 0 });
  const [dirty, setDirty] = useState(false);
  const [sheetDirty, setSheetDirty] = useState(false);
  const [slideDirty, setSlideDirty] = useState(false);
  const [revisionId, setRevisionId] = useState<string | null>(null);
  const [pendingDraft, setPendingDraft] = useState<DraftRecord | null>(null);
  const [richConfirmOpen, setRichConfirmOpen] = useState(false);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [conflictOpen, setConflictOpen] = useState(false);
  const [viewMode, setViewMode] = useState<PaperViewMode>("paper");
  const [showComments, setShowComments] = useState(false);
  const [commentCount, setCommentCount] = useState(0);
  const [appendOpen, setAppendOpen] = useState(false);
  const [appendText, setAppendText] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [findOpen, setFindOpen] = useState(false);
  const [outlineOpen, setOutlineOpen] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(null);
  const loadedKeyRef = useRef<string | null>(null);
  const onTitleChangeRef = useRef(onTitleChange);
  onTitleChangeRef.current = onTitleChange;
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const handleSaveRef = useRef<() => void>(() => {});
  const sheetSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const slideSaveRef = useRef<(() => Promise<boolean>) | null>(null);
  const registerSheetSaveHandler = useCallback(
    (fn: (() => Promise<boolean>) | null) => {
      sheetSaveRef.current = fn;
    },
    [],
  );
  const registerSlideSaveHandler = useCallback(
    (fn: (() => Promise<boolean>) | null) => {
      slideSaveRef.current = fn;
    },
    [],
  );
  const leaveAfterSaveRef = useRef(false);
  const lastSaveForceRef = useRef(false);
  const dirtyRef = useRef(false);

  const docQuery = useQuery({
    queryKey: ["paseo-gdocs", "read", file.id],
    queryFn: () => readDoc({ documentId: file.id }),
  });

  const data = docQuery.data;
  const isSheet = data?.fileKind === "sheet";
  const isSlide = data?.fileKind === "slide";
  const isInlineEditable = data?.fileKind === "doc" || data?.fileKind === "markdown";
  const iconKind: FileKind = data?.fileKind ?? file.fileKind;
  const anyDirty = isSheet ? sheetDirty : isSlide ? slideDirty : dirty;
  dirtyRef.current = anyDirty;

  useEffect(() => {
    onDirtyChangeRef.current?.(anyDirty);
  }, [anyDirty]);

  const accent = useMemo(() => {
    if (iconKind === "markdown") {
      return {
        main: g.isDark ? g.markdownPurple : "#7B1FA2",
        soft: g.isDark ? g.markdownPurpleSoft : "#F3E8FD",
        text: g.isDark ? g.markdownPurple : "#7B1FA2",
      };
    }
    return {
      main: g.isDark ? g.docsBlue : "#1A73E8",
      soft: g.isDark ? g.docsBlueSoft : "#E8F0FE",
      text: g.isDark ? g.docsBlue : "#0B57D0",
    };
  }, [g, iconKind]);
  const accentOn = g.isDark ? "#1F1F1F" : "#FFFFFF";

  useEffect(() => {
    if (!data) return;
    const key = `${data.documentId}|${data.revisionId ?? ""}|${data.title}`;
    if (loadedKeyRef.current === key) return;
    const sameDocument = Boolean(
      loadedKeyRef.current?.startsWith(`${data.documentId}|`),
    );
    if (sameDocument && dirtyRef.current) {
      loadedKeyRef.current = key;
      return;
    }
    loadedKeyRef.current = key;
    setTitleDraft(data.title);
    const cloudContent = data.markdown || data.plainText || "";
    setContentDraft(cloudContent);
    setSelection({ start: 0, end: 0 });
    setDirty(false);
    setSheetDirty(false);
    setSlideDirty(false);
    setRevisionId(data.revisionId ?? null);
    if (data.fileKind === "doc" || data.fileKind === "markdown") {
      const draft = readDraft(data.documentId);
      if (draft && (draft.content !== cloudContent || draft.title !== data.title)) {
        setPendingDraft(draft);
      } else {
        if (draft) clearDraft(data.documentId);
        setPendingDraft(null);
      }
    } else {
      setPendingDraft(null);
    }
    if (data.title && data.title !== file.name) {
      onTitleChangeRef.current?.(data.title);
    }
  }, [data?.documentId, data?.revisionId, data?.title, data?.markdown, data?.plainText, data?.fileKind]);

  useEffect(() => {
    if (!isInlineEditable || !data || !dirty) return;
    const timer = setTimeout(() => {
      saveDraft({
        documentId: file.id,
        title: titleDraft,
        content: contentDraft,
        baseRevisionId: revisionId,
      });
    }, 800);
    return () => clearTimeout(timer);
  }, [isInlineEditable, data?.documentId, dirty, titleDraft, contentDraft, revisionId, file.id]);

  useEffect(() => {
    if (!anyDirty) return;
    if (typeof window === "undefined" || !window?.addEventListener) return;
    const onBeforeUnload = (event: any) => {
      event?.preventDefault?.();
      if (event) event.returnValue = "";
      return "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [anyDirty]);

  const saveDocMutation = useMutation({
    mutationFn: (opts?: { forceOverwriteRich?: boolean; ignoreRevision?: boolean }) => {
      lastSaveForceRef.current = Boolean(opts?.forceOverwriteRich);
      return saveDoc({
        documentId: file.id,
        content: contentDraft,
        title: titleDraft.trim() || undefined,
        expectedRevisionId: opts?.ignoreRevision ? undefined : revisionId,
        forceOverwriteRich: opts?.forceOverwriteRich,
      });
    },
    onSuccess: async (res) => {
      setDirty(false);
      setPendingDraft(null);
      clearDraft(file.id);
      if (res.revisionId !== undefined) setRevisionId(res.revisionId);
      if (res.title) {
        setTitleDraft(res.title);
        onTitleChangeRef.current?.(res.title);
      }
      loadedKeyRef.current = `${file.id}|${res.revisionId ?? ""}|${res.title || titleDraft}`;
      toast.show(t.editorSavedDoc, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "read", file.id] });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
      if (leaveAfterSaveRef.current) {
        leaveAfterSaveRef.current = false;
        setLeaveConfirmOpen(false);
        onBack();
      }
    },
    onError: (err) => {
      const message = formatServerError(err, t, t.editorSaveFailed);
      if (hasErrorCode(err, "ERR_DOC_REVISION_CONFLICT")) {
        leaveAfterSaveRef.current = false;
        setConflictOpen(true);
        toast.error(message);
        return;
      }
      if (hasErrorCode(err, "ERR_DOC_RICH_CONTENT_GUARD")) {
        leaveAfterSaveRef.current = false;
        setRichConfirmOpen(true);
        toast.error(message);
        return;
      }
      if (leaveAfterSaveRef.current) leaveAfterSaveRef.current = false;
      toast.error(message);
    },
  });

  const saveSheetMutation = useMutation({
    mutationFn: (input: { sheetTitle: string; rows: string[][] }) =>
      saveSheet({
        documentId: file.id,
        sheetTitle: input.sheetTitle,
        rows: input.rows,
        title: titleDraft.trim() || undefined,
      }),
    onSuccess: async (res) => {
      if (res.title) {
        setTitleDraft(res.title);
        onTitleChangeRef.current?.(res.title);
      }
      toast.show(t.editorSavedSheet, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "read", file.id] });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.editorSheetSaveFailed));
    },
  });

  const saveSlideMutation = useMutation({
    mutationFn: (input: {
      documentId: string;
      slideId: string;
      title: string;
      body: string;
      speakerNotes?: string;
      docTitle?: string;
    }) => saveSlide(input),
    onSuccess: async (res) => {
      if (res.title) {
        setTitleDraft(res.title);
        onTitleChangeRef.current?.(res.title);
      }
      toast.show(t.slideSaved, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "read", file.id] });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.slideSaveFailed));
    },
  });

  const addSlideMutation = useMutation({
    mutationFn: (input: { documentId: string; title?: string; body?: string }) =>
      addSlide(input),
    onSuccess: async () => {
      toast.show(t.slideAdded, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "read", file.id] });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.slideAddFailed));
    },
  });

  const deleteSlideMutation = useMutation({
    mutationFn: (input: { slideId: string }) =>
      deleteSlide({ documentId: file.id, slideId: input.slideId }),
    onSuccess: async () => {
      toast.show(t.slideDeleteSuccess, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "read", file.id] });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.slideDeleteFailed));
    },
  });

  const reorderSlideMutation = useMutation({
    mutationFn: (input: { slideId: string; fromIndex: number; toIndex: number }) =>
      reorderSlide({ documentId: file.id, ...input }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "read", file.id] });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.slideReorderFailed));
    },
  });

  const appendDocMutation = useMutation({
    mutationFn: (content: string) =>
      appendDoc({ documentId: file.id, content, expectedRevisionId: revisionId }),
    onSuccess: async (res) => {
      if (res.revisionId !== undefined) setRevisionId(res.revisionId);
      setAppendOpen(false);
      setAppendText("");
      toast.show(t.editorAppendSuccess, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "read", file.id] });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.editorAppendFailed));
    },
  });

  async function handleCopyForAgent() {
    const title = titleDraft.trim() || data?.title || file.name;
    const kind = data?.fileKind ?? file.fileKind;
    const reference = `[Google Drive] ${title} (${kind})\nID: ${data?.documentId ?? file.id}\nURL: ${externalUrl}`;
    const ok = await copyToClipboard(reference);
    if (ok) {
      toast.show(t.copyForAgentSuccess, { variant: "success" });
    } else {
      toast.error(t.copyForAgentFailed);
    }
  }

  const exportKind = data?.fileKind ?? file.fileKind;
  const exportFormats: ExportFormat[] =
    exportKind === "doc"
      ? ["pdf", "docx", "md"]
      : exportKind === "sheet"
        ? ["xlsx", "csv", "pdf"]
        : exportKind === "slide"
          ? ["pdf", "pptx"]
          : [];
  const canPickExportFormat = exportFormats.length > 0;

  async function handleExport(format: ExportFormat) {
    if (exportingFormat) return;
    setExportMenuOpen(false);
    setExportingFormat(format);
    try {
      const res = await exportFile({ documentId: file.id, format });
      const ok = downloadBase64File(res.fileName, res.mimeType, res.base64Data);
      if (ok) {
        toast.show(t.exportSuccess, { variant: "success" });
      } else {
        toast.error(t.exportFailed);
      }
    } catch (err) {
      toast.error(formatServerError(err, t, t.exportFailed));
    } finally {
      setExportingFormat(null);
    }
  }

  function handleExportClick() {
    if (exportingFormat) return;
    if (canPickExportFormat) {
      setExportMenuOpen((value) => !value);
      return;
    }
    void handleExport("raw");
  }

  function performSave(opts?: { forceOverwriteRich?: boolean; ignoreRevision?: boolean }) {
    if (!data || !isInlineEditable) return;
    if (!opts?.forceOverwriteRich && data.richSummary?.hasRichElements) {
      setRichConfirmOpen(true);
      return;
    }
    saveDocMutation.mutate(opts);
  }

  handleSaveRef.current = () => {
    if (isInlineEditable && !saveDocMutation.isPending) {
      performSave();
      return;
    }
    if (isSheet && sheetSaveRef.current && !saveSheetMutation.isPending) {
      void sheetSaveRef.current();
      return;
    }
    if (isSlide && slideSaveRef.current && !saveSlideMutation.isPending) {
      void slideSaveRef.current();
    }
  };

  useEffect(() => {
    if (typeof window === "undefined" || !window?.addEventListener) return;
    const onKeyDown = (event: any) => {
      const key = String(event?.key ?? "").toLowerCase();
      if ((event?.metaKey || event?.ctrlKey) && key === "s") {
        event?.preventDefault?.();
        handleSaveRef.current();
        return;
      }
      if ((event?.metaKey || event?.ctrlKey) && key === "f") {
        if (isInlineEditable) {
          event?.preventDefault?.();
          setFindOpen(true);
        }
        return;
      }
      if (key === "escape" && (findOpen || outlineOpen)) {
        event?.preventDefault?.();
        setFindOpen(false);
        setOutlineOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isInlineEditable, findOpen, outlineOpen]);

  const externalUrl = data?.webViewLink || file.webViewLink;
  const shareTargetFile: DriveFile = data
    ? {
        ...file,
        name: data.title || file.name,
        fileKind: data.fileKind,
        webViewLink: externalUrl,
      }
    : file;

  function handleSave() {
    performSave();
  }

  function applyCloudData(next: NonNullable<typeof data>) {
    loadedKeyRef.current = `${next.documentId}|${next.revisionId ?? ""}|${next.title}`;
    setTitleDraft(next.title);
    setContentDraft(next.markdown || next.plainText || "");
    setSelection({ start: 0, end: 0 });
    setDirty(false);
    setSheetDirty(false);
    setSlideDirty(false);
    setRevisionId(next.revisionId ?? null);
    setPendingDraft(null);
    clearDraft(file.id);
    if (next.title && next.title !== file.name) {
      onTitleChangeRef.current?.(next.title);
    }
  }

  async function handleReloadCloud() {
    const res = await docQuery.refetch();
    if (res.data) {
      leaveAfterSaveRef.current = false;
      applyCloudData(res.data);
      setConflictOpen(false);
    }
  }

  function handleCancelConflict() {
    leaveAfterSaveRef.current = false;
    setConflictOpen(false);
  }

  function handleCancelRichConfirm() {
    leaveAfterSaveRef.current = false;
    setRichConfirmOpen(false);
  }

  function handleConflictOverwrite() {
    setConflictOpen(false);
    saveDocMutation.mutate({
      ignoreRevision: true,
      forceOverwriteRich:
        lastSaveForceRef.current || Boolean(data?.richSummary?.hasRichElements),
    });
  }

  function restoreDraft() {
    if (!pendingDraft) return;
    setTitleDraft(pendingDraft.title || titleDraft);
    setContentDraft(pendingDraft.content);
    setDirty(true);
    setPendingDraft(null);
    if (viewMode === "preview" || viewMode === "embed") {
      setViewMode("paper");
    }
  }

  function ignoreDraft() {
    clearDraft(file.id);
    setPendingDraft(null);
  }

  function requestBack() {
    if (anyDirty) {
      setLeaveConfirmOpen(true);
      return;
    }
    onBack();
  }

  async function handleSaveAndLeave() {
    if (isInlineEditable) {
      leaveAfterSaveRef.current = true;
      setLeaveConfirmOpen(false);
      performSave();
      return;
    }
    const saveHandler = isSheet
      ? sheetSaveRef.current
      : isSlide
        ? slideSaveRef.current
        : null;
    if (!saveHandler) {
      toast.show(t.editorLeaveSaveUnavailable, { variant: "info" });
      return;
    }
    setLeaveConfirmOpen(false);
    const ok = await saveHandler();
    if (ok) {
      onBack();
    }
  }

  function handleDiscardAndLeave() {
    clearDraft(file.id);
    setPendingDraft(null);
    setDirty(false);
    setSheetDirty(false);
    setSlideDirty(false);
    leaveAfterSaveRef.current = false;
    setLeaveConfirmOpen(false);
    onBack();
  }

  function handleConfirmRichOverwrite() {
    setRichConfirmOpen(false);
    saveDocMutation.mutate({ forceOverwriteRich: true });
  }

  function handleFormat(action: DocFormatAction) {
    if (!isInlineEditable) return;
    const result = applyDocFormatSnippet(contentDraft, action, selection);
    setContentDraft(result.content);
    setSelection(result.selection);
    setDirty(true);
    if (viewMode === "preview" || viewMode === "embed") {
      setViewMode("paper");
    }
  }

  const formatActions: Array<{ action: DocFormatAction; label: string }> = [
    { action: "h1", label: t.editorFmtH1 },
    { action: "h2", label: t.editorFmtH2 },
    { action: "h3", label: t.editorFmtH3 },
    { action: "bold", label: t.editorFmtBold },
    { action: "italic", label: t.editorFmtItalic },
    { action: "bulletList", label: t.editorFmtBullet },
    { action: "numberedList", label: t.editorFmtNumbered },
    { action: "checklist", label: t.editorFmtChecklist },
    { action: "quote", label: t.editorFmtQuote },
    { action: "codeBlock", label: t.editorFmtCode },
    { action: "table", label: t.editorFmtTable },
    { action: "divider", label: t.editorFmtDivider },
  ];

  const viewModes: Array<{ id: PaperViewMode; label: string }> = [
    { id: "paper", label: t.editorViewPaper },
    { id: "split", label: t.editorViewSplit },
    { id: "preview", label: t.editorViewPreview },
    { id: "embed", label: t.editorViewEmbed },
  ];

  const lineCount = contentDraft.length === 0 ? 0 : contentDraft.split("\n").length;
  const statsText = `${contentDraft.length} ${t.editorStatsChars} · ${lineCount} ${t.editorStatsLines}`;
  const headings = useMemo(() => extractMarkdownHeadings(contentDraft), [contentDraft]);

  const headerBtnStyle = {
    height: 32,
    paddingHorizontal: compact ? 9 : 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: g.border,
    backgroundColor: g.headerBg,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  };

  const paperBaseStyle = {
    backgroundColor: g.paperBg,
    borderWidth: 1,
    borderColor: g.border,
    borderRadius: 4,
    paddingVertical: compact ? 24 : 36,
    paddingHorizontal: compact ? 20 : 44,
    ...paperShadow,
  };

  const renderPaperInput = () => (
    <TextInput
      value={contentDraft}
      selection={selection}
      onSelectionChange={(event: any) => {
        const next = event?.nativeEvent?.selection;
        if (next) setSelection({ start: Number(next.start ?? 0), end: Number(next.end ?? 0) });
      }}
      onChangeText={(value) => {
        setContentDraft(value);
        setDirty(true);
      }}
      multiline
      placeholder={t.editorPlaceholder}
      placeholderTextColor={g.textSecondary}
      style={{
        minHeight: compact ? 460 : 488,
        backgroundColor: "transparent",
        color: g.textPrimary,
        padding: 0,
        borderWidth: 0,
        fontSize: 15,
        lineHeight: 25.5,
        textAlignVertical: "top",
        ...(data?.fileKind === "markdown" ? { fontFamily: "monospace" } : {}),
      }}
    />
  );

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: g.canvasBg, position: "relative" }}>
      <View
        style={{
          minHeight: 50,
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 12,
          paddingVertical: 8,
          backgroundColor: g.headerBg,
          borderBottomWidth: 1,
          borderBottomColor: g.border,
        }}
      >
        <Pressable
          accessibilityRole="button"
          onPress={requestBack}
          style={{
            height: 32,
            paddingHorizontal: 11,
            borderRadius: 16,
            backgroundColor: accent.soft,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: accent.text }}>
            {t.editorBackToDrive}
          </Text>
        </Pressable>

        <GoogleFileIcon kind={iconKind} size={20} dark={g.isDark} />

        <TextInput
          value={titleDraft}
          onFocus={() => setTitleFocused(true)}
          onBlur={() => setTitleFocused(false)}
          onChangeText={(value) => {
            setTitleDraft(value);
            if (isInlineEditable) setDirty(true);
          }}
          placeholder={t.editorTitlePlaceholder}
          placeholderTextColor={g.textSecondary}
          style={{
            flex: 1,
            minWidth: 120,
            height: 32,
            borderWidth: 1,
            borderColor: titleFocused ? accent.main : g.border,
            borderRadius: 8,
            backgroundColor: g.inputBg,
            color: g.textPrimary,
            paddingHorizontal: 9,
            fontSize: 13,
            fontWeight: "600",
          }}
        />

        {isInlineEditable ? (
          <View
            style={{
              height: 24,
              paddingHorizontal: 8,
              borderRadius: 12,
              backgroundColor: dirty ? accent.soft : g.hoverBg,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              style={{
                fontSize: 11,
                fontWeight: "600",
                color: dirty ? accent.text : g.textSecondary,
              }}
            >
              {dirty ? t.editorStatusUnsaved : t.editorStatusSaved}
            </Text>
          </View>
        ) : null}

        {isInlineEditable ? (
          <Pressable
            accessibilityRole="button"
            disabled={
              (!dirty && titleDraft.trim() === (data?.title ?? file.name)) ||
              saveDocMutation.isPending
            }
            onPress={handleSave}
            style={{
              ...headerBtnStyle,
              borderColor: accent.main,
              backgroundColor: accent.main,
              opacity:
                (!dirty && titleDraft.trim() === (data?.title ?? file.name)) ||
                saveDocMutation.isPending
                  ? 0.5
                  : 1,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: accentOn }}>
              {saveDocMutation.isPending ? t.commonSaving : t.commonSave}
            </Text>
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          onPress={() => setShowComments((value) => !value)}
          style={{
            ...headerBtnStyle,
            borderColor: showComments ? accent.main : g.border,
            backgroundColor: showComments ? accent.soft : g.headerBg,
          }}
        >
          <Text
            style={{
              fontSize: 12.5,
              fontWeight: "500",
              color: showComments ? accent.text : g.textPrimary,
            }}
          >
            {t.editorComments}
            {commentCount > 0 ? ` (${commentCount})` : ""}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => void handleCopyForAgent()}
          style={headerBtnStyle}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: g.textPrimary }}>
            {t.copyForAgent}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setShareOpen(true)}
          style={headerBtnStyle}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: g.textPrimary }}>
            {t.browserMenuShare}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setRevisionsOpen(true)}
          style={headerBtnStyle}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: g.textPrimary }}>
            {t.revisionsButton}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          disabled={Boolean(exportingFormat)}
          onPress={handleExportClick}
          style={{
            ...headerBtnStyle,
            opacity: exportingFormat ? 0.5 : 1,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: g.textPrimary }}>
            {exportingFormat ? t.exportDownloading : t.exportDownload}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => void openExternal(externalUrl)}
          style={headerBtnStyle}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: accent.text }}>
            {compact ? t.editorOpenOriginalShort : t.editorOpenOriginal}
          </Text>
        </Pressable>
      </View>

      {exportMenuOpen && canPickExportFormat ? (
        <View
          style={{
            position: "absolute",
            top: 48,
            right: 12,
            zIndex: 88,
            width: 150,
            borderRadius: 10,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            paddingVertical: 4,
            ...(Platform.OS === "web"
              ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
              : { elevation: 10 }),
          }}
        >
          {exportFormats.map((format) => (
            <Pressable
              key={format}
              accessibilityRole="button"
              onPress={() => void handleExport(format)}
              style={{
                height: 34,
                paddingHorizontal: 12,
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
                {format.toUpperCase()}
              </Text>
            </Pressable>
          ))}
        </View>
      ) : null}

      {outlineOpen ? (
        <DocOutlinePopover
          g={g}
          t={t}
          headings={headings}
          onSelect={(heading: DocHeadingItem) => {
            if (viewMode === "preview" || viewMode === "embed") {
              setViewMode("paper");
            }
            setSelection({ start: heading.offset, end: heading.offset });
            setOutlineOpen(false);
          }}
          onClose={() => setOutlineOpen(false)}
        />
      ) : null}

      {pendingDraft && isInlineEditable ? (
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 14,
            paddingVertical: 8,
            backgroundColor: g.isDark ? "#1E3A5F" : "#E8F0FE",
            borderBottomWidth: 1,
            borderBottomColor: g.border,
          }}
        >
          <Text style={{ flex: 1, minWidth: 180, fontSize: 12, color: g.textPrimary }}>
            {t.editorDraftDetected.replace("{time}", formatDraftClock(pendingDraft.savedAt))}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={restoreDraft}
            style={{
              height: 28,
              paddingHorizontal: 10,
              borderRadius: 14,
              backgroundColor: accent.main,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: accentOn }}>
              {t.editorDraftRestore}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={ignoreDraft}
            style={headerBtnStyle}
          >
            <Text style={{ fontSize: 11.5, color: g.textPrimary }}>
              {t.editorDraftIgnore}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <View style={{ flex: 1, minHeight: 0, flexDirection: "row", position: "relative" }}>
        <View style={{ flex: 1, minWidth: 0, minHeight: 0 }}>
          {docQuery.isLoading ? (
            <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
              <Text style={{ fontSize: 13, color: g.textSecondary }}>{t.editorLoading}</Text>
            </View>
          ) : docQuery.isError ? (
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
                  {t.editorLoadErrorTitle}
                </Text>
                <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary, textAlign: "center" }}>
                  {docQuery.error
                    ? formatServerError(docQuery.error, t, t.editorLoadErrorFallback)
                    : t.editorLoadErrorFallback}
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void docQuery.refetch()}
                    style={{
                      ...headerBtnStyle,
                      borderColor: accent.main,
                      backgroundColor: accent.main,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: accentOn }}>
                      {t.commonRetry}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void openExternal(externalUrl)}
                    style={headerBtnStyle}
                  >
                    <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
                      {t.commonOpenOriginal}
                    </Text>
                  </Pressable>
                </View>
              </View>
            </View>
          ) : isSlide && data ? (
            <SlideEditor
              theme={theme}
              layout={layout}
              slides={data.slides ?? []}
              slidesApiEnabled={data.slidesApiEnabled !== false}
              slidesApiHint={data.slidesApiHint}
              onSaveSlide={(input) =>
                saveSlideMutation.mutateAsync({
                  documentId: file.id,
                  slideId: input.slideId,
                  title: input.title,
                  body: input.body,
                  speakerNotes: input.speakerNotes,
                  docTitle: titleDraft.trim() || undefined,
                })
              }
              onAddSlide={(input) =>
                addSlideMutation.mutateAsync({
                  documentId: file.id,
                  title: input.title,
                  body: input.body,
                })
              }
              onDeleteSlide={(input) => deleteSlideMutation.mutateAsync(input)}
              onReorderSlide={(input) => reorderSlideMutation.mutateAsync(input)}
              onDirtyChange={setSlideDirty}
              registerSaveHandler={registerSlideSaveHandler}
            />
          ) : isSheet && data ? (
            <View style={{ flex: 1, minHeight: 0 }}>
              <GoogleSheetEditor
                theme={theme}
                tabs={
                  data.sheetTabs && data.sheetTabs.length > 0
                    ? data.sheetTabs
                    : [{ title: "Sheet1", sheetId: 0, rows: [] }]
                }
                sheetsApiEnabled={data.sheetsApiEnabled !== false}
                sheetsApiHint={data.sheetsApiHint}
                saving={saveSheetMutation.isPending}
                onSave={(sheetTitle, rows) =>
                  saveSheetMutation.mutateAsync({ sheetTitle, rows })
                }
                onDirtyChange={setSheetDirty}
                onTabAction={async (input) => {
                  await sheetTabAction({ documentId: file.id, ...input });
                  await queryClient.invalidateQueries({
                    queryKey: ["paseo-gdocs", "read", file.id],
                  });
                  await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
                }}
                registerSaveHandler={registerSheetSaveHandler}
              />
            </View>
          ) : data && isInlineEditable ? (
            <>
              <View
                style={{
                  marginHorizontal: 16,
                  marginTop: 10,
                  borderRadius: 20,
                  backgroundColor: g.isDark ? "#282A2C" : "#EDF2FA",
                  overflow: "hidden",
                }}
              >
                <ScrollView
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  style={{ height: 40 }}
                  contentContainerStyle={{ alignItems: "center", gap: 2, paddingHorizontal: 8 }}
                >
                  {formatActions.map((item, index) => (
                    <View key={item.action} style={{ flexDirection: "row", alignItems: "center" }}>
                      {index === 3 || index === 5 || index === 8 ? (
                        <Text style={{ fontSize: 12, color: g.borderStrong, paddingHorizontal: 2 }}>
                          |
                        </Text>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => handleFormat(item.action)}
                        style={({ pressed }) => ({
                          height: 28,
                          minWidth: 28,
                          paddingHorizontal: 7,
                          borderRadius: 14,
                          alignItems: "center",
                          justifyContent: "center",
                          backgroundColor: pressed ? accent.soft : "transparent",
                        })}
                      >
                        <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
                          {item.label}
                        </Text>
                      </Pressable>
                    </View>
                  ))}

                  <View
                    style={{
                      marginLeft: 8,
                      height: 30,
                      borderRadius: 15,
                      borderWidth: 1,
                      borderColor: g.borderStrong,
                      flexDirection: "row",
                      overflow: "hidden",
                    }}
                  >
                    {viewModes.map((mode) => {
                      const active = viewMode === mode.id;
                      return (
                        <Pressable
                          key={mode.id}
                          accessibilityRole="button"
                          onPress={() => setViewMode(mode.id)}
                          style={{
                            height: 28,
                            paddingHorizontal: 9,
                            alignItems: "center",
                            justifyContent: "center",
                            backgroundColor: active ? accent.soft : "transparent",
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11.5,
                              fontWeight: active ? "600" : "500",
                              color: active ? accent.text : g.textSecondary,
                            }}
                          >
                            {mode.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  <Text style={{ fontSize: 11.5, color: g.textSecondary, paddingHorizontal: 8 }}>
                    {statsText}
                  </Text>

                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setFindOpen((value) => !value)}
                    style={{
                      height: 28,
                      paddingHorizontal: 9,
                      borderRadius: 14,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: findOpen ? accent.soft : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: findOpen ? "600" : "500",
                        color: findOpen ? accent.text : g.textSecondary,
                      }}
                    >
                      {t.editorFind}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => setOutlineOpen((value) => !value)}
                    style={{
                      height: 28,
                      paddingHorizontal: 9,
                      borderRadius: 14,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: outlineOpen ? accent.soft : "transparent",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: outlineOpen ? "600" : "500",
                        color: outlineOpen ? accent.text : g.textSecondary,
                      }}
                    >
                      {t.editorOutline}
                    </Text>
                  </Pressable>
                </ScrollView>
              </View>

              {findOpen ? (
                <DocFindBar
                  g={g}
                  t={t}
                  content={contentDraft}
                  onContentChange={(next) => {
                    setContentDraft(next);
                    setDirty(true);
                  }}
                  onSelectionChange={(start, end) => setSelection({ start, end })}
                  onClose={() => setFindOpen(false)}
                />
              ) : null}

              {data.richSummary?.hasRichElements ? (
                <View
                  style={{
                    marginHorizontal: 16,
                    marginTop: 8,
                    padding: 10,
                    borderRadius: 12,
                    borderWidth: 1,
                    borderColor: "#F4B400",
                    backgroundColor: g.isDark ? "#3E3010" : "#FEF7E0",
                    gap: 6,
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
                    {t.editorRichBannerTitle
                      .replace("{images}", String(data.richSummary.imageCount))
                      .replace("{tables}", String(data.richSummary.tableCount))
                      .replace("{equations}", String(data.richSummary.equationCount))}
                  </Text>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                    <Text style={{ flex: 1, minWidth: 160, fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
                      {t.editorRichBannerDesc}
                    </Text>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setAppendOpen(true)}
                      style={{
                        ...headerBtnStyle,
                        borderColor: accent.main,
                        backgroundColor: accent.main,
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: "600", color: accentOn }}>
                        {t.editorSafeAppend}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => void openExternal(externalUrl)}
                      style={headerBtnStyle}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: "600", color: accent.text }}>
                        {t.editorOpenInGoogleDocs}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              ) : null}

              <View style={{ flex: 1, minHeight: 0, backgroundColor: g.canvasBg }}>
                {viewMode === "embed" ? (
                  <View style={{ flex: 1, minHeight: 0 }}>
                    <View
                      style={{
                        margin: 16,
                        marginBottom: 10,
                        padding: 12,
                        borderRadius: 12,
                        borderWidth: 1,
                        borderColor: g.border,
                        backgroundColor: g.paperBg,
                      }}
                    >
                      <Text style={{ fontSize: 12.5, lineHeight: 18, color: g.textSecondary }}>
                        {t.editorEmbedNotice}
                      </Text>
                    </View>
                    <View
                      style={{
                        flex: 1,
                        minHeight: 0,
                        marginHorizontal: 16,
                        marginBottom: 16,
                        borderRadius: 8,
                        overflow: "hidden",
                        borderWidth: 1,
                        borderColor: g.border,
                      }}
                    >
                      <GoogleNativeIframe
                        url={data.embedUrl}
                        title={data.title || t.editorEmbedFrameTitle}
                        frameKey={0}
                      />
                    </View>
                  </View>
                ) : viewMode === "split" ? (
                  <ScrollView
                    style={{ flex: 1 }}
                    contentContainerStyle={{
                      padding: 20,
                      gap: 14,
                      flexDirection: compact ? "column" : "row",
                      alignItems: "flex-start",
                      justifyContent: "center",
                    }}
                  >
                    <View
                      style={{
                        ...paperBaseStyle,
                        ...(compact
                          ? { width: "100%" }
                          : { flex: 1, minWidth: 0, maxWidth: 780 }),
                        minHeight: 560,
                      }}
                    >
                      {renderPaperInput()}
                    </View>
                    <View
                      style={{
                        ...paperBaseStyle,
                        ...(compact
                          ? { width: "100%" }
                          : { flex: 1, minWidth: 0, maxWidth: 780 }),
                        minHeight: 560,
                      }}
                    >
                      <MarkdownPreview content={contentDraft} theme={theme} />
                    </View>
                  </ScrollView>
                ) : (
                  <ScrollView
                    style={{ flex: 1 }}
                    contentContainerStyle={{ padding: 20, alignItems: "center" }}
                  >
                    <View
                      style={{
                        ...paperBaseStyle,
                        width: "100%",
                        maxWidth: 780,
                        minHeight: 560,
                      }}
                    >
                      {viewMode === "paper" ? (
                        renderPaperInput()
                      ) : (
                        <MarkdownPreview content={contentDraft} theme={theme} />
                      )}
                    </View>
                  </ScrollView>
                )}
              </View>
            </>
          ) : data ? (
            <ScrollView
              style={{ flex: 1, backgroundColor: g.paperBg }}
              contentContainerStyle={{ padding: 18, paddingBottom: 48, gap: 14 }}
            >
              <MarkdownPreview content={data.markdown || data.plainText} theme={theme} />
            </ScrollView>
          ) : null}
        </View>

        {showComments ? (
          <DocCommentsDrawer
            fileId={file.id}
            g={g}
            t={t}
            accent={accent}
            accentOn={accentOn}
            compact={compact}
            headerBtnStyle={headerBtnStyle}
            onClose={() => setShowComments(false)}
            onCommentCountChange={setCommentCount}
          />
        ) : null}
      </View>

      <AppendModal
        visible={appendOpen}
        g={g}
        t={t}
        accent={accent}
        accentOn={accentOn}
        headerBtnStyle={headerBtnStyle}
        value={appendText}
        onChangeText={setAppendText}
        pending={appendDocMutation.isPending}
        onCancel={() => {
          setAppendOpen(false);
          setAppendText("");
        }}
        onConfirm={() => appendDocMutation.mutate(appendText)}
      />

      <RichConfirmModal
        visible={richConfirmOpen}
        g={g}
        t={t}
        accent={accent}
        accentOn={accentOn}
        headerBtnStyle={headerBtnStyle}
        onCancel={handleCancelRichConfirm}
        onConfirm={handleConfirmRichOverwrite}
      />

      <LeaveConfirmModal
        visible={leaveConfirmOpen}
        g={g}
        t={t}
        accent={accent}
        accentOn={accentOn}
        headerBtnStyle={headerBtnStyle}
        canSave={isInlineEditable || isSheet || isSlide}
        onContinue={() => setLeaveConfirmOpen(false)}
        onDiscard={handleDiscardAndLeave}
        onSaveAndLeave={() => void handleSaveAndLeave()}
      />

      <ConflictModal
        visible={conflictOpen}
        g={g}
        t={t}
        accent={accent}
        accentOn={accentOn}
        headerBtnStyle={headerBtnStyle}
        onCancel={handleCancelConflict}
        onReload={() => void handleReloadCloud()}
        onOverwrite={handleConflictOverwrite}
      />

      <ShareModal
        file={shareOpen ? shareTargetFile : null}
        g={g}
        t={t}
        onClose={() => setShareOpen(false)}
        onShareChanged={() => {
          void queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
        }}
      />

      <DocRevisionsModal
        file={revisionsOpen ? shareTargetFile : null}
        g={g}
        t={t}
        onClose={() => setRevisionsOpen(false)}
      />
    </View>
  );
}
