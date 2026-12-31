# Postbox

Postbox is a hosted MCP server and web dashboard that lets any agent send email for its owner, through the owner's own Resend key. Bring your own key. Allowlist only. Five stamps a day. One click kill switch. Live dashboard, drafts, email search and plain themed templates.

Live at [postbox-mcp.vercel.app](https://postbox-mcp.vercel.app). Built and run by [Sarang](https://github.com/sarang-cmd).

![Postbox dashboard with the Live pill, the live activity list and the outbox](docs/screenshots/dashboard-live.jpg)

Real dashboard from a local test account in a Chromium browser, with the local Resend stub. The Live pill, the activity rows and the outbox (sent, failed and draft) are real app state produced by real MCP calls. See [Screenshots](#screenshots) for the other views.

## What it does

- MCP endpoint over HTTP with bearer tokens. Nine tools: `send_email` (plain text or HTML, optional draft mode), `list_sent`, `get_email`, `search_sent`, `quota_left`, `get_quota`, `list_allowlist`, `allowlist_add` and `allowlist_remove`.
- Sign in with GitHub or Google (Auth.js, JWT sessions).
- Dashboard after sign in: Resend key, allowlist, stamps left today, sends per day chart, connected clients with revoke, a kill switch, live MCP activity, outbox with Markdown export, email templates and the owner-only Obsidian mirror.
- The dashboard updates by itself: stamps, tokens, outbox rows and MCP calls appear without a page refresh. A small Live pill shows the state, and when requests fail it switches to Updates paused with a Refresh button.
- Live activity view: each MCP call with tool name, Berlin time, account, result (ok, rejected or failed) and a short detail, newest first. Keeps the last 200 calls per account and shows the latest 30.
- Four email templates that match the site type and palette, with light and dark variants: First email, Short note, Longer letter and Plain text. The `/templates` page has a live preview, copy buttons and short instructions for each one.
- Public privacy, terms, abuse and templates pages.

Not in it: incoming mail, paid plans or billing, sending to addresses outside the allowlist, one call with several recipients, attachments, a send-draft button, or account deletion in the UI.

## Live dashboard and activity

- The dashboard polls `GET /api/me` every 3 seconds while the tab is visible and pauses polling while the tab is hidden. It refreshes at once when the tab becomes visible or gets focus.
- Short polling was chosen over server-sent events because every Vercel request can land on a different serverless instance, so an in-process stream would not see writes from MCP calls handled by another instance.
- A small pill in the dashboard header shows `Live` (green dot) while polling works.
- If a poll fails, the last good data stays on screen, the pill changes to `Updates paused`, a `Refresh` button appears and polling retries on its own every 8 seconds. Pressing Refresh fetches once and returns the pill to `Live` when it succeeds.
- A 401 sends the browser to `/signin?next=/dashboard`.
- Activity is stored in the `mcp_activity` table and trimmed to the latest 200 rows per account. The dashboard shows the latest 30.
- Every authenticated `tools/call` is logged best effort: tool name, result (`ok`, `rejected` or `failed`), a short detail, the client (token) name and the time. Unknown tools and token rate-limit rejections are logged as `rejected`. Resend refusals and timeouts are `failed`. An activity write failure never breaks a tool call.
- The view is owner scoped: rows are filtered by the signed in user id. It works at phone width: rows wrap and the header stacks.

## Email templates

Four templates live in `src/lib/templates.ts` and are shown on the `/templates` page and in the dashboard's Email templates card.

| Template | Use it for | Format |
| --- | --- | --- |
| First email | A welcome or first message after someone signs up or becomes a customer. | HTML and plain text |
| Short note | Two or three lines: a thank you, a follow up or a small update. | HTML and plain text |
| Longer letter | A calm update, a launch note or one idea told properly with an example. | HTML and plain text |
| Plain text | A quick personal note that should look like a normal email from a person. | Plain text only |

- Same fonts as the site: Instrument Serif for headlines and the sign off, Instrument Sans for body text, JetBrains Mono for the small label. The latin woff2 files are checked into `public/fonts` and each template loads them with `@font-face` from `https://postbox-mcp.vercel.app/fonts/`. Mail clients that block web fonts fall back to Georgia, Helvetica or Arial and system monospace. If you host Postbox on another domain, replace that URL with your own or remove the `@font-face` lines.
- Same neutral palette as the site: warm paper background `#f1ede4`, off white card `#fffdf8` and ink `#16181c` in light mode, near black `#0a0b0d`, card `#13161a` and warm ink `#f3f0ea` in dark mode. Dark mode uses `@media (prefers-color-scheme: dark)` in the head of each HTML template.
- No gradients, no purple, no emoji, no images, no scripts, no tracking pixels and no invented quotes, stats or testimonials. Placeholders sit in `[brackets]`.
- The `/templates` page lists what each template is for, what to change and how to send it with MCP. The three HTML templates render in a sandboxed frame (`sandbox="allow-same-origin"`, no scripts) with a Light and Dark toggle and Copy HTML and Copy text buttons, using the same font files as the site. The Plain text template shows the text with a Copy plain text button.
- To send one with `send_email`: copy the HTML and the plain text, fill in the bracketed fields in both, then call `send_email` with the plain text in `body`, the formatted version in `html`, the recipient in `to`, the subject in `subject` and a new `idempotency_key`. For the Plain text template, leave `html` out.

![The First email template card on the templates page, with its instructions and live preview](docs/screenshots/template-first-email.jpg)

## How a send works

1. The agent calls `send_email` with `to`, `subject`, `body` and a required `idempotency_key`, plus optional `html` and `draft`.
2. Postbox authenticates the bearer token, applies rate limits, and takes a per-account advisory lock.
3. If the account already has an outbox row with that idempotency key, Postbox returns the first result without calling Resend again. A key cannot switch between draft and sent: a real send with a draft key returns `draft_exists`, and a draft with a spent key returns `idempotency_used`.
4. Inputs are validated: one recipient email, a one line subject up to 200 characters, plain text body up to 20000 characters, optional HTML up to 40000 characters. HTML is checked for obvious injection: script, iframe, frame, object, embed, applet, SVG, math, form, base and link tags, inline event handlers such as `onclick=` or `onerror=`, meta refresh and `javascript:`, `vbscript:` and `data:` URLs are refused. This is a guard, not a full sanitizer, so only send HTML you wrote.
5. For a real send, Postbox checks the kill switch, the saved Resend key, the allowlist and the stamp pool. A refused send spends nothing.
6. It writes a `pending` outbox row with the body and HTML, then calls Resend with its own `Idempotency-Key` header, derived from the account id and the owner's key, never the raw key.
7. On success the row becomes `sent` and one stamp is spent. A 4xx from Resend marks it `failed` and no stamp is spent. A timeout, network error or 5xx leaves it `pending`: the stamp stays held, a retry with the same key returns `interrupted`, and Postbox never resends automatically.
8. For owner accounts with the mirror turned on, Postbox appends a line to the Obsidian note. A mirror failure never affects the send.

With `draft: true` there is no Resend call, no stamp and no kill switch check. The allowlist still applies. Postbox stores the row with status `draft`, writes a `send.draft` audit row, and returns `status: "draft"` and the outbox id. Drafts do not appear in `list_sent` or `search_sent`, but the dashboard outbox and `get_email` include them.

The outbox stores the plain text body and HTML so `get_email` can return the full email. Bodies are never written to logs, audit rows or error messages. Rows created before this version have an empty stored body.

## Connect an agent

![The connect page with the MCP URL, bearer token and tool reference](docs/screenshots/connect.jpg)

- URL: `https://postbox-mcp.vercel.app/api/mcp`
- Auth: `Authorization: Bearer pbx_...` (create a token on the connect page or in the dashboard)
- Transport: MCP Streamable HTTP, stateless, JSON-RPC 2.0. Requests get `application/json` responses, notifications get `202`, and batches of up to 20 messages are accepted. No server initiated stream is opened.
- Methods: `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`. Protocol versions `2025-06-18`, `2025-03-26` and `2024-11-05` are accepted.

Example:

```bash
curl -sS https://postbox-mcp.vercel.app/api/mcp \
  -H "Authorization: Bearer pbx_YOUR_TOKEN" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"send_email","arguments":{"to":"you@example.com","subject":"Hello","body":"Sent by my agent.","idempotency_key":"hello-001"}}}'
```

Connected clients: each bearer token is a client. The token name appears in the outbox and in the activity view as the client that made the call.

## MCP tools

| Tool | Arguments | What it does |
| --- | --- | --- |
| `send_email` | `to`, `subject`, `body`, `idempotency_key` (required); `html`, `draft` (optional) | Sends one email to an allowlisted address, or stores a draft when `draft: true`. `body` is plain text, up to 20000 characters. `html` is optional, up to 40000 characters. One stamp is spent only when Resend accepts a real send. |
| `list_sent` | `limit` (1 to 50, default 20) | Lists recent real sends with id, Berlin time, recipient, subject, status and client. Drafts are left out. |
| `get_email` | `id` | Returns one outbox entry in full, including the stored plain text and HTML. Works for drafts. Only entries from the token owner's account are visible. |
| `search_sent` | `query`, `limit` (1 to 50, default 20) | Finds sent records by recipient or subject (case insensitive, wildcards escaped, newest first). Drafts are left out. |
| `quota_left` | none | Short form: stamps left today, reset time, kill switch and key status. |
| `get_quota` | none | Full quota summary: stamps left, used today, daily limit, stamp day, reset time, paused state and key status. |
| `list_allowlist` | none | Lists every allowed recipient address, oldest first. |
| `allowlist_add` | `email` | Adds one address. Maximum 200 addresses. |
| `allowlist_remove` | `email` | Removes one address. Case insensitive. |

Every tool returns `content[0].text` for humans and agents, plus `structuredContent`. Errors set `isError: true` and a clear text message, for example `no stamps left today, reset at 07:30 Berlin`. Agent guidance in `initialize` tells clients to check quota first, reuse the idempotency key on retries, use `draft: true` when unsure, and stop when stamps run out.

## Stamps

- Free accounts share one pool of 5 sends per day across all their tokens.
- The stamp day resets at 07:30 Europe/Berlin, every day, also across daylight saving changes. A day runs from 07:30 Berlin to 07:30 Berlin the next day.
- When the pool is empty, `send_email` and `quota_left` return `no stamps left today, reset at 07:30 Berlin` so an agent stops retrying.
- Only `sent` and `pending` (uncertain) sends count toward the pool. A refused, failed or draft row does not.
- The sends per day chart counts `sent` and `pending` (held) sends for each stamp day.
- Accounts listed in `POSTBOX_OWNER_EMAILS` or `POSTBOX_OWNER_GITHUB_LOGINS` have unlimited sends with their own single Resend key.
- Stamps are counted in Postgres from outbox rows. There is no separate counter to drift.

## Allowlist

- Sending goes only to addresses on the owner's allowlist. Drafts check the allowlist too.
- A new account starts with its own verified sign in email as the only entry. You can remove it and keep it empty if you like.
- Matching is case insensitive. Addresses are normalized (trimmed, lowercased).
- The owner can edit the list in the dashboard, and an agent can call `list_allowlist`, `allowlist_add` and `allowlist_remove` with the owner's bearer token. Anyone holding the token can change the allowlist, so treat tokens like keys and revoke them when a client is done.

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
- A failed mirror append is recorded on the outbox row (`obsidian_status`) and never blocks or fails the send. Drafts are not mirrored.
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

Exceeded limits return `429` with `Retry-After`. Live dashboard polling adds about 20 requests per minute per open dashboard tab, well under the dashboard limit.

## Security

- Secrets stay in server environment variables. Nothing sensitive is committed. Error responses and logs never include keys, tokens or bodies. Tokens are stored as SHA-256 hashes and shown once. IPs in the audit log and rate limit table are HMAC hashes.
- Resend keys are encrypted at rest (AES-256-GCM, random IV, AAD bound to the account id) and never leave the server. The dashboard only sees `hasKey`, `last4`, scope and timestamps.
- Every query is parameterized. Every input is validated with zod or dedicated validators: emails, subject, body, HTML, idempotency key, sender address, token names, URLs. The Obsidian MCP address must be `http://` or `https://` with no embedded credentials, and only the owner account can set it.
- Email bodies and HTML are stored in the outbox so the owner can read an email again with `get_email`. They are never written to audit rows, logs or error messages. MCP activity rows keep only a short detail (tool arguments and message text, no bodies).
- HTML email is optional and checked for obvious injection: script, iframe, frame, object, embed, applet, SVG, math, form, base and link tags, inline event handlers, meta refresh and `javascript:`, `vbscript:` and `data:` URLs are refused. It is not a full sanitizer. The MCP request body limit is 96 KB, which fits the provided templates together with their plain text.
- The `/templates` preview frames are sandboxed without script permission (`sandbox="allow-same-origin"`). The templates themselves have no scripts or images. Their only external references are the font files on the Postbox site; remove the `@font-face` lines if you need a fully self-contained message.
- Dashboard mutations require a same-origin `Origin` header (CSRF guard). Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` on HTTPS. Session max age is 30 days.
- Authorization is per account. Every query that touches tokens, allowlist, outbox, email detail, search, activity, settings or the kill switch is scoped by the signed in user id. Agents can only act for the account that owns the bearer token. The Obsidian setting is owner only on the server side.
- External calls have timeouts: Resend 10 seconds for sends and 8 seconds for key checks (override with `POSTBOX_RESEND_TIMEOUT_MS` for tests), Obsidian MCP 6 seconds per call. Redirects are not followed for Resend or Obsidian.
- Fail secure: missing `POSTBOX_ENCRYPTION_KEY` or `DATABASE_URL` makes the API refuse requests instead of falling back. Sends fail closed when the key is missing, the kill switch is on, the allowlist does not match or the quota is exhausted. An uncertain Resend call holds the stamp and never auto resends.
- Audit log (`audit_log`): sign in, key set, key rejected, key test, allowlist add and remove, token create and revoke, kill switch on and off, settings changes, drafts (`send.draft`) and sends (sent, failed, refused, duplicate, interrupted), and mirror results. Entries hold actor, action, target, and a small JSON detail, with secrets redacted. Audit rows keep no email bodies and no keys. There is no self-serve account deletion; the operator can delete an account and its rows directly in Postgres (audit rows stay, with the account link cleared).
- Response headers in production: CSP (`default-src 'self'`, no third party scripts), `X-Frame-Options: DENY`, `nosniff`, strict referrer policy, permissions policy, HSTS, no `X-Powered-By`.
- Sign in uses GitHub or Google only. Google accounts whose email is not verified are rejected. The sign up cap blocks new account creation after the daily limit.

## Run locally

Requirements: Node.js 22.x (as pinned in `package.json`), a Postgres database (Neon free plan works).

```bash
cp .env.example .env.local
# fill DATABASE_URL, AUTH_SECRET, POSTBOX_ENCRYPTION_KEY, and OAuth credentials
npm ci
npm run dev
```

`npm ci` installs the exact versions from `package-lock.json`, which is committed. The schema is created automatically on the first database call (`CREATE TABLE IF NOT EXISTS` plus additive `ALTER TABLE` statements for existing databases). If OAuth variables are missing, the app still boots, the landing page and public pages work, and the sign in page explains what to add.

```bash
npm run typecheck
npm test
npm run build
```

`npm test` uses PGlite and fake servers, so it needs no database or network. `npm run build` runs `prebuild` first, which renders `public/og.png`, `docs/social-preview.png` and the icon files with `scripts/render-assets.mjs` (it fetches the three fonts once into `.cache/fonts`).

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
| `POSTBOX_PUBLIC_URL` | recommended | Canonical origin, for example `https://postbox.example.com`. Used for the metadata base, the connect snippets and the CSRF origin allowlist. Falls back to Vercel's production URL. |
| `POSTBOX_SIGNUP_DAILY_CAP` | optional | New accounts per rolling 24 hours. Default 100. |
| `POSTBOX_IP_SALT` | optional | Separate salt for IP hashing in rate limits and audit. Defaults to `AUTH_SECRET`. |
| `POSTBOX_ABUSE_EMAIL` | optional | Abuse contact shown on `/abuse`. If empty, the page points to GitHub issues. |
| `POSTBOX_RESEND_TIMEOUT_MS` | test only | Overrides the Resend timeout (200 to 30000). |
| `POSTBOX_RESEND_BASE_URL` | test only | Points the Resend client at a fake server. Never set in production. |

### OAuth apps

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

## Tests and CI

```bash
npm test
```

65 tests in 7 files, about one to two minutes:

- `tests/stamps.test.ts` (8): Berlin stamp day, reset at 07:30 Berlin, DST change days, remaining time.
- `tests/crypto.test.ts` (6): Resend key encryption round trip, tamper detection, AAD binding, token hashing, IP hashing, idempotency key derivation.
- `tests/postbox.test.ts` (26): allowlisted send through a fake Resend server, optional HTML send and HTML safety checks, draft storage (no stamp, no Resend call, allowlist still enforced, key rules), `get_email`, `search_sent` with escaped wildcards, activity retention (last 200 rows, newest first, owner scoped), stamp counting and reset, sends per day chart, idempotent retry, failed and uncertain sends, allowlist add and remove, kill switch, key encryption, restricted key scope, rate limits, sign up cap, token scoping, export, owner unlimited sends, Obsidian mirror (JSON and SSE).
- `tests/http.test.ts` (4): same-origin check for dashboard mutations, including the canonical public origin behind a reverse proxy, wrong or missing origin, and a malformed `POSTBOX_PUBLIC_URL`.
- `tests/mcp.test.ts` (16): bearer auth, 401 and 429 behavior, initialize, tools/list, all nine tools over JSON-RPC, drafts, full email reads, search, owner scoping on `get_email` and `search_sent`, quota and allowlist tools, activity rows with ok, rejected and failed results plus rate limit rows, batch requests, tool errors.
- `tests/templates.test.ts` (3): four templates present, three HTML templates carry both color schemes and `@font-face` rules for the site fonts (the woff2 files must exist in `public/fonts`) and pass `validateHtml`, and no dashes, emoji, gradients, purple, scripts or fake proof.
- `tests/obsidian.test.ts` (2): append tool selection, parameter names, and the `brain` vault argument when the tool declares one.

CI in `.github/workflows/ci.yml` runs on every push to `main` and every pull request: `npm ci`, `npm run typecheck`, `npm test`, `npm run build` on Node 22. It passed on GitHub on the final commit of this release.

## Screenshots

All screenshots come from the running app in a Chromium browser. The dashboard screenshots show a local test account (`postbox-test-free@example.com`) on a local dev server with a local Resend stub. The data is real app state produced by real MCP calls (sends, a refused send, a failed send, a draft, activity rows). Nothing in the images is edited or mocked markup. `connect.jpg` shows the same test account with `POSTBOX_PUBLIC_URL` set to the production URL, and `template-first-email.jpg` was captured from the local dev server with the real site fonts loaded.

| File | What it shows |
| --- | --- |
| `docs/screenshots/dashboard-live.jpg` | The dashboard at 1440px: Live pill, stamps, Resend key, live activity rows (newest first; failed and rejected calls sit lower in the list), allowlist, clients, outbox with sent, failed and draft rows, and the email templates card. |
| `docs/screenshots/connect.jpg` | The connect page with the production MCP URL, bearer token, agent rules, tool reference and templates link. |
| `docs/screenshots/template-first-email.jpg` | The First email template card on `/templates`: purpose, fields to change, send instructions and the light mode preview in the site fonts. |
| `docs/screenshots/dashboard-mobile.jpg` | The whole dashboard at 375px width with the Live pill and the activity view. |

Browser checks during the build of this version covered: dashboard live updates from a real MCP call without a reload, the paused state and Refresh fallback when `/api/me` fails, activity order and result labels, the templates page previews in light and dark with Instrument fonts loaded, 375px and 390px layout without horizontal page overflow, and the connect page tool list.

## What is still untested

- Real GitHub OAuth sign in in a browser. Google sign in and one real Resend send to the owner's own address have been exercised in production. Real GitHub sign in through the OAuth app has not been clicked through yet.
- Real delivery to other recipients needs a verified domain at Resend and a matching sender address. Only own-address test sends have happened.
- Email templates are previewed in Chromium only. Gmail, Outlook, Apple Mail and other clients, and their dark mode handling, have not been checked. The styles use tables and inline styles for that reason, but it is unverified.
- The Obsidian mirror has been tested against a fake Obsidian MCP server (JSON and SSE), not against the owner's live Obsidian MCP address. The address must be reachable from Vercel over Streamable HTTP.
- Drafts can be stored, listed in the dashboard and read with `get_email`, but there is no send-draft or approve-draft flow yet. Sending a draft means calling `send_email` again with a new idempotency key.
- `get_email` returns bodies stored from this version onward. Outbox rows created before it have an empty body.
- Phone width was checked in a Chromium browser at 375px and 390px, not on a physical phone.
- The social preview image is in the repo at `docs/social-preview.png` (1280x640 PNG). GitHub only shows it after it is uploaded by hand in the repository settings.
- The Obsidian mirror address is not filtered by resolved IP (loopback and private ranges are allowed). It is owner only, so the risk is limited to the owner's own account.

## Project layout

```
src/app/            pages (landing, connect, dashboard, signin, templates, privacy, terms, abuse), API routes, globals.css and pages.css (design system)
src/components/     header, footer, connect client, templates browser, dashboard cards, custom SVG icons
src/lib/            schema, db, crypto, stamps, email, resend, templates, obsidian, ratelimit, audit, postbox service, mcp, http, session
src/auth.ts         Auth.js config with conditional GitHub and Google providers
tests/              vitest suites and helpers (PGlite, fake Resend, fake Obsidian MCP)
scripts/            asset renderer for og.png, the social preview and icons
docs/               social preview and real screenshots used in this README
.github/            CI workflow, issue templates and pull request template
```

Stack: Next.js 15 (App Router), React 19, Auth.js v5 (JWT sessions), Neon Postgres with `pg`, zod, Vitest and PGlite. Own CSS design system, no UI kit, no icon library. Fonts: Instrument Sans, Instrument Serif, JetBrains Mono.

`public/og.png`, `src/app/icon.svg`, `src/app/favicon.ico`, `src/app/apple-icon.png` and `docs/social-preview.png` are generated by `scripts/render-assets.mjs` with `@napi-rs/canvas`. The SVG, the ICO frames and the Apple icon come from one icon geometry in that script, so they stay in sync. `public/og.png`, the favicon and the Apple icon are not committed; `src/app/icon.svg` and `docs/social-preview.png` are committed and refreshed on every build. Edit the icon geometry in `scripts/render-assets.mjs` and commit the regenerated `src/app/icon.svg`.

## Community and contributing

- [CONTRIBUTING.md](CONTRIBUTING.md): local setup, tests, pull request checklist.
- [RULES.md](RULES.md): copy, design, template and MCP rules this project follows.
- [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md): expected behavior in issues and pull requests.
- [SECURITY.md](SECURITY.md): how to report a vulnerability privately.
- [SUPPORT.md](SUPPORT.md): where to ask for help.
- [CHANGELOG.md](CHANGELOG.md): changes by version.
- [ROADMAP.md](ROADMAP.md): what is planned next.
- [AUTHORS.md](AUTHORS.md): who maintains the project.
- [CITATION.cff](CITATION.cff): how to cite Postbox.

## License

MIT. See [LICENSE](LICENSE).
