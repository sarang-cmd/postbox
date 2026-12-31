# Support

Need help with Postbox? Here is where to look and where to ask.

## Read first

- [README.md](README.md): what Postbox does, how a send works, setup, environment variables, the MCP tools table and what is still untested.
- `/templates` on the running app: how to use each email template and how to send it with `send_email`.
- `/connect` after sign in: the MCP URL, a bearer token, a ready to paste config and the tool reference.
- `/privacy`, `/terms` and `/abuse`: what is stored and the rules for using the service.

## Ask a question or report a bug

Open an issue on GitHub: [sarang-cmd/postbox/issues](https://github.com/sarang-cmd/postbox/issues). Pick the bug report or feature request template and fill in what it asks.

For bug reports, include:

- What you did, step by step.
- What you expected and what happened instead.
- The exact error text from the tool result or dashboard response, without tokens, keys or email bodies.
- Where it happened: the hosted site or a local run, plus browser and agent client if relevant.
- The MCP tool name and arguments (with secrets removed) if the problem is on the MCP endpoint.

## Security problems

Do not open a public issue. Follow [SECURITY.md](SECURITY.md) and use GitHub private vulnerability reporting.

## Abuse and unwanted mail

If an agent using Postbox sent you mail you did not want, follow the steps on the public abuse page: `https://postbox-mcp.vercel.app/abuse`. Include the recipient address, the sender's Postbox account if you know it, and the time. Never send a Resend key or bearer token.

## What support cannot do

- Recover a bearer token or a Resend key. Tokens are shown once and stored as hashes; Resend keys cannot be decrypted back to plaintext by support. Create a new token or replace the key in the dashboard.
- Send mail for you or raise stamp limits beyond the owner account rules.
- Delete an account through a form. There is no self-serve deletion yet; the operator handles deletion requests directly.
