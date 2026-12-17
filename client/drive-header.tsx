import { useToast } from "@getpaseo/plugin/client/ui";
import { useMemo } from "react";
import { Platform, Pressable, Text, TextInput, View } from "react-native";
import type { GoogleAccountSummary } from "../shared/rpc";
import {
  GoogleDriveLogo,
  GoogleNavIcon,
} from "./google-icons";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";

const accountShadow =
  Platform.OS === "web"
    ? { boxShadow: "0 4px 18px rgba(0,0,0,0.18)" }
    : { elevation: 8 };

function driveBg(g: GooglePalette): string {
  return g.isDark ? "#1B1C1E" : "#F8FAFD";
}

export function DriveHeader({
  g,
  t,
  compact,
  searchText,
  onSearchChange,
  onRefresh,
  identityLabel,
  userMenuOpen,
  onToggleUserMenu,
  onOpenSettings,
  onOpenHealthCheck,
  onUploadFile,
  uploadPending,
  signOutPending,
  onSignOut,
  accounts,
  activeAccountId,
  onSwitchAccount,
  switchingAccountId,
}: {
  g: GooglePalette;
  t: Strings;
  compact: boolean;
  searchText: string;
  onSearchChange(value: string): void;
  onRefresh(): void;
  identityLabel: string;
  userMenuOpen: boolean;
  onToggleUserMenu(): void;
  onOpenSettings?: () => void;
  onOpenHealthCheck?: () => void;
  onUploadFile?: () => void;
  uploadPending?: boolean;
  signOutPending: boolean;
  onSignOut(): void;
  accounts?: GoogleAccountSummary[];
  activeAccountId?: string | null;
  onSwitchAccount?(accountId: string): void;
  switchingAccountId?: string | null;
}) {
  const toast = useToast();
  const avatarLetter = useMemo(
    () => identityLabel.trim().charAt(0).toUpperCase() || "G",
    [identityLabel],
  );
  return (
    <View style={{ position: "relative", zIndex: 82, flexShrink: 0 }}>
      <View
        style={{
          height: 58,
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: 14,
          backgroundColor: driveBg(g),
          overflow: "hidden",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <GoogleDriveLogo size={28} />
          <Text
            style={{
              fontSize: 19,
              fontWeight: "400",
              color: g.isDark ? "#E3E3E3" : "#444746",
            }}
          >
            Drive
          </Text>
        </View>

        <View
          style={{
            flex: 1,
            minWidth: 0,
            flexShrink: 1,
            alignItems: "center",
            paddingHorizontal: compact ? 0 : 12,
          }}
        >
          <View
            style={{
              width: "100%",
              maxWidth: 680,
              minWidth: 0,
              height: 42,
              borderRadius: 21,
              backgroundColor: g.isDark ? "#282A2C" : "#E9EEF6",
              flexDirection: "row",
              alignItems: "center",
              paddingHorizontal: 14,
              gap: 8,
            }}
          >
            <GoogleNavIcon name="search" size={18} color={g.textSecondary} />
            <TextInput
              value={searchText}
              onChangeText={onSearchChange}
              placeholder={t.browserSearchPlaceholder}
              placeholderTextColor={g.textSecondary}
              style={{
                flex: 1,
                minWidth: 0,
                fontSize: 13,
                color: g.textPrimary,
                backgroundColor: "transparent",
                paddingVertical: 0,
              }}
            />
            {searchText ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t.browserSearchClear}
                onPress={() => onSearchChange("")}
                style={{ padding: 2 }}
              >
                <Text style={{ fontSize: 14, color: g.textSecondary }}>×</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, flexShrink: 0 }}>
          {onUploadFile ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t.browserUploadFile}
              disabled={Boolean(uploadPending)}
              onPress={onUploadFile}
              style={{
                height: 30,
                paddingHorizontal: compact ? 8 : 10,
                borderRadius: 15,
                borderWidth: 1,
                borderColor: g.border,
                backgroundColor: g.headerBg,
                alignItems: "center",
                justifyContent: "center",
                opacity: uploadPending ? 0.5 : 1,
              }}
            >
              <Text style={{ fontSize: 11.5, fontWeight: "500", color: g.textPrimary }}>
                {uploadPending ? t.browserUploadingFile : compact ? "⇧" : t.browserUploadFile}
              </Text>
            </Pressable>
          ) : null}
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.browserRefresh}
            onPress={onRefresh}
            style={{
              width: 36,
              height: 36,
              borderRadius: 18,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <GoogleNavIcon name="refresh" size={19} color={g.textSecondary} />
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t.browserAccountMenu}
            onPress={onToggleUserMenu}
            style={{
              width: 32,
              height: 32,
              borderRadius: 16,
              backgroundColor: "#5E35B1",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: "#FFFFFF" }}>
              {avatarLetter}
            </Text>
          </Pressable>
        </View>
      </View>

      {userMenuOpen ? (
        <View
          style={{
            position: "absolute",
            top: 54,
            right: 12,
            width: 280,
            borderRadius: 20,
            backgroundColor: g.isDark ? "#282A2C" : "#E9EEF6",
            padding: 16,
            gap: 10,
            ...accountShadow,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 4 }}>
            <View
              style={{
                width: 44,
                height: 44,
                borderRadius: 22,
                backgroundColor: "#5E35B1",
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text style={{ fontSize: 18, fontWeight: "600", color: "#FFFFFF" }}>
                {avatarLetter}
              </Text>
            </View>
            <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
              <Text
                numberOfLines={1}
                style={{ fontSize: 13.5, fontWeight: "500", color: g.textPrimary }}
              >
                {identityLabel}
              </Text>
              <Text style={{ fontSize: 11.5, color: g.textSecondary }}>
                {t.browserAccountLabel}
              </Text>
            </View>
          </View>

          {accounts && accounts.length > 0 ? (
            <View
              style={{
                borderTopWidth: 1,
                borderTopColor: g.border,
                borderBottomWidth: 1,
                borderBottomColor: g.border,
                paddingVertical: 6,
                gap: 2,
              }}
            >
              <Text
                style={{
                  fontSize: 10.5,
                  fontWeight: "600",
                  color: g.textSecondary,
                  paddingHorizontal: 10,
                  paddingVertical: 4,
                  textTransform: "uppercase",
                  letterSpacing: 0.4,
                }}
              >
                {t.browserConnectedAccounts}
              </Text>
              {accounts.map((account) => {
                const isActive = account.id === activeAccountId || account.active;
                const switching = switchingAccountId === account.id;
                return (
                  <Pressable
                    key={account.id}
                    accessibilityRole="button"
                    disabled={!onSwitchAccount || switching}
                    onPress={() => {
                      if (!isActive && onSwitchAccount) onSwitchAccount(account.id);
                    }}
                    style={{
                      minHeight: 36,
                      borderRadius: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 6,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 8,
                      backgroundColor: isActive ? g.docsBlueSoft : "transparent",
                    }}
                  >
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        numberOfLines={1}
                        style={{
                          fontSize: 12,
                          fontWeight: isActive ? "600" : "500",
                          color: g.textPrimary,
                        }}
                      >
                        {account.email}
                      </Text>
                      {account.label ? (
                        <Text style={{ fontSize: 10.5, color: g.textSecondary }}>
                          {account.label}
                        </Text>
                      ) : null}
                    </View>
                    {switching ? (
                      <Text style={{ fontSize: 10.5, color: g.textSecondary }}>
                        {t.browserSwitchingAccount}
                      </Text>
                    ) : isActive ? (
                      <Text style={{ fontSize: 12, fontWeight: "700", color: g.docsBlue }}>
                        ✓
                      </Text>
                    ) : null}
                  </Pressable>
                );
              })}
            </View>
          ) : null}

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (onOpenSettings) {
                onOpenSettings();
              } else {
                onToggleUserMenu();
                toast.show(t.browserOpenSettingsHint, { variant: "info" });
              }
            }}
            style={{
              height: 36,
              borderRadius: 10,
              paddingHorizontal: 10,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
            }}
          >
            <GoogleNavIcon name="menu" size={17} color={g.textSecondary} />
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
              {t.browserSwitchSettings}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            onPress={() => {
              if (onOpenHealthCheck) {
                onOpenHealthCheck();
              } else if (onOpenSettings) {
                onOpenSettings();
              } else {
                onToggleUserMenu();
                toast.show(t.browserOpenSettingsHint, { variant: "info" });
              }
            }}
            style={{
              height: 36,
              borderRadius: 10,
              paddingHorizontal: 10,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
            }}
          >
            <GoogleNavIcon name="refresh" size={17} color={g.textSecondary} />
            <Text style={{ fontSize: 12.5, color: g.textPrimary }}>
              {t.healthMenuEntry}
            </Text>
          </Pressable>

          <Pressable
            accessibilityRole="button"
            disabled={signOutPending}
            onPress={onSignOut}
            style={{
              height: 36,
              borderRadius: 10,
              paddingHorizontal: 10,
              flexDirection: "row",
              alignItems: "center",
              gap: 10,
              opacity: signOutPending ? 0.5 : 1,
            }}
          >
            <GoogleNavIcon name="external" size={17} color={g.googleRed} />
            <Text style={{ fontSize: 12.5, fontWeight: "500", color: g.googleRed }}>
              {signOutPending ? t.browserSigningOut : t.browserSignOut}
            </Text>
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}
