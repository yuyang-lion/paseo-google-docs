import type { PluginServerContext } from "@getpaseo/plugin/server";
import { createGoogleDocsAgentTools } from "./server/agent-tools";
import { GoogleDocsApi } from "./server/google-api";
import { GoogleAuthManager } from "./server/google-auth";
import { runHealthCheck } from "./server/health-check";
import {
  accountLabelRpc,
  accountRemoveRpc,
  accountSwitchRpc,
  accountsListRpc,
  addSlideRpc,
  appendDocRpc,
  authStatusRpc,
  commentsRpc,
  createCommentRpc,
  createDocRpc,
  createFolderRpc,
  deleteSlideRpc,
  driveAboutRpc,
  exportFileRpc,
  fileActionRpc,
  healthCheckRpc,
  listFilesRpc,
  moveFileRpc,
  permissionCreateRpc,
  permissionDeleteRpc,
  permissionsListRpc,
  oauthLoopbackCancelRpc,
  oauthLoopbackCompleteRpc,
  oauthLoopbackStartRpc,
  oauthLoopbackStatusRpc,
  previewFileRpc,
  readDocRpc,
  reorderSlideRpc,
  replyCommentRpc,
  revisionsListRpc,
  resumeServiceAccountRpc,
  saveCredentialsRpc,
  saveDocRpc,
  saveSheetRpc,
  saveSlideRpc,
  searchDriveAttachmentsRpc,
  sheetTabActionRpc,
  signOutRpc,
  uploadFileRpc,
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
  server.handle(accountsListRpc, () => auth.getAccountsOverview());
  server.handle(accountSwitchRpc, ({ accountId }) => auth.switchAccount(accountId));
  server.handle(accountLabelRpc, ({ accountId, label }) =>
    auth.setAccountLabel(accountId, label),
  );
  server.handle(accountRemoveRpc, ({ accountId }) => auth.removeAccount(accountId));
  server.handle(oauthLoopbackStartRpc, ({ scopeMode }) =>
    auth.startOAuthLoopback({ scopeMode }),
  );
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
    return { ok: true, message: "Signed out of Google account" };
  });
  server.handle(resumeServiceAccountRpc, async () => {
    const resumed = await auth.resumeServiceAccount();
    return {
      ok: true,
      authenticated: true,
      identity: resumed.identity,
      message: `Service Account verified (${resumed.identity})`,
    };
  });

  server.handle(listFilesRpc, (input) => api.listFiles(input));
  server.handle(readDocRpc, ({ documentId }) => api.readDocument(documentId));
  server.handle(previewFileRpc, ({ documentId }) => api.previewFile(documentId));
  server.handle(exportFileRpc, (input) => api.exportFile(input));
  server.handle(revisionsListRpc, (input) => api.listRevisions(input));
  server.handle(permissionsListRpc, ({ fileId }) => api.listPermissions(fileId));
  server.handle(permissionCreateRpc, (input) => api.createPermission(input));
  server.handle(permissionDeleteRpc, ({ fileId, permissionId }) =>
    api.deletePermission(fileId, permissionId),
  );
  server.handle(saveDocRpc, (input) => api.saveDocument(input));
  server.handle(appendDocRpc, (input) => api.appendDocument(input));
  server.handle(saveSheetRpc, (input) => api.saveSheet(input));
  server.handle(sheetTabActionRpc, (input) => api.sheetTabAction(input));
  server.handle(createDocRpc, (input) =>
    api.createDocument({
      title: input.title,
      fileKind: input.fileKind,
      content: input.content,
      folderId: input.folderId || getSettings().defaultFolderId || undefined,
    }),
  );
  server.handle(commentsRpc, ({ documentId }) => api.listComments(documentId));
  server.handle(createCommentRpc, (input) => api.createComment(input));
  server.handle(replyCommentRpc, (input) => api.replyComment(input));
  server.handle(driveAboutRpc, () => api.getDriveAbout());
  server.handle(createFolderRpc, (input) => api.createFolder(input));
  server.handle(uploadFileRpc, (input) => api.uploadFile(input));
  server.handle(moveFileRpc, (input) => api.moveFile(input));
  server.handle(fileActionRpc, (input) => api.fileAction(input));
  server.handle(saveSlideRpc, (input) => api.saveSlide(input));
  server.handle(addSlideRpc, (input) => api.addSlide(input));
  server.handle(deleteSlideRpc, (input) => api.deleteSlide(input));
  server.handle(reorderSlideRpc, (input) => api.reorderSlide(input));
  server.handle(healthCheckRpc, () => runHealthCheck(auth));
  server.handle(searchDriveAttachmentsRpc, ({ query }) => api.searchDriveAttachments(query));

  const agentTools = createGoogleDocsAgentTools(api, getSettings);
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
