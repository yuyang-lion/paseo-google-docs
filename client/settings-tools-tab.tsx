import { type SettingsState } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";
import { pluginSettings, type GoogleDocsSettings } from "../shared/settings";
import type { GooglePalette } from "./google-theme";
import type { Strings } from "./i18n";

type ReadySettings = Extract<SettingsState<typeof pluginSettings.schema>, { status: "ready" }>;

type ToolPermission = "read" | "create" | "edit" | "comment" | "share";

const TOOLS: Array<{ name: string; descriptionKey: keyof Strings; permission: ToolPermission }> = [
  { name: "google_docs_list", descriptionKey: "toolsDescList", permission: "read" },
  { name: "google_docs_read", descriptionKey: "toolsDescRead", permission: "read" },
  { name: "google_docs_save", descriptionKey: "toolsDescSave", permission: "edit" },
  { name: "google_docs_append", descriptionKey: "toolsDescAppend", permission: "edit" },
  { name: "google_docs_create", descriptionKey: "toolsDescCreate", permission: "create" },
  { name: "google_docs_comments", descriptionKey: "toolsDescComments", permission: "read" },
  {
    name: "google_docs_comment_add",
    descriptionKey: "toolsDescCommentAdd",
    permission: "comment",
  },
  { name: "google_docs_revisions", descriptionKey: "toolsDescRevisions", permission: "read" },
  { name: "google_sheets_save", descriptionKey: "toolsDescSheetSave", permission: "edit" },
  { name: "google_slides_save", descriptionKey: "toolsDescSlideSave", permission: "edit" },
  { name: "google_slides_add", descriptionKey: "toolsDescSlideAdd", permission: "create" },
  { name: "google_drive_share", descriptionKey: "toolsDescShare", permission: "share" },
];

export function SettingsToolsTab({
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
  const viewModeOptions = [
    { label: t.settingsViewModeSplit, value: "split" },
    { label: t.settingsViewModePreview, value: "preview" },
    { label: t.settingsViewModeEdit, value: "edit" },
    { label: t.settingsViewModeNative, value: "native" },
  ] as const;

  function isAllowed(permission: ToolPermission): boolean {
    if (permission === "read") return true;
    if (permission === "create") return settings.values.permCreate;
    if (permission === "edit") return settings.values.permEdit;
    if (permission === "comment") return settings.values.permComment;
    return settings.values.permShare;
  }

  return (
    <View style={{ gap: 14 }}>
      <SettingsCard>
        <SettingsSwitch
          label={t.settingsEnableAgentToolsLabel}
          hint={t.settingsEnableAgentToolsHint}
          value={settings.values.enableAgentTools}
          disabled={settings.saving}
          onValueChange={(enableAgentTools) => patch({ enableAgentTools })}
        />
        <SettingsSelect
          label={t.settingsDefaultViewModeLabel}
          hint={t.settingsDefaultViewModeHint}
          value={settings.values.defaultViewMode}
          options={[...viewModeOptions]}
          disabled={settings.saving}
          onValueChange={(val) => {
            if (val === "split" || val === "native" || val === "edit" || val === "preview") {
              patch({ defaultViewMode: val });
            }
          }}
        />
      </SettingsCard>

      <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
        {t.toolsDesc}
      </Text>

      <View style={{ gap: 8 }}>
        {TOOLS.map((tool) => {
          const allowed = isAllowed(tool.permission);
          return (
            <View
              key={tool.name}
              style={{
                borderRadius: 11,
                borderWidth: 1,
                borderColor: allowed ? g.border : g.isDark ? "#5C3B12" : "#F9AB00",
                backgroundColor: g.paperBg,
                padding: 11,
                flexDirection: "row",
                alignItems: "center",
                gap: 10,
              }}
            >
              <View style={{ flex: 1, minWidth: 0, gap: 3 }}>
                <View
                  style={{
                    alignSelf: "flex-start",
                    paddingHorizontal: 6,
                    paddingVertical: 2,
                    borderRadius: 5,
                    backgroundColor: g.codeBg,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontFamily: "monospace",
                      color: g.textPrimary,
                    }}
                  >
                    {tool.name}
                  </Text>
                </View>
                <Text style={{ fontSize: 11.5, lineHeight: 17, color: g.textSecondary }}>
                  {t[tool.descriptionKey]}
                </Text>
              </View>
              <View
                style={{
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 999,
                  backgroundColor: allowed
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
                    color: allowed
                      ? g.isDark
                        ? "#81C995"
                        : "#0F9D58"
                      : g.isDark
                        ? "#FDD663"
                        : "#B06000",
                  }}
                >
                  {tool.permission === "read"
                    ? t.toolsReadBuiltIn
                    : allowed
                      ? t.toolsAllowed
                      : t.toolsBlocked}
                </Text>
              </View>
            </View>
          );
        })}
      </View>
    </View>
  );
}
