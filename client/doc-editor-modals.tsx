import { Platform, Pressable, Text, TextInput, View } from "react-native";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";

export interface DocEditorModalStyleProps {
  g: GooglePalette;
  t: Strings;
  accent: { main: string; soft: string; text: string };
  accentOn: string;
  headerBtnStyle: Record<string, unknown>;
}

function ModalOverlay({ children }: { children: React.ReactNode }) {
  return (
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
      {children}
    </View>
  );
}

function modalCardStyle(g: GooglePalette) {
  return {
    width: "100%" as const,
    borderRadius: 16,
    backgroundColor: g.paperBg,
    padding: 20,
    gap: 12,
    ...(Platform.OS === "web"
      ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
      : { elevation: 10 }),
  };
}

export function RichConfirmModal({
  visible,
  g,
  t,
  headerBtnStyle,
  onCancel,
  onConfirm,
}: DocEditorModalStyleProps & {
  visible: boolean;
  onCancel(): void;
  onConfirm(): void;
}) {
  if (!visible) return null;
  return (
    <ModalOverlay>
      <View style={{ ...modalCardStyle(g), maxWidth: 400 }}>
        <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary }}>
          {t.editorRichConfirmTitle}
        </Text>
        <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
          {t.editorRichConfirmDesc}
        </Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
            style={headerBtnStyle as never}
          >
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.commonCancel}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onConfirm}
            style={{
              ...headerBtnStyle,
              borderColor: "#D93025",
              backgroundColor: "#D93025",
            } as never}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#FFFFFF" }}>
              {t.editorRichConfirmAction}
            </Text>
          </Pressable>
        </View>
      </View>
    </ModalOverlay>
  );
}

export function LeaveConfirmModal({
  visible,
  g,
  t,
  accent,
  accentOn,
  headerBtnStyle,
  canSave,
  onContinue,
  onDiscard,
  onSaveAndLeave,
}: DocEditorModalStyleProps & {
  visible: boolean;
  canSave: boolean;
  onContinue(): void;
  onDiscard(): void;
  onSaveAndLeave(): void;
}) {
  if (!visible) return null;
  return (
    <ModalOverlay>
      <View style={{ ...modalCardStyle(g), maxWidth: 420 }}>
        <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary }}>
          {t.editorLeaveTitle}
        </Text>
        <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
          {canSave ? t.editorLeaveDesc : t.editorLeaveSaveUnavailable}
        </Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={onContinue}
            style={headerBtnStyle as never}
          >
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
              {t.editorLeaveContinue}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onDiscard}
            style={headerBtnStyle as never}
          >
            <Text style={{ fontSize: 12.5, color: g.googleRed }}>
              {t.editorLeaveDiscardAndLeave}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onSaveAndLeave}
            style={{
              ...headerBtnStyle,
              borderColor: accent.main,
              backgroundColor: accent.main,
            } as never}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: accentOn }}>
              {t.editorLeaveSaveAndLeave}
            </Text>
          </Pressable>
        </View>
      </View>
    </ModalOverlay>
  );
}

export function ConflictModal({
  visible,
  g,
  t,
  accent,
  accentOn,
  headerBtnStyle,
  onCancel,
  onReload,
  onOverwrite,
}: DocEditorModalStyleProps & {
  visible: boolean;
  onCancel(): void;
  onReload(): void;
  onOverwrite(): void;
}) {
  if (!visible) return null;
  return (
    <ModalOverlay>
      <View style={{ ...modalCardStyle(g), maxWidth: 420 }}>
        <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary }}>
          {t.editorConflictTitle}
        </Text>
        <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
          {t.editorConflictDesc}
        </Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", flexWrap: "wrap", gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={onCancel}
            style={headerBtnStyle as never}
          >
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
              {t.editorLeaveContinue}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onReload}
            style={headerBtnStyle as never}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: accent.text }}>
              {t.editorConflictReload}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={onOverwrite}
            style={{
              ...headerBtnStyle,
              borderColor: accent.main,
              backgroundColor: accent.main,
            } as never}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: accentOn }}>
              {t.editorConflictOverwrite}
            </Text>
          </Pressable>
        </View>
      </View>
    </ModalOverlay>
  );
}

export function AppendModal({
  visible,
  g,
  t,
  accent,
  accentOn,
  headerBtnStyle,
  value,
  onChangeText,
  pending,
  onCancel,
  onConfirm,
}: DocEditorModalStyleProps & {
  visible: boolean;
  value: string;
  onChangeText(value: string): void;
  pending: boolean;
  onCancel(): void;
  onConfirm(): void;
}) {
  if (!visible) return null;
  return (
    <ModalOverlay>
      <View style={{ ...modalCardStyle(g), maxWidth: 460 }}>
        <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary }}>
          {t.editorAppendTitle}
        </Text>
        <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
          {t.editorAppendDesc}
        </Text>
        <TextInput
          value={value}
          onChangeText={onChangeText}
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
            onPress={onCancel}
            style={headerBtnStyle as never}
          >
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>{t.commonCancel}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            disabled={!value.trim() || pending}
            onPress={onConfirm}
            style={{
              ...headerBtnStyle,
              borderColor: accent.main,
              backgroundColor: accent.main,
              opacity: !value.trim() || pending ? 0.5 : 1,
            } as never}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: accentOn }}>
              {pending ? t.editorAppending : t.editorAppendConfirm}
            </Text>
          </Pressable>
        </View>
      </View>
    </ModalOverlay>
  );
}
