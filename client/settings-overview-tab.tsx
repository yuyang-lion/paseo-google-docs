import { useRpc, type SettingsState } from "@getpaseo/plugin/client";
import {
  SettingsCard,
  SettingsSelect,
  TextInput,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { healthCheckRpc, type ApiHealthStatus } from "../shared/rpc";
import { pluginSettings, type GoogleDocsSettings } from "../shared/settings";
import { formatServerError } from "./error-i18n";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";
import { openExternal } from "./web";

type ReadySettings = Extract<SettingsState<typeof pluginSettings.schema>, { status: "ready" }>;

export function SettingsOverviewTab({
  settings,
  g,
  t,
  patch,
  connected,
}: {
  settings: ReadySettings;
  g: GooglePalette;
  t: Strings;
  patch(partial: Partial<GoogleDocsSettings>): void;
  connected: boolean;
}) {
  const toast = useToast();
  const healthCheck = useRpc(healthCheckRpc);
  const [defaultFolderDraft, setDefaultFolderDraft] = useState(settings.values.defaultFolderId);

  const healthMutation = useMutation({
    mutationFn: () => healthCheck({}),
    onError: (err) => {
      toast.error(formatServerError(err, t, t.healthAuthRequired));
    },
  });

  const languageOptions = [
    { label: t.settingsLanguageAuto, value: "auto" },
    { label: t.settingsLanguageZh, value: "zh-CN" },
    { label: t.settingsLanguageEn, value: "en" },
  ] as const;

  const inputStyle = {
    borderWidth: 1,
    borderColor: g.border,
    borderRadius: 8,
    backgroundColor: g.inputBg,
    color: g.textPrimary,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
  };
  const btnStyle = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: g.border,
    backgroundColor: g.headerBg,
  };
  const primaryBtnStyle = {
    ...btnStyle,
    borderColor: g.docsBlue,
    backgroundColor: g.docsBlue,
  };
  const cardStyle = {
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: g.border,
    backgroundColor: g.paperBg,
    gap: 10,
  };

  function healthServiceLabel(service: "drive" | "docs" | "sheets" | "slides"): string {
    if (service === "drive") return t.healthServiceDrive;
    if (service === "docs") return t.healthServiceDocs;
    if (service === "sheets") return t.healthServiceSheets;
    return t.healthServiceSlides;
  }

  function healthStatusLabel(status: ApiHealthStatus): string {
    if (status === "ok") return t.healthStatusOk;
    if (status === "disabled") return t.healthStatusDisabled;
    if (status === "skipped") return t.healthStatusSkipped;
    return t.healthStatusError;
  }

  function healthStatusColor(status: ApiHealthStatus): { bg: string; fg: string } {
    if (status === "ok")
      return {
        bg: g.isDark ? "#173B26" : "#E6F4EA",
        fg: g.isDark ? "#81C995" : "#0F9D58",
      };
    if (status === "disabled")
      return {
        bg: g.isDark ? "#3E3010" : "#FEF7E0",
        fg: g.isDark ? "#FDD663" : "#B06000",
      };
    if (status === "skipped")
      return { bg: g.isDark ? "#282A2C" : "#F1F3F4", fg: g.textSecondary };
    return { bg: g.isDark ? "#4A1F1D" : "#FCE8E6", fg: g.isDark ? "#F28B82" : "#D93025" };
  }

  const prompts = [
    t.overviewPromptShare,
    t.overviewPromptEdit,
    t.overviewPromptRead,
  ];

  return (
    <View style={{ gap: 14 }}>
      <Text style={{ fontSize: 13, lineHeight: 20, color: g.textPrimary }}>
        {t.overviewDescription}
      </Text>

      <Text style={{ fontSize: 12, fontWeight: "700", color: g.textSecondary }}>
        {t.overviewPromptTitle}
      </Text>
      <View
        style={{
          borderRadius: 12,
          borderWidth: 1,
          borderColor: g.border,
          backgroundColor: g.paperBg,
          overflow: "hidden",
        }}
      >
        {prompts.map((prompt, index) => (
          <View
            key={prompt}
            style={{
              paddingHorizontal: 12,
              paddingVertical: 10,
              flexDirection: "row",
              alignItems: "center",
              gap: 8,
              borderTopWidth: index === 0 ? 0 : 1,
              borderTopColor: g.border,
            }}
          >
            <Text style={{ fontSize: 11, color: g.textSecondary }}>▲</Text>
            <Text style={{ flex: 1, fontSize: 12.5, color: g.textPrimary }}>{prompt}</Text>
            <Text style={{ fontSize: 12, color: g.textSecondary }}>→</Text>
          </View>
        ))}
      </View>

      <Text style={{ fontSize: 12, fontWeight: "700", color: g.textSecondary }}>
        {t.overviewCommandsTitle} (1)
      </Text>
      <View style={{ ...cardStyle, flexDirection: "row", alignItems: "center", gap: 10 }}>
        <View
          style={{
            paddingHorizontal: 7,
            paddingVertical: 3,
            borderRadius: 6,
            backgroundColor: g.codeBg,
          }}
        >
          <Text style={{ fontSize: 11.5, fontFamily: "monospace", color: g.textPrimary }}>
            /gdocs
          </Text>
        </View>
        <Text style={{ flex: 1, fontSize: 12, color: g.textSecondary }}>
          {t.overviewCommandGdocsDesc}
        </Text>
      </View>

      <Text style={{ fontSize: 12, fontWeight: "700", color: g.textSecondary }}>
        {t.overviewContextTitle} (1)
      </Text>
      <View
        style={{
          ...cardStyle,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 13, fontWeight: "600", color: g.textPrimary }}>
            Google Drive
          </Text>
          <View
            style={{
              paddingHorizontal: 7,
              paddingVertical: 2,
              borderRadius: 6,
              backgroundColor: g.codeBg,
            }}
          >
            <Text style={{ fontSize: 11, fontFamily: "monospace", color: g.textSecondary }}>
              @drive
            </Text>
          </View>
        </View>
        <Text
          style={{
            fontSize: 10.5,
            fontWeight: "700",
            color: connected ? (g.isDark ? "#81C995" : "#0F9D58") : g.isDark ? "#FDD663" : "#B06000",
          }}
        >
          {connected ? t.contextReady : t.contextSignInRequired}
        </Text>
      </View>

      <Text style={{ fontSize: 12, fontWeight: "700", color: g.textSecondary }}>
        {t.overviewHealthTitle}
      </Text>
      <View style={cardStyle}>
        <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary }}>
          {t.overviewHealthDesc}
        </Text>
        <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary }}>
          {t.settingsHealthDesc}
        </Text>
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
          <Pressable
            accessibilityRole="button"
            disabled={healthMutation.isPending}
            onPress={() => healthMutation.mutate()}
            style={[primaryBtnStyle, healthMutation.isPending ? { opacity: 0.5 } : null]}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textOnPrimary }}>
              {healthMutation.isPending ? t.healthRunning : t.healthRun}
            </Text>
          </Pressable>
          {healthMutation.data ? (
            <Text style={{ fontSize: 11.5, color: g.textSecondary }}>
              {t.healthCheckedAt.replace(
                "{time}",
                (() => {
                  const d = new Date(healthMutation.data.checkedAt);
                  const hh = String(d.getHours()).padStart(2, "0");
                  const mi = String(d.getMinutes()).padStart(2, "0");
                  const ss = String(d.getSeconds()).padStart(2, "0");
                  return `${hh}:${mi}:${ss}`;
                })(),
              )}
            </Text>
          ) : null}
        </View>

        {healthMutation.isError ? (
          <Text style={{ fontSize: 12, color: g.googleRed }}>
            {formatServerError(healthMutation.error, t, t.healthAuthRequired)}
          </Text>
        ) : null}

        {healthMutation.data ? (
          <View style={{ gap: 8 }}>
            {!healthMutation.data.authenticated ? (
              <Text style={{ fontSize: 12, color: g.textSecondary }}>
                {t.healthAuthRequired}
              </Text>
            ) : healthMutation.data.identity ? (
              <Text style={{ fontSize: 11.5, color: g.textSecondary }}>
                {t.healthResultIdentity.replace("{identity}", healthMutation.data.identity)}
              </Text>
            ) : null}
            {healthMutation.data.services.map((item) => {
              const colors = healthStatusColor(item.status);
              return (
                <View
                  key={item.service}
                  style={{
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: g.border,
                    backgroundColor: g.canvasBg,
                    padding: 10,
                    gap: 6,
                  }}
                >
                  <View
                    style={{
                      flexDirection: "row",
                      flexWrap: "wrap",
                      alignItems: "center",
                      gap: 8,
                    }}
                  >
                    <Text
                      style={{
                        flex: 1,
                        minWidth: 120,
                        fontSize: 12.5,
                        fontWeight: "600",
                        color: g.textPrimary,
                      }}
                    >
                      {healthServiceLabel(item.service)}
                    </Text>
                    <View
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 999,
                        backgroundColor: colors.bg,
                      }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "600", color: colors.fg }}>
                        {healthStatusLabel(item.status)}
                      </Text>
                    </View>
                    {item.latencyMs !== null ? (
                      <Text style={{ fontSize: 11, color: g.textSecondary }}>
                        {item.latencyMs} ms
                      </Text>
                    ) : null}
                  </View>
                  {item.status === "disabled" ? (
                    <View
                      style={{
                        flexDirection: "row",
                        flexWrap: "wrap",
                        alignItems: "center",
                        gap: 8,
                      }}
                    >
                      <Text
                        style={{
                          flex: 1,
                          minWidth: 140,
                          fontSize: 11.5,
                          color: g.textSecondary,
                        }}
                      >
                        {item.detail || ""}
                      </Text>
                      {item.enableUrl ? (
                        <Pressable
                          accessibilityRole="link"
                          onPress={() => void openExternal(item.enableUrl!)}
                          style={btnStyle}
                        >
                          <Text
                            style={{ fontSize: 11.5, fontWeight: "600", color: g.docsBlueDark }}
                          >
                            {t.healthEnableLink}
                          </Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ) : item.detail && item.status !== "ok" ? (
                    <Text style={{ fontSize: 11, color: g.textSecondary }}>{item.detail}</Text>
                  ) : null}
                </View>
              );
            })}
          </View>
        ) : null}
      </View>

      <Text style={{ fontSize: 12, fontWeight: "700", color: g.textSecondary }}>
        {t.settingsSectionLanguage}
      </Text>
      <SettingsCard>
        <SettingsSelect
          label={t.settingsLanguageLabel}
          hint={t.settingsLanguageHint}
          value={settings.values.uiLanguage}
          options={[...languageOptions]}
          disabled={settings.saving}
          onValueChange={(val) => {
            if (val === "auto" || val === "zh-CN" || val === "en") {
              patch({ uiLanguage: val });
            }
          }}
        />
      </SettingsCard>

      <Text style={{ fontSize: 12, fontWeight: "700", color: g.textSecondary }}>
        {t.settingsSectionDefaultFolder}
      </Text>
      <View style={cardStyle}>
        <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary }}>
          {t.settingsDefaultFolderDesc}
        </Text>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <TextInput
            value={defaultFolderDraft}
            onChangeText={setDefaultFolderDraft}
            placeholder={t.settingsDefaultFolderPlaceholder}
            placeholderTextColor={g.textSecondary}
            style={{ ...inputStyle, flex: 1 }}
          />
          <Pressable
            accessibilityRole="button"
            onPress={() => {
              patch({ defaultFolderId: defaultFolderDraft.trim() });
              toast.show(t.settingsDefaultFolderSaved);
            }}
            style={btnStyle}
          >
            <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
              {t.commonSave}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}
