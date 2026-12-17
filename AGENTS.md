# MSync Cloud

## Architecture

- `services/api` — Rust (Axum + SQLx + PostgreSQL 16) catalog, social, creators, and AniList seeder API (`msync-api.glcode.id`).
- `apps/web` — React 19 + TypeScript Public Hub (`msync.glcode.id`) built and verified with **Vite+** (`vite-plus`: `vp check`, `vp test`, `vp build`).

## Testing & Verification Workflow

- **Per-API tests over real PostgreSQL (not E2E in CI)**:
  - Every new or changed HTTP endpoint or SQL query in `services/api/src/pg_store.rs` and `services/api/src/routes.rs` MUST have a real-PostgreSQL HTTP contract test (`pg_api_*` in `routes.rs`) and pass against `TEST_DATABASE_URL` before committing. Never rely solely on `CatalogBackend::memory()` tests for SQL changes.
  - Run before committing API changes:
    - `cargo fmt --check`
    - `cargo clippy --all-targets -- -D warnings`
    - `cargo test` (with `TEST_DATABASE_URL` against PostgreSQL 16)
- **Fast Frontend Component & Static Checks with Vite+**:
  - Every interactive UI component or bugfix in `apps/web/src/components/` MUST include a deterministic Vitest + `@testing-library/react` component test under `apps/web/test/*.test.tsx`.
  - Run before committing web changes:
    - `npm run check` (`vp check`: Oxfmt + Oxlint type-aware)
    - `npm test` (utility tests + `vp test` React component tests)
    - `npm run build` (`tsc -b && vp build`)
- **On-Demand Browser QA (Not a CI Gate)**:
  - Keep browser E2E (`scripts/smoke-web-layout.mjs` or live visual QA) as an optional pre-release / on-demand verification step — do NOT add slow/flaky headless browser E2E checks as blocking CI requirements.

## Scope & Quality

- Stay on the task and match surrounding code conventions.
- Comment only non-obvious constraints, workarounds, or decisions.
- Never silently skip or disable failing checks.
