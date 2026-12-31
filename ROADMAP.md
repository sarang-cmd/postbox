# Roadmap

Postbox stays small and focused: one safe job for an agent, send email through the owner's own Resend key, with hard limits the owner controls. This page is a direction, not a promise of dates.

## Done

- Hosted MCP endpoint with bearer tokens and five core tools.
- Dashboard with Resend key, allowlist, stamps, chart, connected clients, kill switch, outbox and Markdown export.
- Owner-only Obsidian mirror.
- Live dashboard with short polling, Live pill and Updates paused fallback with Refresh.
- Live MCP activity view with ok, rejected and failed results, last 200 calls kept.
- Email templates with light and dark variants, a guide page and copy buttons.
- More tools: `get_email`, `search_sent`, `get_quota`, `list_allowlist`, and draft mode plus optional HTML on `send_email`.
- README with real screenshots, community files, issue and pull request templates, CI workflow and a social preview image.

## Next

- Draft review flow: review a stored draft in the dashboard and release it with the stamps and checks of a normal send. Today drafts can only be read and copied.
- Verified domain helper: check the Resend domain list and tell the owner which from addresses will work before a send fails.
- Real browser run of GitHub sign in on production, recorded in the README untested list as done.
- Test the email templates in common mail clients and record what wraps, stacks or loses color, then adjust the templates.
- Account deletion flow that removes the account, tokens, allowlist, outbox and activity rows while keeping audit rows with the link cleared.

## Later

- Postman style batching: one agent call queues several emails that the owner reviews and releases together.
- A real sent email review page that renders the stored HTML safely for the owner.
- Optional delivery webhooks or bounce notes from Resend, shown on the outbox row.
- More template choices that keep the same plain, human style. No marketing automation, no drip campaigns.

## Not planned

- Incoming mail, inbox hosting or a full email client.
- Sending to addresses outside the allowlist or buying contact lists.
- Paid plans, billing or ads.
- Tracking pixels, link tracking or open rates.
- HTML editors with scripts, remote images or third party embeds.
- Purple gradients, emoji and invented social proof.
