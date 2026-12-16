import {
  useRpc,
  useSettings,
  type PluginSurfaceProps,
  type SettingsState,
} from "@getpaseo/plugin/client";
import {
  Icon,
  ScrollView,
  SettingsAction,
  SettingsCard,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
  TextInput,
  copyText,
  useToast,
} from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import {
  authStatusRpc,
  oauthExchangeRpc,
  oauthStartRpc,
  saveCredentialsRpc,
} from "../shared/rpc";
import { pluginSettings, type GoogleDocsSettings } from "../shared/settings";
import { getGooglePalette } from "./google-theme";
import { openExternal } from "./web";

type ReadySettings = Extract<SettingsState<typeof pluginSettings.schema>, { status: "ready" }>;

const VIEW_MODE_OPTIONS = [
  { label: "双栏分屏编辑与预览（桌面端推荐）", value: "split" },
  { label: "内置阅读预览", value: "preview" },
  { label: "内置纯编辑", value: "edit" },
  { label: "Google 网页嵌入（适用于浏览器版/公开文档）", value: "native" },
] as const;

function SettingsEditor({
  settings,
  theme,
}: {
  settings: ReadySettings;
  theme: PluginSurfaceProps["theme"];
}) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const toast = useToast();
  const queryClient = useQueryClient();

  const getStatus = useRpc(authStatusRpc);
  const saveCredentials = useRpc(saveCredentialsRpc);
  const startOAuth = useRpc(oauthStartRpc);
  const exchangeOAuth = useRpc(oauthExchangeRpc);

  const [saJsonText, setSaJsonText] = useState("");
  const [saPathDraft, setSaPathDraft] = useState(settings.values.serviceAccountPath);
  const [defaultFolderDraft, setDefaultFolderDraft] = useState(settings.values.defaultFolderId);

  const [showOAuth, setShowOAuth] = useState(false);
  const [oauthClientJson, setOauthClientJson] = useState("");
  const [oauthUrl, setOauthUrl] = useState("");
  const [oauthCode, setOauthCode] = useState("");

  const statusQuery = useQuery({
    queryKey: ["paseo-gdocs", "status"],
    queryFn: () => getStatus({}),
  });

  const patch = useCallback(
    (partial: Partial<GoogleDocsSettings>) => {
      void settings.save({ ...settings.values, ...partial }, settings.revision);
    },
    [settings],
  );

  const saveSaMutation = useMutation({
    mutationFn: () => saveCredentials({ kind: "service_account", jsonText: saJsonText.trim() }),
    onSuccess: async (res) => {
      setSaJsonText("");
      toast.show(res.message, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "保存 Service Account JSON 失败");
    },
  });

  const saveOAuthClientMutation = useMutation({
    mutationFn: () => saveCredentials({ kind: "oauth_client", jsonText: oauthClientJson.trim() }),
    onSuccess: async (res) => {
      setOauthClientJson("");
      toast.show(res.message, { variant: "success" });
      const { authUrl } = await startOAuth({});
      setOauthUrl(authUrl);
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "保存 OAuth 客户端配置失败");
    },
  });

  const exchangeOAuthMutation = useMutation({
    mutationFn: () => exchangeOAuth({ codeOrUrl: oauthCode.trim() }),
    onSuccess: async (res) => {
      setOauthCode("");
      toast.show(res.message, { variant: "success" });
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs"] });
    },
    onError: (err) => {
      toast.error(err instanceof Error ? err.message : "OAuth 授权码交换失败");
    },
  });

  const testConnectionMutation = useMutation({
    mutationFn: () => getStatus({ forceRefresh: true }),
    onSuccess: async (res) => {
      await queryClient.invalidateQueries({ queryKey: ["paseo-gdocs", "status"] });
      if (res.authenticated) {
        toast.show(`连接成功：${res.identity ?? res.activeMode}`, { variant: "success" });
      } else {
        toast.error(res.error ?? "尚未配置有效的 Google 凭证");
      }
    },
  });

  const status = statusQuery.data;

  const inputStyle = {
    borderWidth: 1,
    borderColor: g.border,
    borderRadius: 8,
    backgroundColor: g.inputBg,
    color: g.textPrimary,
    paddingHorizontal: 10,
    paddingVertical: 8,
    fontSize: 12.5,
  };

  const btnStyle = {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    gap: 6,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: g.border,
    backgroundColor: g.headerBg,
  };

  const primaryBtnStyle = {
    ...btnStyle,
    borderColor: g.docsBlue,
    backgroundColor: g.docsBlue,
  };

  return (
    <View style={{ gap: 18 }}>
      <SettingsSection title="连接状态 / Connection Status">
        <SettingsCard>
          <SettingsAction
            label={
              status?.authenticated
                ? `已连接（${status.activeMode === "service_account" ? "Service Account 永久免重登" : "OAuth 2.0"}）`
                : "未连接 Google 凭证"
            }
            hint={
              status?.identity
                ? `当前身份：${status.identity}`
                : status?.error || `凭证路径：${settings.values.serviceAccountPath}`
            }
            actionLabel={testConnectionMutation.isPending ? "测试中..." : "测试连接"}
            onPress={() => testConnectionMutation.mutate()}
          />
          {status?.identity && status.activeMode === "service_account" ? (
            <SettingsAction
              label="服务账号共享邮箱"
              hint="在 Google Drive 中将文档或整个项目文件夹共享给这个邮箱，即可在 Paseo 中永久读写。"
              actionLabel="复制邮箱"
              onPress={() => {
                void copyText(status.identity!);
                toast.show("已复制服务账号邮箱", { variant: "success" });
              }}
            />
          ) : null}
        </SettingsCard>
      </SettingsSection>

      <SettingsSection title="方式一（推荐）：Service Account 服务账号 JSON（永不过期）">
        <View
          style={{
            padding: 16,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            gap: 10,
          }}
        >
          <Text style={{ fontSize: 12.5, lineHeight: 19, color: g.textSecondary }}>
            直接粘贴从 Google Cloud Console 下载的 Service Account JSON，插件会以仅本机可读权限（0600）保存到本地路径并立即验证，不会明文上传到同步配置。
          </Text>
          <TextInput
            value={saJsonText}
            onChangeText={setSaJsonText}
            multiline
            placeholder='粘贴完整的 Service Account JSON（包含 "type": "service_account"、"client_email"、"private_key"）...'
            placeholderTextColor={g.textSecondary}
            style={{ ...inputStyle, minHeight: 100, textAlignVertical: "top", fontFamily: "monospace" }}
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              disabled={!saJsonText.trim() || saveSaMutation.isPending}
              onPress={() => saveSaMutation.mutate()}
              style={[
                primaryBtnStyle,
                !saJsonText.trim() || saveSaMutation.isPending ? { opacity: 0.5 } : null,
              ]}
            >
              <Icon name="Check" size={13} color={g.textOnPrimary} />
              <Text style={{ fontSize: 12.5, fontWeight: "600", color: g.textOnPrimary }}>
                {saveSaMutation.isPending ? "验证并保存中..." : "验证并保存 JSON"}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="link"
              onPress={() => void openExternal("https://console.cloud.google.com/iam-admin/serviceaccounts")}
              style={btnStyle}
            >
              <Icon name="ExternalLink" size={13} color={g.docsBlue} />
              <Text style={{ fontSize: 12.5, color: g.docsBlueDark, fontWeight: "600" }}>
                打开 Google Cloud Console
              </Text>
            </Pressable>
          </View>

          <View style={{ gap: 6, paddingTop: 8, borderTopWidth: 1, borderTopColor: g.border }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
              本地 Service Account JSON 路径
            </Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TextInput
                value={saPathDraft}
                onChangeText={setSaPathDraft}
                style={{ ...inputStyle, flex: 1 }}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  patch({ serviceAccountPath: saPathDraft.trim() || "~/.config/google-docs-mcp/service-account.json" });
                  toast.show("已更新凭证路径");
                }}
                style={btnStyle}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>保存路径</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </SettingsSection>

      <SettingsSection title="方式二（可选）：OAuth 2.0 个人账号授权">
        <SettingsCard>
          <SettingsAction
            label="使用个人 Google 账号 OAuth 2.0"
            hint="适合需要访问整个个人 Google Drive 的用户（在 Google Cloud 将同意屏幕发布为生产环境即可免 7 天过期）。"
            actionLabel={showOAuth ? "收起" : "展开配置"}
            onPress={() => setShowOAuth((v) => !v)}
          />
        </SettingsCard>
        {showOAuth ? (
          <View
            style={{
              marginTop: 8,
              padding: 16,
              borderRadius: 12,
              borderWidth: 1,
              borderColor: g.border,
              backgroundColor: g.paperBg,
              gap: 10,
            }}
          >
            <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
              1. 粘贴 OAuth 客户端 JSON（Desktop / Web App）
            </Text>
            <TextInput
              value={oauthClientJson}
              onChangeText={setOauthClientJson}
              multiline
              placeholder="粘贴 credentials.json 内容..."
              placeholderTextColor={g.textSecondary}
              style={{ ...inputStyle, minHeight: 80, textAlignVertical: "top", fontFamily: "monospace" }}
            />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              <Pressable
                accessibilityRole="button"
                disabled={!oauthClientJson.trim() || saveOAuthClientMutation.isPending}
                onPress={() => saveOAuthClientMutation.mutate()}
                style={[
                  primaryBtnStyle,
                  !oauthClientJson.trim() || saveOAuthClientMutation.isPending ? { opacity: 0.5 } : null,
                ]}
              >
                <Text style={{ fontSize: 12, fontWeight: "600", color: g.textOnPrimary }}>
                  保存并生成授权链接
                </Text>
              </Pressable>
              {status?.oauthClientPresent ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={async () => {
                    try {
                      const res = await startOAuth({});
                      setOauthUrl(res.authUrl);
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : "生成链接失败");
                    }
                  }}
                  style={btnStyle}
                >
                  <Text style={{ fontSize: 12, color: g.textPrimary }}>重新生成授权链接</Text>
                </Pressable>
              ) : null}
            </View>

            {oauthUrl ? (
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
                  2. 在浏览器打开授权链接，同意后复制回调地址或 code
                </Text>
                <Pressable
                  accessibilityRole="link"
                  onPress={() => void openExternal(oauthUrl)}
                  style={btnStyle}
                >
                  <Icon name="ExternalLink" size={13} color={g.docsBlue} />
                  <Text style={{ fontSize: 12, color: g.docsBlueDark, fontWeight: "600" }}>
                    打开 Google 授权页面
                  </Text>
                </Pressable>
              </View>
            ) : null}

            <View style={{ gap: 6 }}>
              <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
                3. 粘贴回调 URL 或授权码（code）完成持久化登录
              </Text>
              <View style={{ flexDirection: "row", gap: 8 }}>
                <TextInput
                  value={oauthCode}
                  onChangeText={setOauthCode}
                  placeholder="http://localhost/?code=... 或直接粘贴 code"
                  placeholderTextColor={g.textSecondary}
                  style={{ ...inputStyle, flex: 1 }}
                />
                <Pressable
                  accessibilityRole="button"
                  disabled={!oauthCode.trim() || exchangeOAuthMutation.isPending}
                  onPress={() => exchangeOAuthMutation.mutate()}
                  style={[
                    primaryBtnStyle,
                    !oauthCode.trim() || exchangeOAuthMutation.isPending ? { opacity: 0.5 } : null,
                  ]}
                >
                  <Text style={{ fontSize: 12, fontWeight: "600", color: g.textOnPrimary }}>
                    完成授权
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>
        ) : null}
      </SettingsSection>

      <SettingsSection title="工作台与 Agent 集成">
        <SettingsCard>
          <SettingsSwitch
            label="为所有 Paseo Agent 自动挂载 Google Docs 工具"
            hint="开启后，所有对话中的 Agent 都可直接调用 google_docs_list / read / save / create / comments 工具。"
            value={settings.values.enableAgentTools}
            disabled={settings.saving}
            onValueChange={(enableAgentTools) => patch({ enableAgentTools })}
          />
          <SettingsSelect
            label="打开文档默认模式"
            hint="选择点击文档后默认进入阅读预览还是在线编辑模式。"
            value={settings.values.defaultViewMode}
            options={[...VIEW_MODE_OPTIONS]}
            disabled={settings.saving}
            onValueChange={(val) => {
              if (val === "split" || val === "native" || val === "edit" || val === "preview") {
                patch({ defaultViewMode: val });
              }
            }}
          />
        </SettingsCard>

        <View
          style={{
            marginTop: 8,
            padding: 14,
            borderRadius: 12,
            borderWidth: 1,
            borderColor: g.border,
            backgroundColor: g.paperBg,
            gap: 6,
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>
            默认新建文档文件夹 ID（可选）
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <TextInput
              value={defaultFolderDraft}
              onChangeText={setDefaultFolderDraft}
              placeholder="留空则默认使用当前选中的共享文件夹"
              placeholderTextColor={g.textSecondary}
              style={{ ...inputStyle, flex: 1 }}
            />
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                patch({ defaultFolderId: defaultFolderDraft.trim() });
                toast.show("已保存默认文件夹 ID");
              }}
              style={btnStyle}
            >
              <Text style={{ fontSize: 12, fontWeight: "600", color: g.textPrimary }}>保存</Text>
            </Pressable>
          </View>
        </View>
      </SettingsSection>
    </View>
  );
}

export function GoogleDocsSettingsScreen({ theme, layout }: PluginSurfaceProps) {
  const g = useMemo(() => getGooglePalette(theme), [theme]);
  const settings = useSettings(pluginSettings);

  return (
    <ScrollView style={{ flex: 1, backgroundColor: g.canvasBg }}>
      <View style={{ padding: layout.compact ? 14 : 20, maxWidth: 760 }}>
        {settings.status === "ready" ? (
          <SettingsEditor settings={settings} theme={theme} />
        ) : (
          <Text style={{ fontSize: 13, color: g.textSecondary }}>正在加载插件设置...</Text>
        )}
      </View>
    </ScrollView>
  );
}
