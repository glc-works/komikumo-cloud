# Umami Analytics + GLC ID (Server Hub) SSO Stack

Privacy-first, cookie-free analytics for **MSync** and GLC web properties using the **official upstream Umami image** (`ghcr.io/umami-software/umami:postgresql-latest`) fronted by a zero-dependency **GLC ID OIDC PKCE sidecar proxy**.

- **Zero fork / zero rebase**: Upgrade Umami by updating the Docker image tag.
- **1-click GLC ID / Server Hub SSO**: Dashboard & `/login` automatically authenticate via `https://account.glcode.id` (PKCE S256 + `/oauth/userinfo` + email/domain allowlist), while direct password login (`POST /api/auth/login`) is blocked (`403`).
- **Public zero-PII collection**: Only `GET /script.js`, `POST /api/send`, and `GET /api/heartbeat` pass through publicly so landing pages and Android/Desktop clients with usage statistics turned on can report anonymous aggregate counts without login.

## 1. Register OIDC Client in GLC Account (`Hf-mail` panel)

```bash
php artisan account:client "Umami Analytics" \
  --redirect="https://analytics.glcode.id/oidc/callback" \
  --launch="https://analytics.glcode.id"
```

Restrict the client to GLC Internal (same policy as Server Hub `srvhub.glcode.id`) so it appears automatically in the GLC App Launcher.

## 2. Configure Server Hub Secrets

Set these secrets on the Server Hub stack pointing to `deploy/umami/compose.yaml`:

- `UMAMI_DB_PASSWORD`: random 32-char Postgres password
- `UMAMI_APP_SECRET`: random 64-char hex secret for Umami tokens
- `UMAMI_PROXY_SESSION_SECRET`: random 64-char hex secret for gateway session cookies
- `UMAMI_OIDC_CLIENT_ID` (and optional `UMAMI_OIDC_CLIENT_SECRET`): from step 1
- `UMAMI_ALLOWED_DOMAINS`: e.g. `glcode.id` (or `UMAMI_ALLOWED_EMAILS` for specific accounts)
- `UMAMI_INTERNAL_USER`: `admin`
- `UMAMI_INTERNAL_PASSWORD`: random 32-char password. On first boot the proxy replaces Umami's default `admin` password with it, so set it before the first deploy. After that, a new value here only works once the password is changed in Umami too
- `UMAMI_STATS_TOKEN` (optional): random 64-char hex secret that lets the Komikumo admin page read website stats
- `UMAMI_TUNNEL_TOKEN`: Cloudflare Tunnel token routing `analytics.glcode.id -> http://oidc-proxy:8080`

### Komikumo admin page

`https://komikumo.com/admin` reads visitors, visits, pageviews and event counts through this proxy. The stats token only opens `GET /api/websites/<UUID>/stats` and `/metrics`; every other dashboard route still needs a GLC ID session.

Set these secrets on the **Komikumo API** stack (`deploy/compose.yaml`):

- `UMAMI_STATS_TOKEN`: the same value as on this stack
- `UMAMI_WEBSITES`: comma-separated `label=<UUID>` pairs, e.g. `Android=<UUID>,Web=<UUID>`

`ADMIN_SUBS` on the same stack decides who may open the page: a comma-separated list of GLC ID account IDs, where empty means nobody. Sign in at `/admin` once to see your own account ID, add it to `ADMIN_SUBS`, and redeploy. Keep account IDs out of this repository.

## 3. Connect MSync & Landing Pages

1. Create a website in Umami (e.g. `mihon-sync-app` and `mihon-sync-web`) and copy the **Website ID** UUID.
2. **Android (`mihon-sync`)**: Pass `-Pumami.endpoint=https://analytics.glcode.id -Pumami.website.id=<UUID>` (or env `UMAMI_ENDPOINT` / `UMAMI_WEBSITE_ID`) at build time. Events strictly respect the user's Analytics toggle, are disabled in Private Vault, and never include user identity, manga titles, or extensions.
3. **Landing pages (`apps/web`)**: Set the production build variable `VITE_UMAMI_WEBSITE_ID` to the web UUID in the Cloudflare Pages project (`msync`), whose Git integration deploys the site, then redeploy. The site then counts page views under fixed names (`/work`, `/l`, never which title or list) and release downloads, without loading Umami's script; without the variable it sends nothing. If the `cloudflare-pages.yml` workflow deploys instead (it needs `CLOUDFLARE_API_TOKEN`), also set the repository variable `UMAMI_WEBSITE_ID`.
