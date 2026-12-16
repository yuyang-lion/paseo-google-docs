import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import { revisionsListRpc, type DriveFile } from "../shared/rpc";
import { formatServerError } from "./error-i18n";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";
import { openExternal } from "./web";

function formatRevisionTime(iso: string | null): string {
  if (!iso) return "—";
  try {
    const d = new Date(iso);
    const yyyy = d.getFullYear();
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    const hh = String(d.getHours()).padStart(2, "0");
    const mi = String(d.getMinutes()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
  } catch {
    return iso.slice(0, 16);
  }
}

function formatRevisionBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "—";
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

export function DocRevisionsModal({
  file,
  g,
  t,
  onClose,
}: {
  file: DriveFile | null;
  g: GooglePalette;
  t: Strings;
  onClose(): void;
}) {
  const listRevisions = useRpc(revisionsListRpc);
  const revisionsQuery = useQuery({
    queryKey: ["paseo-gdocs", "revisions", file?.id ?? ""],
    queryFn: () => listRevisions({ documentId: file!.id }),
    enabled: Boolean(file),
  });

  if (!file) return null;

  const revisions = revisionsQuery.data?.revisions ?? [];

  return (
    <View
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 96,
        backgroundColor: "rgba(0,0,0,0.28)",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 480,
          maxHeight: "86%",
          borderRadius: 16,
          backgroundColor: g.paperBg,
          borderWidth: 1,
          borderColor: g.border,
          overflow: "hidden",
          ...(Platform.OS === "web"
            ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
            : { elevation: 10 }),
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderBottomColor: g.border,
          }}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 15, fontWeight: "600", color: g.textPrimary }}>
              {t.revisionsTitle}
            </Text>
            <Text numberOfLines={1} style={{ fontSize: 11.5, color: g.textSecondary }}>
              {file.name}
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={onClose} style={{ padding: 4 }}>
            <Text style={{ fontSize: 16, color: g.textSecondary }}>×</Text>
          </Pressable>
        </View>

        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 14, gap: 8 }}>
          {revisionsQuery.isLoading ? (
            <Text style={{ fontSize: 12, color: g.textSecondary }}>
              {t.revisionsLoading}
            </Text>
          ) : revisionsQuery.isError ? (
            <View style={{ gap: 8 }}>
              <Text style={{ fontSize: 12, color: g.googleRed }}>
                {revisionsQuery.error
                  ? formatServerError(revisionsQuery.error, t, t.revisionsLoadFailed)
                  : t.revisionsLoadFailed}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void revisionsQuery.refetch()}
                style={{
                  alignSelf: "flex-start",
                  height: 30,
                  paddingHorizontal: 12,
                  borderRadius: 15,
                  borderWidth: 1,
                  borderColor: g.border,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 12, color: g.textPrimary }}>{t.commonRetry}</Text>
              </Pressable>
            </View>
          ) : revisions.length === 0 ? (
            <Text style={{ fontSize: 12, color: g.textSecondary }}>
              {t.revisionsEmpty}
            </Text>
          ) : (
            revisions.map((revision, index) => {
              const versionNumber = revisions.length - index;
              const modifierName = revision.lastModifyingUserName ?? revision.lastModifyingUserEmail;
              return (
                <View
                  key={revision.id || `revision-${index}`}
                  style={{
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: index === 0 ? g.docsBlue : g.border,
                    backgroundColor: g.canvasBg,
                    paddingHorizontal: 10,
                    paddingVertical: 8,
                    gap: 4,
                  }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
                      {t.revisionsVersionLabel} #{versionNumber}
                    </Text>
                    {index === 0 ? (
                      <View
                        style={{
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 9,
                          backgroundColor: g.docsBlue,
                        }}
                      >
                        <Text style={{ fontSize: 10, fontWeight: "600", color: g.textOnPrimary }}>
                          {t.revisionsLatest}
                        </Text>
                      </View>
                    ) : null}
                    {revision.keepForever ? (
                      <View
                        style={{
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 9,
                          borderWidth: 1,
                          borderColor: "#F4B400",
                          backgroundColor: g.isDark ? "#3E3010" : "#FEF7E0",
                        }}
                      >
                        <Text style={{ fontSize: 10, fontWeight: "600", color: g.textPrimary }}>
                          {t.revisionsKeepForever}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text style={{ fontSize: 11.5, color: g.textSecondary }}>
                    {formatRevisionTime(revision.modifiedTime)} · {formatRevisionBytes(revision.size)}
                  </Text>
                  <Text numberOfLines={1} style={{ fontSize: 11.5, color: g.textPrimary }}>
                    {modifierName && modifierName !== revision.lastModifyingUserName
                      ? `${modifierName}`
                      : revision.lastModifyingUserName ??
                        revision.lastModifyingUserEmail ??
                        t.revisionsUnknownUser}
                  </Text>
                  {revision.lastModifyingUserName && revision.lastModifyingUserEmail ? (
                    <Text numberOfLines={1} style={{ fontSize: 11, color: g.textSecondary }}>
                      {revision.lastModifyingUserEmail}
                    </Text>
                  ) : null}
                </View>
              );
            })
          )}
        </ScrollView>

        <View
          style={{
            padding: 12,
            borderTopWidth: 1,
            borderTopColor: g.border,
            flexDirection: "row",
            justifyContent: "flex-end",
          }}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => void openExternal(file.webViewLink)}
            style={{
              height: 32,
              paddingHorizontal: 14,
              borderRadius: 16,
              borderWidth: 1,
              borderColor: g.docsBlue,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: "600", color: g.docsBlueDark }}>
              {t.revisionsOpenFullHistory}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
