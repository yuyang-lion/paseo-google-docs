import { Platform, Pressable, ScrollView, Text, View } from "react-native";
import type { DocHeadingItem } from "./doc-outline";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";

export function DocOutlinePopover({
  g,
  t,
  headings,
  onSelect,
  onClose,
}: {
  g: GooglePalette;
  t: Strings;
  headings: DocHeadingItem[];
  onSelect(heading: DocHeadingItem): void;
  onClose(): void;
}) {
  return (
    <View
      style={{
        position: "absolute",
        top: 56,
        right: 14,
        zIndex: 74,
        width: 270,
        maxHeight: 360,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: g.border,
        backgroundColor: g.paperBg,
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
          paddingHorizontal: 12,
          paddingVertical: 8,
          borderBottomWidth: 1,
          borderBottomColor: g.border,
        }}
      >
        <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
          {t.editorOutlineTitle}
        </Text>
        <Pressable accessibilityRole="button" onPress={onClose} style={{ padding: 3 }}>
          <Text style={{ fontSize: 14, color: g.textSecondary }}>×</Text>
        </Pressable>
      </View>
      <ScrollView style={{ maxHeight: 310 }} contentContainerStyle={{ padding: 8, gap: 2 }}>
        {headings.length === 0 ? (
          <Text style={{ padding: 8, fontSize: 12, color: g.textSecondary }}>
            {t.editorOutlineEmpty}
          </Text>
        ) : (
          headings.map((heading, index) => (
            <Pressable
              key={`${heading.line}-${heading.offset}-${index}`}
              accessibilityRole="button"
              onPress={() => onSelect(heading)}
              style={{
                paddingVertical: 6,
                paddingRight: 8,
                paddingLeft: 8 + Math.max(0, heading.level - 1) * 12,
                borderRadius: 6,
              }}
            >
              <Text
                numberOfLines={1}
                style={{
                  fontSize: heading.level === 1 ? 12.5 : 12,
                  fontWeight: heading.level <= 2 ? "600" : "400",
                  color: g.textPrimary,
                }}
              >
                {heading.text || t.editorTitlePlaceholder}
              </Text>
            </Pressable>
          ))
        )}
      </ScrollView>
    </View>
  );
}
