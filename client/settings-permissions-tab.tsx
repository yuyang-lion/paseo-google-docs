import { type SettingsState } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { pluginSettings, type GoogleDocsSettings } from "../shared/settings";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";

type ReadySettings = Extract<SettingsState<typeof pluginSettings.schema>, { status: "ready" }>;
export type PermissionSettingKey = "permCreate" | "permEdit" | "permComment" | "permShare";

export function SettingsPermissionsTab({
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

  const groups: Array<{
    key: PermissionSettingKey;
    title: string;
    desc: string;
    toolCount: number;
  }> = [
    { key: "permCreate", title: t.permissionsCreateTitle, desc: t.permissionsCreateDesc, toolCount: 2 },
    { key: "permEdit", title: t.permissionsEditTitle, desc: t.permissionsEditDesc, toolCount: 4 },
    {
      key: "permComment",
      title: t.permissionsCommentTitle,
      desc: t.permissionsCommentDesc,
      toolCount: 1,
    },
    { key: "permShare", title: t.permissionsShareTitle, desc: t.permissionsShareDesc, toolCount: 1 },
  ];

  const allowed = groups.filter((group) => settings.values[group.key]);
  const revoked = groups.filter((group) => !settings.values[group.key]);

  function toggle(key: PermissionSettingKey, value: boolean) {
    patch({ [key]: value } as Partial<GoogleDocsSettings>);
    toast.show(value ? t.permissionsAllowedToast : t.permissionsRevokedToast, {
      variant: value ? "success" : "info",
    });
  }

  const cardStyle = {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: g.border,
    backgroundColor: g.paperBg,
    padding: 12,
    gap: 4,
  };

  return (
    <View style={{ gap: 14 }}>
      <Text style={{ fontSize: 12.5, fontWeight: "700", color: g.textSecondary }}>
        {t.permissionsAllowedTitle}
      </Text>
      {allowed.length === 0 ? (
        <View style={cardStyle}>
          <Text style={{ fontSize: 12.5, color: g.textSecondary }}>
            {t.permissionsStrictReadOnly}
          </Text>
        </View>
      ) : (
        <View style={{ gap: 8 }}>
          {allowed.map((group) => (
            <View key={group.key} style={cardStyle}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                  <Text style={{ fontSize: 13, fontWeight: "600", color: g.textPrimary }}>
                    {group.title}
                  </Text>
                  <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
                    {group.desc}
                  </Text>
                </View>
                <Text style={{ fontSize: 10.5, color: g.textSecondary }}>
                  {t.permissionsToolsCount.replace("{count}", String(group.toolCount))}
                </Text>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t.permissionsRevokeHint}
                  onPress={() => toggle(group.key, false)}
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    borderWidth: 1,
                    borderColor: g.border,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: g.canvasBg,
                  }}
                >
                  <Text style={{ fontSize: 14, lineHeight: 16, color: g.googleRed }}>×</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}

      {revoked.length > 0 ? (
        <>
          <Text style={{ fontSize: 12.5, fontWeight: "700", color: g.textSecondary }}>
            {t.permissionsRevokedTitle}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {revoked.map((group) => (
              <Pressable
                key={group.key}
                accessibilityRole="button"
                onPress={() => toggle(group.key, true)}
                style={{
                  paddingHorizontal: 11,
                  paddingVertical: 6,
                  borderRadius: 999,
                  borderWidth: 1,
                  borderColor: g.border,
                  backgroundColor: g.headerBg,
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: g.docsBlueDark }}>
                  + {t.permissionsReallow}: {group.title}
                </Text>
              </Pressable>
            ))}
          </View>
        </>
      ) : null}

      <Text style={{ fontSize: 12.5, fontWeight: "700", color: g.textSecondary }}>
        {t.permissionsIncludedTitle}
      </Text>
      <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
        {t.permissionsIncludedDesc}
      </Text>
      <View style={cardStyle}>
        <Text style={{ fontSize: 13, fontWeight: "600", color: g.textPrimary }}>
          {t.permissionsReadTitle}
        </Text>
        <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
          {t.permissionsReadDesc}
        </Text>
      </View>
    </View>
  );
}
