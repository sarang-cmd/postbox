import { SiteFooter, SiteHeader } from "@/components/SiteHeader";

export const metadata = {
  title: "Terms",
  description: "The short, plain language terms for using Postbox.",
};

export default function TermsPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="wrap-narrow">
          <header className="page-head">
            <span className="eyebrow">Terms</span>
            <h1>The deal, in plain words.</h1>
            <p>
              These terms cover your use of Postbox, a free hosted MCP server and dashboard that sends email through your
              own Resend account. By signing in or using the MCP endpoint you agree to them. This is a plain language
              summary, not legal advice.
            </p>
          </header>
          <article className="prose">
            <p className="muted">Last updated: 30 December 2026</p>

            <h2>Who runs Postbox</h2>
            <p>
              Postbox is a free project run by Sarang, a student in Dresden, Germany. It is not a company. You can reach the
              maintainer through <a href="https://github.com/sarang-cmd/postbox/issues" target="_blank" rel="noreferrer">GitHub issues</a>{" "}
              or the <a href="/abuse">abuse page</a>.
            </p>

            <h2>Who can use it</h2>
            <ul>
              <li>You must be at least 16 years old and use a real email address verified by GitHub or Google.</li>
              <li>One person, one account. Do not create accounts to get around limits or a suspension.</li>
              <li>
                Sign up is open, but it is guarded: there is a daily limit on new accounts and a rate limit on sign in
                attempts. Postbox may pause new sign ups.
              </li>
            </ul>

            <h2>What Postbox does</h2>
            <p>
              Postbox stores your Resend API key encrypted, checks every recipient against your allowlist, enforces daily
              stamps and passes each message to Resend with an idempotency key. Resend sends the email from your Resend
              account. You are the sender. Resend&apos;s terms and acceptable use policy apply to your Resend account and
              to every message you send, and so do anti-spam and data protection laws that apply to you.
            </p>
            <p>
              Postbox does not run your Resend account, does not receive replies, and does not read or store the body of
              your emails.
            </p>

            <h2>Acceptable use</h2>
            <p>You agree not to use Postbox to send or enable:</p>
            <ul>
              <li>Spam, chain letters, mass mail or any email to people who did not expect it.</li>
              <li>Phishing, malware, scams, impersonation or anything unlawful, threatening or harassing.</li>
              <li>Email that breaks Resend&apos;s policies or the law where you or the recipient live.</li>
              <li>
                Attempts to get around the allowlist, stamps, rate limits, sign up guard or kill switch, or to probe, scan
                or access another account.
              </li>
            </ul>
            <p>
              The allowlist is a safety rail, not consent. Being on the allowlist does not make an unwanted email
              acceptable. Automated agents act for you: you are responsible for what they send.
            </p>

            <h2>Limits in v1</h2>
            <ul>
              <li>Free accounts have one shared pool of 5 sends per stamp day. The stamp day resets at 07:30 Europe/Berlin.</li>
              <li>The owner account has no daily stamp limit. That is a founder setting, not a paid plan, and it can change.</li>
              <li>A send that Resend refuses does not spend a stamp. A send whose delivery Resend does not confirm stays pending and holds the stamp.</li>
              <li>Requests are rate limited per bearer token and per IP address. Allowlist size, token count and message size are capped.</li>
              <li>There is no paid plan, no billing, no SLA and no backup promise. Postbox may change, pause or shut down at any time.</li>
            </ul>

            <h2>Your Resend key and your content</h2>
            <p>
              You keep ownership of your Resend key, your email content and your recipient list. You give Postbox permission
              to store and use your Resend key only to send the messages you or your agents request. You can replace the key
              in the dashboard at any time. Replacing it stops the old key from being used on the next call.
            </p>

            <h2>Suspension and termination</h2>
            <p>
              Postbox may pause sending, revoke tokens or remove an account if it is used for abuse, breaks these terms, or
              harms the reputation of the service or of Resend. Where it is safe and reasonable, you will be told through
              GitHub or email. You can stop using Postbox at any time and ask for deletion as described in the{" "}
              <a href="/privacy">privacy policy</a>.
            </p>

            <h2>No warranty</h2>
            <p>
              Postbox is provided as is and as available, without warranties of any kind, express or implied, including
              fitness for a particular purpose and uninterrupted or error free operation. Email can be delayed, filtered or
              lost, and third party providers can fail.
            </p>

            <h2>Limitation of liability</h2>
            <p>
              To the extent the law allows, Sarang is not liable for indirect or consequential damages, lost profits, lost
              data or missed messages. Nothing in these terms limits liability for intent, gross negligence, or any
              liability that cannot be limited by law. Mandatory consumer rights under the law of your country stay
              untouched.
            </p>

            <h2>Changes and law</h2>
            <p>
              These terms can change with the service. The date above shows the latest version, and bigger changes will be
              noted on GitHub. German law applies, without limiting mandatory protections you have where you live.
            </p>
          </article>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
