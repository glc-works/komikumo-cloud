# Security Policy — Komikumo Cloud

## Trust Model & Boundaries

`komikumo-cloud` (formerly `msync-cloud`) is the optional community metadata, social reviews/comments, and web landing/PWA monorepo for the Komikumo ecosystem.

1. **No copyrighted media hosting**: `services/api` stores normalized work titles and their public details (author, synopsis, cover link, tags, chapter list, source and tracker IDs), community scores, user comments, and the lists and reading status users save to their account — never manga pages, archives, or pirate source URLs.
2. **User-owned sync storage**: Reading history, library state, and Private Vault snapshots stay in the user's own storage (GLC Drive, WebDAV, or S3-compatible bucket) encrypted client-side where enabled. Two features copy library details to `services/api`: Smart Library Normalization sends title details to the shared catalog without an account, and signed-in users' category lists are saved to their account as private lists. See https://komikumo.com/privacy.
3. **Browser & OIDC hygiene**: `apps/web` and `apps/landing` are public clients; never commit API keys, OIDC client secrets, or signing material.

## Reporting a Vulnerability

Please report security issues privately via GitHub Security Advisories on `glc-works/komikumo-cloud` rather than opening a public issue.
