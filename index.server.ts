import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createGoogleDocsAgentTools } from "./server/agent-tools";
import { GoogleDocsApi } from "./server/google-api";
import { GoogleAuthManager } from "./server/google-auth";
import {
  authStatusRpc,
  commentsRpc,
  createDocRpc,
  createFolderRpc,
  driveAboutRpc,
  fileActionRpc,
  listFilesRpc,
  oauthExchangeRpc,
  oauthLoopbackCancelRpc,
  oauthLoopbackCompleteRpc,
  oauthLoopbackStartRpc,
  oauthLoopbackStatusRpc,
  oauthStartRpc,
  readDocRpc,
  resumeServiceAccountRpc,
  saveCredentialsRpc,
  saveDocRpc,
  saveSheetRpc,
  signOutRpc,
} from "./shared/rpc";
import { DEFAULT_SETTINGS, pluginSettings, type GoogleDocsSettings } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  let currentSettings: GoogleDocsSettings = DEFAULT_SETTINGS;
  const settingsHandle = server.registerSettings(pluginSettings);

  const getSettings = () => currentSettings;
  const auth = new GoogleAuthManager(getSettings);
  const api = new GoogleDocsApi(auth);

  void settingsHandle.read().then((state) => {
    if (state.status === "ready") {
      currentSettings = state.values;
    }
  });

  const unsubSettings = settingsHandle.subscribe((state) => {
    if (state.status === "ready") {
      currentSettings = state.values;
      auth.invalidateCache();
    }
  });

  server.handle(authStatusRpc, ({ forceRefresh }) => auth.getStatus(Boolean(forceRefresh)));
  server.handle(saveCredentialsRpc, ({ kind, jsonText }) => auth.saveCredentials(kind, jsonText));
  server.handle(oauthStartRpc, async () => ({ authUrl: await auth.buildOAuthUrl() }));
  server.handle(oauthExchangeRpc, ({ codeOrUrl }) => auth.exchangeOAuthCode(codeOrUrl));
  server.handle(oauthLoopbackStartRpc, () => auth.startOAuthLoopback());
  server.handle(oauthLoopbackStatusRpc, ({ sessionId }) => auth.getOAuthLoopbackStatus(sessionId));
  server.handle(oauthLoopbackCompleteRpc, ({ sessionId, callbackUrlOrCode }) =>
    auth.completeOAuthLoopbackManual(sessionId, callbackUrlOrCode),
  );
  server.handle(oauthLoopbackCancelRpc, () => {
    auth.cancelOAuthLoopback();
    return { ok: true };
  });
  server.handle(signOutRpc, async () => {
    await auth.signOut();
    return { ok: true, message: "已退出 Google 账号" };
  });
  server.handle(resumeServiceAccountRpc, async () => {
    const resumed = await auth.resumeServiceAccount();
    return {
      ok: true,
      authenticated: true,
      identity: resumed.identity,
      message: `Service Account 已验证 (${resumed.identity})`,
    };
  });

  server.handle(listFilesRpc, (input) => api.listFiles(input));
  server.handle(readDocRpc, ({ documentId }) => api.readDocument(documentId));
  server.handle(saveDocRpc, (input) => api.saveDocument(input));
  server.handle(saveSheetRpc, (input) => api.saveSheet(input));
  server.handle(createDocRpc, (input) =>
    api.createDocument({
      title: input.title,
      fileKind: input.fileKind,
      content: input.content,
      folderId: input.folderId || getSettings().defaultFolderId || undefined,
    }),
  );
  server.handle(commentsRpc, ({ documentId }) => api.listComments(documentId));
  server.handle(driveAboutRpc, () => api.getDriveAbout());
  server.handle(createFolderRpc, (input) => api.createFolder(input));
  server.handle(fileActionRpc, (input) => api.fileAction(input));

  const agentTools = createGoogleDocsAgentTools(api);
  const removeOpenHook = server.addHook("agent.open.before", async ({ request }) => {
    if (request.purpose !== "interactive" || request.background) {
      return;
    }
    if (!getSettings().enableAgentTools) {
      return;
    }
    return { ...request, tools: [...request.tools, ...agentTools] };
  });

  return () => {
    auth.cancelOAuthLoopback();
    unsubSettings();
    removeOpenHook();
  };
}
