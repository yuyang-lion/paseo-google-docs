import { useRpc } from "@getpaseo/plugin/client";
import { TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import { commentsRpc, createCommentRpc, replyCommentRpc } from "../shared/rpc";
import { formatServerError } from "./error-i18n";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";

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

export function DocCommentsDrawer({
  fileId,
  g,
  t,
  accent,
  accentOn,
  compact,
  headerBtnStyle,
  onClose,
  onCommentCountChange,
}: {
  fileId: string;
  g: GooglePalette;
  t: Strings;
  accent: { main: string; soft: string; text: string };
  accentOn: string;
  compact: boolean;
  headerBtnStyle: Record<string, unknown>;
  onClose(): void;
  onCommentCountChange?(count: number): void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const getComments = useRpc(commentsRpc);
  const createComment = useRpc(createCommentRpc);
  const replyComment = useRpc(replyCommentRpc);
  const [newCommentText, setNewCommentText] = useState("");
  const [replyOpenId, setReplyOpenId] = useState<string | null>(null);
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const commentsQuery = useQuery({
    queryKey: ["paseo-gdocs", "comments", fileId],
    queryFn: () => getComments({ documentId: fileId }),
  });

  useEffect(() => {
    onCommentCountChange?.(commentsQuery.data?.comments.length ?? 0);
  }, [commentsQuery.data?.comments.length, onCommentCountChange]);

  const createCommentMutation = useMutation({
    mutationFn: (input: { content: string; quotedText?: string }) =>
      createComment({
        documentId: fileId,
        content: input.content,
        quotedText: input.quotedText,
      }),
    onSuccess: async () => {
      setNewCommentText("");
      toast.show(t.editorCommentPostSuccess, { variant: "success" });
      await queryClient.invalidateQueries({
        queryKey: ["paseo-gdocs", "comments", fileId],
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
        documentId: fileId,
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
        queryKey: ["paseo-gdocs", "comments", fileId],
      });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.editorCommentActionFailed));
    },
  });

  return (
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
        <Pressable accessibilityRole="button" onPress={onClose} style={{ padding: 4 }}>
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
          onPress={() => createCommentMutation.mutate({ content: newCommentText })}
          style={{
            alignSelf: "flex-end",
            height: 30,
            paddingHorizontal: 12,
            borderRadius: 15,
            backgroundColor: accent.main,
            alignItems: "center",
            justifyContent: "center",
            opacity: !newCommentText.trim() || createCommentMutation.isPending ? 0.5 : 1,
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: accentOn }}>
            {createCommentMutation.isPending ? t.editorCommentPosting : t.editorCommentPost}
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
              style={headerBtnStyle as never}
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
                  onPress={() => setReplyOpenId((cur) => (cur === comment.id ? null : comment.id))}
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
                    {comment.resolved ? t.editorCommentReopen : t.editorCommentMarkResolved}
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
  );
}
