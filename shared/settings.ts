import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const pluginSettings = defineSettings({
  id: "google-docs",
  scope: "host",
  version: 8,
  schema: z.object({
    // ===== v6：界面语言与远程回环端口 =====
    uiLanguage: z.enum(["auto", "zh-CN", "en"]).default("auto"),
    oauthLoopbackPort: z.number().int().min(0).max(65535).default(0),

    // ===== v7：OAuth Scope 模式与 Agent 读写分级权限 =====
    oauthScopeMode: z.enum(["full", "minimal"]).default("full"),
    permCreate: z.boolean().default(true),
    permEdit: z.boolean().default(true),
    permComment: z.boolean().default(true),
    permShare: z.boolean().default(true),

    // ===== v8：跨端无感 OAuth（Broker 与自定义公网回调） =====
    oauthBrokerUrl: z.string().default(""),
    oauthCallbackUrl: z.string().default(""),

    // ===== 保留兼容：后台 Agent 工具与认证凭证配置 =====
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
