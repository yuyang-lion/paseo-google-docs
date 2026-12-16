import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";
import { findTextMatches, replaceAllMatches, replaceMatchAt } from "./doc-outline";

export function DocFindBar({
  g,
  t,
  content,
  onContentChange,
  onSelectionChange,
  onClose,
}: {
  g: GooglePalette;
  t: Strings;
  content: string;
  onContentChange(next: string): void;
  onSelectionChange(start: number, end: number): void;
  onClose(): void;
}) {
  const [query, setQuery] = useState("");
  const [replacement, setReplacement] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [currentIndex, setCurrentIndex] = useState(0);
  const queryInputRef = useRef<{ focus?: () => void } | null>(null);

  const matches = useMemo(
    () => findTextMatches(content, query, caseSensitive),
    [content, query, caseSensitive],
  );
  const effectiveIndex =
    matches.length === 0 ? 0 : Math.min(Math.max(currentIndex, 0), matches.length - 1);

  useEffect(() => {
    const input = queryInputRef.current;
    if (input?.focus) {
      try {
        input.focus();
      } catch {
        // ignore focus failures in headless environments
      }
    }
  }, []);

  useEffect(() => {
    setCurrentIndex(0);
  }, [query, caseSensitive]);

  useEffect(() => {
    if (currentIndex >= matches.length) {
      setCurrentIndex(matches.length > 0 ? matches.length - 1 : 0);
    }
  }, [matches.length, currentIndex]);

  useEffect(() => {
    if (matches.length === 0) return;
    const match = matches[effectiveIndex];
    if (!match) return;
    onSelectionChange(match.start, match.end);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, caseSensitive, effectiveIndex, matches.length]);

  const goRelative = (delta: number) => {
    if (matches.length === 0) return;
    const next = (effectiveIndex + delta + matches.length) % matches.length;
    setCurrentIndex(next);
  };

  const handleReplaceCurrent = () => {
    if (matches.length === 0) return;
    const match = matches[effectiveIndex];
    if (!match) return;
    const next = replaceMatchAt(content, match, replacement);
    onContentChange(next);
    const nextCursor = match.start + replacement.length;
    onSelectionChange(nextCursor, nextCursor);
  };

  const handleReplaceAll = () => {
    if (query.length === 0) return;
    const result = replaceAllMatches(content, query, replacement, caseSensitive);
    if (result.count > 0) {
      onContentChange(result.content);
    }
  };

  const btnStyle = {
    height: 28,
    minWidth: 28,
    paddingHorizontal: 8,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: g.border,
    backgroundColor: g.headerBg,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  };

  const inputStyle = {
    height: 30,
    minWidth: 140,
    flex: 1,
    borderWidth: 1,
    borderColor: g.border,
    borderRadius: 8,
    backgroundColor: g.inputBg,
    color: g.textPrimary,
    paddingHorizontal: 9,
    fontSize: 12.5,
  };

  return (
    <View
      style={{
        marginHorizontal: 16,
        marginTop: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: g.border,
        backgroundColor: g.paperBg,
        gap: 8,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
        <TextInput
          ref={queryInputRef as never}
          value={query}
          onChangeText={setQuery}
          placeholder={t.editorFindPlaceholder}
          placeholderTextColor={g.textSecondary}
          style={inputStyle}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.editorMatchCase}
          onPress={() => setCaseSensitive((value) => !value)}
          style={{
            ...btnStyle,
            borderColor: caseSensitive ? g.docsBlue : g.border,
            backgroundColor: caseSensitive ? g.docsBlueSoft : g.headerBg,
          }}
        >
          <Text
            style={{
              fontSize: 11.5,
              fontWeight: "700",
              color: caseSensitive ? g.docsBlueDark : g.textSecondary,
            }}
          >
            Aa
          </Text>
        </Pressable>
        <Text style={{ minWidth: 42, textAlign: "center", fontSize: 11.5, color: g.textSecondary }}>
          {matches.length === 0 ? "0" : `${effectiveIndex + 1} / ${matches.length}`}
        </Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.editorFindPrev}
          disabled={matches.length === 0}
          onPress={() => goRelative(-1)}
          style={{ ...btnStyle, opacity: matches.length === 0 ? 0.45 : 1 }}
        >
          <Text style={{ fontSize: 12, color: g.textPrimary }}>↑</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.editorFindNext}
          disabled={matches.length === 0}
          onPress={() => goRelative(1)}
          style={{ ...btnStyle, opacity: matches.length === 0 ? 0.45 : 1 }}
        >
          <Text style={{ fontSize: 12, color: g.textPrimary }}>↓</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t.editorFindClose}
          onPress={onClose}
          style={btnStyle}
        >
          <Text style={{ fontSize: 14, color: g.textSecondary }}>×</Text>
        </Pressable>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
        <TextInput
          value={replacement}
          onChangeText={setReplacement}
          placeholder={t.editorReplacePlaceholder}
          placeholderTextColor={g.textSecondary}
          style={inputStyle}
        />
        <Pressable
          accessibilityRole="button"
          disabled={matches.length === 0}
          onPress={handleReplaceCurrent}
          style={{
            ...btnStyle,
            paddingHorizontal: 10,
            opacity: matches.length === 0 ? 0.45 : 1,
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
            {t.editorReplaceCurrent}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={matches.length === 0}
          onPress={handleReplaceAll}
          style={{
            ...btnStyle,
            paddingHorizontal: 10,
            opacity: matches.length === 0 ? 0.45 : 1,
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
            {t.editorReplaceAll}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}
