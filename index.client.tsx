import { defineAttachmentSource } from "@getpaseo/plugin";
import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { searchDriveAttachmentsRpc } from "./shared/rpc";
import { GoogleDrivePanel } from "./client/google-drive-panel";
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
    Component: GoogleDrivePanel,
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
    Component: GoogleDrivePanel,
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

  const removeAttachmentSource = client.addAttachmentSource(
    defineAttachmentSource({
      id: "drive",
      title: "Google Drive",
      icon: "FileText",
      pickerTitle: "Google Drive",
      searchPlaceholder: "Search Google Drive files...",
      search: searchDriveAttachmentsRpc,
    }),
  );

  return () => {
    removeAttachmentSource();
  };
}
