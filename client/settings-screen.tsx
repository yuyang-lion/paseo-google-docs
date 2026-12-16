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
import { useCallback, useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  authStatusRpc,
  oauthLoopbackCancelRpc,
  oauthLoopbackStartRpc,
  oauthLoopbackStatusRpc,
  resumeServiceAccountRpc,
  saveCredentialsRpc,
  signOutRpc,
} from "../shared/rpc";
import { pluginSettings, type GoogleDocsSettings } from "../shared/settings";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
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
  const saveCredentials = useRpc(saveCredentialsRpc);
  const startLoopback = useRpc(oauthLoopbackStartRpc);
  const getLoopbackStatus = useRpc(oauthLoopbackStatusRpc);
  const cancelLoopback = useRpc(oauthLoopbackCancelRpc);
  const signOut = useRpc(signOutRpc);
  const resumeServiceAccount = useRpc(resumeServiceAccountRpc);

  const [saJsonText, setSaJsonText] = useState("");
  const [saPathDraft, setSaPathDraft] = useState(settings.values.serviceAccountPath);
  const [defaultFolderDraft, setDefaultFolderDraft] = useState(settings.values.defaultFolderId);
  const [loopbackPortDraft, setLoopbackPortDraft] = useState(
    String(settings.values.oauthLoopbackPort),
  );
  const [oauthClientJson, setOauthClientJson] = useState("");
  const [showOAuthClient, setShowOAuthClient] = useState(false);
  const [loopbackSession, setLoopbackSession] = useState<{
    sessionId: string;
    authUrl: string;
    redirectUri: string;
  } | null>(null);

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

  const loopbackStatusQuery = useQuery({
    queryKey: ["paseo-gdocs", "loopback-status", loopbackSession?.sessionId],
    queryFn: () =>
      getLoopbackStatus({
        sessionId: loopbackSession?.sessionId ?? "",
      }),
    enabled: Boolean(loopbackSession),
    refetchInterval: loopbackSession ? 1000 : false,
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

  const saveSaMutation = useMutation({
    mutationFn: () => saveCredentials({ kind: "service_account", jsonText: saJsonText.trim() }),
    onSuccess: async (res) => {
      setSaJsonText("");
      toast.show(
        res.identity ? `${t.settingsSaVerified}: ${res.identity}` : t.settingsSaVerified,
        { variant: "success" },
      );
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t.settingsSaveSaFailed);
    },
  });

  const saveOAuthClientMutation = useMutation({
    mutationFn: () => saveCredentials({ kind: "oauth_client", jsonText: oauthClientJson.trim() }),
    onSuccess: async (res) => {
      setOauthClientJson("");
      setShowOAuthClient(false);
      toast.show(t.settingsOAuthClientSaved, { variant: "success" });
      void res;
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t.settingsSaveOAuthClientFailed);
    },
  });

  const signOutMutation = useMutation({
    mutationFn: () => signOut({}),
    onSuccess: async () => {
      setLoopbackSession(null);
      toast.show(t.settingsSignedOut, { variant: "success" });
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t.settingsSignOutFailed);
    },
  });

  const resumeSaMutation = useMutation({
    mutationFn: () => resumeServiceAccount({}),
    onSuccess: async (res) => {
      toast.show(
        res.identity ? `${t.settingsSaVerified}: ${res.identity}` : t.settingsSaVerified,
        { variant: "success" },
      );
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t.settingsResumeFailed);
    },
  });

  const testConnectionMutation = useMutation({
    mutationFn: () => getStatus({ forceRefresh: true }),
    onSuccess: async (res) => {
      await invalidateAll();
      if (res.authenticated) {
        toast.show(`${t.settingsTestSuccess}${res.identity ?? res.activeMode}`, {
          variant: "success",
        });
      } else {
        toast.error(res.error ?? t.settingsTestFailed);
      }
    },
  });

  useEffect(() => {
    const loopbackState = loopbackStatusQuery.data;
    if (!loopbackSession || !loopbackState) return;
    if (loopbackState.status === "completed") {
      const identity = loopbackState.identity;
      setLoopbackSession(null);
      toast.show(
        identity ? `${t.settingsLoopbackSuccess}: ${identity}` : t.settingsLoopbackSuccess,
        { variant: "success" },
      );
      void invalidateAll();
    } else if (
      loopbackState.status === "error" ||
      loopbackState.status === "expired" ||
      loopbackState.status === "idle"
    ) {
      setLoopbackSession(null);
      toast.error(loopbackState.error || t.settingsLoopbackIncomplete);
    }
  }, [loopbackSession?.sessionId, loopbackStatusQuery.data?.status]);

  async function handleOAuthLogin() {
    const status = statusQuery.data;
    if (status && !status.oauthClientPresent) {
      setShowOAuthClient(true);
      toast.show(t.settingsNeedOAuthClientToast, { variant: "info" });
      return;
    }
    try {
      const res = await startLoopback({});
      setLoopbackSession(res);
      await openExternal(res.authUrl);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (/oauth client|credentials/i.test(message)) setShowOAuthClient(true);
      toast.error(message);
    }
  }

  function handleCancelLoopback() {
    setLoopbackSession(null);
    void cancelLoopback({}).catch(() => {});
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
                : status?.error ||
                  `${t.settingsSaPathPrefix}${settings.values.serviceAccountPath}`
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
                signOutMutation.isPending ? t.settingsSigningOut : t.settingsSignOutAction
              }
              onPress={() => signOutMutation.mutate()}
            />
          ) : status?.serviceAccountPresent ? (
            <SettingsAction
              label={t.settingsResumeLabel}
              hint={t.settingsResumeHint}
              actionLabel={
                resumeSaMutation.isPending ? t.settingsResuming : t.settingsResumeAction
              }
              onPress={() => resumeSaMutation.mutate()}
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

          {loopbackSession ? (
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
                  onPress={() => void openExternal(loopbackSession.authUrl)}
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
                  disabled={!oauthClientJson.trim() || saveOAuthClientMutation.isPending}
                  onPress={() => saveOAuthClientMutation.mutate()}
                  style={[
                    primaryBtnStyle,
                    !oauthClientJson.trim() || saveOAuthClientMutation.isPending
                      ? { opacity: 0.5 }
                      : null,
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: "600", color: g.textOnPrimary }}>
                    {saveOAuthClientMutation.isPending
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
              disabled={!saJsonText.trim() || saveSaMutation.isPending}
              onPress={() => saveSaMutation.mutate()}
              style={[
                primaryBtnStyle,
                !saJsonText.trim() || saveSaMutation.isPending ? { opacity: 0.5 } : null,
              ]}
            >
              <Icon name="Check" size={13} color={g.textOnPrimary} />
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textOnPrimary }}>
                {saveSaMutation.isPending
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
