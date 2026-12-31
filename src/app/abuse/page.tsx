import { SiteFooter, SiteHeader } from "@/components/SiteHeader";
import { ArrowUpRightIcon, ShieldIcon } from "@/components/icons";

export const metadata = {
  title: "Report abuse",
  description: "How to report unwanted, harmful or illegal email sent through Postbox.",
};
export const dynamic = "force-dynamic";

const abuseEmail = (process.env.POSTBOX_ABUSE_EMAIL || "").trim();
const repoIssues = "https://github.com/sarang-cmd/postbox/issues/new?labels=abuse&title=Abuse%20report";

export default function AbusePage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <div className="wrap-narrow">
          <header className="page-head">
            <span className="eyebrow">Abuse</span>
            <h1>Report abuse.</h1>
            <p>
              Postbox sends mail through its users&apos; own Resend accounts. If someone used Postbox to send you unwanted,
              harmful or illegal email, tell us. We can pause the account and cut off its clients.
            </p>
          </header>
          <article className="prose">
            <div className="callout" style={{ marginTop: 0 }}>
              <p style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
                <ShieldIcon size={20} />
                <span>
                  <b>Fastest route:</b> open an abuse report on GitHub. A public issue is fine for the basics. For sensitive
                  details, open a private report instead.
                </span>
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
                <a className="btn btn-primary" href={repoIssues} target="_blank" rel="noreferrer">
                  Open an abuse report
                  <ArrowUpRightIcon size={16} />
                </a>
                <a
                  className="btn btn-ghost"
                  href="https://github.com/sarang-cmd/postbox/security/advisories/new"
                  target="_blank"
                  rel="noreferrer"
                >
                  Private report
                </a>
                {abuseEmail && (
                  <a className="btn btn-ghost" href={`mailto:${abuseEmail}?subject=Postbox%20abuse%20report`}>
                    Email {abuseEmail}
                  </a>
                )}
              </div>
            </div>

            <h2>What to include</h2>
            <ul>
              <li>The sender address and the date and time you received the email.</li>
              <li>The full message headers if you have them, especially Received, Return-Path and Message-ID.</li>
              <li>What the email asked for or threatened, and whether you ever gave consent to be contacted.</li>
              <li>The repository issue number or a way to reach you privately if the details are sensitive.</li>
            </ul>
            <p>
              Never send passwords, API keys or one time codes. Nobody from Postbox will ask for them. Do not include
              private details in a public GitHub issue.
            </p>

            <h2>What happens next</h2>
            <ul>
              <li>We read the report and look at the matching outbox and audit rows: recipient, subject, time and client.</li>
              <li>If the report looks credible, the account&apos;s kill switch goes on, so no further mail can leave.</li>
              <li>Connected bearer tokens are revoked and the account can be removed.</li>
              <li>
                Because every user sends through their own Resend key, serious cases can also be reported to Resend so they
                can act on that Resend account. Postbox never sees the user&apos;s key in readable form.
              </li>
              <li>We aim to answer within 48 hours. This is a free project run by one student, so it can take a little longer.</li>
            </ul>

            <h2>What Postbox cannot do</h2>
            <ul>
              <li>It cannot recall an email that was already delivered.</li>
              <li>It cannot receive replies. Postbox has no inbox.</li>
              <li>It keeps email bodies only in the account owner&apos;s outbox, so abuse reports are matched by recipient, subject, time and logs.</li>
            </ul>

            <h2>Spam from an address you do not recognise</h2>
            <p>
              If the email never mentions Postbox, it probably did not come from us. Check the headers for the real sending
              provider and report it there. If the headers or the body mention Postbox, or you found a Postbox connect link,
              report it here.
            </p>
          </article>
        </div>
      </main>
      <SiteFooter />
    </>
  );
}
