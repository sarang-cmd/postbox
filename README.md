# Postbox

A hosted MCP server and web dashboard that lets any agent send email for its owner, through the owner's own Resend key. Bring your own key (BYOK). Allowlist only. Five stamps a day. One click kill switch.

Postbox is public with open sign up. It is built and run by [Sarang](https://github.com/sarang-cmd).

## What is in v1

- Landing page, connect page with the exact MCP URL and bearer token line to paste into Freebuff, Claude or Cursor.
- Dashboard after sign in: Resend key, allowlist, stamps left today, sends per day chart, connected clients with revoke, a kill switch, outbox, Markdown export and the owner-only Obsidian mirror setting.
- MCP endpoint over HTTP with bearer tokens. Tools: `send_email`, `list_sent`, `quota_left`, `allowlist_add`, `allowlist_remove`.
- Sign in with GitHub and Google (Auth.js, JWT sessions).
- Public privacy, terms and abuse pages.
- Outbox log: recipient, subject, time, status, client. The email body is sent to Resend and never stored.

Not in v1: incoming mail, paid plans or billing, sending to addresses that are not on the allowlist, batching, drafts, HTML mail, attachments, more than one recipient per send.

## How a send works

1. The agent calls `send_email` with `to`, `subject`, `body` and a required `idempotency_key`.
2. Postbox authenticates the bearer token, applies rate limits, and takes a per-account advisory lock.
3. If the account already has an outbox row with that idempotency key, Postbox returns the first result without calling Resend again.
4. Otherwise it checks the kill switch, the saved Resend key, the allowlist and the stamp pool. A refused send spends nothing.
5. It writes a `pending` outbox row, then calls Resend with its own `Idempotency-Key` header (derived from the account id and the owner's key, never the raw key).
6. On success the row becomes `sent` and one stamp is spent. A 4xx from Resend marks it `failed` and no stamp is spent. A timeout, network error or 5xx leaves it `pending`: the stamp stays held, a retry with the same key returns `interrupted`, and Postbox never resends automatically. A retry with a new key reports the earlier uncertain send and asks the owner to check the outbox first.
7. For owner accounts with the mirror turned on, Postbox appends a line to the Obsidian note. A mirror failure never affects the send.

## MCP endpoint

- URL: `https://YOUR_DOMAIN/api/mcp`
- Auth: `Authorization: Bearer pbx_...` (create a token on the connect page or in the dashboard)
- Transport: MCP Streamable HTTP, stateless, JSON-RPC 2.0. Requests get `application/json` responses, notifications get `202`, and batches of up to 20 messages are accepted. No server initiated SSE stream is opened.
- Methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`. Protocol versions `2025-06-18`, `2025-03-26` and `2024-11-05` are accepted.

Example:

```bash
curl -sS https://YOUR_DOMAIN/api/mcp \
  -H "Authorization: Bearer pbx_YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"send_email","arguments":{"to":"you@example.com","subject":"Hello","body":"Sent by my agent.","idempotency_key":"hello-001"}}}'
```

Tools:

| Tool | Arguments | What it does |
| --- | --- | --- |
| `send_email` | `to`, `subject`, `body`, `idempotency_key` (all required) | Sends one plain text email to an allowlisted address. Subject up to 200 characters, body up to 20000 characters, key up to 200 characters. |
| `list_sent` | `limit` (1 to 50, default 20) | Lists recent sends with time, recipient, subject, status and client. |
| `quota_left` | none | Stamps left today, reset time, kill switch and key status. |
| `allowlist_add` | `email` | Adds one address. Maximum 200 addresses. |
| `allowlist_remove` | `email` | Removes one address. Case insensitive. |

Every tool returns `content[0].text` for humans and agents, plus `structuredContent`. Errors set `isError: true` and a clear text message, for example `no stamps left today, reset at 07:30 Berlin`.

Connected clients: each bearer token is a client. The token name appears in the outbox as the client that spent the stamp.

## Stamps

- Free accounts share one pool of 5 sends per day across all their tokens.
- The stamp day resets at 07:30 Europe/Berlin, every day, also across daylight saving changes. A day runs from 07:30 Berlin to 07:30 Berlin the next day.
- When the pool is empty, `send_email` and `quota_left` return `no stamps left today, reset at 07:30 Berlin` so an agent stops retrying.
- Only `sent` and `pending` (uncertain) sends count toward the pool. A refused or failed send does not.
- The sends per day chart uses the same rule: it counts `sent` and `pending` (held) sends for each stamp day.
- Accounts listed in `POSTBOX_OWNER_EMAILS` or `POSTBOX_OWNER_GITHUB_LOGINS` have unlimited sends with their own single Resend key.
- Stamps are counted in Postgres from outbox rows. There is no separate counter to drift.

## Allowlist

- Sending goes only to addresses on the owner's allowlist.
- A new account starts with its own verified sign in email as the only entry. You can remove it and keep it empty if you like.
- Matching is case insensitive. Addresses are normalized (trimmed, lowercased).
- The owner can edit the list in the dashboard, and an agent can call `allowlist_add` and `allowlist_remove` with the owner's bearer token. Anyone holding the token can change the allowlist, so treat tokens like keys and revoke them when a client is done.

## Sender addresses and domains

- The default sender is `Postbox <onboarding@resend.dev>`. This is Resend's test sender. It only delivers to the email address that owns the Resend key. This is explained in the dashboard when no custom sender is set.
- After verifying a domain at [resend.com/domains](https://resend.com/domains), set the sender in the dashboard, for example `Postbox <hello@yourdomain.com>`. Resend only accepts a from address on a domain you verified.
- The Resend key is checked with one call (`GET /domains`) when you save it. Full access and sending-only (`restricted_api_key`) keys are both accepted. Invalid keys are rejected and not saved.
- Keys are encrypted at rest with AES-256-GCM using `POSTBOX_ENCRYPTION_KEY`, bound to the account id as additional authenticated data. The plaintext key is never returned by any endpoint, never logged and never shown again. Only the last 4 characters are shown.

## Obsidian mirror (owner only)

Owner accounts can turn on a mirror that appends one line per sent email to a note in their Obsidian vault through an Obsidian MCP server.

- Where: dashboard, Mirror card. Paste the MCP address, for example `https://YOUR-TUNNEL/mcp`, then test and turn it on. The note path is fixed at `10 Meta/Postbox Outbox.md`.
- Transport: MCP Streamable HTTP only. Postbox opens a session (`initialize`, `notifications/initialized`), calls `tools/list`, picks an append style tool (by exact name first, then any tool with append in its name), and calls it with the path and the line. It understands JSON and SSE responses.
- Vault: if the discovered append tool declares a `vault` argument, Postbox sends `brain`. A server that is already configured with one vault (the common mcp-obsidian setup) takes no vault argument and needs none.
- Append format: `- YYYY-MM-DD HH:MM Berlin | recipient | subject` (a Markdown list item, Berlin time).
- The address must be an `http://` or `https://` URL without a username or password. Because Vercel has to reach it, it must be a public tunnel to your Obsidian MCP server. The setting is owner only, and the server fetches the address only while saving it and while mirroring.
- A failed mirror append is recorded on the outbox row (`mirror_status`) and never blocks or fails the send.
- Everyone else sees no mirror card. They can download the outbox as Markdown from the dashboard.

## Rate limits and guards

All limits live in Postgres, keyed by hashed IP or user or token id. IP addresses are stored only as an HMAC hash.

| Limit | Value |
| --- | --- |
| MCP requests per IP | 120 per minute |
| MCP requests per token | 60 per minute |
| Rejected MCP auth attempts per IP | 30 per minute |
| Dashboard API per user | 120 per minute |
| Dashboard API per IP | 240 per minute |
| Resend key checks per user | 10 per 10 minutes |
| Resend key checks per IP | 20 per 10 minutes |
| Obsidian setting changes per user | 20 per 10 minutes |
| Auth POST requests per IP | 60 per 10 minutes |
| New accounts (sign up guard) | 100 per rolling 24 hours (`POSTBOX_SIGNUP_DAILY_CAP`) |

Exceeded limits return `429` with `Retry-After`.

## Security

- Secrets stay in server environment variables. Nothing sensitive is committed. Error responses and logs never include keys, tokens or bodies. Tokens are stored as SHA-256 hashes and shown once. IPs in the audit log and rate limit table are HMAC hashes.
- Resend keys are encrypted at rest (AES-256-GCM, random IV, AAD bound to the account id) and never leave the server. The dashboard only sees `hasKey`, `last4`, scope and timestamps.
- Every query is parameterized. Every input is validated with zod or dedicated validators: emails, subject, body, idempotency key, sender address, token names, URLs. The Obsidian MCP address must be `http://` or `https://` with no embedded credentials, and only the owner account can set it.
- Dashboard mutations require a same-origin `Origin` header (CSRF guard). Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` on HTTPS. Session max age is 30 days.
- Authorization is per account. Every query that touches tokens, allowlist, outbox, settings or the kill switch is scoped by the signed in user id. Agents can only act for the account that owns the bearer token. The Obsidian setting is owner only on the server side.
- External calls have timeouts: Resend 10 seconds for sends and 8 seconds for key checks (override with `POSTBOX_RESEND_TIMEOUT_MS` for tests), Obsidian MCP 6 seconds per call. Redirects are not followed for Resend or Obsidian.
- Fail secure: missing `POSTBOX_ENCRYPTION_KEY` or `DATABASE_URL` makes the API refuse requests instead of falling back. Sends fail closed when the key is missing, the kill switch is on, the allowlist does not match or the quota is exhausted. An uncertain Resend call holds the stamp and never auto resends.
- Audit log (`audit_log`): sign in, key set, key rejected, key test, allowlist add and remove, token create and revoke, kill switch on and off, settings changes, sends (sent, failed, refused, duplicate, interrupted) and mirror results. Entries hold actor, action, target, and a small JSON detail, with secrets redacted. Audit rows keep no email bodies and no keys. There is no self-serve account deletion in v1; the operator can delete an account and its rows directly in Postgres (audit rows stay, with the account link cleared).
- Response headers: CSP in production (`default-src 'self'`, no third party scripts), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, permissions policy, HSTS, no `X-Powered-By`.
- Sign in uses GitHub or Google only. Google accounts whose email is not verified are rejected. The sign up cap blocks new account creation after the daily limit.

## Run locally

Requirements: Node.js 20 or newer, a Postgres database (Neon free plan works).

```bash
cp .env.example .env.local
# fill DATABASE_URL, AUTH_SECRET, POSTBOX_ENCRYPTION_KEY, and OAuth credentials
npm ci
npm run dev
```

`npm ci` installs the exact versions from `package-lock.json`, which is committed. The schema is created automatically on the first database call (`CREATE TABLE IF NOT EXISTS`). If OAuth variables are missing, the app still boots, the landing page and public pages work, and the sign in page explains what to add.

```bash
npm run typecheck
npm test
npm run build
```

## Environment variables

| Name | Required | Notes |
| --- | --- | --- |
| `DATABASE_URL` | yes | Postgres connection string. Use the pooled Neon URL on Vercel. |
| `AUTH_SECRET` | yes | Auth.js secret. `openssl rand -base64 32`. |
| `AUTH_TRUST_HOST` | on Vercel | Set to `true`. |
| `AUTH_GITHUB_ID`, `AUTH_GITHUB_SECRET` | for GitHub sign in | GitHub OAuth app. Callback: `https://YOUR_DOMAIN/api/auth/callback/github`. |
| `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | for Google sign in | Google OAuth client. Redirect URI: `https://YOUR_DOMAIN/api/auth/callback/google`. |
| `POSTBOX_ENCRYPTION_KEY` | yes | 32 random bytes as base64 or 64 hex chars. Encrypts Resend keys. Rotating it makes saved keys unreadable until users replace them. |
| `POSTBOX_OWNER_EMAILS` | recommended | Comma separated emails with unlimited sends and the Obsidian mirror. |
| `POSTBOX_OWNER_GITHUB_LOGINS` | recommended | Comma separated GitHub logins that become owner accounts. |
| `POSTBOX_PUBLIC_URL` | recommended | Canonical origin, for example `https://postbox.example.com`. Used for the metadata base and the connect snippets. Falls back to Vercel's production URL. |
| `POSTBOX_SIGNUP_DAILY_CAP` | optional | New accounts per rolling 24 hours. Default 100. |
| `POSTBOX_IP_SALT` | optional | Separate salt for IP hashing in rate limits and audit. Defaults to `AUTH_SECRET`. |
| `POSTBOX_ABUSE_EMAIL` | optional | Abuse contact shown on `/abuse`. If empty, the page points to GitHub issues. |
| `POSTBOX_RESEND_TIMEOUT_MS` | test only | Overrides the Resend timeout (200 to 30000). |
| `POSTBOX_RESEND_BASE_URL` | test only | Points the Resend client at a fake server. Never set in production. |

## OAuth apps

GitHub:

1. Go to GitHub, Settings, Developer settings, OAuth Apps, New OAuth App.
2. Homepage URL: `https://YOUR_DOMAIN`
3. Authorization callback URL: `https://YOUR_DOMAIN/api/auth/callback/github`
4. Put the Client ID in `AUTH_GITHUB_ID` and a generated client secret in `AUTH_GITHUB_SECRET` on Vercel.

Google:

1. Go to Google Cloud Console, APIs and Services, Credentials, Create credentials, OAuth client ID, Web application.
2. Authorized JavaScript origin: `https://YOUR_DOMAIN`
3. Authorized redirect URI: `https://YOUR_DOMAIN/api/auth/callback/google`
4. Put the Client ID in `AUTH_GOOGLE_ID` and the client secret in `AUTH_GOOGLE_SECRET` on Vercel.
5. Configure the OAuth consent screen (External, and add your own account as a test user while the app is in testing mode).

Redeploy after adding variables so the new build picks them up. A provider only appears on the sign in page when both of its variables are set.

## Test

```bash
npm test
```

50 tests in 5 files, about one minute:

- `tests/stamps.test.ts`: Berlin stamp day, reset at 07:30 Berlin, DST change days, remaining time.
- `tests/crypto.test.ts`: Resend key encryption round trip, tamper detection, AAD binding, key rotation failure, token hashing, IP hashing, idempotency key derivation.
- `tests/postbox.test.ts`: allowlisted send through a fake Resend server, reject non-allowlisted, stamp counting and reset, sends per day chart counts sent and pending sends and skips failed ones, idempotent retry, Resend idempotency header, failed and uncertain sends, allowlist add and remove, kill switch, key encryption and never returning the key, restricted key scope, rate limits, sign up cap, token scoping, export, owner unlimited sends, Obsidian mirror append (JSON and SSE), Obsidian failure does not break a send.
- `tests/mcp.test.ts`: bearer auth, 401 and 429 behavior, initialize, tools/list, all five tools over JSON-RPC, batch requests, tool errors.
- `tests/obsidian.test.ts`: append tool selection, parameter names, and the `brain` vault argument when the tool declares one.

Tests use PGlite (Postgres in process) with the real schema and service code.

The signed-in dashboard and connect page were also clicked through in a cloud browser against a seeded free account and a seeded owner account, with a local fake Resend server and a local fake Obsidian MCP server. The run covered every button at desktop width and the layout at 390px. Test sessions used Auth.js session tokens signed with the local secret; the app has no test login route.

## Project layout

```
src/app/            pages (landing, connect, dashboard, signin, privacy, terms, abuse), API routes, globals.css and pages.css (design system)
src/components/     header, footer, connect client, dashboard cards, custom SVG icons
src/lib/            schema, db, crypto, stamps, email, resend, obsidian, ratelimit, audit, postbox service, mcp, http, session
src/auth.ts         Auth.js config with conditional GitHub and Google providers
tests/              vitest suites and helpers (PGlite, fake Resend, fake Obsidian MCP)
scripts/            asset renderer for the social image and icons
```

The social preview image (`public/og.png`, 1200x630) and the favicons are generated files. `npm run prebuild` (which runs before `npm run build` and on Vercel) renders them with `scripts/render-assets.mjs` using `@napi-rs/canvas`, fetching Instrument Serif, Instrument Sans and JetBrains Mono once into `.cache/fonts`. They are not committed to git.

Stack: Next.js 15 (App Router), React 19, Auth.js v5 (JWT sessions), Neon Postgres with `pg`, zod, Vitest and PGlite. Own CSS design system, no UI kit, no icon library. Fonts: Instrument Sans, Instrument Serif, JetBrains Mono.

## Phase 2

- Postman style batching: one agent call queues several emails that can be reviewed and released together.
- Drafts: agents write a draft that the owner approves in the dashboard before it is sent.
- CI workflow and a deployed smoke test.

## TODO

- Real OAuth sign in with production GitHub and Google credentials has not been exercised end to end yet. The owner needs to create both OAuth apps, add the four variables on Vercel and redeploy.
- A real send through a real Resend key has not been tested from this repo. The send path is tested against a fake Resend server only. The owner should add his key in the dashboard and send to his own address first. Delivery to anyone else also needs a verified domain at Resend and a matching sender address.
- The Obsidian mirror has been tested against a fake Obsidian MCP server (JSON and SSE), not against the owner's live Obsidian MCP address. The address must be reachable from Vercel over Streamable HTTP. If the live server names its append tool differently (no exact match and no append in the name), enabling the mirror fails with a clear message and `src/lib/obsidian.ts` needs that tool name added.
- The signed-in dashboard and connect page were clicked through in a real cloud browser against seeded test accounts and local fake Resend and Obsidian servers (desktop and 390px). Sign in with real GitHub and Google credentials in a browser is still untested (see the first item). The public pages (landing, sign in, privacy, terms, abuse) were checked in a cloud browser at desktop and mobile widths with the Vercel production URL.
- The Obsidian mirror address is not filtered by resolved IP (loopback and private ranges are allowed). It is owner only, so the risk is limited to the owner's own account. Add a private address block once the tunnel address is settled.
