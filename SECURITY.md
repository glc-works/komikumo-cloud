# Security Policy — Komikumo Cloud

## Trust Model & Boundaries

`komikumo-cloud` (formerly `msync-cloud`) is the optional community metadata, social reviews/comments, and web landing/PWA monorepo for the Komikumo ecosystem.

1. **No copyrighted media hosting**: `services/api` stores only normalized work titles, aliases, community scores, and user comments — never manga pages, archives, or pirate source URLs.
2. **User-owned sync storage**: Reading history, library state, and Private Vault snapshots stay in the user's own storage (GLC Drive, WebDAV, or S3-compatible bucket) encrypted client-side where enabled.
3. **Browser & OIDC hygiene**: `apps/web` and `apps/landing` are public clients; never commit API keys, OIDC client secrets, or signing material.

## Reporting a Vulnerability

Please report security issues privately via GitHub Security Advisories on `glc-works/komikumo-cloud` rather than opening a public issue.
