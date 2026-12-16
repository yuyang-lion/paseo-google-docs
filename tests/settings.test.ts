import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS, pluginSettings } from "../shared/settings";

describe("UT-04 settings schema v6", () => {
  it("parses empty object with all v6 defaults", () => {
    const parsed = pluginSettings.schema.parse({});
    expect(pluginSettings.version).toBe(6);
    expect(parsed.uiLanguage).toBe("auto");
    expect(parsed.oauthLoopbackPort).toBe(0);
    expect(parsed.serviceAccountPath).toBe("~/.config/google-docs-mcp/service-account.json");
    expect(parsed.oauthClientPath).toBe("~/.config/google-docs-mcp/oauth-client.json");
    expect(parsed.oauthTokenPath).toBe("~/.config/google-docs-mcp/oauth-token.json");
    expect(parsed.defaultFolderId).toBe("");
    expect(parsed.enableAgentTools).toBe(true);
    expect(parsed.defaultViewMode).toBe("split");
    expect(DEFAULT_SETTINGS).toEqual(parsed);
  });

  it("seamlessly upgrades legacy v3 config without new fields", () => {
    const legacyV3 = {
      serviceAccountPath: "/tmp/sa.json",
      oauthClientPath: "/tmp/oauth-client.json",
      oauthTokenPath: "/tmp/oauth-token.json",
      defaultFolderId: "folder-123",
      enableAgentTools: false,
      defaultViewMode: "edit",
    };
    const parsed = pluginSettings.schema.parse(legacyV3);
    expect(parsed.serviceAccountPath).toBe("/tmp/sa.json");
    expect(parsed.oauthClientPath).toBe("/tmp/oauth-client.json");
    expect(parsed.oauthTokenPath).toBe("/tmp/oauth-token.json");
    expect(parsed.defaultFolderId).toBe("folder-123");
    expect(parsed.enableAgentTools).toBe(false);
    expect(parsed.defaultViewMode).toBe("edit");
    expect(parsed.uiLanguage).toBe("auto");
    expect(parsed.oauthLoopbackPort).toBe(0);
  });

  it("seamlessly upgrades legacy v4 config and strips removed WebView fields", () => {
    const legacyV4 = {
      driveHomeUrl: "https://drive.google.com/drive/folders/abc",
      webviewPartitionMode: "isolated",
      showNavBarByDefault: false,
      interceptDocPopups: false,
      serviceAccountPath: "/tmp/sa4.json",
      oauthClientPath: "/tmp/oauth-client4.json",
      oauthTokenPath: "/tmp/oauth-token4.json",
      defaultFolderId: "folder-456",
      enableAgentTools: true,
      defaultViewMode: "preview",
    };
    const parsed = pluginSettings.schema.parse(legacyV4) as Record<string, unknown>;
    expect(parsed.serviceAccountPath).toBe("/tmp/sa4.json");
    expect(parsed.oauthClientPath).toBe("/tmp/oauth-client4.json");
    expect(parsed.oauthTokenPath).toBe("/tmp/oauth-token4.json");
    expect(parsed.defaultFolderId).toBe("folder-456");
    expect(parsed.enableAgentTools).toBe(true);
    expect(parsed.defaultViewMode).toBe("preview");
    expect(parsed.uiLanguage).toBe("auto");
    expect(parsed.oauthLoopbackPort).toBe(0);
    expect("webviewPartitionMode" in parsed).toBe(false);
    expect("showNavBarByDefault" in parsed).toBe(false);
    expect("interceptDocPopups" in parsed).toBe(false);
    expect("driveHomeUrl" in parsed).toBe(false);
  });

  it("seamlessly upgrades legacy v5 config without i18n or port fields", () => {
    const legacyV5 = {
      serviceAccountPath: "/tmp/sa5.json",
      oauthClientPath: "/tmp/oauth-client5.json",
      oauthTokenPath: "/tmp/oauth-token5.json",
      defaultFolderId: "folder-789",
      enableAgentTools: false,
      defaultViewMode: "split",
    };
    const parsed = pluginSettings.schema.parse(legacyV5);
    expect(parsed.serviceAccountPath).toBe("/tmp/sa5.json");
    expect(parsed.defaultFolderId).toBe("folder-789");
    expect(parsed.enableAgentTools).toBe(false);
    expect(parsed.defaultViewMode).toBe("split");
    expect(parsed.uiLanguage).toBe("auto");
    expect(parsed.oauthLoopbackPort).toBe(0);
  });
});
