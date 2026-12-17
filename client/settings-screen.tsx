import {
  useRpc,
  useSettings,
  type PluginSurfaceProps,
  type SettingsState,
} from "@getpaseo/plugin/client";
import { ScrollView } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { accountsListRpc } from "../shared/rpc";
import { pluginSettings, type GoogleDocsSettings } from "../shared/settings";
import { getGooglePalette } from "./google-theme";
import { GoogleDriveLogo } from "./google-icons";
import { getStrings, resolveLocale } from "./i18n";
import { SettingsAccountsTab } from "./settings-accounts-tab";
import { SettingsContextTab } from "./settings-context-tab";
import { SettingsOverviewTab } from "./settings-overview-tab";
import { SettingsPermissionsTab } from "./settings-permissions-tab";
import { SettingsToolsTab } from "./settings-tools-tab";

type ReadySettings = Extract<SettingsState<typeof pluginSettings.schema>, { status: "ready" }>;
type SettingsTabId = "overview" | "accounts" | "tools" | "permissions" | "context";

function SettingsEditor({
  settings,
  theme,
}: {
  settings: ReadySettings;
  theme: PluginSurfaceProps["theme"];
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const locale = resolveLocale(settings.values.uiLanguage);
  const t = useMemo(() => getStrings(locale), [locale]);
  const [activeTab, setActiveTab] = useState<SettingsTabId>("overview");

  const getAccounts = useRpc(accountsListRpc);
  const accountsQuery = useQuery({
    queryKey: ["paseo-gdocs", "accounts"],
    queryFn: () => getAccounts({}),
  });
  const overview = accountsQuery.data;
  const connected =
    overview?.activeMode === "oauth2" || overview?.activeMode === "service_account";

  const patch = useCallback(
    (partial: Partial<GoogleDocsSettings>) => {
      void settings.save({ ...settings.values, ...partial }, settings.revision);
    },
    [settings],
  );

  const tabs: Array<{ id: SettingsTabId; label: string }> = [
    { id: "overview", label: t.tabOverview },
    { id: "accounts", label: t.tabAccounts },
    { id: "tools", label: `${t.tabTools} (12)` },
    { id: "permissions", label: t.tabPermissions },
    { id: "context", label: `${t.tabContext} (1)` },
  ];

  return (
    <View style={{ gap: 16 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          paddingBottom: 12,
          borderBottomWidth: 1,
          borderBottomColor: g.border,
        }}
      >
        <View
          style={{
            width: 42,
            height: 42,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <GoogleDriveLogo size={26} />
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text style={{ fontSize: 17, fontWeight: "700", color: g.textPrimary }}>
            {t.settingsHeaderTitle}
          </Text>
          <Text style={{ fontSize: 12, lineHeight: 17, color: g.textSecondary }}>
            {t.settingsHeaderSubtitle}
          </Text>
        </View>
        <View
          style={{
            paddingHorizontal: 9,
            paddingVertical: 4,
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
            {overview?.activeMode === "service_account"
              ? t.settingsStatusServiceAccount
              : connected
                ? t.settingsStatusConnected
                : t.settingsStatusDisconnected}
          </Text>
        </View>
      </View>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <Pressable
              key={tab.id}
              accessibilityRole="tab"
              onPress={() => setActiveTab(tab.id)}
              style={{
                paddingHorizontal: 13,
                paddingVertical: 7,
                borderRadius: 999,
                borderWidth: 1,
                borderColor: active ? g.docsBlue : g.border,
                backgroundColor: active ? g.docsBlueSoft : g.headerBg,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: active ? "700" : "500",
                  color: active ? g.docsBlueDark : g.textSecondary,
                }}
              >
                {tab.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View>
        {activeTab === "overview" ? (
          <SettingsOverviewTab
            settings={settings}
            g={g}
            t={t}
            patch={patch}
            connected={connected}
          />
        ) : null}
        {activeTab === "accounts" ? (
          <SettingsAccountsTab settings={settings} g={g} t={t} patch={patch} />
        ) : null}
        {activeTab === "tools" ? (
          <SettingsToolsTab settings={settings} g={g} t={t} patch={patch} />
        ) : null}
        {activeTab === "permissions" ? (
          <SettingsPermissionsTab settings={settings} g={g} t={t} patch={patch} />
        ) : null}
        {activeTab === "context" ? <SettingsContextTab g={g} t={t} /> : null}
      </View>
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
      <View style={{ padding: layout.compact ? 14 : 20, maxWidth: 820 }}>
        {settings.status === "ready" ? (
          <SettingsEditor settings={settings} theme={theme} />
        ) : (
          <Text style={{ fontSize: 13, color: g.textSecondary }}>{t.settingsLoading}</Text>
        )}
      </View>
    </ScrollView>
  );
}
