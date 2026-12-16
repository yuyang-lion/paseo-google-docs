import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { GoogleDocsScreen, GoogleDocsWorkspacePanel } from "./client/google-docs-workbench";
import { GoogleDocsSettingsScreen } from "./client/settings-screen";

function GoogleDocsSidebarItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="FileText"
      active={currentScreen?.screenId === "google-docs"}
      onPress={() => openScreen({ screenId: "google-docs" })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({
    id: "google-docs",
    title: "Google Docs",
    Component: GoogleDocsScreen,
  });

  client.addSidebarHeaderItem({
    id: "google-docs",
    title: "Google Docs",
    Component: GoogleDocsSidebarItem,
  });

  client.addWorkspacePanel({
    id: "google-docs",
    title: "Google Docs",
    icon: "FileText",
    locations: ["workspace", "explorer"],
    Component: GoogleDocsWorkspacePanel,
  });

  client.addSettingsScreen({
    id: "google-docs",
    title: "Google Docs",
    icon: "FileText",
    Component: GoogleDocsSettingsScreen,
  });

  client.addCommandCenterItem({
    id: "open-google-docs",
    title: "Open Google Docs",
    icon: "FileText",
    keywords: ["google", "docs", "drive", "document", "文档"],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: "google-docs" });
    },
  });

  client.addCommandCenterItem({
    id: "google-docs-settings",
    title: "Configure Google Docs",
    icon: "Settings2",
    keywords: ["google", "docs", "service account", "oauth", "settings"],
    context: "global",
    onSelect({ openSettings }) {
      openSettings("google-docs");
    },
  });

  client.addSlashCommand({
    name: "gdocs",
    description: "Open the Google Docs viewer & editor inside Paseo",
    argumentHint: "",
    context: "workspace",
    onSubmit({ openPanel }) {
      openPanel("google-docs");
    },
  });

  return () => {};
}
