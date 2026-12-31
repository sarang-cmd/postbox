# Project rules

These are the rules Postbox follows for copy, design, templates, MCP behavior and tests. They apply to every change.

## Copy

- Plain English. Short sentences. Say what happens and what happens next.
- No em dashes and no en dashes anywhere. Use commas, periods, or the word "to" for ranges. Check code, copy, docs, comments and commit messages.
- No emoji.
- No invented numbers, quotes, testimonials, customer logos or testimonials style proof. Only facts that can be checked in the repo or the running app.
- Error messages for sends end with "No email was sent." when nothing was sent. The quota message stays `no stamps left today, reset at 07:30 Berlin` so agents stop retrying.
- Times shown to people are Europe/Berlin. Stamp day starts at 07:30 Berlin.
- Use "stamps" for the daily send pool. Use "owner" for the account holder. Use "client" for a bearer token or connected agent.

## Design

- Keep the existing Postbox look: warm dark canvas, neutral ink, one signal orange, mint for good states, amber for warnings. Fonts are Instrument Sans, Instrument Serif and JetBrains Mono.
- No purple, no purple gradients, no rainbow accents. Use the CSS variables in `src/app/globals.css` and existing component classes in `src/app/pages.css` before adding new styles.
- New UI is an add on. Do not restyle what already works.
- Mobile works at 390px. Cards stack, long strings wrap, tables scroll inside their card, and the page itself never scrolls sideways.
- Motion is subtle. Respect `prefers-reduced-motion`.
- Icons come from `src/components/icons.tsx`. No icon library, no UI kit.

## Email templates

- Templates live in `src/lib/templates.ts` and are shown on `/templates`. Keep the four: First email, Short note, Longer letter, Plain text.
- Style with tables and inline styles, plus a `prefers-color-scheme: dark` block in the head. Same fonts and neutral palette as the site. No external images, no web font links that block rendering, no scripts, no tracking pixels.
- No gradients, no purple, no emoji, no fake testimonials or stats. Placeholders go in `[brackets]`.
- Each template keeps the same fields: name, summary, subject, purpose, change list, send instructions, html (or null) and text.
- Both versions (plain text and HTML) must say the same thing. The plain text template leaves html out.

## MCP tools

- Authenticate every request with the bearer token. Every query is scoped by the token owner's user id.
- `send_email` requires an idempotency key. A retry with the same key returns the first result and never sends twice. A draft key cannot become a real send and a spent key cannot become a draft.
- The allowlist applies to every send and every draft. The kill switch and stamp pool apply to real sends only. Drafts spend no stamp and call no provider.
- Real sends hold the stamp when Resend does not confirm. Never resend automatically.
- Validate inputs with zod in `src/lib/mcp.ts` and dedicated validators in `src/lib/email.ts`. Reject unknown fields.
- HTML email is optional and must pass `validateHtml`: no scripts, iframes, embedded objects, `javascript:` links or null bytes, and no more than 40000 characters.
- Tool results give humans a short text answer and give agents `structuredContent` with stable fields.
- Activity rows are a convenience view: tool name, result (`ok`, `rejected`, `failed`), a short detail without bodies, client and time. Keep the last 200 rows per account. An activity write failure never breaks a tool call.

## Storage and privacy

- Email bodies and HTML are stored in the outbox so `get_email` can return them. Never write bodies, keys or tokens to logs, audit rows or error messages.
- Resend keys are encrypted at rest with AES-256-GCM and AAD bound to the account id. Only the last 4 characters are ever returned.
- IP addresses exist only as HMAC hashes.
- Schema changes are additive and safe to run again: `CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`, guarded constraint updates.

## Tests

- Tests use PGlite, a fake Resend server and a fake Obsidian server. No real network, no real keys, no production database.
- Every behavior change needs a test. Every new MCP tool needs a test for success, bad input and owner scoping.
- Run `npm run typecheck`, `npm test` and `npm run build` before you push.
- The CI workflow in `.github/workflows/ci.yml` runs the same three commands.
