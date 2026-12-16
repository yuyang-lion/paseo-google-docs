import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import type { SheetTab } from "../shared/rpc";
import { pluginSettings } from "../shared/settings";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { openExternal } from "./web";

function colLetter(index: number): string {
  let n = index;
  let result = "";
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

function normalizeGrid(rows: string[][], minRows = 12, minCols = 6): string[][] {
  const rowCount = Math.max(rows.length, minRows);
  const colCount = Math.max(...rows.map((r) => r.length), minCols);
  return Array.from({ length: rowCount }, (_, r) =>
    Array.from({ length: colCount }, (_, c) => rows[r]?.[c] ?? ""),
  );
}

function trimGridForSave(rows: string[][]): string[][] {
  let lastNonEmptyRow = -1;
  for (let r = 0; r < rows.length; r += 1) {
    if ((rows[r] ?? []).some((c) => c.trim().length > 0)) {
      lastNonEmptyRow = r;
    }
  }
  if (lastNonEmptyRow < 0) return [[""]];

  let lastNonEmptyCol = 0;
  for (let r = 0; r <= lastNonEmptyRow; r += 1) {
    const row = rows[r] ?? [];
    for (let c = 0; c < row.length; c += 1) {
      if ((row[c] ?? "").trim().length > 0 && c > lastNonEmptyCol) {
        lastNonEmptyCol = c;
      }
    }
  }

  return rows.slice(0, lastNonEmptyRow + 1).map((row) =>
    Array.from({ length: lastNonEmptyCol + 1 }, (_, c) => row[c] ?? ""),
  );
}

export function GoogleSheetEditor({
  theme,
  tabs,
  sheetsApiEnabled,
  sheetsApiHint,
  saving,
  onSave,
  onDirtyChange,
  registerSaveHandler,
}: {
  theme: PluginSurfaceProps["theme"];
  tabs: SheetTab[];
  sheetsApiEnabled: boolean;
  sheetsApiHint?: string | null;
  saving: boolean;
  onSave: (sheetTitle: string, rows: string[][]) => void | Promise<unknown>;
  onDirtyChange?: (dirty: boolean) => void;
  registerSaveHandler?: (fn: (() => Promise<boolean>) | null) => void;
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);
  const [activeTabIdx, setActiveTabIdx] = useState(0);
  const activeTab = tabs[activeTabIdx] ?? tabs[0] ?? { title: "Sheet1", sheetId: 0, rows: [] };

  const [grid, setGrid] = useState<string[][]>(() => normalizeGrid(activeTab.rows));
  const [baselineKey, setBaselineKey] = useState<string>(() => JSON.stringify(activeTab.rows));
  const [dirty, setDirty] = useState(false);
  const [selectedCell, setSelectedCell] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const onDirtyChangeRef = useRef(onDirtyChange);
  onDirtyChangeRef.current = onDirtyChange;
  const saveHandlerRef = useRef<() => Promise<boolean>>(async () => false);
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;

  saveHandlerRef.current = async () => {
    if (!sheetsApiEnabled) return false;
    try {
      await onSaveRef.current(activeTab.title, trimGridForSave(grid));
      setDirty(false);
      return true;
    } catch {
      return false;
    }
  };

  useEffect(() => {
    onDirtyChangeRef.current?.(dirty);
  }, [dirty]);

  useEffect(() => {
    if (!registerSaveHandler) return;
    registerSaveHandler(() => saveHandlerRef.current());
    return () => registerSaveHandler(null);
  }, [registerSaveHandler]);

  useEffect(() => {
    const nextKey = `${activeTab.title}::${JSON.stringify(activeTab.rows)}`;
    if (nextKey !== baselineKey) {
      setGrid(normalizeGrid(activeTab.rows));
      setBaselineKey(nextKey);
      setDirty(false);
      setSelectedCell({ r: 0, c: 0 });
    }
  }, [activeTab.title, activeTab.rows, baselineKey]);

  const colCount = grid[0]?.length ?? 6;
  const activeValue = grid[selectedCell.r]?.[selectedCell.c] ?? "";
  const cellRef = `${colLetter(selectedCell.c)}${selectedCell.r + 1}`;

  const updateCell = (r: number, c: number, value: string) => {
    setGrid((prev) => {
      const next = prev.map((row, rIdx) =>
        rIdx === r ? row.map((cell, cIdx) => (cIdx === c ? value : cell)) : row,
      );
      return next;
    });
    setDirty(true);
  };

  const addRow = () => {
    setGrid((prev) => [...prev, Array.from({ length: colCount }, () => "")]);
    setDirty(true);
  };

  const addCol = () => {
    setGrid((prev) => prev.map((row) => [...row, ""]));
    setDirty(true);
  };

  const removeLastRow = () => {
    if (grid.length <= 1) return;
    setGrid((prev) => prev.slice(0, -1));
    setDirty(true);
  };

  const sheetGreen = g.sheetsGreen;

  return (
    <View style={{ flex: 1, backgroundColor: g.canvasBg }}>
      {/* Notice if Sheets API not yet enabled on GCP project */}
      {!sheetsApiEnabled ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
            paddingHorizontal: 14,
            paddingVertical: 8,
            backgroundColor: g.slidesAmberSoft,
            borderBottomWidth: 1,
            borderBottomColor: g.border,
          }}
        >
          <Text style={{ flex: 1, fontSize: 12, color: g.textPrimary, lineHeight: 18 }}>
            {t.sheetReadOnlyNotice}
            {sheetsApiHint ? ` (${sheetsApiHint.slice(0, 100)})` : ""}
          </Text>
          <Pressable
            accessibilityRole="link"
            onPress={() =>
              void openExternal("https://console.cloud.google.com/apis/library/sheets.googleapis.com")
            }
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              paddingHorizontal: 10,
              paddingVertical: 5,
              borderRadius: 999,
              backgroundColor: sheetGreen,
            }}
          >
            <Icon name="ExternalLink" size={12} color="#FFFFFF" />
            <Text style={{ fontSize: 11.5, fontWeight: "700", color: "#FFFFFF" }}>
              {t.sheetEnableApi}
            </Text>
          </Pressable>
        </View>
      ) : null}

      {/* Formula Bar & Grid Actions */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          paddingHorizontal: 12,
          paddingVertical: 7,
          backgroundColor: g.headerBg,
          borderBottomWidth: 1,
          borderBottomColor: g.border,
        }}
      >
        <View
          style={{
            paddingHorizontal: 9,
            paddingVertical: 4,
            borderRadius: 6,
            backgroundColor: g.sheetsGreenSoft,
            borderWidth: 1,
            borderColor: sheetGreen,
            minWidth: 48,
            alignItems: "center",
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "700", color: sheetGreen }}>{cellRef}</Text>
        </View>
        <Text style={{ fontSize: 12.5, fontWeight: "700", color: g.textSecondary, fontStyle: "italic" }}>
          fx
        </Text>
        <TextInput
          value={activeValue}
          editable={sheetsApiEnabled}
          onChangeText={(val) => updateCell(selectedCell.r, selectedCell.c, val)}
          placeholder={sheetsApiEnabled ? t.sheetCellPlaceholder : t.sheetCellPlaceholderReadonly}
          placeholderTextColor={g.textSecondary}
          style={{
            flex: 1,
            minWidth: 160,
            fontSize: 12.5,
            color: g.textPrimary,
            backgroundColor: g.inputBg,
            borderWidth: 1,
            borderColor: g.border,
            borderRadius: 6,
            paddingHorizontal: 8,
            paddingVertical: 4,
          }}
        />

        {sheetsApiEnabled ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <Pressable
              accessibilityRole="button"
              onPress={addRow}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.headerBg,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>{t.sheetAddRow}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={addCol}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.headerBg,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>{t.sheetAddCol}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={removeLastRow}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.headerBg,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textSecondary }}>{t.sheetRemoveLastRow}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={!dirty || saving}
              onPress={() => void saveHandlerRef.current()}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                paddingHorizontal: 12,
                paddingVertical: 5,
                borderRadius: 999,
                backgroundColor: sheetGreen,
                opacity: !dirty || saving ? 0.5 : 1,
              }}
            >
              <Icon name="Check" size={12} color="#FFFFFF" />
              <Text style={{ fontSize: 12, fontWeight: "700", color: "#FFFFFF" }}>
                {saving ? t.commonSaving : t.sheetSave}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* Spreadsheet Grid */}
      <ScrollView style={{ flex: 1 }}>
        <ScrollView horizontal>
          <View style={{ padding: 10 }}>
            <View
              style={{
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.paperBg,
              }}
            >
              {/* Column Header Row */}
              <View
                style={{
                  flexDirection: "row",
                  backgroundColor: g.toolbarPillBg,
                  borderBottomWidth: 1,
                  borderBottomColor: g.borderStrong,
                }}
              >
                <View
                  style={{
                    width: 42,
                    paddingVertical: 6,
                    borderRightWidth: 1,
                    borderRightColor: g.border,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ fontSize: 11, fontWeight: "700", color: g.textSecondary }}>#</Text>
                </View>
                {Array.from({ length: colCount }, (_, cIdx) => (
                  <View
                    key={cIdx}
                    style={{
                      width: 136,
                      paddingVertical: 6,
                      borderRightWidth: cIdx < colCount - 1 ? 1 : 0,
                      borderRightColor: g.border,
                      alignItems: "center",
                      backgroundColor:
                        selectedCell.c === cIdx ? g.sheetsGreenSoft : g.toolbarPillBg,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: "700",
                        color: selectedCell.c === cIdx ? sheetGreen : g.textSecondary,
                      }}
                    >
                      {colLetter(cIdx)}
                    </Text>
                  </View>
                ))}
              </View>

              {/* Data Rows */}
              {grid.map((row, rIdx) => (
                <View
                  key={rIdx}
                  style={{
                    flexDirection: "row",
                    borderBottomWidth: rIdx < grid.length - 1 ? 1 : 0,
                    borderBottomColor: g.border,
                  }}
                >
                  {/* Row Index */}
                  <View
                    style={{
                      width: 42,
                      paddingVertical: 6,
                      borderRightWidth: 1,
                      borderRightColor: g.border,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor:
                        selectedCell.r === rIdx ? g.sheetsGreenSoft : g.sidebarBg,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11,
                        fontWeight: "600",
                        color: selectedCell.r === rIdx ? sheetGreen : g.textSecondary,
                      }}
                    >
                      {rIdx + 1}
                    </Text>
                  </View>

                  {/* Cells */}
                  {row.map((val, cIdx) => {
                    const isSelected = selectedCell.r === rIdx && selectedCell.c === cIdx;
                    const isHeaderRow = rIdx === 0;
                    return (
                      <View
                        key={cIdx}
                        style={{
                          width: 136,
                          borderRightWidth: cIdx < colCount - 1 ? 1 : 0,
                          borderRightColor: g.border,
                          borderWidth: isSelected ? 2 : 0,
                          borderColor: isSelected ? sheetGreen : "transparent",
                          backgroundColor: isHeaderRow ? g.canvasBg : g.paperBg,
                        }}
                      >
                        <TextInput
                          value={val}
                          editable={sheetsApiEnabled}
                          onFocus={() => setSelectedCell({ r: rIdx, c: cIdx })}
                          onChangeText={(txt) => updateCell(rIdx, cIdx, txt)}
                          style={{
                            fontSize: 12.5,
                            fontWeight: isHeaderRow ? "700" : "400",
                            color: g.textPrimary,
                            paddingHorizontal: 7,
                            paddingVertical: 5,
                            minHeight: 28,
                          }}
                        />
                      </View>
                    );
                  })}
                </View>
              ))}
            </View>
          </View>
        </ScrollView>
      </ScrollView>

      {/* Bottom Sheet Tabs Bar */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 12,
          paddingVertical: 6,
          backgroundColor: g.sidebarBg,
          borderTopWidth: 1,
          borderTopColor: g.border,
        }}
      >
        {tabs.map((tab, idx) => {
          const active = idx === activeTabIdx;
          return (
            <Pressable
              key={`${tab.sheetId}-${tab.title}`}
              accessibilityRole="button"
              onPress={() => setActiveTabIdx(idx)}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 4,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: active ? sheetGreen : g.border,
                backgroundColor: active ? g.sheetsGreenSoft : g.headerBg,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: active ? "700" : "500",
                  color: active ? sheetGreen : g.textSecondary,
                }}
              >
                {tab.title}
              </Text>
            </Pressable>
          );
        })}
        <Text style={{ marginLeft: "auto", fontSize: 11, color: g.textSecondary }}>
          {grid.length} {t.sheetSummaryRows} × {colCount} {t.sheetSummaryCols}{dirty ? t.sheetSummaryDirty : ""}
        </Text>
      </View>
    </View>
  );
}
