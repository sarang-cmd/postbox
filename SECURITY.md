# Security Policy

Postbox sends email with other people's Resend keys, so security issues get priority.

## Supported versions

Only the latest commit on `main` and the hosted deployment at `https://postbox-mcp.vercel.app` receive fixes. There are no maintained release branches.

## Reporting a vulnerability

- Do not open a public issue for a security problem.
- Use GitHub private vulnerability reporting: go to the repository's Security tab and choose Report a vulnerability. If that is not available, contact the maintainer through [GitHub](https://github.com/sarang-cmd) and ask for a private channel first.
- Include what you found, where it is (page, route or function), steps to reproduce and what an attacker could do. A short proof of concept helps.
- Never include real bearer tokens, Resend keys, session cookies, other people's email addresses or email bodies in a report or screenshot. Use a test account and masked values.

## What to expect

- A first reply as soon as possible, usually within a few days.
- A short note once the report is understood: confirmed, needs more information, or not a problem.
- Credit in the fix commit or release notes if you want it.

There is no paid bounty.

## In scope

- The hosted app and MCP endpoint: authentication and session handling, token storage, owner scoping, the allowlist, stamps, the kill switch, idempotency and rate limits.
- Cross-site scripting, CSRF and request forgery on dashboard routes, API routes and the `/templates` preview page.
- Leaks of Resend keys, bearer tokens, session secrets, email bodies in logs, audit rows or API responses.
- Resend key decryption or encryption weaknesses in `src/lib/crypto.ts`.
- Injection in SQL queries, HTML email validation bypasses, and redirect or URL handling in the Obsidian mirror overlay.
- Abuse paths that let a token holder send to addresses outside the allowlist or bypass the stamp pool.

## Out of scope

- Reports that need a compromised browser, a leaked token or a leaked Resend key from the owner's side.
- Missing hardening headers without a concrete attack.
- The Obsidian mirror URL not being filtered by resolved IP. It is owner only and documented in the README.
- Rate limit values or the daily sign up cap, unless you can show a concrete bypass.
- Automated scanner output without a working proof of concept.

## Design notes for reviewers

- Resend keys are encrypted at rest with AES-256-GCM using `POSTBOX_ENCRYPTION_KEY`, bound to the account id as additional authenticated data. The plaintext is never returned or logged.
- Bearer tokens are stored as SHA-256 hashes and shown once. Sessions are Auth.js JWTs in `HttpOnly`, `SameSite=Lax` cookies, `Secure` on HTTPS.
- Email bodies and HTML are stored in the outbox so the owner can read them again with `get_email`. They are never written to audit rows, logs or error messages.
- Production responses carry a strict CSP, `X-Frame-Options: DENY`, `nosniff`, HSTS and a strict referrer policy. Dashboard mutations check the `Origin` header.
- The schema is additive and safe to rerun. There is no self-serve account deletion yet; the operator removes accounts directly in Postgres when asked.
