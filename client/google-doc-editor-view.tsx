import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Platform, Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import {
  addSlideRpc,
  appendDocRpc,
  commentsRpc,
  createCommentRpc,
  deleteSlideRpc,
  readDocRpc,
  reorderSlideRpc,
  replyCommentRpc,
  saveDocRpc,
  saveSheetRpc,
  saveSlideRpc,
  type DriveFile,
  type FileKind,
} from "../shared/rpc";
import { hasErrorCode } from "../shared/errors";
import { pluginSettings } from "../shared/settings";
import { applyDocFormatSnippet, type DocFormatAction, type DocSelection } from "./doc-format";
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
import { GoogleSheetEditor } from "./sheet-editor";
import { SlideEditor } from "./slide-editor";
import { GoogleNativeIframe, copyToClipboard, openExternal } from "./web";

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

function formatCommentTime(iso: string | null): string {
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
  const getComments = useRpc(commentsRpc);
  const createComment = useRpc(createCommentRpc);
  const replyComment = useRpc(replyCommentRpc);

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
  const [newCommentText, setNewCommentText] = useState("");
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});
  const [appendOpen, setAppendOpen] = useState(false);
  const [appendText, setAppendText] = useState("");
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

  const commentsQuery = useQuery({
    queryKey: ["paseo-gdocs", "comments", file.id],
    queryFn: () => getComments({ documentId: file.id }),
    enabled: showComments,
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

  const createCommentMutation = useMutation({
    mutationFn: (input: { content: string; quotedText?: string }) =>
      createComment({
        documentId: file.id,
        content: input.content,
        quotedText: input.quotedText,
      }),
    onSuccess: async () => {
      setNewCommentText("");
      toast.show(t.editorCommentPostSuccess, { variant: "success" });
      await queryClient.invalidateQueries({
        queryKey: ["paseo-gdocs", "comments", file.id],
      });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.editorCommentActionFailed));
    },
  });

  const replyCommentMutation = useMutation({
    mutationFn: (input: {
      commentId: string;
      content?: string;
      action?: "resolve" | "reopen";
    }) =>
      replyComment({
        documentId: file.id,
        commentId: input.commentId,
        content: input.content,
        action: input.action,
      }),
    onSuccess: async (_res, variables) => {
      if (variables.action === "resolve") {
        toast.show(t.editorCommentResolveSuccess, { variant: "success" });
      } else if (variables.action === "reopen") {
        toast.show(t.editorCommentReopenSuccess, { variant: "success" });
      } else {
        toast.show(t.editorCommentReplySuccess, { variant: "success" });
      }
      if (!variables.action) {
        setReplyDrafts((prev) => ({ ...prev, [variables.commentId]: "" }));
        setReplyOpenId(null);
      }
      await queryClient.invalidateQueries({
        queryKey: ["paseo-gdocs", "comments", file.id],
      });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.editorCommentActionFailed));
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
      if (
        (event?.metaKey || event?.ctrlKey) &&
        String(event?.key ?? "").toLowerCase() === "s"
      ) {
        event?.preventDefault?.();
        handleSaveRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const externalUrl = data?.webViewLink || file.webViewLink;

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
            {commentsQuery.data?.comments.length ? ` (${commentsQuery.data.comments.length})` : ""}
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
          onPress={() => void openExternal(externalUrl)}
          style={headerBtnStyle}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: accent.text }}>
            {compact ? t.editorOpenOriginalShort : t.editorOpenOriginal}
          </Text>
        </Pressable>
      </View>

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
                </ScrollView>
              </View>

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
          <View
            style={{
              width: compact ? 280 : 300,
              ...(compact
                ? {
                    position: "absolute" as const,
                    top: 0,
                    right: 0,
                    bottom: 0,
                    zIndex: 25,
                  }
                : {}),
              backgroundColor: g.paperBg,
              borderLeftWidth: 1,
              borderLeftColor: g.border,
            }}
          >
            <View
              style={{
                height: 38,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                paddingHorizontal: 12,
                borderBottomWidth: 1,
                borderBottomColor: g.border,
              }}
            >
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
                {t.editorComments}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowComments(false)}
                style={{ padding: 4 }}
              >
                <Text style={{ fontSize: 14, color: g.textSecondary }}>×</Text>
              </Pressable>
            </View>
            <View
              style={{
                padding: 12,
                gap: 8,
                borderBottomWidth: 1,
                borderBottomColor: g.border,
              }}
            >
              <TextInput
                value={newCommentText}
                onChangeText={setNewCommentText}
                multiline
                placeholder={t.editorCommentPlaceholder}
                placeholderTextColor={g.textSecondary}
                style={{
                  minHeight: 56,
                  fontSize: 12.5,
                  lineHeight: 18,
                  color: g.textPrimary,
                  backgroundColor: g.inputBg,
                  borderWidth: 1,
                  borderColor: g.border,
                  borderRadius: 10,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                  textAlignVertical: "top",
                }}
              />
              <Pressable
                accessibilityRole="button"
                disabled={!newCommentText.trim() || createCommentMutation.isPending}
                onPress={() =>
                  createCommentMutation.mutate({ content: newCommentText })
                }
                style={{
                  alignSelf: "flex-end",
                  height: 30,
                  paddingHorizontal: 12,
                  borderRadius: 15,
                  backgroundColor: accent.main,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity:
                    !newCommentText.trim() || createCommentMutation.isPending ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: accentOn }}>
                  {createCommentMutation.isPending
                    ? t.editorCommentPosting
                    : t.editorCommentPost}
                </Text>
              </Pressable>
            </View>
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 10 }}>
              {commentsQuery.isLoading ? (
                <Text style={{ fontSize: 12, color: g.textSecondary }}>
                  {t.editorCommentsLoading}
                </Text>
              ) : commentsQuery.isError ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 12, color: g.googleRed }}>
                    {commentsQuery.error
                      ? formatServerError(commentsQuery.error, t, t.editorCommentsLoadFailed)
                      : t.editorCommentsLoadFailed}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void commentsQuery.refetch()}
                    style={headerBtnStyle}
                  >
                    <Text style={{ fontSize: 12, color: g.textPrimary }}>{t.commonRetry}</Text>
                  </Pressable>
                </View>
              ) : (commentsQuery.data?.comments.length ?? 0) === 0 ? (
                <Text style={{ fontSize: 12, color: g.textSecondary }}>
                  {t.editorCommentsEmpty}
                </Text>
              ) : (
                commentsQuery.data?.comments.map((comment) => (
                  <View
                    key={comment.id}
                    style={{
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: g.border,
                      backgroundColor: g.canvasBg,
                      padding: 10,
                      gap: 5,
                    }}
                  >
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 6,
                      }}
                    >
                      <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
                        {comment.author}
                      </Text>
                      <Text style={{ fontSize: 10, color: g.textSecondary }}>
                        {comment.resolved ? t.editorCommentResolved : ""}
                        {formatCommentTime(comment.createdTime)}
                      </Text>
                    </View>
                    {comment.quotedText ? (
                      <Text
                        numberOfLines={2}
                        style={{
                          fontSize: 11,
                          color: g.textSecondary,
                          borderLeftWidth: 2,
                          borderLeftColor: accent.main,
                          paddingLeft: 6,
                        }}
                      >
                        {comment.quotedText}
                      </Text>
                    ) : null}
                    <Text style={{ fontSize: 12, lineHeight: 18, color: g.textPrimary }}>
                      {comment.content}
                    </Text>
                    {comment.replies.map((reply, idx) => (
                      <View
                        key={idx}
                        style={{
                          marginLeft: 8,
                          paddingLeft: 8,
                          borderLeftWidth: 1,
                          borderLeftColor: g.border,
                          gap: 2,
                        }}
                      >
                        <Text style={{ fontSize: 11, fontWeight: "600", color: g.textPrimary }}>
                          {reply.author}
                        </Text>
                        <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
                          {reply.content}
                        </Text>
                      </View>
                    ))}
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() =>
                          setReplyOpenId((cur) => (cur === comment.id ? null : comment.id))
                        }
                        style={{ paddingVertical: 3, paddingHorizontal: 4 }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: "600", color: accent.text }}>
                          {t.editorCommentReply}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        disabled={replyCommentMutation.isPending}
                        onPress={() =>
                          replyCommentMutation.mutate({
                            commentId: comment.id,
                            action: comment.resolved ? "reopen" : "resolve",
                          })
                        }
                        style={{ paddingVertical: 3, paddingHorizontal: 4 }}
                      >
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: "600",
                            color: comment.resolved ? g.docsBlue : g.sheetsGreen,
                          }}
                        >
                          {comment.resolved
                            ? t.editorCommentReopen
                            : t.editorCommentMarkResolved}
                        </Text>
                      </Pressable>
                    </View>
                    {replyOpenId === comment.id ? (
                      <View style={{ gap: 6, marginTop: 4 }}>
                        <TextInput
                          value={replyDrafts[comment.id] ?? ""}
                          onChangeText={(value) =>
                            setReplyDrafts((prev) => ({ ...prev, [comment.id]: value }))
                          }
                          multiline
                          placeholder={t.editorCommentReplyPlaceholder}
                          placeholderTextColor={g.textSecondary}
                          style={{
                            minHeight: 48,
                            fontSize: 12,
                            lineHeight: 17,
                            color: g.textPrimary,
                            backgroundColor: g.inputBg,
                            borderWidth: 1,
                            borderColor: g.border,
                            borderRadius: 8,
                            paddingHorizontal: 9,
                            paddingVertical: 6,
                            textAlignVertical: "top",
                          }}
                        />
                        <Pressable
                          accessibilityRole="button"
                          disabled={
                            !(replyDrafts[comment.id] ?? "").trim() ||
                            replyCommentMutation.isPending
                          }
                          onPress={() =>
                            replyCommentMutation.mutate({
                              commentId: comment.id,
                              content: replyDrafts[comment.id] ?? "",
                            })
                          }
                          style={{
                            alignSelf: "flex-end",
                            height: 28,
                            paddingHorizontal: 10,
                            borderRadius: 14,
                            backgroundColor: accent.main,
                            alignItems: "center",
                            justifyContent: "center",
                            opacity:
                              !(replyDrafts[comment.id] ?? "").trim() ||
                              replyCommentMutation.isPending
                                ? 0.5
                                : 1,
                          }}
                        >
                          <Text style={{ fontSize: 11, fontWeight: "600", color: accentOn }}>
                            {t.editorCommentReplySend}
                          </Text>
                        </Pressable>
                      </View>
                    ) : null}
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        ) : null}
      </View>

      {appendOpen ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 95,
            backgroundColor: "rgba(0,0,0,0.28)",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 460,
              borderRadius: 16,
              backgroundColor: g.paperBg,
              padding: 20,
              gap: 12,
              ...(Platform.OS === "web"
                ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
                : { elevation: 10 }),
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary }}>
              {t.editorAppendTitle}
            </Text>
            <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
              {t.editorAppendDesc}
            </Text>
            <TextInput
              value={appendText}
              onChangeText={setAppendText}
              multiline
              placeholder={t.editorAppendPlaceholder}
              placeholderTextColor={g.textSecondary}
              style={{
                minHeight: 140,
                fontSize: 12.5,
                lineHeight: 19,
                color: g.textPrimary,
                backgroundColor: g.inputBg,
                borderWidth: 1,
                borderColor: g.border,
                borderRadius: 10,
                paddingHorizontal: 10,
                paddingVertical: 8,
                textAlignVertical: "top",
              }}
            />
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setAppendOpen(false);
                  setAppendText("");
                }}
                style={headerBtnStyle}
              >
                <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.commonCancel}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={!appendText.trim() || appendDocMutation.isPending}
                onPress={() => appendDocMutation.mutate(appendText)}
                style={{
                  ...headerBtnStyle,
                  borderColor: accent.main,
                  backgroundColor: accent.main,
                  opacity: !appendText.trim() || appendDocMutation.isPending ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: accentOn }}>
                  {appendDocMutation.isPending ? t.editorAppending : t.editorAppendConfirm}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {richConfirmOpen ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 95,
            backgroundColor: "rgba(0,0,0,0.28)",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 400,
              borderRadius: 16,
              backgroundColor: g.paperBg,
              padding: 20,
              gap: 12,
              ...(Platform.OS === "web"
                ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
                : { elevation: 10 }),
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary }}>
              {t.editorRichConfirmTitle}
            </Text>
            <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
              {t.editorRichConfirmDesc}
            </Text>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={handleCancelRichConfirm}
                style={headerBtnStyle}
              >
                <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.commonCancel}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={handleConfirmRichOverwrite}
                style={{
                  ...headerBtnStyle,
                  borderColor: "#D93025",
                  backgroundColor: "#D93025",
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#FFFFFF" }}>
                  {t.editorRichConfirmAction}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {leaveConfirmOpen ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 95,
            backgroundColor: "rgba(0,0,0,0.28)",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 420,
              borderRadius: 16,
              backgroundColor: g.paperBg,
              padding: 20,
              gap: 12,
              ...(Platform.OS === "web"
                ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
                : { elevation: 10 }),
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary }}>
              {t.editorLeaveTitle}
            </Text>
            <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
              {isInlineEditable || isSheet || isSlide
                ? t.editorLeaveDesc
                : t.editorLeaveSaveUnavailable}
            </Text>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setLeaveConfirmOpen(false)}
                style={headerBtnStyle}
              >
                <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
                  {t.editorLeaveContinue}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={handleDiscardAndLeave}
                style={headerBtnStyle}
              >
                <Text style={{ fontSize: 12.5, color: g.googleRed }}>
                  {t.editorLeaveDiscardAndLeave}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={handleSaveAndLeave}
                style={{
                  ...headerBtnStyle,
                  borderColor: accent.main,
                  backgroundColor: accent.main,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: accentOn }}>
                  {t.editorLeaveSaveAndLeave}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {conflictOpen ? (
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            zIndex: 95,
            backgroundColor: "rgba(0,0,0,0.28)",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 420,
              borderRadius: 16,
              backgroundColor: g.paperBg,
              padding: 20,
              gap: 12,
              ...(Platform.OS === "web"
                ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
                : { elevation: 10 }),
            }}
          >
            <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary }}>
              {t.editorConflictTitle}
            </Text>
            <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
              {t.editorConflictDesc}
            </Text>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={handleCancelConflict}
                style={headerBtnStyle}
              >
                <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
                  {t.editorLeaveContinue}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleReloadCloud()}
                style={headerBtnStyle}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: accent.text }}>
                  {t.editorConflictReload}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={handleConflictOverwrite}
                style={{
                  ...headerBtnStyle,
                  borderColor: accent.main,
                  backgroundColor: accent.main,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: accentOn }}>
                  {t.editorConflictOverwrite}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
