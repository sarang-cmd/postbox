# Contributing to Postbox

Thanks for taking a look. Postbox is small on purpose: a hosted MCP server and dashboard that lets agents send email through the owner's own Resend key. Small, focused changes are the easiest to review and merge.

## Ground rules

- Read [RULES.md](RULES.md) first. It lists the copy, design, template and MCP rules.
- Do not use em dashes or en dashes anywhere: code, copy, docs, comments or commits.
- No emoji. No purple gradients. No invented stats or testimonials. Keep the existing design language.
- Security reports do not go in public issues. Use [SECURITY.md](SECURITY.md).
- By contributing you agree that your work is released under the MIT license in [LICENSE](LICENSE).

## Set up locally

Requirements: Node.js 22.x and a Postgres database (Neon free plan works).

```bash
cp .env.example .env.local
# fill DATABASE_URL, AUTH_SECRET and POSTBOX_ENCRYPTION_KEY
npm ci
npm run dev
```

The schema is created on the first database call. OAuth variables can stay empty for local work on public pages, the MCP endpoint and tests. To sign in locally, add GitHub or Google OAuth credentials with callback URLs on `http://localhost:3000`.

## Before you open a pull request

Run the same checks as CI:

```bash
npm run typecheck
npm test
npm run build
```

- `npm test` uses PGlite and local fake servers. It needs no database, no network and no real Resend key. Never point tests at a real Resend key or a production database.
- Add or update tests for any behavior change, especially in `src/lib/postbox.ts`, `src/lib/mcp.ts`, `src/lib/email.ts` and `src/lib/templates.ts`.
- If you change UI, check it in a browser at desktop width and at 390px. Take any screenshot you add to docs from the running app, never from a mock or design tool file.
- Update `README.md` and `CHANGELOG.md` when behavior, tools, copy or setup changes.

## Commit and pull request style

- One topic per pull request. Keep refactors separate from feature work.
- Write commit messages in the imperative: "Add search_sent tool", "Fix mobile card headers".
- Describe what changed, why, and how you checked it. Say plainly if something was not checked.
- UI changes: include a screenshot or a short description of the browser check.

## Pull request checklist

- [ ] `npm run typecheck` passes.
- [ ] `npm test` passes.
- [ ] `npm run build` passes.
- [ ] New behavior has tests.
- [ ] No em dashes, en dashes or emoji in the diff.
- [ ] No secrets, keys, tokens, real email addresses or bodies in the diff or test fixtures.
- [ ] Auth, owner scoping, allowlist, stamps, kill switch and idempotency rules still hold.
- [ ] README or CHANGELOG updated when needed.
