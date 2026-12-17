# Paseo Google Docs OAuth Broker (Reference Implementation)

零运行时依赖、平台无关的参考级 OAuth Broker。Broker 仅在内存中暂存一次性授权 ticket / code，**永不落盘或转发保存任何用户 Token**，也不向插件下发 `client_secret`。

A zero-runtime-dependency reference OAuth Broker. It only keeps short-lived one-time tickets/codes in memory, never stores user tokens, and never exposes `client_secret` to the plugin.

## 接口 / Endpoints

- `GET /health` → `200 { ok: true, service: "paseo-google-docs-oauth-broker" }`
- `POST /v1/google/ticket` → 签发 5 分钟一次性 ticket 与 Google 授权 URL
- `GET /v1/google/callback` → 接收 Google 回调，展示 Material 3 双语 `✓ 登录成功 / ⚠️ 认证未完成` 页面
- `POST /v1/google/claim` → 插件使用 `ticketId + ticketSecret + codeVerifier` 单次领取 Token（ticket 消费即毁）
- `POST /v1/google/refresh` → 无状态刷新 Access Token

## Google Cloud Console 配置

1. 创建 OAuth 2.0 Client（Web application）。
2. 在 **Authorized redirect URIs** 添加：`https://<your-broker-domain>/v1/google/callback`。
3. 配置 OAuth consent screen；个人/测试阶段将测试账号加入 Test users。
4. 在 Paseo 插件「Google Docs → Settings → Accounts → 高级选项」填入 `https://<your-broker-domain>`。

## Cloudflare Workers 部署

```bash
cp broker/wrangler.toml.example wrangler.toml
# 编辑 wrangler.toml 的 BROKER_PUBLIC_URL
wrangler secret put GOOGLE_CLIENT_ID
wrangler secret put GOOGLE_CLIENT_SECRET
wrangler deploy
```

> 参考实现的 `MemoryTicketStore` 为单实例内存存储；如需多实例强一致可替换 `TicketStore` 接口（如 Durable Objects / Redis）。

## VPS + Nginx / Caddy 部署

```bash
GOOGLE_CLIENT_ID=... \
GOOGLE_CLIENT_SECRET=... \
BROKER_PUBLIC_URL=https://oauth-broker.example.com \
PORT=8787 \
node --experimental-strip-types broker/node-server.ts
```

反向代理示例（Caddy）：

```
oauth-broker.example.com {
  reverse_proxy 127.0.0.1:8787
}
```

确保 TLS 终止在代理或平台层，并将 `/v1/google/callback` 原样转发到 Broker。请勿在仓库中提交真实 `client_secret`。
