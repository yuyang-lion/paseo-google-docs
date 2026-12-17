import { useRpc } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { Text, View } from "react-native";
import { accountsListRpc } from "../shared/rpc";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";

export function SettingsContextTab({
  g,
  t,
}: {
  g: GooglePalette;
  t: Strings;
}) {
  const getAccounts = useRpc(accountsListRpc);
  const accountsQuery = useQuery({
    queryKey: ["paseo-gdocs", "accounts"],
    queryFn: () => getAccounts({}),
  });
  const overview = accountsQuery.data;
  const connected = overview?.activeMode === "oauth2" || overview?.activeMode === "service_account";
  const activeAccount =
    overview?.accounts.find((account) => account.id === overview.activeAccountId) ?? null;

  const cardStyle = {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: g.border,
    backgroundColor: g.paperBg,
    padding: 13,
    gap: 8,
  };

  return (
    <View style={{ gap: 14 }}>
      <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
        {t.contextProviderDesc}
      </Text>

      <View
        style={{
          ...cardStyle,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Text style={{ fontSize: 14, fontWeight: "600", color: g.textPrimary }}>
            Google Drive
          </Text>
          <View
            style={{
              paddingHorizontal: 7,
              paddingVertical: 2,
              borderRadius: 6,
              backgroundColor: g.codeBg,
            }}
          >
            <Text style={{ fontSize: 11, fontFamily: "monospace", color: g.textSecondary }}>
              @drive
            </Text>
          </View>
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
            {connected ? t.contextReady : t.contextSignInRequired}
          </Text>
        </View>
      </View>

      <View style={cardStyle}>
        <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
          <Text style={{ fontWeight: "600", color: g.textPrimary }}>
            {t.contextActiveAccount}:{" "}
          </Text>
          {activeAccount
            ? `${activeAccount.email}${activeAccount.label ? ` · ${activeAccount.label}` : ""}`
            : t.contextNotSignedIn}
        </Text>
        <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
          <Text style={{ fontWeight: "600", color: g.textPrimary }}>
            {t.contextSupportedTypes}:{" "}
          </Text>
          {t.contextSupportedTypesDesc}
        </Text>
      </View>

      <Text style={{ fontSize: 12, lineHeight: 18, color: g.textSecondary }}>
        {t.contextHint}
      </Text>
    </View>
  );
}
