import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useMemo } from "react";
import { Text, View } from "react-native";
import { pluginSettings } from "../shared/settings";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";

type MarkdownBlock =
  | { kind: "heading"; level: number; text: string }
  | { kind: "code"; lang: string; content: string }
  | { kind: "quote"; lines: string[] }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "table"; headers: string[]; rows: string[][] }
  | { kind: "hr" }
  | { kind: "paragraph"; text: string };

function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    if (trimmed.startsWith("```")) {
      const lang = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith("```")) {
        codeLines.push(lines[i] ?? "");
        i += 1;
      }
      i += 1;
      blocks.push({ kind: "code", lang, content: codeLines.join("\n") });
      continue;
    }

    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ kind: "hr" });
      i += 1;
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,6})\s+(.+)$/);
    if (headingMatch?.[1] && headingMatch[2]) {
      blocks.push({ kind: "heading", level: headingMatch[1].length, text: headingMatch[2] });
      i += 1;
      continue;
    }

    if (trimmed.startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith(">")) {
        qLines.push((lines[i] ?? "").trim().replace(/^>\s?/, ""));
        i += 1;
      }
      blocks.push({ kind: "quote", lines: qLines });
      continue;
    }

    if (
      trimmed.startsWith("|") &&
      i + 1 < lines.length &&
      /^\|?[\s:-]+\|[\s|:-]*$/.test((lines[i + 1] ?? "").trim())
    ) {
      const splitRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, "")
          .replace(/\|$/, "")
          .split("|")
          .map((c) => c.trim());
      const headers = splitRow(trimmed);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        rows.push(splitRow(lines[i] ?? ""));
        i += 1;
      }
      blocks.push({ kind: "table", headers, rows });
      continue;
    }

    const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (ulMatch || olMatch) {
      const ordered = Boolean(olMatch);
      const items: string[] = [];
      while (i < lines.length) {
        const cur = (lines[i] ?? "").trim();
        const m = ordered ? cur.match(/^\d+\.\s+(.+)$/) : cur.match(/^[-*+]\s+(.+)$/);
        if (!m?.[1]) break;
        items.push(m[1]);
        i += 1;
      }
      blocks.push({ kind: "list", ordered, items });
      continue;
    }

    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? "").trim();
      if (
        !cur ||
        cur.startsWith("#") ||
        cur.startsWith("```") ||
        cur.startsWith(">") ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur)
      ) {
        break;
      }
      paraLines.push(lines[i] ?? "");
      i += 1;
    }
    blocks.push({ kind: "paragraph", text: paraLines.join("\n") });
  }

  return blocks;
}

function stripInlineSyntax(text: string): string {
  return text
    .replace(/\*\*(.+?)\*\*/g, "$1")
    .replace(/__(.+?)__/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1 ($2)");
}

export function MarkdownPreview({
  content,
  theme,
}: {
  content: string;
  theme: PluginSurfaceProps["theme"];
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);
  const blocks = useMemo(() => parseMarkdown(content), [content]);

  if (blocks.length === 0) {
    return (
      <Text style={{ color: g.textSecondary, fontSize: 13.5, fontStyle: "italic" }}>
        {t.markdownEmpty}
      </Text>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      {blocks.map((block, idx) => {
        if (block.kind === "heading") {
          const sizes = [22, 18.5, 16, 14.5, 13.5, 13];
          const fontSize = sizes[Math.min(block.level - 1, sizes.length - 1)] ?? 14;
          return (
            <View
              key={idx}
              style={{
                paddingTop: block.level <= 2 ? 6 : 2,
                paddingBottom: block.level === 1 ? 6 : 2,
                borderBottomWidth: block.level === 1 ? 1 : 0,
                borderBottomColor: g.border,
              }}
            >
              <Text
                selectable
                style={{
                  fontSize,
                  fontWeight: "700",
                  color: block.level === 1 ? g.textPrimary : g.docsBlueDark,
                  lineHeight: fontSize * 1.38,
                }}
              >
                {stripInlineSyntax(block.text)}
              </Text>
            </View>
          );
        }

        if (block.kind === "code") {
          return (
            <View
              key={idx}
              style={{
                borderRadius: 8,
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.codeBg,
                padding: 12,
                gap: 6,
              }}
            >
              {block.lang ? (
                <Text
                  style={{
                    fontSize: 11,
                    fontWeight: "600",
                    color: g.docsBlue,
                    textTransform: "uppercase",
                  }}
                >
                  {block.lang}
                </Text>
              ) : null}
              <Text
                selectable
                style={{
                  fontSize: 12.5,
                  lineHeight: 19,
                  color: g.textPrimary,
                  fontFamily: "monospace",
                }}
              >
                {block.content}
              </Text>
            </View>
          );
        }

        if (block.kind === "quote") {
          return (
            <View
              key={idx}
              style={{
                borderLeftWidth: 3,
                borderLeftColor: g.docsBlue,
                backgroundColor: g.docsBlueSoft,
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 6,
              }}
            >
              <Text
                selectable
                style={{
                  fontSize: 13.5,
                  lineHeight: 21,
                  color: g.textPrimary,
                }}
              >
                {stripInlineSyntax(block.lines.join("\n"))}
              </Text>
            </View>
          );
        }

        if (block.kind === "list") {
          return (
            <View key={idx} style={{ gap: 6, paddingLeft: 4 }}>
              {block.items.map((item, itemIdx) => (
                <View key={itemIdx} style={{ flexDirection: "row", gap: 8, alignItems: "flex-start" }}>
                  <Text
                    style={{
                      fontSize: 13.5,
                      lineHeight: 22,
                      color: g.docsBlue,
                      fontWeight: "700",
                      minWidth: block.ordered ? 20 : 12,
                    }}
                  >
                    {block.ordered ? `${itemIdx + 1}.` : "•"}
                  </Text>
                  <Text
                    selectable
                    style={{
                      flex: 1,
                      fontSize: 14,
                      lineHeight: 22,
                      color: g.textPrimary,
                    }}
                  >
                    {stripInlineSyntax(item)}
                  </Text>
                </View>
              ))}
            </View>
          );
        }

        if (block.kind === "table") {
          return (
            <View
              key={idx}
              style={{
                borderWidth: 1,
                borderColor: g.border,
                borderRadius: 8,
                overflow: "hidden",
              }}
            >
              <View
                style={{
                  flexDirection: "row",
                  backgroundColor: g.toolbarPillBg,
                  borderBottomWidth: 1,
                  borderBottomColor: g.border,
                }}
              >
                {block.headers.map((h, hIdx) => (
                  <View key={hIdx} style={{ flex: 1, padding: 8 }}>
                    <Text
                      selectable
                      style={{ fontSize: 12.5, fontWeight: "700", color: g.docsBlueOnContainer }}
                    >
                      {stripInlineSyntax(h)}
                    </Text>
                  </View>
                ))}
              </View>
              {block.rows.map((row, rIdx) => (
                <View
                  key={rIdx}
                  style={{
                    flexDirection: "row",
                    borderBottomWidth: rIdx < block.rows.length - 1 ? 1 : 0,
                    borderBottomColor: g.border,
                    backgroundColor: rIdx % 2 === 1 ? g.canvasBg : g.paperBg,
                  }}
                >
                  {block.headers.map((_, cIdx) => (
                    <View key={cIdx} style={{ flex: 1, padding: 8 }}>
                      <Text
                        selectable
                        style={{ fontSize: 12.5, color: g.textPrimary, lineHeight: 19 }}
                      >
                        {stripInlineSyntax(row[cIdx] ?? "")}
                      </Text>
                    </View>
                  ))}
                </View>
              ))}
            </View>
          );
        }

        if (block.kind === "hr") {
          return <View key={idx} style={{ height: 1, backgroundColor: g.border, marginVertical: 4 }} />;
        }

        return (
          <Text
            key={idx}
            selectable
            style={{
              fontSize: 14.5,
              lineHeight: 24,
              color: g.textPrimary,
            }}
          >
            {stripInlineSyntax(block.text)}
          </Text>
        );
      })}
    </View>
  );
}
