# Security Policy — WBSLST Education Pro (v25 Enterprise Shielded Edition)

## Supported Version
| Version | Status |
| :--- | :--- |
| v25 (Enterprise Shielded PWA) | Actively Supported |
| v22 and earlier | Legacy — Upgrade recommended |

## Built-in Client-Side Protections
- **Strict Content Security Policy (CSP)**: Restricts scripts, workers, frames, and form actions (`object-src 'none'`, `base-uri 'self'`, `upgrade-insecure-requests`).
- **XSS & Prototype Pollution Prevention**: Strict HTML escaping across notes, audit logs, and eBook search (`DocumentFragment`); `safeJsonParse` with 5 MB cap blocking `__proto__`, `constructor`, and `prototype`.
- **Ephemeral API Key Handling**: Gemini API keys are stored only in `sessionStorage`, transmitted via `x-goog-api-key` header, and automatically scrubbed from backups and cloud sync payloads.
- **PBKDF2 PIN Lock**: 100,000-iteration PBKDF2-HMAC-SHA256 hashing with constant-time verification and PIN-verified disable.
- **Integrity-Verified Backups**: SHA-256 checksum verification across all 12 local stores with automatic pre-restore emergency snapshots.
- **HTTPS & Domain Enforcement**: Cloud sync restricted to `*.firebaseio.com` / `*.firebasedatabase.app` over HTTPS; JSON feed sync restricted to `https://`.

## Static PWA Security Boundaries
Because this application is hosted as a static PWA on GitHub Pages without a backend server:
1. Never hardcode personal API keys or credentials in this public repository.
2. Client-side PIN lock provides local device privacy, not server-side authentication.
3. If Firebase Cloud Sync is enabled, deploy the rules in `security_templates/firebase_database.rules.json`.
4. For public multi-user AI access without exposing a Gemini key, deploy `security_templates/cloudflare_gemini_proxy.mjs`.

## Reporting a Vulnerability
If you discover a security issue, please **do not** open a public issue with exploit details. Report it privately via GitHub's **Security → Advisories → Report a vulnerability** tab (Private Vulnerability Reporting).
