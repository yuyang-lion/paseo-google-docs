import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { listFilesRpc, type DriveFile } from "../shared/rpc";
import { GoogleFileIcon, GoogleNavIcon } from "./google-icons";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";

export function NewFolderModal({
  visible,
  g,
  t,
  value,
  onChangeText,
  creating,
  onCancel,
  onConfirm,
}: {
  visible: boolean;
  g: GooglePalette;
  t: Strings;
  value: string;
  onChangeText(value: string): void;
  creating: boolean;
  onCancel(): void;
  onConfirm(): void;
}) {
  if (!visible) return null;
  return (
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
          ...(Platform.OS === "web"
            ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
            : { elevation: 10 }),
        }}
      >
        <Text style={{ fontSize: 16, fontWeight: "500", color: g.textPrimary }}>
          {t.browserCreateFolderTitle}
        </Text>
        <TextInput
          value={value}
          onChangeText={onChangeText}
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
            onPress={onCancel}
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
            disabled={!value.trim() || creating}
            onPress={onConfirm}
            style={{
              height: 34,
              paddingHorizontal: 14,
              borderRadius: 17,
              backgroundColor: g.docsBlue,
              alignItems: "center",
              justifyContent: "center",
              opacity: !value.trim() || creating ? 0.5 : 1,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: g.textOnPrimary }}>
              {creating ? t.commonCreating : t.commonCreate}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function RenameModal({
  file,
  g,
  t,
  value,
  onChangeText,
  saving,
  onCancel,
  onConfirm,
}: {
  file: DriveFile | null;
  g: GooglePalette;
  t: Strings;
  value: string;
  onChangeText(value: string): void;
  saving: boolean;
  onCancel(): void;
  onConfirm(): void;
}) {
  if (!file) return null;
  return (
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
          ...(Platform.OS === "web"
            ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
            : { elevation: 10 }),
        }}
      >
        <Text style={{ fontSize: 16, fontWeight: "500", color: g.textPrimary }}>
          {t.browserRenameTitle}
        </Text>
        <TextInput
          value={value}
          onChangeText={onChangeText}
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
            onPress={onCancel}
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
            disabled={!value.trim() || saving}
            onPress={onConfirm}
            style={{
              height: 34,
              paddingHorizontal: 14,
              borderRadius: 17,
              backgroundColor: g.docsBlue,
              alignItems: "center",
              justifyContent: "center",
              opacity: !value.trim() || saving ? 0.5 : 1,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: g.textOnPrimary }}>
              {saving ? t.commonSaving : t.commonSave}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function MoveFileModal({
  file,
  g,
  t,
  excludedIds,
  onCancel,
  onConfirm,
}: {
  file: DriveFile | null;
  g: GooglePalette;
  t: Strings;
  excludedIds?: string[];
  onCancel(): void;
  onConfirm(targetFolderId: string): void;
}) {
  const listFiles = useRpc(listFilesRpc);
  const [stack, setStack] = useState<Array<{ id: string; name: string }>>([]);

  useEffect(() => {
    setStack([]);
  }, [file?.id]);

  const currentFolderId = stack[stack.length - 1]?.id ?? "";
  const foldersQuery = useQuery({
    queryKey: ["paseo-gdocs", "move-folders", currentFolderId],
    queryFn: () =>
      listFiles({
        section: "my-drive",
        folderId: currentFolderId || undefined,
        fileKind: "all",
        pageSize: 100,
      }),
    enabled: Boolean(file),
  });

  if (!file) return null;

  const excluded = new Set(excludedIds ?? []);
  const folders = (foldersQuery.data?.folders ?? []).filter(
    (folder) => folder.id !== file.id && !excluded.has(folder.id),
  );
  const targetFolderId = currentFolderId || "root";
  const canConfirm =
    targetFolderId !== file.id && !excluded.has(targetFolderId) && !foldersQuery.isLoading;

  return (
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
        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 16, fontWeight: "500", color: g.textPrimary }}>
            {t.browserMoveTitle}
          </Text>
          <Text style={{ fontSize: 12, color: g.textSecondary }}>
            {t.browserMoveDesc} · {file.name}
          </Text>
        </View>

        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 10,
            paddingVertical: 8,
            borderRadius: 10,
            backgroundColor: g.canvasBg,
            borderWidth: 1,
            borderColor: g.border,
          }}
        >
          {stack.length > 0 ? (
            <Pressable
              accessibilityRole="button"
              onPress={() => setStack((prev) => prev.slice(0, -1))}
              style={{
                height: 26,
                paddingHorizontal: 9,
                borderRadius: 13,
                borderWidth: 1,
                borderColor: g.border,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 11.5, color: g.textPrimary }}>{t.browserMoveBack}</Text>
            </Pressable>
          ) : null}
          <Text numberOfLines={1} style={{ flex: 1, fontSize: 12, color: g.textPrimary }}>
            {stack.length === 0
              ? t.browserMoveRoot
              : `${t.browserMoveRoot} › ${stack.map((item) => item.name).join(" › ")}`}
          </Text>
        </View>

        <View
          style={{
            borderRadius: 10,
            borderWidth: 1,
            borderColor: g.border,
            overflow: "hidden",
          }}
        >
          <ScrollView style={{ maxHeight: 220 }}>
            {foldersQuery.isLoading ? (
              <Text style={{ padding: 12, fontSize: 12, color: g.textSecondary }}>
                {t.browserMoveLoading}
              </Text>
            ) : foldersQuery.isError ? (
              <Text style={{ padding: 12, fontSize: 12, color: g.googleRed }}>
                {t.browserLoadErrorFallback}
              </Text>
            ) : folders.length === 0 ? (
              <Text style={{ padding: 12, fontSize: 12, color: g.textSecondary }}>
                {t.browserMoveEmpty}
              </Text>
            ) : (
              folders.map((folder) => (
                <Pressable
                  key={folder.id}
                  accessibilityRole="button"
                  onPress={() =>
                    setStack((prev) => [...prev, { id: folder.id, name: folder.name }])
                  }
                  style={{
                    height: 38,
                    paddingHorizontal: 10,
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    borderBottomWidth: 1,
                    borderBottomColor: g.border,
                  }}
                >
                  <GoogleFileIcon kind="folder" size={17} dark={g.isDark} />
                  <Text
                    numberOfLines={1}
                    style={{ flex: 1, fontSize: 12.5, color: g.textPrimary }}
                  >
                    {folder.name}
                  </Text>
                  <GoogleNavIcon name="external" size={14} color={g.textSecondary} />
                </Pressable>
              ))
            )}
          </ScrollView>
        </View>

        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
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
            disabled={!canConfirm}
            onPress={() => onConfirm(targetFolderId)}
            style={{
              height: 34,
              paddingHorizontal: 14,
              borderRadius: 17,
              backgroundColor: g.docsBlue,
              alignItems: "center",
              justifyContent: "center",
              opacity: canConfirm ? 1 : 0.5,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: g.textOnPrimary }}>
              {stack.length > 0 ? t.browserMoveHere : t.browserMoveConfirm}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function DeleteForeverModal({
  file,
  g,
  t,
  deleting,
  onCancel,
  onConfirm,
}: {
  file: DriveFile | null;
  g: GooglePalette;
  t: Strings;
  deleting: boolean;
  onCancel(): void;
  onConfirm(): void;
}) {
  if (!file) return null;
  return (
    <View
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 92,
        backgroundColor: "rgba(0,0,0,0.28)",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 380,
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
          {t.browserDeleteForeverTitle}
        </Text>
        <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
          {t.browserDeleteForeverDesc}
        </Text>
        <Text numberOfLines={2} style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
          {file.name}
        </Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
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
            disabled={deleting}
            onPress={onConfirm}
            style={{
              height: 34,
              paddingHorizontal: 14,
              borderRadius: 17,
              backgroundColor: g.googleRed,
              alignItems: "center",
              justifyContent: "center",
              opacity: deleting ? 0.5 : 1,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#FFFFFF" }}>
              {t.browserDeleteForeverAction}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
