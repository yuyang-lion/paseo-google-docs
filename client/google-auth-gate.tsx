import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { Icon, TextInput, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation } from "@tanstack/react-query";
import { createElement, useEffect, useMemo, useRef, useState, type ReactElement } from "react";
import { Pressable, ScrollView, Text, View } from "react-native";
import {
  oauthLoopbackCancelRpc,
  oauthLoopbackCompleteRpc,
  oauthLoopbackStartRpc,
  oauthLoopbackStatusRpc,
  resumeServiceAccountRpc,
  saveCredentialsRpc,
} from "../shared/rpc";
import { pluginSettings } from "../shared/settings";
import { getGooglePalette } from "./google-theme";
import { getStrings, resolveLocale } from "./i18n";
import { isWebPlatform, openExternal } from "./web";

const domEl = createElement as unknown as (
  tag: string,
  props: Record<string, unknown>,
  ...children: unknown[]
) => ReactElement;

export interface GoogleDriveAuthStatusView {
  authenticated: boolean;
  activeMode: "service_account" | "oauth2" | "unconfigured" | "error";
  identity: string | null;
  serviceAccountPath: string;
  serviceAccountPresent: boolean;
  oauthClientPresent: boolean;
  oauthTokenPresent: boolean;
  error: string | null;
}

function GoogleGLogo() {
  if (!isWebPlatform) {
    return (
      <View
        style={{
          width: 48,
          height: 48,
          borderRadius: 24,
          borderWidth: 1,
          borderColor: "#E0E3E7",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#FFFFFF",
        }}
      >
        <Text style={{ fontSize: 26, fontWeight: "700", color: "#4285F4" }}>G</Text>
      </View>
    );
  }
  return domEl(
    "svg",
    {
      width: 48,
      height: 48,
      viewBox: "0 0 48 48",
      "aria-hidden": "true",
      style: { display: "block" },
    },
    domEl("path", {
      fill: "#EA4335",
      d: "M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z",
    }),
    domEl("path", {
      fill: "#4285F4",
      d: "M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z",
    }),
    domEl("path", {
      fill: "#FBBC05",
      d: "M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z",
    }),
    domEl("path", {
      fill: "#34A853",
      d: "M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z",
    }),
  );
}

export function GoogleAuthGate({
  theme,
  layout,
  status,
  onAuthenticated,
}: {
  theme: PluginSurfaceProps["theme"];
  layout?: PluginSurfaceProps["layout"];
  status: GoogleDriveAuthStatusView;
  onAuthenticated(): void;
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const toast = useToast();
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = useMemo(() => getStrings(locale), [locale]);

  const startLoopback = useRpc(oauthLoopbackStartRpc);
  const getLoopbackStatus = useRpc(oauthLoopbackStatusRpc);
  const completeLoopbackManual = useRpc(oauthLoopbackCompleteRpc);
  const cancelLoopback = useRpc(oauthLoopbackCancelRpc);
  const saveCredentials = useRpc(saveCredentialsRpc);
  const resumeServiceAccount = useRpc(resumeServiceAccountRpc);

  const [waitingSession, setWaitingSession] = useState<{
    sessionId: string;
    authUrl: string;
    redirectUri: string;
  } | null>(null);
  const [launching, setLaunching] = useState(false);
  const [loopbackError, setLoopbackError] = useState<string | null>(null);
  const [manualCallbackInput, setManualCallbackInput] = useState("");
  const [manualCompleting, setManualCompleting] = useState(false);
  const [showClientSetup, setShowClientSetup] = useState(false);
  const [clientJson, setClientJson] = useState("");
  const [showServiceAccount, setShowServiceAccount] = useState(false);
  const [saJson, setSaJson] = useState("");

  const getStatusRef = useRef(getLoopbackStatus);
  getStatusRef.current = getLoopbackStatus;
  const cancelRef = useRef(cancelLoopback);
  cancelRef.current = cancelLoopback;
  const waitingSessionRef = useRef(waitingSession);
  waitingSessionRef.current = waitingSession;

  async function beginLoopback() {
    if (launching) return;
    setLoopbackError(null);
    setLaunching(true);
    try {
      const res = await startLoopback({});
      setWaitingSession(res);
      await openExternal(res.authUrl);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLoopbackError(message);
      if (/oauth client|invalid oauth client|credentials/i.test(message)) {
        setShowClientSetup(true);
      }
      toast.error(message);
    } finally {
      setLaunching(false);
    }
  }

  function handlePrimaryLogin() {
    if (!status.oauthClientPresent) {
      setShowClientSetup(true);
      toast.show(t.authToastClientNeeded, { variant: "info" });
      return;
    }
    void beginLoopback();
  }

  const saveClientMutation = useMutation({
    mutationFn: () => saveCredentials({ kind: "oauth_client", jsonText: clientJson.trim() }),
    onSuccess: () => {
      setClientJson("");
      setShowClientSetup(false);
      toast.show(t.authToastClientSaved, { variant: "success" });
      void beginLoopback();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t.authToastClientSaveFailed);
    },
  });

  const saveSaMutation = useMutation({
    mutationFn: () => saveCredentials({ kind: "service_account", jsonText: saJson.trim() }),
    onSuccess: (res) => {
      setSaJson("");
      toast.show(res.message, { variant: "success" });
      onAuthenticated();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t.authToastSaSaveFailed);
    },
  });

  const resumeSaMutation = useMutation({
    mutationFn: () => resumeServiceAccount({}),
    onSuccess: (res) => {
      toast.show(res.message, { variant: "success" });
      onAuthenticated();
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : t.authToastSaVerifyFailed);
    },
  });

  useEffect(() => {
    if (!waitingSession) return;
    let cancelled = false;
    let timer: ReturnType<typeof setInterval> | null = null;

    const poll = async () => {
      try {
        const res = await getStatusRef.current({ sessionId: waitingSession.sessionId });
        if (cancelled) return;
        if (res.status === "completed") {
          if (timer !== null) clearInterval(timer);
          timer = null;
          setWaitingSession(null);
          setLoopbackError(null);
          toast.show(
            res.identity
              ? `${t.authToastLoginSuccess}: ${res.identity}`
              : t.authToastLoginSuccess,
            { variant: "success" },
          );
          onAuthenticated();
        } else if (res.status === "error" || res.status === "expired" || res.status === "idle") {
          if (timer !== null) clearInterval(timer);
          timer = null;
          setWaitingSession(null);
          setLoopbackError(
            res.error ||
              (res.status === "expired" ? t.authLoopbackExpired : t.authLoopbackIncomplete),
          );
        }
      } catch {
        // Keep polling; transient RPC failures should not abort a pending login.
      }
    };

    timer = setInterval(() => {
      void poll();
    }, 1000);
    void poll();

    return () => {
      cancelled = true;
      if (timer !== null) clearInterval(timer);
    };
  }, [waitingSession?.sessionId]);

  useEffect(() => {
    return () => {
      if (waitingSessionRef.current) {
        void cancelRef.current({}).catch(() => {});
      }
    };
  }, []);

  function handleCancelLoopback() {
    setWaitingSession(null);
    setLoopbackError(null);
    setManualCallbackInput("");
    void cancelLoopback({}).catch(() => {});
  }

  async function handleSubmitManualCallback() {
    if (!waitingSession || manualCompleting) return;
    const value = manualCallbackInput.trim();
    if (!value) {
      toast.error(t.authToastManualNeedInput);
      return;
    }
    setManualCompleting(true);
    try {
      const res = await completeLoopbackManual({
        sessionId: waitingSession.sessionId,
        callbackUrlOrCode: value,
      });
      setManualCallbackInput("");
      setWaitingSession(null);
      setLoopbackError(null);
      toast.show(
        res.identity
          ? `${t.authToastLoginSuccess}: ${res.identity}`
          : t.authToastLoginSuccess,
        { variant: "success" },
      );
      onAuthenticated();
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      setLoopbackError(message);
      toast.error(message);
    } finally {
      setManualCompleting(false);
    }
  }

  const compact = Boolean(layout?.compact);
  const inputStyle = {
    borderWidth: 1,
    borderColor: g.border,
    borderRadius: 10,
    backgroundColor: g.inputBg,
    color: g.textPrimary,
    paddingHorizontal: 12,
    paddingVertical: 9,
    fontSize: 12.5,
  };
  const primaryBlue = g.isDark ? g.docsBlue : "#0B57D0";
  const onPrimaryBlue = g.isDark ? "#062E6F" : "#FFFFFF";

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: compact ? g.canvasBg : g.paperBg }}
      contentContainerStyle={{
        flexGrow: 1,
        alignItems: "center",
        justifyContent: "center",
        padding: compact ? 16 : 24,
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 448,
          backgroundColor: g.paperBg,
          borderRadius: compact ? 24 : 0,
          borderWidth: compact ? 1 : 0,
          borderColor: g.border,
          padding: compact ? 22 : 30,
          gap: 16,
          alignItems: "center",
        }}
      >
        <GoogleGLogo />
        <View style={{ alignItems: "center", gap: 6 }}>
          <Text style={{ fontSize: 22, fontWeight: "600", color: g.textPrimary, textAlign: "center" }}>
            {t.authTitle}
          </Text>
          <Text
            style={{
              fontSize: 13,
              lineHeight: 19,
              color: g.textSecondary,
              textAlign: "center",
            }}
          >
            {t.authSubtitle}
          </Text>
        </View>

        {waitingSession ? (
          <View
            style={{
              width: "100%",
              borderRadius: 14,
              borderWidth: 1,
              borderColor: g.border,
              backgroundColor: g.canvasBg,
              padding: 16,
              gap: 10,
              alignItems: "center",
            }}
          >
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: g.textPrimary, textAlign: "center" }}>
              {t.authWaitingTitle}
            </Text>
            <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary, textAlign: "center" }}>
              {t.authWaitingDesc}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center" }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void openExternal(waitingSession.authUrl)}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  borderWidth: 1,
                  borderColor: g.border,
                  backgroundColor: g.headerBg,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: g.docsBlueDark }}>
                  {t.authReopenBrowser}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={handleCancelLoopback}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  borderWidth: 1,
                  borderColor: g.border,
                  backgroundColor: g.headerBg,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Text style={{ fontSize: 12, color: g.textSecondary }}>{t.authCancelLogin}</Text>
              </Pressable>
            </View>

            <View
              style={{
                width: "100%",
                borderTopWidth: 1,
                borderTopColor: g.border,
                paddingTop: 10,
                gap: 8,
              }}
            >
              <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
                {t.authRemoteHint}
              </Text>
              <TextInput
                value={manualCallbackInput}
                onChangeText={setManualCallbackInput}
                placeholder={t.authManualPlaceholder}
                placeholderTextColor={g.textSecondary}
                style={{
                  ...inputStyle,
                  minHeight: 60,
                  textAlignVertical: "top",
                  fontFamily: "monospace",
                }}
              />
              <Pressable
                accessibilityRole="button"
                disabled={!manualCallbackInput.trim() || manualCompleting}
                onPress={() => void handleSubmitManualCallback()}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  backgroundColor: primaryBlue,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: !manualCallbackInput.trim() || manualCompleting ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: onPrimaryBlue }}>
                  {manualCompleting ? t.authManualSubmitting : t.authManualSubmit}
                </Text>
              </Pressable>
            </View>
          </View>
        ) : (
          <Pressable
            accessibilityRole="button"
            disabled={launching}
            onPress={handlePrimaryLogin}
            style={{
              width: "100%",
              height: 42,
              borderRadius: 21,
              backgroundColor: primaryBlue,
              alignItems: "center",
              justifyContent: "center",
              opacity: launching ? 0.6 : 1,
            }}
          >
            <Text style={{ fontSize: 14, fontWeight: "600", color: onPrimaryBlue }}>
              {launching ? t.authLaunching : t.authLogin}
            </Text>
          </Pressable>
        )}

        {loopbackError ? (
          <Text style={{ fontSize: 12, lineHeight: 18, color: g.googleRed, textAlign: "center" }}>
            {loopbackError}
          </Text>
        ) : null}

        {status.error && !loopbackError ? (
          <Text style={{ fontSize: 12, lineHeight: 18, color: g.googleRed, textAlign: "center" }}>
            {t.authCurrentCredError}{status.error}
          </Text>
        ) : null}

        {showClientSetup ? (
          <View
            style={{
              width: "100%",
              borderRadius: 14,
              borderWidth: 1,
              borderColor: g.border,
              backgroundColor: g.paperBg,
              padding: 14,
              gap: 8,
            }}
          >
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
              {t.authClientSetupTitle}
            </Text>
            <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary }}>
              {t.authStep1}
            </Text>
            <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary }}>
              {t.authStep2}
            </Text>
            <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary }}>
              {t.authStep3}
            </Text>
            <Pressable
              accessibilityRole="link"
              onPress={() =>
                void openExternal("https://console.cloud.google.com/apis/credentials")
              }
              style={{
                height: 34,
                paddingHorizontal: 14,
                borderRadius: 17,
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.headerBg,
                alignItems: "center",
                justifyContent: "center",
                flexDirection: "row",
                gap: 6,
                alignSelf: "flex-start",
              }}
            >
              <Icon name="ExternalLink" size={13} color={g.docsBlue} />
              <Text style={{ fontSize: 12, fontWeight: "600", color: g.docsBlueDark }}>
                {t.authOpenCredentialsConsole}
              </Text>
            </Pressable>
            <TextInput
              value={clientJson}
              onChangeText={setClientJson}
              multiline
              placeholder={t.authClientPlaceholder}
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
                disabled={!clientJson.trim() || saveClientMutation.isPending}
                onPress={() => saveClientMutation.mutate()}
                style={{
                  height: 34,
                  paddingHorizontal: 14,
                  borderRadius: 17,
                  backgroundColor: primaryBlue,
                  alignItems: "center",
                  justifyContent: "center",
                  opacity: !clientJson.trim() || saveClientMutation.isPending ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: onPrimaryBlue }}>
                  {saveClientMutation.isPending ? t.commonSaving : t.authSaveAndContinue}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setShowClientSetup(false)}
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
                <Text style={{ fontSize: 12, color: g.textSecondary }}>{t.commonCancel}</Text>
              </Pressable>
            </View>
          </View>
        ) : status.oauthClientPresent ? (
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowClientSetup(true)}
            style={{ paddingVertical: 2 }}
          >
            <Text style={{ fontSize: 11.5, color: g.textSecondary }}>
              {t.authReconfigureClient}
            </Text>
          </Pressable>
        ) : null}

        <View style={{ width: "100%", borderTopWidth: 1, borderTopColor: g.border, paddingTop: 12, gap: 8 }}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setShowServiceAccount((value) => !value)}
            style={{ alignItems: "center", paddingVertical: 2 }}
          >
            <Text style={{ fontSize: 12, color: g.textSecondary, fontWeight: "500" }}>
              {showServiceAccount ? "▴" : "▾"} {t.authSaToggle}
            </Text>
          </Pressable>

          {showServiceAccount ? (
            <View style={{ gap: 8 }}>
              {status.serviceAccountPresent ? (
                <>
                  <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
                    {t.authSaDetectedPrefix}{status.serviceAccountPath}
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    disabled={resumeSaMutation.isPending}
                    onPress={() => resumeSaMutation.mutate()}
                    style={{
                      height: 36,
                      borderRadius: 18,
                      borderWidth: 1,
                      borderColor: g.docsBlue,
                      backgroundColor: g.docsBlueSoft,
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: resumeSaMutation.isPending ? 0.5 : 1,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.docsBlueDark }}>
                      {resumeSaMutation.isPending ? t.authSaVerifying : t.authSaOneClick}
                    </Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
                    {t.authSaPasteGuide}
                  </Text>
                  <TextInput
                    value={saJson}
                    onChangeText={setSaJson}
                    multiline
                    placeholder={t.authSaPlaceholder}
                    placeholderTextColor={g.textSecondary}
                    style={{
                      ...inputStyle,
                      minHeight: 72,
                      textAlignVertical: "top",
                      fontFamily: "monospace",
                    }}
                  />
                  <Pressable
                    accessibilityRole="button"
                    disabled={!saJson.trim() || saveSaMutation.isPending}
                    onPress={() => saveSaMutation.mutate()}
                    style={{
                      height: 36,
                      borderRadius: 18,
                      borderWidth: 1,
                      borderColor: g.docsBlue,
                      backgroundColor: g.docsBlueSoft,
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: !saJson.trim() || saveSaMutation.isPending ? 0.5 : 1,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.docsBlueDark }}>
                      {saveSaMutation.isPending ? t.authSaVerifyingLogin : t.authSaVerifyLogin}
                    </Text>
                  </Pressable>
                </>
              )}
            </View>
          ) : null}
        </View>

        <Text
          style={{
            fontSize: 10.5,
            lineHeight: 16,
            color: g.textSecondary,
            textAlign: "center",
          }}
        >
          {t.authPrivacyNote}
        </Text>
      </View>
    </ScrollView>
  );
}
