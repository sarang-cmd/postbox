import Link from "next/link";
import { SiteFooter, SiteHeader } from "@/components/SiteHeader";
import { TemplatesBrowser } from "@/components/TemplatesBrowser";

export const metadata = {
  title: "Email templates",
  description:
    "Four plain, themed email templates for Postbox: a first email, a short note, a longer letter and a plain text note.",
};

export default function TemplatesPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="wrap templates-wrap">
          <header className="page-title">
            <div>
              <span className="eyebrow">Email templates</span>
              <h1>Four emails worth opening.</h1>
              <p>
                Short, plain emails that match Postbox: the same type, the same warm neutrals, light and dark. Each one has a
                plain text version and, except the plain text template, a formatted HTML version. Fill in the fields in
                [brackets], then let your agent send it.
              </p>
            </div>
          </header>

          <section className="card templates-howto" aria-label="How to send a template with MCP">
            <div className="card-head">
              <div>
                <h2 className="card-title">How to send one with MCP</h2>
                <p className="card-desc">Three steps, then it is in the outbox.</p>
              </div>
              <Link href="/connect" className="btn btn-ghost btn-sm">
                Connect an agent
              </Link>
            </div>
            <ol className="howto-steps">
              <li>
                <b>Copy and fill in.</b> Use the Copy HTML and Copy text buttons on a template. Replace every field in
                [brackets] and keep both versions in step.
              </li>
              <li>
                <b>Call send_email.</b> Put the plain text in <code>body</code>, the formatted version in <code>html</code>,
                the recipient in <code>to</code> and the subject line in <code>subject</code>. Add a new{" "}
                <code>idempotency_key</code>.
              </li>
              <li>
                <b>Check the result.</b> A real send spends one stamp and can be read back in full with <code>get_email</code>.
                Send to your own address first. Until you verify a domain at Resend, the default sender only delivers to the
                address that owns your Resend key.
              </li>
            </ol>
            <div className="code-block" style={{ marginTop: 16 }}>
              <div className="code-block-head">
                <span>send_email arguments</span>
              </div>
              <pre>{`{
  "to": "you@example.com",
  "subject": "Hello from [Name]",
  "body": "Plain text version from the template...",
  "html": "<!doctype html>...",
  "idempotency_key": "first-email-001"
}`}</pre>
            </div>
            <p className="field-hint">
              Prefer a draft first? Add <code>&quot;draft&quot;: true</code>. Postbox stores the message without sending it,
              spends no stamp and shows it in the outbox. The Plain text template has no HTML, so leave <code>html</code> out.
            </p>
          </section>

          <TemplatesBrowser />
          <div style={{ height: 32 }} />
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
