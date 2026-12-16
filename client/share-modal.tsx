import { useRpc } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Platform, Pressable, ScrollView, Text, TextInput, View } from "react-native";
import {
  permissionCreateRpc,
  permissionDeleteRpc,
  permissionsListRpc,
  type DriveFile,
  type DrivePermissionRole,
} from "../shared/rpc";
import { formatServerError } from "./error-i18n";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";
import { copyToClipboard } from "./web";

function roleLabel(role: string, t: Strings): string {
  if (role === "owner") return t.shareRoleOwner;
  if (role === "writer") return t.shareRoleEditor;
  if (role === "commenter") return t.shareRoleCommenter;
  if (role === "reader") return t.shareRoleViewer;
  return role;
}

function permissionTypeLabel(type: string, t: Strings): string {
  if (type === "user") return t.shareTypeUser;
  if (type === "anyone") return t.shareTypeAnyone;
  return type;
}

export function ShareModal({
  file,
  g,
  t,
  onClose,
  onShareChanged,
}: {
  file: DriveFile | null;
  g: GooglePalette;
  t: Strings;
  onClose(): void;
  onShareChanged?(): void;
}) {
  const toast = useToast();
  const queryClient = useQueryClient();
  const listPermissions = useRpc(permissionsListRpc);
  const createPermission = useRpc(permissionCreateRpc);
  const deletePermission = useRpc(permissionDeleteRpc);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<DrivePermissionRole>("reader");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const permissionsQuery = useQuery({
    queryKey: ["paseo-gdocs", "permissions", file?.id ?? ""],
    queryFn: () => listPermissions({ fileId: file!.id }),
    enabled: Boolean(file),
  });

  if (!file) return null;

  const permissions = permissionsQuery.data?.permissions ?? [];
  const people = permissions.filter((permission) => permission.type !== "anyone");
  const anyonePermission = permissions.find((permission) => permission.type === "anyone");

  async function refreshPermissions() {
    await queryClient.invalidateQueries({
      queryKey: ["paseo-gdocs", "permissions", file!.id],
    });
    onShareChanged?.();
  }

  async function handleInvite() {
    if (!file || busyKey) return;
    const email = inviteEmail.trim();
    if (!email) {
      toast.error(t["errorCode_ERR_SHARE_EMAIL_REQUIRED"]);
      return;
    }
    setBusyKey("invite");
    try {
      await createPermission({
        fileId: file.id,
        type: "user",
        role: inviteRole,
        emailAddress: email,
      });
      setInviteEmail("");
      toast.show(t.shareInviteSuccess, { variant: "success" });
      await refreshPermissions();
    } catch (err) {
      toast.error(formatServerError(err, t, t.shareActionFailed));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleRemove(permissionId: string) {
    if (!file || busyKey) return;
    setBusyKey(`remove:${permissionId}`);
    try {
      await deletePermission({ fileId: file.id, permissionId });
      toast.show(t.shareRemoveSuccess, { variant: "success" });
      await refreshPermissions();
    } catch (err) {
      toast.error(formatServerError(err, t, t.shareActionFailed));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSetPublicRole(role: DrivePermissionRole | null) {
    if (!file || busyKey) return;
    const current = anyonePermission;
    if (role === null && !current) return;
    if (role !== null && current?.role === role) return;
    setBusyKey("public");
    try {
      if (current) {
        await deletePermission({ fileId: file.id, permissionId: current.id });
      }
      if (role !== null) {
        await createPermission({ fileId: file.id, type: "anyone", role });
        toast.show(t.sharePublicUpdated, { variant: "success" });
      } else {
        toast.show(t.sharePublicClosed, { variant: "success" });
      }
      await refreshPermissions();
    } catch (err) {
      toast.error(formatServerError(err, t, t.shareActionFailed));
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCopyLink() {
    if (!file) return;
    const ok = await copyToClipboard(file.webViewLink);
    if (ok) {
      toast.show(t.browserLinkCopied, { variant: "success" });
    } else {
      toast.error(t.browserCopyLinkFailed);
    }
  }

  const roleOptions: Array<{ id: DrivePermissionRole; label: string }> = [
    { id: "reader", label: t.shareRoleViewer },
    { id: "commenter", label: t.shareRoleCommenter },
    { id: "writer", label: t.shareRoleEditor },
  ];

  const buttonBase = {
    height: 32,
    paddingHorizontal: 12,
    borderRadius: 16,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  };

  return (
    <View
      style={{
        position: "absolute",
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 96,
        backgroundColor: "rgba(0,0,0,0.28)",
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <View
        style={{
          width: "100%",
          maxWidth: 480,
          maxHeight: "86%",
          borderRadius: 16,
          backgroundColor: g.paperBg,
          borderWidth: 1,
          borderColor: g.border,
          overflow: "hidden",
          ...(Platform.OS === "web"
            ? { boxShadow: "0 6px 20px rgba(0,0,0,0.16)" }
            : { elevation: 10 }),
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            paddingHorizontal: 16,
            paddingVertical: 12,
            borderBottomWidth: 1,
            borderBottomColor: g.border,
          }}
        >
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ fontSize: 15, fontWeight: "600", color: g.textPrimary }}>
              {t.shareTitle}
            </Text>
            <Text numberOfLines={1} style={{ fontSize: 11.5, color: g.textSecondary }}>
              {file.name}
            </Text>
          </View>
          <Pressable accessibilityRole="button" onPress={onClose} style={{ padding: 4 }}>
            <Text style={{ fontSize: 16, color: g.textSecondary }}>×</Text>
          </Pressable>
        </View>

        <ScrollView style={{ flexGrow: 0 }} contentContainerStyle={{ padding: 16, gap: 16 }}>
          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
              {t.shareInviteHeading}
            </Text>
            <TextInput
              value={inviteEmail}
              onChangeText={setInviteEmail}
              placeholder={t.shareEmailPlaceholder}
              placeholderTextColor={g.textSecondary}
              style={{
                height: 34,
                borderWidth: 1,
                borderColor: g.border,
                borderRadius: 8,
                backgroundColor: g.inputBg,
                color: g.textPrimary,
                paddingHorizontal: 10,
                fontSize: 12.5,
              }}
            />
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
              {roleOptions.map((role) => {
                const active = inviteRole === role.id;
                return (
                  <Pressable
                    key={role.id}
                    accessibilityRole="button"
                    onPress={() => setInviteRole(role.id)}
                    style={{
                      height: 28,
                      paddingHorizontal: 10,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: active ? g.docsBlue : g.border,
                      backgroundColor: active ? g.docsBlueSoft : "transparent",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: active ? "600" : "400",
                        color: active ? g.docsBlueDark : g.textPrimary,
                      }}
                    >
                      {role.label}
                    </Text>
                  </Pressable>
                );
              })}
              <Pressable
                accessibilityRole="button"
                disabled={!inviteEmail.trim() || busyKey === "invite"}
                onPress={() => void handleInvite()}
                style={{
                  ...buttonBase,
                  marginLeft: "auto",
                  backgroundColor: g.docsBlue,
                  opacity: !inviteEmail.trim() || busyKey === "invite" ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: g.textOnPrimary }}>
                  {busyKey === "invite" ? t.shareInviting : t.shareInviteButton}
                </Text>
              </Pressable>
            </View>
          </View>

          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
              {t.sharePeopleHeading}
            </Text>
            {permissionsQuery.isLoading ? (
              <Text style={{ fontSize: 12, color: g.textSecondary }}>{t.shareLoading}</Text>
            ) : permissionsQuery.isError ? (
              <Text style={{ fontSize: 12, color: g.googleRed }}>
                {permissionsQuery.error
                  ? formatServerError(permissionsQuery.error, t, t.shareActionFailed)
                  : t.shareActionFailed}
              </Text>
            ) : people.length === 0 ? (
              <Text style={{ fontSize: 12, color: g.textSecondary }}>{t.shareEmpty}</Text>
            ) : (
              people.map((permission) => {
                const primary =
                  permission.displayName ||
                  permission.emailAddress ||
                  permissionTypeLabel(permission.type, t) ||
                  t.shareUnknownPerson;
                const secondary =
                  permission.emailAddress && permission.emailAddress !== primary
                    ? permission.emailAddress
                    : permissionTypeLabel(permission.type, t);
                const canRemove = permission.role !== "owner";
                return (
                  <View
                    key={permission.id || `${permission.type}-${permission.emailAddress ?? ""}`}
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      paddingVertical: 6,
                      borderBottomWidth: 1,
                      borderBottomColor: g.border,
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text numberOfLines={1} style={{ fontSize: 12.5, fontWeight: "500", color: g.textPrimary }}>
                        {primary}
                      </Text>
                      <Text numberOfLines={1} style={{ fontSize: 11, color: g.textSecondary }}>
                        {secondary}
                      </Text>
                    </View>
                    <View
                      style={{
                        paddingHorizontal: 8,
                        paddingVertical: 3,
                        borderRadius: 10,
                        backgroundColor: g.canvasBg,
                        borderWidth: 1,
                        borderColor: g.border,
                      }}
                    >
                      <Text style={{ fontSize: 10.5, color: g.textSecondary }}>
                        {roleLabel(permission.role, t)}
                      </Text>
                    </View>
                    {canRemove ? (
                      <Pressable
                        accessibilityRole="button"
                        disabled={Boolean(busyKey)}
                        onPress={() => void handleRemove(permission.id)}
                        style={{ paddingHorizontal: 6, paddingVertical: 4, opacity: busyKey ? 0.5 : 1 }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.googleRed }}>
                          {busyKey === `remove:${permission.id}` ? "..." : t.shareRemove}
                        </Text>
                      </Pressable>
                    ) : null}
                  </View>
                );
              })
            )}
          </View>

          <View style={{ gap: 8 }}>
            <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textPrimary }}>
              {t.sharePublicHeading}
            </Text>
            <Text style={{ fontSize: 12, color: g.textSecondary }}>
              {anyonePermission
                ? `${t.sharePublicAnyone} · ${roleLabel(anyonePermission.role, t)}`
                : t.sharePublicRestricted}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {roleOptions.map((role) => {
                const active = anyonePermission?.role === role.id;
                return (
                  <Pressable
                    key={`public-${role.id}`}
                    accessibilityRole="button"
                    disabled={Boolean(busyKey)}
                    onPress={() => void handleSetPublicRole(role.id)}
                    style={{
                      height: 28,
                      paddingHorizontal: 10,
                      borderRadius: 14,
                      borderWidth: 1,
                      borderColor: active ? g.docsBlue : g.border,
                      backgroundColor: active ? g.docsBlueSoft : "transparent",
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: busyKey ? 0.5 : 1,
                    }}
                  >
                    <Text
                      style={{
                        fontSize: 11.5,
                        fontWeight: active ? "600" : "400",
                        color: active ? g.docsBlueDark : g.textPrimary,
                      }}
                    >
                      {t.sharePublicAnyone}: {role.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                disabled={!anyonePermission || Boolean(busyKey)}
                onPress={() => void handleSetPublicRole(null)}
                style={{
                  ...buttonBase,
                  borderWidth: 1,
                  borderColor: g.border,
                  opacity: !anyonePermission || busyKey ? 0.5 : 1,
                }}
              >
                <Text style={{ fontSize: 11.5, color: g.googleRed }}>{t.sharePublicClose}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleCopyLink()}
                style={{
                  ...buttonBase,
                  marginLeft: "auto",
                  borderWidth: 1,
                  borderColor: g.docsBlue,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.docsBlueDark }}>
                  {t.shareCopyLink}
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </View>
    </View>
  );
}
