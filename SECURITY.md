# Security Policy — PR TET Studio

## Supported Versions
| Version | Supported |
| :--- | :--- |
| `v40` (Bento Neo Shielded Edition) | Yes |
| `< v40` | No |

## Built-in Security Controls
- **Encrypted Public Data Packs (`PR_TET_ENC_V1`)**: All 14 lazy-loaded question bank and note JSON packs are stored as encrypted payloads with SHA-256 integrity verification and decrypted strictly in memory without `eval()`.
- **Hardened CSP**: `upgrade-insecure-requests`, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`, and strict `Referrer-Policy`.
- **Content Shield**: Input-safe copy/cut/drag/right-click/shortcut protection, dynamic SVG watermark, anti-iframe clickjacking guard, and configurable domain lock (`enterprise/content_shield.js`).
- **Client Cryptography**: PBKDF2-SHA256 (100,000 iterations) App PIN Lock and AES-256-GCM passphrase-encrypted backup/restore (`enterprise/security.js`).
- **Zero Hardcoded Secrets**: No API keys, tokens, or private credentials are stored in this repository.

## Reporting a Vulnerability
Please open a private GitHub Security Advisory via the repository's **Security → Advisories** tab rather than posting sensitive details in a public issue.
