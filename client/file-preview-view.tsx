import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { createElement, useEffect, useMemo, useState, type ReactElement } from "react";
import {
  Image,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { exportFileRpc, previewFileRpc, type DriveFile } from "../shared/rpc";
import { pluginSettings } from "../shared/settings";
import { formatServerError } from "./error-i18n";
import { DocRevisionsModal } from "./doc-revisions-modal";
import { GoogleFileIcon } from "./google-icons";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { copyToClipboard, downloadBase64File, isWebPlatform, openExternal } from "./web";

const domEl = createElement as unknown as (
  tag: string,
  props: Record<string, unknown>,
  ...children: unknown[]
) => ReactElement;

function formatBytes(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return "—";
  if (bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = bytes;
  let idx = 0;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx += 1;
  }
  return `${value.toFixed(value >= 10 || idx === 0 ? 0 : 1)} ${units[idx]}`;
}

function formatModified(iso: string | null): string {
  if (!iso) return "—";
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

export function FilePreviewView({
  theme,
  layout,
  file,
  onBack,
}: {
  theme: PluginSurfaceProps["theme"];
  layout?: PluginSurfaceProps["layout"];
  file: DriveFile;
  onBack(): void;
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const toast = useToast();
  const { width } = useWindowDimensions();
  const compact = width < 760 || Boolean(layout?.compact);
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);
  const preview = useRpc(previewFileRpc);
  const exportFile = useRpc(exportFileRpc);

  const [exporting, setExporting] = useState(false);
  const [revisionsOpen, setRevisionsOpen] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [fitMode, setFitMode] = useState(true);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState(false);

  const previewQuery = useQuery({
    queryKey: ["paseo-gdocs", "preview", file.id],
    queryFn: () => preview({ documentId: file.id }),
  });

  const data = previewQuery.data;
  const openUrl = data?.webViewLink || file.webViewLink;
  const revisionTargetFile: DriveFile = {
    ...file,
    name: data?.title || file.name,
    webViewLink: openUrl,
  };

  useEffect(() => {
    setZoom(1);
    setFitMode(true);
  }, [file.id]);

  useEffect(() => {
    if (
      !isWebPlatform ||
      !data ||
      data.previewKind !== "pdf" ||
      !data.dataUrl
    ) {
      setBlobUrl(null);
      setPdfError(false);
      return;
    }
    const globals = globalThis as unknown as {
      atob?: (value: string) => string;
      Blob?: new (parts: unknown[], options?: { type?: string }) => unknown;
      URL?: {
        createObjectURL(blob: unknown): string;
        revokeObjectURL(url: string): void;
      };
    };
    if (!globals.atob || !globals.Blob || !globals.URL) {
      setBlobUrl(null);
      setPdfError(true);
      return;
    }
    let objectUrl: string | null = null;
    try {
      const base64 = data.dataUrl.split(",")[1] ?? "";
      const binary = globals.atob(base64);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i += 1) {
        bytes[i] = binary.charCodeAt(i);
      }
      const blob = new globals.Blob([bytes], { type: "application/pdf" });
      objectUrl = globals.URL.createObjectURL(blob);
      setBlobUrl(objectUrl);
      setPdfError(false);
    } catch {
      setBlobUrl(null);
      setPdfError(true);
    }
    return () => {
      if (objectUrl) {
        try {
          globals.URL?.revokeObjectURL(objectUrl);
        } catch {
          // ignore revoke failures
        }
      }
    };
  }, [data?.dataUrl, data?.previewKind]);

  const headerBtnStyle = {
    height: 32,
    paddingHorizontal: compact ? 9 : 12,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: g.border,
    backgroundColor: g.headerBg,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  };

  async function handleExport() {
    if (exporting) return;
    setExporting(true);
    try {
      const res = await exportFile({ documentId: file.id, format: "raw" });
      const ok = downloadBase64File(res.fileName, res.mimeType, res.base64Data);
      if (ok) {
        toast.show(t.exportSuccess, { variant: "success" });
      } else {
        toast.error(t.exportFailed);
      }
    } catch (err) {
      toast.error(formatServerError(err, t, t.exportFailed));
    } finally {
      setExporting(false);
    }
  }

  async function handleCopyForAgent() {
    const title = data?.title || file.name;
    const kind = data?.fileKind ?? file.fileKind;
    const reference = `[Google Drive] ${title} (${kind})\nID: ${data?.documentId ?? file.id}\nURL: ${openUrl}`;
    const ok = await copyToClipboard(reference);
    if (ok) {
      toast.show(t.copyForAgentSuccess, { variant: "success" });
    } else {
      toast.error(t.copyForAgentFailed);
    }
  }

  const openButton = (
    <Pressable
      accessibilityRole="button"
      onPress={() => void openExternal(openUrl)}
      style={{
        ...headerBtnStyle,
        borderColor: g.docsBlue,
        backgroundColor: g.docsBlue,
      }}
    >
      <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textOnPrimary }}>
        {t.previewOpenInDrive}
      </Text>
    </Pressable>
  );

  const infoCard = (title: string, desc: string) => (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        padding: 24,
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 460,
          borderRadius: 16,
          borderWidth: 1,
          borderColor: g.border,
          backgroundColor: g.paperBg,
          padding: 22,
          gap: 12,
          alignItems: "center",
        }}
      >
        <GoogleFileIcon kind={file.fileKind} size={44} dark={g.isDark} />
        <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary, textAlign: "center" }}>
          {title}
        </Text>
        <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary, textAlign: "center" }}>
          {desc}
        </Text>
        {data ? (
          <View
            style={{
              width: "100%",
              borderRadius: 10,
              backgroundColor: g.canvasBg,
              padding: 12,
              gap: 6,
            }}
          >
            <Text style={{ fontSize: 12, color: g.textSecondary }}>
              {t.previewFileInfoType}: {data.mimeType || file.mimeType || data.fileKind}
            </Text>
            <Text style={{ fontSize: 12, color: g.textSecondary }}>
              {t.previewFileInfoSize}: {formatBytes(data.size ?? file.size)}
            </Text>
            <Text style={{ fontSize: 12, color: g.textSecondary }}>
              {t.previewFileInfoModified}: {formatModified(data.modifiedTime ?? file.modifiedTime)}
            </Text>
          </View>
        ) : null}
        <Pressable
          accessibilityRole="button"
          onPress={() => void openExternal(openUrl)}
          style={{
            height: 38,
            paddingHorizontal: 18,
            borderRadius: 19,
            backgroundColor: g.docsBlue,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 13, fontWeight: "600", color: g.textOnPrimary }}>
            {t.previewOpenInDrive}
          </Text>
        </Pressable>
      </View>
    </View>
  );

  const renderBody = () => {
    if (previewQuery.isLoading) {
      return (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center", padding: 24 }}>
          <Text style={{ fontSize: 13, color: g.textSecondary }}>{t.previewLoading}</Text>
        </View>
      );
    }
    if (previewQuery.isError) {
      return infoCard(
        t.previewLoadErrorTitle,
        formatServerError(previewQuery.error, t, t.previewLoadErrorFallback),
      );
    }
    if (!data) return null;
    if (data.tooLarge) {
      return infoCard(t.previewTooLargeTitle, t.previewTooLargeDesc);
    }

    if (data.previewKind === "pdf") {
      if (isWebPlatform && blobUrl && !pdfError) {
        return (
          <View style={{ flex: 1, minHeight: 0, backgroundColor: g.canvasBg }}>
            {domEl("iframe", {
              src: blobUrl,
              title: t.previewPdfFrameTitle,
              style: {
                width: "100%",
                height: "100%",
                minHeight: 560,
                border: "none",
                display: "block",
                backgroundColor: "#FFFFFF",
              },
            })}
          </View>
        );
      }
      return infoCard(t.previewUnsupportedTitle, t.previewPdfFallback);
    }

    if (data.previewKind === "image" && data.dataUrl) {
      return (
        <View style={{ flex: 1, minHeight: 0, backgroundColor: g.canvasBg }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              flexWrap: "wrap",
              gap: 6,
              paddingHorizontal: 14,
              paddingVertical: 8,
            }}
          >
            {[
              {
                label: "−",
                accessibility: t.previewZoomOut,
                onPress: () => {
                  setFitMode(false);
                  setZoom((z) => Math.max(0.25, z / 1.25));
                },
              },
              {
                label: t.previewZoomFit,
                accessibility: t.previewZoomFit,
                onPress: () => {
                  setFitMode(true);
                  setZoom(1);
                },
              },
              {
                label: t.previewZoom100,
                accessibility: t.previewZoom100,
                onPress: () => {
                  setFitMode(false);
                  setZoom(1);
                },
              },
              {
                label: "+",
                accessibility: t.previewZoomIn,
                onPress: () => {
                  setFitMode(false);
                  setZoom((z) => Math.min(4, z * 1.25));
                },
              },
            ].map((item) => (
              <Pressable
                key={item.accessibility}
                accessibilityRole="button"
                accessibilityLabel={item.accessibility}
                onPress={item.onPress}
                style={headerBtnStyle}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
                  {item.label}
                </Text>
              </Pressable>
            ))}
            <Text style={{ fontSize: 11.5, color: g.textSecondary }}>
              {fitMode ? t.previewZoomFit : `${Math.round(zoom * 100)}%`}
            </Text>
          </View>
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ padding: 16, alignItems: "center" }}
          >
            {isWebPlatform ? (
              domEl("img", {
                src: data.dataUrl,
                alt: data.title,
                style: fitMode
                  ? {
                      display: "block",
                      maxWidth: "100%",
                      width: "auto",
                      height: "auto",
                      borderRadius: "6px",
                      backgroundColor: "#FFFFFF",
                      boxShadow: "0 1px 4px rgba(0,0,0,0.16)",
                    }
                  : {
                      display: "block",
                      width: "auto",
                      maxWidth: "none",
                      height: "auto",
                      transform: `scale(${zoom})`,
                      transformOrigin: "top center",
                      borderRadius: "6px",
                      backgroundColor: "#FFFFFF",
                      boxShadow: "0 1px 4px rgba(0,0,0,0.16)",
                    },
              })
            ) : (
              <Image
                source={{ uri: data.dataUrl }}
                resizeMode="contain"
                style={
                  fitMode
                    ? { width: "100%", height: 360 }
                    : {
                        width: 360,
                        height: 360,
                        transform: [{ scale: zoom }],
                      }
                }
              />
            )}
          </ScrollView>
        </View>
      );
    }

    if (data.previewKind === "text" && data.textContent !== null) {
      return (
        <ScrollView
          style={{ flex: 1, backgroundColor: g.canvasBg }}
          contentContainerStyle={{ padding: 16 }}
        >
          <View
            style={{
              borderRadius: 8,
              borderWidth: 1,
              borderColor: g.border,
              backgroundColor: g.paperBg,
              padding: 16,
              ...(Platform.OS === "web"
                ? { boxShadow: "0 1px 3px rgba(60,64,67,0.15)" }
                : { elevation: 2 }),
            }}
          >
            <ScrollView horizontal>
              <Text
                selectable
                style={{
                  fontSize: 12.5,
                  lineHeight: 19,
                  color: g.textPrimary,
                  fontFamily: "monospace",
                }}
              >
                {data.textContent}
              </Text>
            </ScrollView>
          </View>
        </ScrollView>
      );
    }

    return infoCard(t.previewUnsupportedTitle, t.previewUnsupportedDesc);
  };

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: g.canvasBg }}>
      <View
        style={{
          minHeight: 50,
          flexDirection: "row",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 12,
          paddingVertical: 8,
          backgroundColor: g.headerBg,
          borderBottomWidth: 1,
          borderBottomColor: g.border,
        }}
      >
        <Pressable
          accessibilityRole="button"
          onPress={onBack}
          style={{
            height: 32,
            paddingHorizontal: 11,
            borderRadius: 16,
            backgroundColor: g.docsBlueSoft,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.docsBlueDark }}>
            {t.editorBackToDrive}
          </Text>
        </Pressable>
        <GoogleFileIcon kind={data?.fileKind ?? file.fileKind} size={20} dark={g.isDark} />
        <Text
          numberOfLines={1}
          style={{
            flex: 1,
            minWidth: 120,
            fontSize: 13,
            fontWeight: "600",
            color: g.textPrimary,
          }}
        >
          {data?.title || file.name}
        </Text>
        <Text style={{ fontSize: 11.5, color: g.textSecondary }}>
          {formatBytes(data?.size ?? file.size)}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => setRevisionsOpen(true)}
          style={headerBtnStyle}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: g.textPrimary }}>
            {t.revisionsButton}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          disabled={exporting}
          onPress={() => void handleExport()}
          style={{ ...headerBtnStyle, opacity: exporting ? 0.5 : 1 }}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: g.textPrimary }}>
            {exporting ? t.exportDownloading : t.exportDownload}
          </Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          onPress={() => void handleCopyForAgent()}
          style={headerBtnStyle}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: g.textPrimary }}>
            {t.copyForAgent}
          </Text>
        </Pressable>
        {openButton}
      </View>
      {renderBody()}
      <DocRevisionsModal
        file={revisionsOpen ? revisionTargetFile : null}
        g={g}
        t={t}
        onClose={() => setRevisionsOpen(false)}
      />
    </View>
  );
}
