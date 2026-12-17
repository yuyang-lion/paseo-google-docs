import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { Platform } from "react-native";
import {
  oauthLoopbackCancelRpc,
  oauthLoopbackCompleteRpc,
  oauthLoopbackStartRpc,
  oauthLoopbackStatusRpc,
  resumeServiceAccountRpc,
  saveCredentialsRpc,
  signOutRpc,
  type OAuthAuthStrategy,
  type OAuthScopeMode,
} from "../shared/rpc";
import { pluginSettings } from "../shared/settings";
import { formatServerError } from "./error-i18n";
import { getStrings, resolveLocale } from "./i18n";
import { extractMatchingOAuthCallback } from "./oauth-clipboard";
import { openExternal } from "./web";

export interface GoogleAuthFlowSession {
  sessionId: string;
  authUrl: string;
  redirectUri: string;
  strategy: OAuthAuthStrategy;
  state: string;
}

async function readClipboardTextSafe(): Promise<string | null> {
  const globals = globalThis as unknown as {
    navigator?: { clipboard?: { readText?: () => Promise<string> } };
  };
  try {
    const readText = globals.navigator?.clipboard?.readText;
    if (typeof readText !== "function") return null;
    const text = await readText();
    return typeof text === "string" ? text : null;
  } catch {
    return null;
  }
}

export interface GoogleAuthFlowCallbacks {
  onAuthenticated?(info: { identity: string | null; via: "oauth" | "service_account" }): void;
  onSignedOut?(): void;
}

export function useGoogleAuthFlow(callbacks: GoogleAuthFlowCallbacks = {}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const settingsState = useSettings(pluginSettings);
  const locale = resolveLocale(
    settingsState.status === "ready" ? settingsState.values.uiLanguage : "auto",
  );
  const t = getStrings(locale);

  const startLoopbackRpc = useRpc(oauthLoopbackStartRpc);
  const getLoopbackStatusRpc = useRpc(oauthLoopbackStatusRpc);
  const completeLoopbackManualRpc = useRpc(oauthLoopbackCompleteRpc);
  const cancelLoopbackRpc = useRpc(oauthLoopbackCancelRpc);
  const saveCredentials = useRpc(saveCredentialsRpc);
  const resumeServiceAccount = useRpc(resumeServiceAccountRpc);
  const signOut = useRpc(signOutRpc);

  const [waitingSession, setWaitingSession] = useState<GoogleAuthFlowSession | null>(null);
  const [launching, setLaunching] = useState(false);
  const [manualCompleting, setManualCompleting] = useState(false);
  const [loopbackError, setLoopbackError] = useState<string | null>(null);

  const callbacksRef = useRef(callbacks);
  callbacksRef.current = callbacks;
  const tRef = useRef(t);
  tRef.current = t;
  const getStatusRef = useRef(getLoopbackStatusRpc);
  getStatusRef.current = getLoopbackStatusRpc;
  const cancelRef = useRef(cancelLoopbackRpc);
  cancelRef.current = cancelLoopbackRpc;
  const waitingSessionRef = useRef(waitingSession);
  waitingSessionRef.current = waitingSession;
  const manualCompletingRef = useRef(false);
  const autoSubmittedRef = useRef<string | null>(null);

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs"] });
  };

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
              ? `${tRef.current.authToastLoginSuccess}: ${res.identity}`
              : tRef.current.authToastLoginSuccess,
            { variant: "success" },
          );
          callbacksRef.current.onAuthenticated?.({ identity: res.identity, via: "oauth" });
          void invalidateAll();
        } else if (
          res.status === "error" ||
          res.status === "expired" ||
          res.status === "idle"
        ) {
          if (timer !== null) clearInterval(timer);
          timer = null;
          setWaitingSession(null);
          setLoopbackError(
            res.error
              ? formatServerError(res.error, tRef.current, tRef.current.authLoopbackIncomplete)
              : res.status === "expired"
                ? tRef.current.authLoopbackExpired
                : tRef.current.authLoopbackIncomplete,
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

  async function startLoopback(
    scopeMode?: OAuthScopeMode,
  ): Promise<{ ok: boolean; error?: string }> {
    if (launching) return { ok: false };
    setLoopbackError(null);
    setLaunching(true);
    try {
      const res = await startLoopbackRpc(scopeMode ? { scopeMode } : {});
      autoSubmittedRef.current = null;
      setWaitingSession(res);
      await openExternal(res.authUrl);
      return { ok: true };
    } catch (err) {
      const message = formatServerError(err, tRef.current, tRef.current.authLoopbackIncomplete);
      setLoopbackError(message);
      toast.error(message);
      return { ok: false, error: message };
    } finally {
      setLaunching(false);
    }
  }

  function cancelLoopback(): void {
    autoSubmittedRef.current = null;
    setWaitingSession(null);
    setLoopbackError(null);
    void cancelLoopbackRpc({}).catch(() => {});
  }

  async function submitManualCallback(rawInput: string): Promise<boolean> {
    const value = rawInput.trim();
    const session = waitingSessionRef.current;
    if (!session || !value || manualCompletingRef.current) {
      if (!session || !value) toast.error(t.authToastManualNeedInput);
      return false;
    }
    manualCompletingRef.current = true;
    setManualCompleting(true);
    try {
      const res = await completeLoopbackManualRpc({
        sessionId: session.sessionId,
        callbackUrlOrCode: value,
      });
      autoSubmittedRef.current = null;
      setWaitingSession(null);
      setLoopbackError(null);
      toast.show(
        res.identity
          ? `${t.authToastLoginSuccess}: ${res.identity}`
          : t.authToastLoginSuccess,
        { variant: "success" },
      );
      callbacksRef.current.onAuthenticated?.({ identity: res.identity, via: "oauth" });
      await invalidateAll();
      return true;
    } catch (err) {
      const message = formatServerError(err, tRef.current, tRef.current.authLoopbackIncomplete);
      setLoopbackError(message);
      toast.error(message);
      return false;
    } finally {
      manualCompletingRef.current = false;
      setManualCompleting(false);
    }
  }

  async function pasteFromClipboardAndComplete(): Promise<boolean> {
    const session = waitingSessionRef.current;
    if (!session) {
      toast.show(tRef.current.authClipboardNoMatch, { variant: "info" });
      return false;
    }
    const text = await readClipboardTextSafe();
    if (!text) {
      toast.show(tRef.current.authClipboardNoMatch, { variant: "info" });
      return false;
    }
    const matched = extractMatchingOAuthCallback(text, session.state);
    if (!matched) {
      toast.show(tRef.current.authClipboardNoMatch, { variant: "info" });
      return false;
    }
    return submitManualCallback(matched);
  }

  useEffect(() => {
    if (Platform.OS !== "web") return;
    const session = waitingSession;
    if (!session || session.strategy === "broker") return;
    const globals = globalThis as unknown as {
      window?: {
        addEventListener?: (type: string, listener: () => void) => void;
        removeEventListener?: (type: string, listener: () => void) => void;
      };
      document?: {
        visibilityState?: string;
        addEventListener?: (type: string, listener: () => void) => void;
        removeEventListener?: (type: string, listener: () => void) => void;
      };
    };
    const win = globals.window;
    const doc = globals.document;
    if (typeof win?.addEventListener !== "function") return;
    let cancelled = false;

    const tryAutoCapture = async () => {
      if (cancelled) return;
      if (manualCompletingRef.current) return;
      if (autoSubmittedRef.current === session.sessionId) return;
      const text = await readClipboardTextSafe();
      if (cancelled || !text) return;
      const matched = extractMatchingOAuthCallback(text, session.state);
      if (!matched) return;
      if (autoSubmittedRef.current === session.sessionId) return;
      autoSubmittedRef.current = session.sessionId;
      const ok = await submitManualCallback(matched);
      if (!ok) autoSubmittedRef.current = null;
    };

    const onFocus = () => {
      void tryAutoCapture();
    };
    const onVisibility = () => {
      const state = doc?.visibilityState;
      if (!state || state === "visible") void tryAutoCapture();
    };

    win.addEventListener("focus", onFocus);
    doc?.addEventListener?.("visibilitychange", onVisibility);
    return () => {
      cancelled = true;
      win.removeEventListener?.("focus", onFocus);
      doc?.removeEventListener?.("visibilitychange", onVisibility);
    };
  }, [waitingSession?.sessionId, waitingSession?.strategy, waitingSession?.state]);

  const saveOAuthClientMutation = useMutation({
    mutationFn: (jsonText: string) =>
      saveCredentials({ kind: "oauth_client", jsonText: jsonText.trim() }),
    onSuccess: async () => {
      toast.show(t.settingsOAuthClientSaved, { variant: "success" });
      await invalidateAll();
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.settingsSaveOAuthClientFailed));
    },
  });

  const saveServiceAccountMutation = useMutation({
    mutationFn: (jsonText: string) =>
      saveCredentials({ kind: "service_account", jsonText: jsonText.trim() }),
    onSuccess: async (res) => {
      toast.show(
        res.identity ? `${t.settingsSaVerified}: ${res.identity}` : t.settingsSaVerified,
        { variant: "success" },
      );
      await invalidateAll();
      callbacksRef.current.onAuthenticated?.({
        identity: res.identity,
        via: "service_account",
      });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.settingsSaveSaFailed));
    },
  });

  const resumeServiceAccountMutation = useMutation({
    mutationFn: () => resumeServiceAccount({}),
    onSuccess: async (res) => {
      toast.show(
        res.identity ? `${t.settingsSaVerified}: ${res.identity}` : t.settingsSaVerified,
        { variant: "success" },
      );
      await invalidateAll();
      callbacksRef.current.onAuthenticated?.({
        identity: res.identity,
        via: "service_account",
      });
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.settingsResumeFailed));
    },
  });

  const signOutMutation = useMutation({
    mutationFn: () => signOut({}),
    onSuccess: async () => {
      setWaitingSession(null);
      toast.show(t.settingsSignedOut, { variant: "success" });
      await invalidateAll();
      callbacksRef.current.onSignedOut?.();
    },
    onError: (err) => {
      toast.error(formatServerError(err, t, t.settingsSignOutFailed));
    },
  });

  return {
    waitingSession,
    launching,
    manualCompleting,
    loopbackError,
    startLoopback,
    submitManualCallback,
    pasteFromClipboardAndComplete,
    cancelLoopback,
    saveOAuthClientMutation,
    saveServiceAccountMutation,
    resumeServiceAccountMutation,
    signOutMutation,
  };
}
