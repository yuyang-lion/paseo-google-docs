import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const pluginSettings = defineSettings({
  id: "google-docs",
  scope: "host",
  version: 3,
  schema: z.object({
    serviceAccountPath: z.string().default("~/.config/google-docs-mcp/service-account.json"),
    oauthClientPath: z.string().default("~/.config/google-docs-mcp/oauth-client.json"),
    oauthTokenPath: z.string().default("~/.config/google-docs-mcp/oauth-token.json"),
    defaultFolderId: z.string().default(""),
    enableAgentTools: z.boolean().default(true),
    defaultViewMode: z.enum(["split", "preview", "edit", "native"]).default("split"),
  }),
});

export type GoogleDocsSettings = z.output<typeof pluginSettings.schema>;

export const DEFAULT_SETTINGS: GoogleDocsSettings = pluginSettings.schema.parse({});
