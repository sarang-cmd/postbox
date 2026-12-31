import { SiteFooter, SiteHeader } from "@/components/SiteHeader";

export const metadata = {
  title: "Privacy",
  description: "What Postbox stores, what it never stores, and who processes data on its behalf.",
};

export default function PrivacyPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="wrap-narrow">
          <header className="page-head">
            <span className="eyebrow">Privacy</span>
            <h1>Short policy, small data.</h1>
            <p>
              Postbox is a free tool run by Sarang, a student in Dresden, Germany. This page says in plain words what
              Postbox stores, why, and how to get it deleted. It is a plain language summary, not legal advice.
            </p>
          </header>
          <article className="prose">
            <p className="muted">Last updated: 31 December 2026</p>

            <h2>What Postbox stores</h2>
            <ul>
              <li>
                <b>Account:</b> the email address, name, avatar URL and GitHub username your sign in provider shares, plus
                the provider account id. We never see your GitHub or Google password.
              </li>
              <li>
                <b>Resend key:</b> your key encrypted with AES-256-GCM, plus the last four characters, the key scope
                (full or sending access) and the date you added it.
              </li>
              <li>
                <b>Allowlist:</b> the recipient addresses you add, and the date.
              </li>
              <li>
                <b>Connected clients:</b> a name you choose, the first 12 characters of each bearer token, a SHA-256 hash of
                the token, and when it was created, last used and revoked.
              </li>
              <li>
                <b>Outbox log:</b> recipient, subject, the plain text body and HTML version you sent or saved as a draft, time,
                status, the client name, the idempotency key, the Resend message id, error text from Resend and, for the owner
                account, whether the Obsidian mirror worked.
              </li>
              <li>
                <b>MCP activity:</b> tool name, result, a short detail, client name and time for the last 200 MCP calls on your
                account, shown in the live activity view.
              </li>
              <li>
                <b>Audit log:</b> security relevant actions such as key changes, allowlist changes, token changes, the kill
                switch and sends, with small details like recipient and subject and a hashed IP address.
              </li>
              <li>
                <b>Rate limit counters:</b> short lived counters keyed by a hash of your IP address or by your token or
                account id. They expire on their own.
              </li>
              <li>
                <b>Owner only settings:</b> the Obsidian MCP address and the name of the append tool Postbox found there.
              </li>
            </ul>

            <h2>What Postbox never stores</h2>
            <ul>
              <li>Email bodies in logs, audit rows or error messages. The outbox keeps the body and HTML so get_email can return them.</li>
              <li>Raw bearer tokens. They are shown once and stored only as a SHA-256 hash.</li>
              <li>Raw IP addresses. Rate limits and audit rows use a keyed hash.</li>
              <li>Raw Resend keys in readable form. After the one call that tests a key, only ciphertext is kept.</li>
              <li>Cookies for analytics, ads or tracking. There are none.</li>
            </ul>

            <h2>Why Postbox stores it</h2>
            <p>
              Account data is used to sign you in. The encrypted key is used only to send email when your agent calls
              send_email. Allowlist, stamps, idempotency records, outbox bodies and MCP activity exist to stop mistakes and
              abuse, to show you what your agents sent and to let you read an email again. Rate limit counters slow down
              automated attacks. Nothing is sold, and nothing is used for advertising.
            </p>

            <h2>Who processes data</h2>
            <ul>
              <li>
                <b>Vercel</b> hosts the website and API, and keeps short lived request logs.
              </li>
              <li>
                <b>Neon</b> hosts the Postgres database in the United States (us-east-1).
              </li>
              <li>
                <b>Resend</b> sends the email. Postbox sends your Resend key and the message to Resend when a send runs. Your
                own Resend account and its privacy terms apply to that message.
              </li>
              <li>
                <b>GitHub and Google</b> handle sign in. Each provider&apos;s privacy policy applies to that step.
              </li>
              <li>
                <b>Your Obsidian MCP server</b>, only on the owner account and only if the owner turns the mirror on. Postbox
                sends one line per accepted email (time, recipient, subject) to the address the owner saved.
              </li>
            </ul>

            <h2>Cookies</h2>
            <p>
              Postbox sets one essential cookie after sign in. It holds a signed session token from Auth.js and keeps you
              signed in for up to 30 days. It is not used for tracking. Signing out clears it.
            </p>

            <h2>How long data is kept</h2>
            <p>
              Your account, allowlist, tokens, outbox, MCP activity and audit rows stay while your account exists. Activity
              rows are trimmed to the latest 200 per account. Rate limit counters expire within minutes to hours. When you ask for deletion, the account and all related rows are removed from
              the live database within 7 days. Resend keeps its own email logs under its own policy.
            </p>

            <h2>Delete your data or ask a question</h2>
            <p>
              Open an issue at{" "}
              <a href="https://github.com/sarang-cmd/postbox/issues" target="_blank" rel="noreferrer">
                github.com/sarang-cmd/postbox/issues
              </a>{" "}
              with the title <code>Data request</code>, or use the <a href="/abuse">abuse page</a>. Do not post private
              details in a public issue. Write that you need a private channel and you will get one. You can also ask for a
              copy of your outbox as Markdown from the dashboard at any time.
            </p>

            <h2>Your rights</h2>
            <p>
              Under the GDPR you can ask for access, correction, deletion, restriction or a portable copy of your personal
              data, and you can object to processing. You can also complain to a data protection authority, for example the
              Saxon data protection authority in Germany. Postbox handles these requests as described above.
            </p>

            <h2>Security</h2>
            <p>
              Traffic uses HTTPS. Resend keys are encrypted with AES-256-GCM under a server key kept outside the database.
              Bearer tokens are hashed. Inputs are validated, external calls have timeouts, and every send is checked
              against the allowlist, stamps and the kill switch. No system is perfect. If you find a problem, report it
              through the <a href="/abuse">abuse page</a> or open a private security advisory on GitHub.
            </p>

            <h2>Children</h2>
            <p>Postbox is not directed at children under 16. You must be at least 16 years old to use it.</p>

            <h2>Changes</h2>
            <p>
              If this policy changes, the date above changes too. Bigger changes will be noted on the project&apos;s GitHub
              page.
            </p>
          </article>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
