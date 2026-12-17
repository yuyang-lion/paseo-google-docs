import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import {
  oauthLoopbackCancelRpc,
  oauthLoopbackCompleteRpc,
  oauthLoopbackStartRpc,
  oauthLoopbackStatusRpc,
  resumeServiceAccountRpc,
  saveCredentialsRpc,
  signOutRpc,
  type OAuthScopeMode,
} from "../shared/rpc";
import { pluginSettings } from "../shared/settings";
import { formatServerError } from "./error-i18n";
import { getStrings, resolveLocale } from "./i18n";
import { openExternal } from "./web";

export interface GoogleAuthFlowSession {
  sessionId: string;
  authUrl: string;
  redirectUri: string;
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
    setWaitingSession(null);
    setLoopbackError(null);
    void cancelLoopbackRpc({}).catch(() => {});
  }

  async function submitManualCallback(rawInput: string): Promise<boolean> {
    const value = rawInput.trim();
    if (!waitingSession || !value) {
      toast.error(t.authToastManualNeedInput);
      return false;
    }
    setManualCompleting(true);
    try {
      const res = await completeLoopbackManualRpc({
        sessionId: waitingSession.sessionId,
        callbackUrlOrCode: value,
      });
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
      setManualCompleting(false);
    }
  }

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
    cancelLoopback,
    saveOAuthClientMutation,
    saveServiceAccountMutation,
    resumeServiceAccountMutation,
    signOutMutation,
  };
}
