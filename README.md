# Komikumo Cloud (formerly MSync Cloud)

Open-source Public Hub & backend monorepo for **[Komikumo](https://github.com/glc-works/komikumo-android)** — unifying the **Community & Canonical Catalog Hub** (`https://komikumo.com/`), **Download / Docs / FAQ**, **Android App Links & Obtainium preset**, and **Rust API** (`https://msync-api.glcode.id`).

> **About Komikumo (コミクモ):** Formerly known as **MSync**, **Komikumo** combines *Komik* (comics) and *Kumo* (cloud) — an open-source ecosystem for reading and syncing Manga, Manhwa, Manhua, and comics across Android, Desktop, and Web with zero central sync servers.

- **Public Hub & Community:** <https://komikumo.com/>
- **Komikumo Web Reader (PWA):** <https://app.komikumo.com/> ([`glc-works/komikumo`](https://github.com/glc-works/komikumo))
- **Android App (Komikumo):** [`glc-works/komikumo-android`](https://github.com/glc-works/komikumo-android)

## Monorepo Structure

- **`services/api`** — Rust (`Axum`) API + PostgreSQL (`pg_trgm`) migrations.
  - Resolves & deduplicates works automatically using `CanonicalWorkFingerprint` (matching `mihon-sync` + `msync-core`): exact normalized title/aliases, then external tracker IDs, then trigram similarity. A submission is merged only when its title and IDs point at the same work.
  - Submissions sent without sign-in, or whose title and IDs disagree, become proposals that an admin approves or rejects at `/admin`. Editing work metadata directly is limited to admins (`ADMIN_SUBS`).
  - Endpoints: `GET /health`, `GET /v1/stats`, `GET /v1/works`, `POST /v1/works/resolve`, `GET /v1/works/:work_id`, `PUT /v1/works/:work_id/rating`, `GET/POST /v1/works/:work_id/comments`, `POST /mcp` (Streamable HTTP MCP server with OAuth 2.1 Protected Resource Metadata at `/.well-known/oauth-protected-resource/mcp`).
- **`apps/web`** — Unified React + TypeScript + Vite **Community Hub & Landing Page** deployed to `https://komikumo.com/` (root Community + Download CTA, `/download`, `/docs`, `/faq`, `/changelogs`, `/.well-known/assetlinks.json`, `/obtainium.json`, `/oauth/callback/`).

## Quick Start

```bash
# Run API tests
cd services/api && cargo test

# Test & build unified Web Hub
./scripts/build-site.sh

# Local dev stack with PostgreSQL (pg_trgm)
docker compose up -d db
cd services/api && cargo run
```

## License

Copyright © 2026 **GLC Works**.

This repository is dual-licensed:

- **Open Source (`AGPL-3.0-only`):** Licensed under the [GNU Affero General Public License v3.0](./LICENSE). You are free to use, study, modify, and self-host Komikumo Cloud, provided that any distributed or network-hosted modifications are also made available under the AGPL-3.0 license.
- **Commercial License:** If you wish to use or host Komikumo Cloud in a proprietary/closed-source commercial service without the obligations of AGPL-3.0, please contact **GLC Works** (<https://glcode.id>) to obtain a separate commercial license.

