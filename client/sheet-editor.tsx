import { useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { Platform, Pressable, Text, View } from "react-native";
import type { SheetTab } from "../shared/rpc";
import { pluginSettings } from "../shared/settings";
import { formatServerError } from "./error-i18n";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { parseCsvText, serializeCsvRows } from "./sheet-csv";
import { copyToClipboard, downloadTextFile, openExternal } from "./web";

const CellTextInput = TextInput as unknown as ComponentType<Record<string, unknown>>;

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
  onTabAction,
  registerSaveHandler,
}: {
  theme: PluginSurfaceProps["theme"];
  tabs: SheetTab[];
  sheetsApiEnabled: boolean;
  sheetsApiHint?: string | null;
  saving: boolean;
  onSave: (sheetTitle: string, rows: string[][]) => void | Promise<unknown>;
  onDirtyChange?: (dirty: boolean) => void;
  onTabAction?: (input: {
    action: "add" | "rename" | "delete";
    sheetId?: number;
    title?: string;
  }) => Promise<unknown>;
  registerSaveHandler?: (fn: (() => Promise<boolean>) | null) => void;
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);
  const toast = useToast();
  const [activeTabIdx, setActiveTabIdx] = useState(0);
  const activeTab = tabs[activeTabIdx] ?? tabs[0] ?? { title: "Sheet1", sheetId: 0, rows: [] };

  const [grid, setGrid] = useState<string[][]>(() => normalizeGrid(activeTab.rows));
  const [baselineKey, setBaselineKey] = useState<string>(() => JSON.stringify(activeTab.rows));
  const [dirty, setDirty] = useState(false);
  const [selectedCell, setSelectedCell] = useState<{ r: number; c: number }>({ r: 0, c: 0 });
  const [tabDialog, setTabDialog] = useState<{
    mode: "add" | "rename";
    value: string;
  } | null>(null);
  const [tabBusy, setTabBusy] = useState(false);
  const [deleteTabConfirmOpen, setDeleteTabConfirmOpen] = useState(false);
  const [csvImportOpen, setCsvImportOpen] = useState(false);
  const [csvImportText, setCsvImportText] = useState("");
  const cellRefs = useRef<Record<string, { focus?: () => void } | null>>({});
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
    if (tabs.length === 0) return;
    if (activeTabIdx > tabs.length - 1) {
      setActiveTabIdx(tabs.length - 1);
    }
  }, [tabs.length, activeTabIdx]);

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

  const focusCell = (r: number, c: number) => {
    if (r < 0 || r >= grid.length || c < 0 || c >= colCount) return;
    setSelectedCell({ r, c });
    cellRefs.current[`${r}:${c}`]?.focus?.();
  };

  const handleCellKeyDown = (event: unknown, r: number, c: number) => {
    const keyEvent = event as {
      key?: string;
      shiftKey?: boolean;
      preventDefault?: () => void;
    } | null;
    const key = keyEvent?.key;
    if (key === "Tab") {
      keyEvent?.preventDefault?.();
      focusCell(r, c + (keyEvent?.shiftKey ? -1 : 1));
    } else if (key === "Enter") {
      keyEvent?.preventDefault?.();
      focusCell(r + (keyEvent?.shiftKey ? -1 : 1), c);
    }
  };

  const openTabDialog = (mode: "add" | "rename") => {
    if (!onTabAction || tabBusy) return;
    setTabDialog({
      mode,
      value: mode === "rename" ? activeTab.title : "",
    });
  };

  const submitTabDialog = async () => {
    if (!tabDialog || !onTabAction || tabBusy) return;
    const title = tabDialog.value.trim();
    if (!title) {
      toast.error(t.sheetTabTitlePlaceholder);
      return;
    }
    const mode = tabDialog.mode;
    setTabBusy(true);
    try {
      await onTabAction({
        action: mode,
        sheetId: mode === "rename" ? activeTab.sheetId : undefined,
        title,
      });
      setTabDialog(null);
      toast.show(mode === "add" ? t.sheetTabAdded : t.sheetTabRenamed, {
        variant: "success",
      });
      if (mode === "add") {
        setActiveTabIdx(tabs.length);
      }
    } catch (err) {
      toast.error(formatServerError(err, t, t.sheetTabActionFailed));
    } finally {
      setTabBusy(false);
    }
  };

  const confirmDeleteTab = async () => {
    if (!onTabAction || tabBusy || tabs.length <= 1) return;
    setTabBusy(true);
    try {
      await onTabAction({ action: "delete", sheetId: activeTab.sheetId });
      setDeleteTabConfirmOpen(false);
      toast.show(t.sheetTabDeleted, { variant: "success" });
      setActiveTabIdx(Math.max(0, Math.min(activeTabIdx, tabs.length - 2)));
    } catch (err) {
      toast.error(formatServerError(err, t, t.sheetTabActionFailed));
    } finally {
      setTabBusy(false);
    }
  };

  const confirmImportCsv = () => {
    const parsed = parseCsvText(csvImportText);
    if (parsed.length === 0) {
      toast.error(t.sheetCsvImportFailed);
      return;
    }
    setGrid(normalizeGrid(parsed));
    setSelectedCell({ r: 0, c: 0 });
    setDirty(true);
    setCsvImportOpen(false);
    setCsvImportText("");
  };

  const exportCsv = async () => {
    const csv = serializeCsvRows(trimGridForSave(grid));
    const fileName = `${activeTab.title || "Sheet"}.csv`;
    if (downloadTextFile(fileName, "text/csv;charset=utf-8", csv)) {
      toast.show(t.sheetCsvExportSuccess, { variant: "success" });
      return;
    }
    if (await copyToClipboard(csv)) {
      toast.show(t.sheetCsvCopied, { variant: "success" });
      return;
    }
    toast.error(t.sheetCsvExportFailed);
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
              disabled={!sheetsApiEnabled}
              onPress={() => setCsvImportOpen(true)}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.headerBg,
                opacity: sheetsApiEnabled ? 1 : 0.5,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
                {t.sheetImportCsv}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => void exportCsv()}
              style={{
                paddingHorizontal: 9,
                paddingVertical: 5,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.headerBg,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
                {t.sheetExportCsv}
              </Text>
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
                        <CellTextInput
                          value={val}
                          editable={sheetsApiEnabled}
                          ref={(node: unknown) => {
                            cellRefs.current[`${rIdx}:${cIdx}`] = node as
                              | { focus?: () => void }
                              | null;
                          }}
                          onKeyDown={
                            Platform.OS === "web"
                              ? (event: unknown) => handleCellKeyDown(event, rIdx, cIdx)
                              : undefined
                          }
                          onFocus={() => setSelectedCell({ r: rIdx, c: cIdx })}
                          onChangeText={(txt: string) => updateCell(rIdx, cIdx, txt)}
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
        <Pressable
          accessibilityRole="button"
          disabled={!onTabAction || tabBusy}
          onPress={() => openTabDialog("add")}
          style={{
            paddingHorizontal: 9,
            paddingVertical: 4,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.headerBg,
            opacity: !onTabAction || tabBusy ? 0.5 : 1,
          }}
        >
          <Text style={{ fontSize: 11.5, fontWeight: "600", color: sheetGreen }}>
            {t.sheetTabAdd}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!onTabAction || tabBusy}
          onPress={() => openTabDialog("rename")}
          style={{
            paddingHorizontal: 9,
            paddingVertical: 4,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.headerBg,
            opacity: !onTabAction || tabBusy ? 0.5 : 1,
          }}
        >
          <Text style={{ fontSize: 11.5, color: g.textPrimary }}>{t.sheetTabRename}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={!onTabAction || tabBusy || tabs.length <= 1}
          onPress={() => setDeleteTabConfirmOpen(true)}
          style={{
            paddingHorizontal: 9,
            paddingVertical: 4,
            borderRadius: 6,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.headerBg,
            opacity: !onTabAction || tabBusy || tabs.length <= 1 ? 0.5 : 1,
          }}
        >
          <Text style={{ fontSize: 11.5, color: g.googleRed }}>{t.sheetTabDelete}</Text>
        </Pressable>
        <Text style={{ marginLeft: "auto", fontSize: 11, color: g.textSecondary }}>
          {grid.length} {t.sheetSummaryRows} × {colCount} {t.sheetSummaryCols}{dirty ? t.sheetSummaryDirty : ""}
        </Text>
      </View>

      {tabDialog ? (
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
              {tabDialog.mode === "add" ? t.sheetTabAddTitle : t.sheetTabRenameTitle}
            </Text>
            <TextInput
              value={tabDialog.value}
              onChangeText={(value) =>
                setTabDialog((prev) => (prev ? { ...prev, value } : prev))
              }
              placeholder={t.sheetTabTitlePlaceholder}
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
                onPress={() => setTabDialog(null)}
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
                disabled={!tabDialog.value.trim() || tabBusy}
                onPress={() => void submitTabDialog()}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  backgroundColor: sheetGreen,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: !tabDialog.value.trim() || tabBusy ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#FFFFFF" }}>
                  {tabBusy ? t.commonSaving : t.commonSave}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {deleteTabConfirmOpen ? (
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
            <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary }}>
              {t.sheetTabDeleteConfirmTitle}
            </Text>
            <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
              {t.sheetTabDeleteConfirmDesc}
            </Text>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setDeleteTabConfirmOpen(false)}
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
                disabled={tabBusy}
                onPress={() => void confirmDeleteTab()}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  backgroundColor: g.googleRed,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: tabBusy ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#FFFFFF" }}>
                  {t.sheetTabDeleteConfirmAction}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}

      {csvImportOpen ? (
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
          <View
            style={{
              width: "100%",
              maxWidth: 460,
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
              {t.sheetCsvImportTitle}
            </Text>
            <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
              {t.sheetCsvImportDesc}
            </Text>
            <TextInput
              value={csvImportText}
              onChangeText={setCsvImportText}
              multiline
              placeholder={t.sheetCsvImportPlaceholder}
              placeholderTextColor={g.textSecondary}
              style={{
                minHeight: 140,
                fontSize: 12,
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
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setCsvImportOpen(false);
                  setCsvImportText("");
                }}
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
                disabled={!csvImportText.trim()}
                onPress={confirmImportCsv}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  backgroundColor: sheetGreen,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: !csvImportText.trim() ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: "#FFFFFF" }}>
                  {t.sheetCsvImportConfirm}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}
