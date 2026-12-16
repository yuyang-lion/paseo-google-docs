import {
  useRpc,
  useSettings,
  type PluginSurfaceProps,
  type PluginTab,
} from "@getpaseo/plugin/client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { authStatusRpc, type DriveFile } from "../shared/rpc";
import { pluginSettings } from "../shared/settings";
import { formatServerError } from "./error-i18n";
import { FilePreviewView } from "./file-preview-view";
import { GoogleAuthGate } from "./google-auth-gate";
import { GoogleDocEditorView } from "./google-doc-editor-view";
import { GoogleDriveBrowser } from "./google-drive-browser";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";

export interface GoogleDrivePanelProps {
  theme: PluginSurfaceProps["theme"];
  layout: PluginSurfaceProps["layout"];
  openSettings?: (id: string) => void;
  tab?: PluginTab;
  navigation?: PluginSurfaceProps["navigation"];
  workspaceId?: string;
  host?: PluginSurfaceProps["host"];
}

export function GoogleDrivePanel({ theme, layout, tab, openSettings }: GoogleDrivePanelProps) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const queryClient = useQueryClient();
  const getStatus = useRpc(authStatusRpc);
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);

  const statusQuery = useQuery({
    queryKey: ["paseo-gdocs", "status"],
    queryFn: () => getStatus({}),
  });

  const [selectedFile, setSelectedFile] = useState<DriveFile | null>(null);
  const [editorDirty, setEditorDirty] = useState(false);
  const status = statusQuery.data;
  const authenticated = Boolean(status?.authenticated);

  useEffect(() => {
    if (!authenticated) {
      setSelectedFile(null);
      setEditorDirty(false);
    }
  }, [authenticated]);

  const setTabTitle = tab?.setTitle;
  const setTabModified = tab?.setModified;

  useEffect(() => {
    setTabModified?.(Boolean(selectedFile && editorDirty));
  }, [setTabModified, selectedFile, editorDirty]);

  useEffect(() => {
    return () => {
      setTabModified?.(false);
    };
  }, [setTabModified]);
  const title = !authenticated ? t.panelTabLogin : selectedFile ? selectedFile.name : t.panelTabDrive;

  useEffect(() => {
    if (!setTabTitle) return;
    setTabTitle(statusQuery.isLoading && !statusQuery.data ? t.panelTabDocs : title);
  }, [setTabTitle, title, statusQuery.isLoading, statusQuery.data]);

  useEffect(() => {
    if (!setTabTitle) return;
    return () => {
      setTabTitle(null);
    };
  }, [setTabTitle]);

  const refreshGoogleData = () => {
    void queryClient.invalidateQueries({ queryKey: ["paseo-gdocs"] });
  };

  if (statusQuery.isLoading && !status) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: g.canvasBg,
          padding: 24,
        }}
      >
        <Text style={{ fontSize: 13, color: g.textSecondary }}>{t.panelCheckingStatus}</Text>
      </View>
    );
  }

  if (!status) {
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: g.canvasBg,
          padding: 24,
        }}
      >
        <View
          style={{
            maxWidth: 420,
            width: "100%",
            borderRadius: 16,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            padding: 22,
            alignItems: "center",
            gap: 10,
          }}
        >
          <Text style={{ fontSize: 16, fontWeight: "600", color: g.textPrimary }}>
            {t.panelStatusErrorTitle}
          </Text>
          <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary, textAlign: "center" }}>
            {statusQuery.error
              ? formatServerError(statusQuery.error, t, t.panelStatusErrorFallback)
              : t.panelStatusErrorFallback}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void statusQuery.refetch()}
            style={{
              height: 36,
              paddingHorizontal: 18,
              borderRadius: 18,
              backgroundColor: g.docsBlue,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: g.textOnPrimary }}>{t.commonRetry}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  if (!authenticated) {
    return (
      <GoogleAuthGate
        theme={theme}
        layout={layout}
        status={status}
        onAuthenticated={refreshGoogleData}
      />
    );
  }

  return (
    <View style={{ flex: 1, minHeight: 0, backgroundColor: g.canvasBg }}>
      <View
        style={{
          flex: 1,
          minHeight: 0,
          display: selectedFile ? "none" : "flex",
          flexDirection: "column",
        }}
      >
        <GoogleDriveBrowser
          theme={theme}
          layout={layout}
          identity={status.identity}
          onOpenFile={(file) => setSelectedFile(file)}
          onSignedOut={() => {
            setSelectedFile(null);
            refreshGoogleData();
          }}
          onOpenSettings={openSettings ? () => openSettings("google-docs") : undefined}
          onOpenHealthCheck={openSettings ? () => openSettings("google-docs") : undefined}
        />
      </View>

      {selectedFile ? (
        selectedFile.fileKind === "pdf" ||
        selectedFile.fileKind === "image" ||
        selectedFile.fileKind === "office" ||
        selectedFile.fileKind === "other" ? (
          <FilePreviewView
            theme={theme}
            layout={layout}
            file={selectedFile}
            onBack={() => {
              setEditorDirty(false);
              setTabModified?.(false);
              setSelectedFile(null);
            }}
          />
        ) : (
          <GoogleDocEditorView
            theme={theme}
            layout={layout}
            file={selectedFile}
            onDirtyChange={setEditorDirty}
            onBack={() => {
              setEditorDirty(false);
              setTabModified?.(false);
              setSelectedFile(null);
            }}
            onTitleChange={(nextTitle) =>
              setSelectedFile((prev) => (prev ? { ...prev, name: nextTitle } : prev))
            }
          />
        )
      ) : null}
    </View>
  );
}
