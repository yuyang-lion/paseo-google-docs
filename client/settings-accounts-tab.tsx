import { useRpc, type SettingsState } from "@getpaseo/plugin/client";
import { Icon, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  accountLabelRpc,
  accountRemoveRpc,
  accountSwitchRpc,
  accountsListRpc,
  authStatusRpc,
} from "../shared/rpc";
import { createCodedError } from "../shared/errors";
import { pluginSettings, type GoogleDocsSettings } from "../shared/settings";
import { formatServerError } from "./error-i18n";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";
import { looksLikeOAuthCallbackUrl } from "./oauth-clipboard";
import { useGoogleAuthFlow } from "./use-google-auth-flow";
import { openExternal } from "./web";

type ReadySettings = Extract<SettingsState<typeof pluginSettings.schema>, { status: "ready" }>;

function normalizeBrokerUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw createCodedError("ERR_OAUTH_BROKER_INVALID_URL");
  }
  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  if ((!isHttps && !isLocalHttp) || !parsed.hostname || parsed.username || parsed.password) {
    throw createCodedError("ERR_OAUTH_BROKER_INVALID_URL");
  }
  const pathname = parsed.pathname.replace(/\/+$/g, "");
  return `${parsed.origin}${pathname}`;
}

function normalizeCallbackUrlInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw createCodedError("ERR_OAUTH_CALLBACK_URL_INVALID");
  }
  const isHttps = parsed.protocol === "https:";
  const isLocalHttp =
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost");
  if ((!isHttps && !isLocalHttp) || !parsed.hostname || parsed.username || parsed.password) {
    throw createCodedError("ERR_OAUTH_CALLBACK_URL_INVALID");
  }
  return trimmed;
}

export function SettingsAccountsTab({
  settings,
  g,
  t,
  patch,
}: {
  settings: ReadySettings;
  g: GooglePalette;
  t: Strings;
  patch(partial: Partial<GoogleDocsSettings>): void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const auth = useGoogleAuthFlow();

  const getAccounts = useRpc(accountsListRpc);
  const switchAccount = useRpc(accountSwitchRpc);
  const setAccountLabel = useRpc(accountLabelRpc);
  const removeAccount = useRpc(accountRemoveRpc);
  const getStatus = useRpc(authStatusRpc);

  const [showAdvanced, setShowAdvanced] = useState(false);
  const [oauthClientJson, setOauthClientJson] = useState("");
  const [saJsonText, setSaJsonText] = useState("");
  const [saPathDraft, setSaPathDraft] = useState(settings.values.serviceAccountPath);
  const [loopbackPortDraft, setLoopbackPortDraft] = useState(
    String(settings.values.oauthLoopbackPort),
  );
  const [brokerUrlDraft, setBrokerUrlDraft] = useState(settings.values.oauthBrokerUrl);
  const [callbackUrlDraft, setCallbackUrlDraft] = useState(settings.values.oauthCallbackUrl);
  const [manualCallbackInput, setManualCallbackInput] = useState("");
  const [editingLabelId, setEditingLabelId] = useState<string | null>(null);
  const [labelDraft, setLabelDraft] = useState("");

  const accountsQuery = useQuery({
    queryKey: ["paseo-gdocs", "accounts"],
    queryFn: () => getAccounts({}),
  });
  const overview = accountsQuery.data;

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs"] });
  };

  const switchMutation = useMutation({
    mutationFn: (accountId: string) => switchAccount({ accountId }),
    onSuccess: async (res) => {
      toast.show(`${t.accountsSwitched}: ${res.identity}`, { variant: "success" });
      await invalidateAll();
    },
    onError: (err) => toast.error(formatServerError(err, t)),
  });

  const labelMutation = useMutation({
    mutationFn: (input: { accountId: string; label: string }) => setAccountLabel(input),
    onSuccess: async () => {
      setEditingLabelId(null);
      toast.show(t.accountsLabelSaved, { variant: "success" });
      await invalidateAll();
    },
    onError: (err) => toast.error(formatServerError(err, t)),
  });

  const removeMutation = useMutation({
    mutationFn: (accountId: string) => removeAccount({ accountId }),
    onSuccess: async () => {
      toast.show(t.accountsRemoved, { variant: "success" });
      await invalidateAll();
    },
    onError: (err) => toast.error(formatServerError(err, t)),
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
        toast.error(
          res.error
            ? formatServerError(res.error, t, t.settingsTestFailed)
            : t.settingsTestFailed,
        );
      }
    },
  });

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
    paddingHorizontal: 11,
    paddingVertical: 6,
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
  const connected = overview?.activeMode === "oauth2" || overview?.activeMode === "service_account";
  const accounts = overview?.accounts ?? [];
  const strategy = overview?.oauthAuthStrategy ?? "loopback";
  const strategyLabel =
    strategy === "broker"
      ? t.accountsStrategyBroker
      : strategy === "custom_callback"
        ? t.accountsStrategyCustomCallback
        : t.accountsStrategyLoopback;

  async function handleOAuthLogin() {
    if (
      overview &&
      !overview.oauthBrokerConfigured &&
      overview.oauthClientSource === "none"
    ) {
      setShowAdvanced(true);
      toast.show(t.settingsNeedOAuthClientToast, { variant: "info" });
      return;
    }
    const result = await auth.startLoopback(settings.values.oauthScopeMode);
    if (
      !result.ok &&
      result.error &&
      /oauth client|oauth 客户端|credentials|ERR_OAUTH_CLIENT/i.test(result.error)
    ) {
      setShowAdvanced(true);
    }
  }

  async function handleSaveOAuthClient() {
    if (!oauthClientJson.trim() || auth.saveOAuthClientMutation.isPending) return;
    try {
      await auth.saveOAuthClientMutation.mutateAsync(oauthClientJson);
      setOauthClientJson("");
    } catch {
      // mutation already surfaced error toast
    }
  }

  async function handleSaveServiceAccount() {
    if (!saJsonText.trim() || auth.saveServiceAccountMutation.isPending) return;
    try {
      await auth.saveServiceAccountMutation.mutateAsync(saJsonText);
      setSaJsonText("");
      await invalidateAll();
    } catch {
      // mutation already surfaced error toast
    }
  }

  async function handleSubmitManualCallback() {
    const ok = await auth.submitManualCallback(manualCallbackInput);
    if (ok) {
      setManualCallbackInput("");
      await invalidateAll();
    }
  }

  function handleManualCallbackInputChange(next: string) {
    setManualCallbackInput(next);
    if (looksLikeOAuthCallbackUrl(next) && !auth.manualCompleting) {
      void (async () => {
        const ok = await auth.submitManualCallback(next);
        if (ok) {
          setManualCallbackInput("");
          await invalidateAll();
        }
      })();
    }
  }

  async function handlePasteFromClipboard() {
    const ok = await auth.pasteFromClipboardAndComplete();
    if (ok) {
      setManualCallbackInput("");
      await invalidateAll();
    }
  }

  function handleSaveBrokerUrl() {
    try {
      const normalized = normalizeBrokerUrlInput(brokerUrlDraft);
      setBrokerUrlDraft(normalized);
      patch({ oauthBrokerUrl: normalized });
      toast.show(t.settingsBrokerSaved, { variant: "success" });
    } catch (err) {
      toast.error(formatServerError(err, t));
    }
  }

  function handleSaveCallbackUrl() {
    try {
      const normalized = normalizeCallbackUrlInput(callbackUrlDraft);
      setCallbackUrlDraft(normalized);
      patch({ oauthCallbackUrl: normalized });
      toast.show(t.settingsCallbackSaved, { variant: "success" });
    } catch (err) {
      toast.error(formatServerError(err, t));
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

  const scopes = overview?.scopes ?? [];
  const domains = overview?.domains ?? [];

  return (
    <View style={{ gap: 14 }}>
      <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
        {t.accountsDesc}
      </Text>

      <View
        style={{
          padding: 16,
          borderRadius: 14,
          borderWidth: 1,
          borderColor: g.border,
          backgroundColor: g.paperBg,
          gap: 12,
        }}
      >
        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 14, fontWeight: "700", color: g.textPrimary }}>google</Text>
          <View
            style={{
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: 999,
              backgroundColor: g.docsBlueSoft,
            }}
          >
            <Text style={{ fontSize: 10.5, fontWeight: "700", color: g.docsBlueDark }}>
              {t.accountsOAuthBadge}
            </Text>
          </View>
          <View
            style={{
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: 999,
              backgroundColor: connected
                ? g.isDark
                  ? "#173B26"
                  : "#E6F4EA"
                : g.isDark
                  ? "#3E3010"
                  : "#FEF7E0",
            }}
          >
            <Text
              style={{
                fontSize: 10.5,
                fontWeight: "700",
                color: connected
                  ? g.isDark
                    ? "#81C995"
                    : "#0F9D58"
                  : g.isDark
                    ? "#FDD663"
                    : "#B06000",
              }}
            >
              {connected ? t.accountsConnected : t.accountsDisconnected}
            </Text>
          </View>
          <View
            style={{
              paddingHorizontal: 8,
              paddingVertical: 3,
              borderRadius: 999,
              backgroundColor: g.codeBg,
            }}
          >
            <Text style={{ fontSize: 10.5, fontWeight: "600", color: g.textSecondary }}>
              {t.accountsAuthStrategyLabel}: {strategyLabel}
            </Text>
          </View>
          <View style={{ flex: 1 }} />
          <Pressable
            accessibilityRole="button"
            disabled={testConnectionMutation.isPending}
            onPress={() => testConnectionMutation.mutate()}
            style={[btnStyle, testConnectionMutation.isPending ? { opacity: 0.5 } : null]}
          >
            <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
              {testConnectionMutation.isPending ? t.settingsTesting : t.settingsTestConnection}
            </Text>
          </Pressable>
        </View>

        <View style={{ gap: 4 }}>
          <Text style={{ fontSize: 12, color: g.textSecondary }}>{t.accountsUsedFor}</Text>
          <Text style={{ fontSize: 12, color: g.textSecondary }}>
            <Text style={{ fontWeight: "600", color: g.textPrimary }}>
              {t.accountsDomainsLabel}:{" "}
            </Text>
            {domains.join(", ")}
          </Text>
          <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
            {t.accountsScopesLabel}:
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {scopes.map((scope) => (
              <View
                key={scope}
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 6,
                  backgroundColor: g.codeBg,
                }}
              >
                <Text style={{ fontSize: 10.5, color: g.textSecondary, fontFamily: "monospace" }}>
                  {scope}
                </Text>
              </View>
            ))}
          </View>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
            {t.accountsScopeModeLabel}
          </Text>
          {(["full", "minimal"] as const).map((mode) => {
            const active = settings.values.oauthScopeMode === mode;
            return (
              <Pressable
                key={mode}
                accessibilityRole="button"
                onPress={() => {
                  if (active) return;
                  patch({ oauthScopeMode: mode });
                  toast.show(t.accountsScopeModeSaved, { variant: "success" });
                }}
                style={[
                  btnStyle,
                  active
                    ? { borderColor: g.docsBlue, backgroundColor: g.docsBlueSoft }
                    : null,
                ]}
              >
                <Text
                  style={{
                    fontSize: 11.5,
                    fontWeight: "600",
                    color: active ? g.docsBlueDark : g.textPrimary,
                  }}
                >
                  {mode === "full" ? t.accountsScopeModeFull : t.accountsScopeModeMinimal}
                </Text>
              </Pressable>
            );
          })}
        </View>

        <View style={{ borderTopWidth: 1, borderTopColor: g.border, paddingTop: 10, gap: 8 }}>
          {accounts.length === 0 ? (
            <Text style={{ fontSize: 12.5, color: g.textSecondary }}>{t.accountsNoAccounts}</Text>
          ) : (
            accounts.map((account) => {
              const switching = switchMutation.isPending && switchMutation.variables === account.id;
              const removing = removeMutation.isPending && removeMutation.variables === account.id;
              const editing = editingLabelId === account.id;
              return (
                <View
                  key={account.id}
                  style={{
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: account.active ? g.docsBlue : g.border,
                    backgroundColor: account.active ? g.docsBlueSoft : g.canvasBg,
                    padding: 10,
                    gap: 8,
                  }}
                >
                  <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                    {account.active ? (
                      <View
                        style={{
                          width: 8,
                          height: 8,
                          borderRadius: 4,
                          backgroundColor: g.docsBlue,
                        }}
                      />
                    ) : null}
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
                      {account.email}
                    </Text>
                    {account.label ? (
                      <View
                        style={{
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 999,
                          backgroundColor: g.paperBg,
                          borderWidth: 1,
                          borderColor: g.border,
                        }}
                      >
                        <Text style={{ fontSize: 10.5, color: g.textSecondary }}>
                          {account.label}
                        </Text>
                      </View>
                    ) : null}
                    {account.active ? (
                      <View
                        style={{
                          paddingHorizontal: 7,
                          paddingVertical: 2,
                          borderRadius: 999,
                          backgroundColor: g.isDark ? "#173B26" : "#E6F4EA",
                        }}
                      >
                        <Text
                          style={{
                            fontSize: 10,
                            fontWeight: "700",
                            color: g.isDark ? "#81C995" : "#0F9D58",
                          }}
                        >
                          {t.accountsActive}
                        </Text>
                      </View>
                    ) : null}
                  </View>

                  {editing ? (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                      <TextInput
                        value={labelDraft}
                        onChangeText={setLabelDraft}
                        placeholder={t.accountsLabelPlaceholder}
                        placeholderTextColor={g.textSecondary}
                        style={{ ...inputStyle, flex: 1, minWidth: 140 }}
                      />
                      <Pressable
                        accessibilityRole="button"
                        disabled={labelMutation.isPending}
                        onPress={() =>
                          labelMutation.mutate({ accountId: account.id, label: labelDraft.trim() })
                        }
                        style={primaryBtnStyle}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textOnPrimary }}>
                          {t.accountsSaveLabel}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setEditingLabelId(null)}
                        style={btnStyle}
                      >
                        <Text style={{ fontSize: 11.5, color: g.textPrimary }}>
                          {t.commonCancel}
                        </Text>
                      </Pressable>
                    </View>
                  ) : (
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      {!account.active ? (
                        <Pressable
                          accessibilityRole="button"
                          disabled={switchMutation.isPending}
                          onPress={() => switchMutation.mutate(account.id)}
                          style={btnStyle}
                        >
                          <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.docsBlueDark }}>
                            {switching ? t.accountsSwitching : t.accountsSwitch}
                          </Text>
                        </Pressable>
                      ) : null}
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => {
                          setEditingLabelId(account.id);
                          setLabelDraft(account.label);
                        }}
                        style={btnStyle}
                      >
                        <Text style={{ fontSize: 11.5, color: g.textPrimary }}>
                          {account.label ? t.accountsEditLabel : t.accountsAddLabel}
                        </Text>
                      </Pressable>
                      <Pressable
                        accessibilityRole="button"
                        disabled={removeMutation.isPending}
                        onPress={() => removeMutation.mutate(account.id)}
                        style={[btnStyle, { borderColor: g.googleRed }]}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.googleRed }}>
                          {removing ? t.accountsRemoving : t.accountsRemove}
                        </Text>
                      </Pressable>
                    </View>
                  )}
                </View>
              );
            })
          )}

          <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              onPress={() => void handleOAuthLogin()}
              style={primaryBtnStyle}
            >
              <Icon name="LogIn" size={13} color={g.textOnPrimary} />
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textOnPrimary }}>
                {t.accountsAddAccount}
              </Text>
            </Pressable>
            <Text style={{ fontSize: 11, color: g.textSecondary }}>{t.accountsAddHint}</Text>
          </View>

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
              <Text style={{ fontSize: 12, color: g.textPrimary, fontWeight: "600" }}>
                {auth.waitingSession.strategy === "broker"
                  ? t.authBrokerWaitingTitle
                  : t.settingsOAuthWaiting}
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
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setManualCallbackInput("");
                    auth.cancelLoopback();
                  }}
                  style={btnStyle}
                >
                  <Text style={{ fontSize: 12, color: g.textPrimary }}>{t.authCancelLogin}</Text>
                </Pressable>
              </View>
              {auth.waitingSession.strategy === "broker" ? (
                <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
                  {t.authBrokerWaitingDesc}
                </Text>
              ) : (
                <View style={{ borderTopWidth: 1, borderTopColor: g.border, paddingTop: 8, gap: 6 }}>
                  <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
                    {t.authRemoteHint}
                  </Text>
                  <TextInput
                    value={manualCallbackInput}
                    onChangeText={handleManualCallbackInputChange}
                    placeholder={t.authManualPlaceholder}
                    placeholderTextColor={g.textSecondary}
                    style={{
                      ...inputStyle,
                      minHeight: 56,
                      textAlignVertical: "top",
                      fontFamily: "monospace",
                    }}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={auth.manualCompleting}
                    onPress={() => void handlePasteFromClipboard()}
                    style={[btnStyle, auth.manualCompleting ? { opacity: 0.5 } : null]}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "600", color: g.docsBlueDark }}>
                      {t.authPasteFromClipboard}
                    </Text>
                  </Pressable>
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
              )}
              {auth.loopbackError ? (
                <Text style={{ fontSize: 11.5, color: g.googleRed }}>
                  {formatServerError(auth.loopbackError, t)}
                </Text>
              ) : null}
            </View>
          ) : null}
        </View>
      </View>

      <Pressable
        accessibilityRole="button"
        onPress={() => setShowAdvanced((value) => !value)}
        style={{
          paddingTop: 10,
          paddingBottom: 4,
          borderTopWidth: 1,
          borderTopColor: g.border,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Text style={{ fontSize: 12, color: g.textSecondary, fontWeight: "600", flex: 1 }}>
          {t.accountsAdvancedTitle}
        </Text>
        <Text style={{ fontSize: 12, color: g.textSecondary }}>
          {showAdvanced ? "▾" : "▸"}
        </Text>
      </Pressable>

      {showAdvanced ? (
        <View style={{ gap: 14 }}>
          <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
            {t.accountsAdvancedHint}
          </Text>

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
              {t.settingsBrokerCardTitle}
            </Text>
            <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
              {t.settingsBrokerCardHint}
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                value={brokerUrlDraft}
                onChangeText={setBrokerUrlDraft}
                placeholder={t.settingsBrokerPlaceholder}
                placeholderTextColor={g.textSecondary}
                style={{ ...inputStyle, flex: 1, fontFamily: "monospace" }}
              />
              <Pressable
                accessibilityRole="button"
                onPress={handleSaveBrokerUrl}
                style={btnStyle}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
                  {t.commonSave}
                </Text>
              </Pressable>
            </View>
          </View>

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
              {t.settingsCallbackCardTitle}
            </Text>
            <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
              {t.settingsCallbackCardHint}
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                value={callbackUrlDraft}
                onChangeText={setCallbackUrlDraft}
                placeholder={t.settingsCallbackPlaceholder}
                placeholderTextColor={g.textSecondary}
                style={{ ...inputStyle, flex: 1, fontFamily: "monospace" }}
              />
              <Pressable
                accessibilityRole="button"
                onPress={handleSaveCallbackUrl}
                style={btnStyle}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
                  {t.commonSave}
                </Text>
              </Pressable>
            </View>
          </View>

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
                minHeight: 72,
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
              {t.settingsSectionServiceAccount}
            </Text>
            <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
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
                minHeight: 88,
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
                <Text style={{ fontSize: 12, fontWeight: "600", color: g.textOnPrimary }}>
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
                <Text style={{ fontSize: 12, fontWeight: "600", color: g.docsBlueDark }}>
                  {t.settingsOpenConsole}
                </Text>
              </Pressable>
            </View>
            <View style={{ gap: 6, paddingTop: 6, borderTopWidth: 1, borderTopColor: g.border }}>
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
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
                        saPathDraft.trim() ||
                        "~/.config/google-docs-mcp/service-account.json",
                    });
                    toast.show(t.settingsPathUpdated, { variant: "success" });
                  }}
                  style={btnStyle}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
                    {t.settingsSavePath}
                  </Text>
                </Pressable>
              </View>
            </View>
            {overview?.serviceAccountPresent && overview.serviceAccountEmail ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  void auth.resumeServiceAccountMutation.mutateAsync();
                }}
                style={btnStyle}
              >
                <Text style={{ fontSize: 11.5, color: g.textPrimary }}>
                  {auth.resumeServiceAccountMutation.isPending
                    ? t.settingsResuming
                    : t.settingsResumeAction}
                </Text>
              </Pressable>
            ) : null}
          </View>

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
            <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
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
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.textPrimary }}>
                  {t.commonSave}
                </Text>
              </Pressable>
            </View>
          </View>

          {connected ? (
            <Pressable
              accessibilityRole="button"
              disabled={auth.signOutMutation.isPending}
              onPress={() => auth.signOutMutation.mutate()}
              style={[btnStyle, { borderColor: g.googleRed, alignSelf: "flex-start" }]}
            >
              <Text style={{ fontSize: 12, fontWeight: "600", color: g.googleRed }}>
                {auth.signOutMutation.isPending
                  ? t.settingsSigningOut
                  : t.accountsSignOutCurrent}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
