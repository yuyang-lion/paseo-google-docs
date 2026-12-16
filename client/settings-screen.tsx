import {
  useRpc,
  useSettings,
  type PluginSurfaceProps,
  type SettingsState,
} from "@getpaseo/plugin/client";
import {
  Icon,
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  TextInput,
  copyText,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { authStatusRpc, healthCheckRpc, type ApiHealthStatus } from "../shared/rpc";
import { pluginSettings, type GoogleDocsSettings } from "../shared/settings";
import { formatServerError } from "./error-i18n";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { useGoogleAuthFlow } from "./use-google-auth-flow";
import { openExternal } from "./web";

type ReadySettings = Extract<SettingsState<typeof pluginSettings.schema>, { status: "ready" }>;

function SettingsEditor({
  settings,
  theme,
}: {
  settings: ReadySettings;
  theme: PluginSurfaceProps["theme"];
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const toast = useToast();
  const queryClient = useQueryClient();
  const locale = resolveLocale(settings.values.uiLanguage);
  const t = useMemo(() => getStrings(locale), [locale]);

  const getStatus = useRpc(authStatusRpc);
  const healthCheck = useRpc(healthCheckRpc);
  const auth = useGoogleAuthFlow();

  const [saJsonText, setSaJsonText] = useState("");
  const [saPathDraft, setSaPathDraft] = useState(settings.values.serviceAccountPath);
  const [defaultFolderDraft, setDefaultFolderDraft] = useState(settings.values.defaultFolderId);
  const [loopbackPortDraft, setLoopbackPortDraft] = useState(
    String(settings.values.oauthLoopbackPort),
  );
  const [oauthClientJson, setOauthClientJson] = useState("");
  const [showOAuthClient, setShowOAuthClient] = useState(false);
  const [manualCallbackInput, setManualCallbackInput] = useState("");

  const viewModeOptions = [
    { label: t.settingsViewModeSplit, value: "split" },
    { label: t.settingsViewModePreview, value: "preview" },
    { label: t.settingsViewModeEdit, value: "edit" },
    { label: t.settingsViewModeNative, value: "native" },
  ] as const;

  const languageOptions = [
    { label: t.settingsLanguageAuto, value: "auto" },
    { label: t.settingsLanguageZh, value: "zh-CN" },
    { label: t.settingsLanguageEn, value: "en" },
  ] as const;

  const statusQuery = useQuery({
    queryKey: ["paseo-gdocs", "status"],
    queryFn: () => getStatus({}),
  });

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs"] });
  };

  const patch = useCallback(
    (partial: Partial<GoogleDocsSettings>) => {
      void settings.save({ ...settings.values, ...partial }, settings.revision);
    },
    [settings],
  );

  const testConnectionMutation = useMutation({
    mutationFn: () => getStatus({ forceRefresh: true }),
    onSuccess: async (res) => {
      await invalidateAll();
      if (res.authenticated) {
        toast.show(`${t.settingsTestSuccess}${res.identity ?? res.activeMode}`, {
          variant: "success",
        });
      } else {
        toast.error(
          res.error
            ? formatServerError(res.error, t, t.settingsTestFailed)
            : t.settingsTestFailed,
        );
      }
    },
  });

  const healthMutation = useMutation({
    mutationFn: () => healthCheck({}),
    onError: (err) => {
      toast.error(formatServerError(err, t, t.healthAuthRequired));
    },
  });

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
    if (status === "ok") return { bg: g.isDark ? "#173B26" : "#E6F4EA", fg: g.isDark ? "#81C995" : "#0F9D58" };
    if (status === "disabled") return { bg: g.isDark ? "#3E3010" : "#FEF7E0", fg: g.isDark ? "#FDD663" : "#B06000" };
    if (status === "skipped") return { bg: g.isDark ? "#282A2C" : "#F1F3F4", fg: g.textSecondary };
    return { bg: g.isDark ? "#4A1F1D" : "#FCE8E6", fg: g.isDark ? "#F28B82" : "#D93025" };
  }

  async function handleOAuthLogin() {
    const status = statusQuery.data;
    if (status && !status.oauthClientPresent) {
      setShowOAuthClient(true);
      toast.show(t.settingsNeedOAuthClientToast, { variant: "info" });
      return;
    }
    const result = await auth.startLoopback();
    if (
      !result.ok &&
      result.error &&
      /oauth client|oauth 客户端|credentials|ERR_OAUTH_CLIENT/i.test(result.error)
    ) {
      setShowOAuthClient(true);
    }
  }

  function handleCancelLoopback() {
    setManualCallbackInput("");
    auth.cancelLoopback();
  }

  async function handleSaveOAuthClient() {
    if (!oauthClientJson.trim() || auth.saveOAuthClientMutation.isPending) return;
    try {
      await auth.saveOAuthClientMutation.mutateAsync(oauthClientJson);
      setOauthClientJson("");
      setShowOAuthClient(false);
      await auth.startLoopback();
    } catch {
      // Hook mutation already surfaced the error toast.
    }
  }

  async function handleSubmitManualCallback() {
    const ok = await auth.submitManualCallback(manualCallbackInput);
    if (ok) setManualCallbackInput("");
  }

  async function handleSaveServiceAccount() {
    if (!saJsonText.trim() || auth.saveServiceAccountMutation.isPending) return;
    try {
      await auth.saveServiceAccountMutation.mutateAsync(saJsonText);
      setSaJsonText("");
    } catch {
      // Hook mutation already surfaced the error toast.
    }
  }

  function handleSaveLoopbackPort() {
    const raw = loopbackPortDraft.trim() || "0";
    const parsed = Number(raw);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 65535) {
      toast.error(t.settingsLoopbackPortInvalid);
      return;
    }
    setLoopbackPortDraft(String(parsed));
    patch({ oauthLoopbackPort: parsed });
    toast.show(t.settingsLoopbackPortSaved, { variant: "success" });
  }

  const status = statusQuery.data;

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
    paddingHorizontal: 13,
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

  const showOAuthInput = showOAuthClient || !status?.oauthClientPresent;

  return (
    <View style={{ gap: 18 }}>
      <SettingsSection title={t.settingsSectionConnection}>
        <SettingsCard>
          <SettingsAction
            label={
              status?.authenticated
                ? status.activeMode === "service_account"
                  ? t.settingsConnectedServiceAccount
                  : t.settingsConnectedOAuth
                : t.settingsNotConnected
            }
            hint={
              status?.identity
                ? `${t.settingsIdentityPrefix}${status.identity}`
                : status?.error
                  ? formatServerError(status.error, t)
                  : `${t.settingsSaPathPrefix}${settings.values.serviceAccountPath}`
            }
            actionLabel={
              testConnectionMutation.isPending ? t.settingsTesting : t.settingsTestConnection
            }
            onPress={() => testConnectionMutation.mutate()}
          />
          {status?.identity && status.activeMode === "service_account" ? (
            <SettingsAction
              label={t.settingsSharedEmailLabel}
              hint={t.settingsSharedEmailHint}
              actionLabel={t.settingsCopyEmail}
              onPress={() => {
                void copyText(status.identity!);
                toast.show(t.settingsCopiedEmail, { variant: "success" });
              }}
            />
          ) : null}
          {status?.authenticated ? (
            <SettingsAction
              label={t.settingsSignOutLabel}
              hint={t.settingsSignOutHint}
              actionLabel={
                auth.signOutMutation.isPending
                  ? t.settingsSigningOut
                  : t.settingsSignOutAction
              }
              onPress={() => auth.signOutMutation.mutate()}
            />
          ) : status?.serviceAccountPresent ? (
            <SettingsAction
              label={t.settingsResumeLabel}
              hint={t.settingsResumeHint}
              actionLabel={
                auth.resumeServiceAccountMutation.isPending
                  ? t.settingsResuming
                  : t.settingsResumeAction
              }
              onPress={() => auth.resumeServiceAccountMutation.mutate()}
            />
          ) : null}
        </SettingsCard>

        <View
          style={{
            marginTop: 8,
            padding: 16,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            gap: 10,
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
            {t.settingsSectionOAuthTitle}
          </Text>
          <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary }}>
            {t.settingsOAuthDesc}
          </Text>

          {auth.waitingSession ? (
            <View
              style={{
                borderRadius: 10,
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.canvasBg,
                padding: 12,
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 12, color: g.textPrimary, fontWeight: "500" }}>
                {t.settingsOAuthWaiting}
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void openExternal(auth.waitingSession!.authUrl)}
                  style={btnStyle}
                >
                  <Icon name="ExternalLink" size={13} color={g.docsBlue} />
                  <Text style={{ fontSize: 12, fontWeight: "600", color: g.docsBlueDark }}>
                    {t.settingsOAuthReopen}
                  </Text>
                </Pressable>
                <Pressable accessibilityRole="button" onPress={handleCancelLoopback} style={btnStyle}>
                  <Text style={{ fontSize: 12, color: g.textPrimary }}>{t.authCancelLogin}</Text>
                </Pressable>
              </View>
              <View style={{ borderTopWidth: 1, borderTopColor: g.border, paddingTop: 8, gap: 6 }}>
                <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
                  {t.authRemoteHint}
                </Text>
                <TextInput
                  value={manualCallbackInput}
                  onChangeText={setManualCallbackInput}
                  placeholder={t.authManualPlaceholder}
                  placeholderTextColor={g.textSecondary}
                  style={{ ...inputStyle, minHeight: 56, textAlignVertical: "top", fontFamily: "monospace" }}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={!manualCallbackInput.trim() || auth.manualCompleting}
                  onPress={() => void handleSubmitManualCallback()}
                  style={[
                    primaryBtnStyle,
                    !manualCallbackInput.trim() || auth.manualCompleting ? { opacity: 0.5 } : null,
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: "600", color: g.textOnPrimary }}>
                    {auth.manualCompleting ? t.authManualSubmitting : t.authManualSubmit}
                  </Text>
                </Pressable>
              </View>
              {auth.loopbackError ? (
                <Text style={{ fontSize: 11.5, color: g.googleRed }}>
                  {formatServerError(auth.loopbackError, t)}
                </Text>
              ) : null}
            </View>
          ) : (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleOAuthLogin()}
                style={primaryBtnStyle}
              >
                <Icon name="LogIn" size={13} color={g.textOnPrimary} />
                <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textOnPrimary }}>
                  {t.settingsOAuthLoginButton}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowOAuthClient((value) => !value)}
                style={btnStyle}
              >
                <Text style={{ fontSize: 12, color: g.textPrimary }}>
                  {status?.oauthClientPresent
                    ? t.settingsOAuthUpdateClient
                    : t.settingsOAuthConfigureClient}
                </Text>
              </Pressable>
            </View>
          )}

          {showOAuthInput ? (
            <View style={{ gap: 8, paddingTop: 6, borderTopWidth: 1, borderTopColor: g.border }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
                {t.settingsOAuthPasteTitle}
              </Text>
              <TextInput
                value={oauthClientJson}
                onChangeText={setOauthClientJson}
                multiline
                placeholder={t.settingsOAuthClientPlaceholder}
                placeholderTextColor={g.textSecondary}
                style={{
                  ...inputStyle,
                  minHeight: 78,
                  textAlignVertical: "top",
                  fontFamily: "monospace",
                }}
              />
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  disabled={!oauthClientJson.trim() || auth.saveOAuthClientMutation.isPending}
                  onPress={() => void handleSaveOAuthClient()}
                  style={[
                    primaryBtnStyle,
                    !oauthClientJson.trim() || auth.saveOAuthClientMutation.isPending
                      ? { opacity: 0.5 }
                      : null,
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: "600", color: g.textOnPrimary }}>
                    {auth.saveOAuthClientMutation.isPending
                      ? t.commonSaving
                      : t.settingsOAuthSaveClient}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="link"
                  onPress={() =>
                    void openExternal("https://console.cloud.google.com/apis/credentials")
                  }
                  style={btnStyle}
                >
                  <Icon name="ExternalLink" size={13} color={g.docsBlue} />
                  <Text style={{ fontSize: 12, fontWeight: "600", color: g.docsBlueDark }}>
                    {t.settingsOpenConsole}
                  </Text>
                </Pressable>
              </View>
            </View>
          ) : null}
        </View>
      </SettingsSection>

      <SettingsSection title={t.settingsSectionHealth}>
        <View
          style={{
            padding: 16,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            gap: 10,
          }}
        >
          <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
            {t.settingsHealthDesc}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
            <Pressable
              accessibilityRole="button"
              disabled={healthMutation.isPending}
              onPress={() => healthMutation.mutate()}
              style={[
                primaryBtnStyle,
                healthMutation.isPending ? { opacity: 0.5 } : null,
              ]}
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
                  {t.healthResultIdentity.replace(
                    "{identity}",
                    healthMutation.data.identity,
                  )}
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
                      <Text style={{ flex: 1, minWidth: 120, fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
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
                      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                        <Text style={{ flex: 1, minWidth: 140, fontSize: 11.5, color: g.textSecondary }}>
                          {item.detail || ""}
                        </Text>
                        {item.enableUrl ? (
                          <Pressable
                            accessibilityRole="link"
                            onPress={() => void openExternal(item.enableUrl!)}
                            style={btnStyle}
                          >
                            <Icon name="ExternalLink" size={12} color={g.docsBlue} />
                            <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.docsBlueDark }}>
                              {t.healthEnableLink}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    ) : item.detail && item.status !== "ok" ? (
                      <Text style={{ fontSize: 11, color: g.textSecondary }}>
                        {item.detail}
                      </Text>
                    ) : null}
                  </View>
                );
              })}
            </View>
          ) : null}
        </View>
      </SettingsSection>

      <SettingsSection title={t.settingsSectionLanguage}>
        <SettingsCard>
          <SettingsSelect
            label={t.settingsLanguageLabel}
            hint={t.settingsLanguageHint}
            value={settings.values.uiLanguage}
            options={languageOptions}
            disabled={settings.saving}
            onValueChange={(val) => {
              if (val === "auto" || val === "zh-CN" || val === "en") {
                patch({ uiLanguage: val });
              }
            }}
          />
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title={t.settingsSectionLoopbackPort}>
        <View
          style={{
            padding: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            gap: 8,
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
            {t.settingsLoopbackPortLabel}
          </Text>
          <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary }}>
            {t.settingsLoopbackPortHint}
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput
              value={loopbackPortDraft}
              onChangeText={setLoopbackPortDraft}
              keyboardType="number-pad"
              placeholder={t.settingsLoopbackPortPlaceholder}
              placeholderTextColor={g.textSecondary}
              style={{ ...inputStyle, flex: 1 }}
            />
            <Pressable
              accessibilityRole="button"
              onPress={handleSaveLoopbackPort}
              style={btnStyle}
            >
              <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
                {t.commonSave}
              </Text>
            </Pressable>
          </View>
        </View>
      </SettingsSection>

      <SettingsSection title={t.settingsSectionDefaultFolder}>
        <View
          style={{
            padding: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            gap: 8,
          }}
        >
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
      </SettingsSection>

      <SettingsSection title={t.settingsSectionServiceAccount}>
        <View
          style={{
            padding: 16,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            gap: 10,
          }}
        >
          <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
            {t.settingsServiceAccountDesc}
          </Text>
          <TextInput
            value={saJsonText}
            onChangeText={setSaJsonText}
            multiline
            placeholder={t.settingsServiceAccountPlaceholder}
            placeholderTextColor={g.textSecondary}
            style={{
              ...inputStyle,
              minHeight: 100,
              textAlignVertical: "top",
              fontFamily: "monospace",
            }}
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              disabled={!saJsonText.trim() || auth.saveServiceAccountMutation.isPending}
              onPress={() => void handleSaveServiceAccount()}
              style={[
                primaryBtnStyle,
                !saJsonText.trim() || auth.saveServiceAccountMutation.isPending
                  ? { opacity: 0.5 }
                  : null,
              ]}
            >
              <Icon name="Check" size={13} color={g.textOnPrimary} />
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textOnPrimary }}>
                {auth.saveServiceAccountMutation.isPending
                  ? t.settingsVerifyingSaving
                  : t.settingsVerifySaveJson}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="link"
              onPress={() =>
                void openExternal("https://console.cloud.google.com/iam-admin/serviceaccounts")
              }
              style={btnStyle}
            >
              <Icon name="ExternalLink" size={13} color={g.docsBlue} />
              <Text style={{ fontSize: 12.5, color: g.docsBlueDark, fontWeight: "600" }}>
                {t.settingsOpenConsole}
              </Text>
            </Pressable>
          </View>

          <View style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: g.border }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
              {t.settingsLocalSaPathLabel}
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                value={saPathDraft}
                onChangeText={setSaPathDraft}
                style={{ ...inputStyle, flex: 1 }}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  patch({
                    serviceAccountPath:
                      saPathDraft.trim() || "~/.config/google-docs-mcp/service-account.json",
                  });
                  toast.show(t.settingsPathUpdated);
                }}
                style={btnStyle}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
                  {t.settingsSavePath}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </SettingsSection>

      <SettingsSection title={t.settingsSectionAgentTools}>
        <SettingsCard>
          <SettingsSwitch
            label={t.settingsEnableAgentToolsLabel}
            hint={t.settingsEnableAgentToolsHint}
            value={settings.values.enableAgentTools}
            disabled={settings.saving}
            onValueChange={(enableAgentTools) => patch({ enableAgentTools })}
          />
          <SettingsSelect
            label={t.settingsDefaultViewModeLabel}
            hint={t.settingsDefaultViewModeHint}
            value={settings.values.defaultViewMode}
            options={[...viewModeOptions]}
            disabled={settings.saving}
            onValueChange={(val) => {
              if (val === "split" || val === "native" || val === "edit" || val === "preview") {
                patch({ defaultViewMode: val });
              }
            }}
          />
        </SettingsCard>
      </SettingsSection>
    </View>
  );
}

export function GoogleDocsSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const settings = useSettings(pluginSettings);
  const locale = resolveLocale(
    settings.status === "ready" ? settings.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: g.canvasBg }}>
      <View style={{ padding: layout.compact ? 14 : 20, maxWidth: 760 }}>
        {settings.status === "ready" ? (
          <SettingsEditor settings={settings} theme={theme} />
        ) : (
          <Text style={{ fontSize: 13, color: g.textSecondary }}>{t.settingsLoading}</Text>
        )}
      </View>
    </ScrollView>
  );
}
