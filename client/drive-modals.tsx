import { Platform, Pressable, Text, TextInput, View } from "react-native";
import type { DriveFile } from "../shared/rpc";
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
