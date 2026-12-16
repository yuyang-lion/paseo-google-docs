import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, Text, View, useWindowDimensions } from "react-native";
import {
  commentsRpc,
  readDocRpc,
  saveDocRpc,
  saveSheetRpc,
  type DriveFile,
} from "../shared/rpc";
import { pluginSettings } from "../shared/settings";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { MarkdownPreview } from "./markdown-preview";
import { GoogleSheetEditor } from "./sheet-editor";
import { openExternal } from "./web";

type EditorMode = "edit" | "preview" | "split";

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
}: {
  theme: PluginSurfaceProps["theme"];
  layout?: PluginSurfaceProps["layout"];
  file: DriveFile;
  onBack(): void;
  onTitleChange?(title: string): void;
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const toast = useToast();
  const queryClient = useQueryClient();
  const { width } = useWindowDimensions();
  const compact = width < 760 || Boolean(layout?.compact);
  const settingsState = useSettings(pluginSettings);
  const defaultMode =
    settingsState.status === "ready" ? settingsState.values.defaultViewMode : "split";
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);

  const readDoc = useRpc(readDocRpc);
  const saveDoc = useRpc(saveDocRpc);
  const saveSheet = useRpc(saveSheetRpc);
  const getComments = useRpc(commentsRpc);

  const [titleDraft, setTitleDraft] = useState(file.name);
  const [contentDraft, setContentDraft] = useState("");
  const [dirty, setDirty] = useState(false);
  const [mode, setMode] = useState<EditorMode>(() => {
    if (defaultMode === "preview") return "preview";
    if (defaultMode === "split") return "split";
    return "edit";
  });
  const [showComments, setShowComments] = useState(false);
  const loadedKeyRef = useRef<string | null>(null);
  const onTitleChangeRef = useRef(onTitleChange);
  onTitleChangeRef.current = onTitleChange;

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

  useEffect(() => {
    if (!data) return;
    const key = `${data.documentId}|${data.revisionId ?? ""}|${data.title}`;
    if (loadedKeyRef.current === key) return;
    loadedKeyRef.current = key;
    setTitleDraft(data.title);
    setContentDraft(data.markdown || data.plainText || "");
    setDirty(false);
    if (data.title && data.title !== file.name) {
      onTitleChangeRef.current?.(data.title);
    }
  }, [data?.documentId, data?.revisionId, data?.title, data?.markdown, data?.plainText]);

  const saveDocMutation = useMutation({
    mutationFn: () =>
      saveDoc({
        documentId: file.id,
        content: contentDraft,
        title: titleDraft.trim() || undefined,
      }),
    onSuccess: async (res) => {
      setDirty(false);
      if (res.title) {
        setTitleDraft(res.title);
        onTitleChangeRef.current?.(res.title);
      }
      toast.show(t.editorSavedDoc, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "read", file.id] });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "files"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t.editorSaveFailed);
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
      toast.error(err instanceof Error ? err.message : t.editorSheetSaveFailed);
    },
  });

  const isSheet = data?.fileKind === "sheet";
  const isInlineEditable =
    data?.fileKind === "doc" || data?.fileKind === "markdown";
  const externalUrl = data?.webViewLink || file.webViewLink;

  function handleSave() {
    if (!data || !isInlineEditable) return;
    saveDocMutation.mutate();
  }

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

  const primaryBtnStyle = {
    ...headerBtnStyle,
    borderColor: g.docsBlue,
    backgroundColor: g.docsBlue,
  };

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: g.canvasBg }}>
      <View
        style={{
          minHeight: 50,
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 10,
          paddingVertical: 8,
          backgroundColor: g.headerBg,
          borderBottomWidth: 1,
          borderBottomColor: g.border,
        }}
      >
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          style={{
            height: 32,
            paddingHorizontal: 11,
            borderRadius: 16,
            backgroundColor: g.docsBlueSoft,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.docsBlueDark }}>
            {t.editorBackToDrive}
          </Text>
        </Pressable>

        <TextInput
          value={titleDraft}
          onChangeText={(value) => {
            setTitleDraft(value);
            setDirty(true);
          }}
          placeholder={t.editorTitlePlaceholder}
          placeholderTextColor={g.textSecondary}
          style={{
            flex: 1,
            minWidth: 120,
            height: 32,
            borderWidth: 1,
            borderColor: g.border,
            borderRadius: 8,
            backgroundColor: g.inputBg,
            color: g.textPrimary,
            paddingHorizontal: 9,
            fontSize: 13,
            fontWeight: "600",
          }}
        />

        <Pressable
          accessibilityRole="button"
          disabled={isSheet || (!dirty && titleDraft.trim() === (data?.title ?? file.name)) || saveDocMutation.isPending}
          onPress={handleSave}
          style={{
            ...primaryBtnStyle,
            opacity:
              isSheet ||
              (!dirty && titleDraft.trim() === (data?.title ?? file.name)) ||
              saveDocMutation.isPending
                ? 0.5
                : 1,
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textOnPrimary }}>
            {saveDocMutation.isPending ? t.commonSaving : t.commonSave}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => setShowComments((value) => !value)}
          style={{
            ...headerBtnStyle,
            borderColor: showComments ? g.docsBlue : g.border,
            backgroundColor: showComments ? g.docsBlueSoft : g.headerBg,
          }}
        >
          <Text
            style={{
              fontSize: 12.5,
              fontWeight: "500",
              color: showComments ? g.docsBlueDark : g.textPrimary,
            }}
          >
            {t.editorComments}
            {commentsQuery.data?.comments.length ? ` (${commentsQuery.data.comments.length})` : ""}
          </Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          onPress={() => void openExternal(externalUrl)}
          style={headerBtnStyle}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: g.docsBlueDark }}>
            {compact ? t.editorOpenOriginalShort : t.editorOpenOriginal}
          </Text>
        </Pressable>
      </View>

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
                  {docQuery.error instanceof Error
                    ? docQuery.error.message
                    : t.editorLoadErrorFallback}
                </Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void docQuery.refetch()}
                    style={primaryBtnStyle}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textOnPrimary }}>
                      {t.commonRetry}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void openExternal(externalUrl)}
                    style={headerBtnStyle}
                  >
                    <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.commonOpenOriginal}</Text>
                  </Pressable>
                </View>
              </View>
            </View>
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
                onSave={(sheetTitle, rows) => saveSheetMutation.mutate({ sheetTitle, rows })}
              />
            </View>
          ) : data ? (
            <View style={{ flex: 1, minHeight: 0 }}>
              {isInlineEditable ? (
                <>
                  <View
                    style={{
                      height: 34,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      paddingHorizontal: 10,
                      backgroundColor: g.headerBg,
                      borderBottomWidth: 1,
                      borderBottomColor: g.border,
                    }}
                  >
                    <Text style={{ fontSize: 11.5, color: g.textSecondary }}>
                      {data.fileKind === "markdown" ? "Markdown" : t.editorKindDoc}
                    </Text>
                    {!compact && defaultMode !== "native" ? (
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setMode("split")}
                        style={{
                          height: 24,
                          paddingHorizontal: 9,
                          borderRadius: 12,
                          backgroundColor: mode === "split" ? g.docsBlueSoft : "transparent",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 11.5,
                            fontWeight: mode === "split" ? "600" : "500",
                            color: mode === "split" ? g.docsBlueDark : g.textSecondary,
                          }}
                        >
                          {t.editorModeSplit}
                        </Text>
                      </Pressable>
                    ) : null}
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setMode("edit")}
                      style={{
                        height: 24,
                        paddingHorizontal: 9,
                        borderRadius: 12,
                        backgroundColor: mode === "edit" ? g.docsBlueSoft : "transparent",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: mode === "edit" ? "600" : "500",
                          color: mode === "edit" ? g.docsBlueDark : g.textSecondary,
                        }}
                      >
                        {t.editorModeEdit}
                      </Text>
                    </Pressable>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() => setMode("preview")}
                      style={{
                        height: 24,
                        paddingHorizontal: 9,
                        borderRadius: 12,
                        backgroundColor: mode === "preview" ? g.docsBlueSoft : "transparent",
                      }}
                    >
                      <Text
                        style={{
                          fontSize: 11.5,
                          fontWeight: mode === "preview" ? "600" : "500",
                          color: mode === "preview" ? g.docsBlueDark : g.textSecondary,
                        }}
                      >
                        {t.editorModePreview}
                      </Text>
                    </Pressable>
                    <View style={{ flex: 1 }} />
                    <Text style={{ fontSize: 11, color: g.textSecondary }}>
                      {dirty ? t.editorDirty : t.editorSynced}
                    </Text>
                  </View>

                  <View style={{ flex: 1, minHeight: 0, flexDirection: compact || mode !== "split" ? "column" : "row" }}>
                    {mode !== "preview" ? (
                      <TextInput
                        value={contentDraft}
                        onChangeText={(value) => {
                          setContentDraft(value);
                          setDirty(true);
                        }}
                        multiline
                        placeholder={t.editorPlaceholder}
                        placeholderTextColor={g.textSecondary}
                        style={{
                          flex: 1,
                          minHeight: 0,
                          backgroundColor: g.paperBg,
                          color: g.textPrimary,
                          padding: 14,
                          fontSize: 13.5,
                          lineHeight: 21,
                          textAlignVertical: "top",
                          fontFamily: "monospace",
                          ...(mode === "split" && !compact
                            ? { borderRightWidth: 1, borderRightColor: g.border }
                            : {}),
                        }}
                      />
                    ) : null}
                    {mode !== "edit" ? (
                      <ScrollView
                        style={{ flex: 1, minHeight: 0, backgroundColor: g.paperBg }}
                        contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
                      >
                        <MarkdownPreview content={contentDraft} theme={theme} />
                      </ScrollView>
                    ) : null}
                  </View>
                </>
              ) : (
                <ScrollView
                  style={{ flex: 1, backgroundColor: g.paperBg }}
                  contentContainerStyle={{ padding: 18, paddingBottom: 48, gap: 14 }}
                >
                  <View
                    style={{
                      borderRadius: 12,
                      borderWidth: 1,
                      borderColor: g.border,
                      backgroundColor: g.canvasBg,
                      padding: 12,
                      gap: 6,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
                      {data.fileKind === "slide" ? t.editorSlidePreviewTitle : t.editorFilePreviewTitle}
                    </Text>
                    <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary }}>
                      {t.editorPreviewDesc}
                    </Text>
                  </View>
                  <MarkdownPreview content={data.markdown || data.plainText} theme={theme} />
                </ScrollView>
              )}
            </View>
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
            <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, gap: 10 }}>
              {commentsQuery.isLoading ? (
                <Text style={{ fontSize: 12, color: g.textSecondary }}>{t.editorCommentsLoading}</Text>
              ) : commentsQuery.isError ? (
                <View style={{ gap: 8 }}>
                  <Text style={{ fontSize: 12, color: g.googleRed }}>
                    {commentsQuery.error instanceof Error
                      ? commentsQuery.error.message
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
                <Text style={{ fontSize: 12, color: g.textSecondary }}>{t.editorCommentsEmpty}</Text>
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
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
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
                          borderLeftColor: g.docsBlue,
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
                  </View>
                ))
              )}
            </ScrollView>
          </View>
        ) : null}
      </View>
    </View>
  );
}
