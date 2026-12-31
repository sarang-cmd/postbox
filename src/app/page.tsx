import Link from "next/link";
import {
  ArrowRightIcon,
  ArrowUpRightIcon,
  BoltIcon,
  CheckIcon,
  KeyIcon,
  LockIcon,
  PauseIcon,
  ShieldIcon,
  UsersIcon,
} from "@/components/icons";
import { SiteFooter, SiteHeader } from "@/components/SiteHeader";

const facts = [
  { value: "5 stamps", label: "a day for every free account, in one shared pool" },
  { value: "07:30", label: "Berlin time is when the stamp day resets, summer and winter" },
  { value: "9 tools", label: "send, read, search, quota, allowlist and drafts" },
  { value: "1 address", label: "in the default allowlist: just your own email" },
];

const tools = [
  {
    name: "send_email",
    text: "Send an email to an allowlisted recipient, as plain text or with an HTML template. Needs an idempotency_key, so a retry returns the first result and never sends twice. Set draft: true to save a draft without sending.",
  },
  {
    name: "list_sent",
    text: "Read your recent outbox: time, recipient, subject, status and the client that spent the stamp.",
  },
  {
    name: "get_email",
    text: "Read one outbox entry in full, including the stored text and HTML.",
  },
  {
    name: "search_sent",
    text: "Find earlier emails by recipient or subject.",
  },
  {
    name: "quota_left",
    text: "See the stamps left today, the reset time and whether sending is paused.",
  },
  {
    name: "get_quota",
    text: "See the full quota: left and used today, daily limit and reset time.",
  },
  {
    name: "list_allowlist",
    text: "List every address that is allowed to receive mail.",
  },
  {
    name: "allowlist_add",
    text: "Allow one more recipient address.",
  },
  {
    name: "allowlist_remove",
    text: "Take a recipient address away again.",
  },
];

const safety = [
  {
    icon: <UsersIcon size={19} />,
    title: "Allowlist only",
    text: "No address outside your list can receive mail. The check runs before a stamp is spent and before Resend is called.",
  },
  {
    icon: <BoltIcon size={19} />,
    title: "Idempotent by key",
    text: "Every send carries an idempotency key, stored under a unique constraint and passed on to Resend. A retried call returns the first result.",
  },
  {
    icon: <PauseIcon size={19} />,
    title: "One click stop",
    text: "The kill switch blocks every send for your account at once. Tokens, allowlist and settings stay exactly where they are.",
  },
  {
    icon: <LockIcon size={19} />,
    title: "Key encrypted at rest",
    text: "Your Resend key is sealed with AES-256-GCM under a server key and bound to your account. The API never returns it.",
  },
  {
    icon: <KeyIcon size={19} />,
    title: "Tokens hashed, revocable",
    text: "Bearer tokens are stored as SHA-256 hashes and shown once. Revoking a token cuts that client off on its next call.",
  },
  {
    icon: <ShieldIcon size={19} />,
    title: "Minimal data",
    text: "Postbox keeps recipient, subject, body, time, status and client with your outbox. Bodies are never written to logs, and raw IP addresses are never stored.",
  },
];

export default function LandingPage() {
  return (
    <>
      <SiteHeader />
      <main id="main">
        <section className="hero">
          <div className="wrap hero-grid">
            <div className="reveal">
              <span className="eyebrow">Hosted MCP server for email</span>
              <h1>
                Your agent can <em>send email</em> now.
              </h1>
              <p className="hero-lede">
                Postbox gives any MCP agent one safe job: send email through your own Resend key. You choose who can
                receive. Postbox handles the stamps, the allowlist and the stop button.
              </p>
              <div className="hero-actions">
                <Link href="/dashboard" className="btn btn-primary btn-lg">
                  Open the dashboard
                  <ArrowRightIcon size={17} />
                </Link>
                <Link href="/connect" className="btn btn-ghost btn-lg">
                  See the connect steps
                </Link>
              </div>
              <div className="hero-note">
                <span>
                  <CheckIcon size={14} /> Free while in v1
                </span>
                <span>
                  <CheckIcon size={14} /> Five stamps a day
                </span>
                <span>
                  <CheckIcon size={14} /> Your key stays yours
                </span>
              </div>
            </div>

            <div className="hero-art reveal reveal-2" aria-hidden="true">
              <div className="postcard">
                <div className="postcard-top">
                  <span className="postcard-label">OUTBOX</span>
                  <span className="pill pill-good">
                    <span className="dot" /> Sent via Resend
                  </span>
                </div>
                <div className="postcard-to">
                  <span>To</span> you@example.com
                </div>
                <div className="postcard-subject">Notes from Dresden, week 14</div>
                <div className="postcard-body">
                  Three plain lines, written by an agent and sent with your key. No tracking pixels, no fuss.
                </div>
                <div className="postcard-foot">
                  <div className="postcard-id">
                    client <b>Claude</b>
                    <br />
                    key <b>order-2041</b>
                  </div>
                  <div className="postage">
                    <span>POSTBOX</span>
                    <b>4/5</b>
                  </div>
                </div>
              </div>
              <div className="tool-call">
                <div className="tool-call-head">
                  <span className="dot" /> Agent calls send_email
                </div>
                <pre>{`{
  "to": "you@example.com",
  "subject": "Notes from Dresden, week 14",
  "body": "Three plain lines...",
  "idempotency_key": "order-2041"
}`}</pre>
                <div className="tool-call-foot">Stamps left today: 4 of 5</div>
              </div>
            </div>
          </div>
        </section>

        <section aria-label="Postbox in four numbers">
          <div className="wrap">
            <div className="fact-strip">
              {facts.map((fact) => (
                <div className="fact" key={fact.value}>
                  <b>{fact.value}</b>
                  <span>{fact.label}</span>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="section" id="how">
          <div className="wrap">
            <div className="section-head">
              <div>
                <span className="eyebrow">How it works</span>
                <h2>Three steps. Then your agent writes the mail.</h2>
              </div>
              <div>
                <p>
                  Postbox sits between your agent and Resend. The agent never sees your Resend key. You never hand out your
                  login. Every tool call runs the same checks: kill switch, allowlist, stamps, idempotency key.
                </p>
              </div>
            </div>
            <div className="steps">
              <article className="step reveal">
                <span className="step-num">01</span>
                <h3>Sign in and add your Resend key</h3>
                <p>
                  Postbox tests the key with one call to Resend, encrypts it with AES-256-GCM and never shows it again.
                  Replacing it takes one click. Start with <code>onboarding@resend.dev</code> if you have no domain yet.
                </p>
              </article>
              <article className="step reveal reveal-1">
                <span className="step-num">02</span>
                <h3>Choose who can receive</h3>
                <p>
                  Sending works only to addresses on your allowlist. A new account starts with just your own email.
                  Everything else is refused before Resend is called and before a stamp is spent.
                </p>
              </article>
              <article className="step reveal reveal-2">
                <span className="step-num">03</span>
                <h3>Paste two lines into your agent</h3>
                <p>
                  Give Freebuff, Claude or Cursor the MCP URL and a bearer token. Each client gets its own token, so the
                  outbox shows which client spent the stamp. Revoke one at any time.
                </p>
              </article>
            </div>
          </div>
        </section>

        <section className="section" id="tools">
          <div className="wrap">
            <div className="section-head">
              <div>
                <span className="eyebrow">The nine tools</span>
                <h2>Small on purpose.</h2>
              </div>
              <div>
                <p>
                  Every tool does one thing. The MCP endpoint speaks Streamable HTTP with JSON responses and takes a bearer
                  token. No cookies, no shared login, no way for one agent to send as another user.
                </p>
              </div>
            </div>
            <div className="tools-table">
              {tools.map((tool) => (
                <div className="tool-row" key={tool.name}>
                  <code>{tool.name}</code>
                  <p>{tool.text}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="section" id="stamps">
          <div className="wrap">
            <div className="section-head">
              <div>
                <span className="eyebrow">Stamps</span>
                <h2>Five sends a day. One quiet reset.</h2>
              </div>
              <div>
                <p>
                  Agents retry. Stamps make that safe. A free account gets one shared pool of five sends per day, and a
                  stamp is spent only when Resend accepts the message.
                </p>
              </div>
            </div>
            <div className="stamp-explain">
              <div className="stamp-explain-main reveal">
                <span className="eyebrow">Daily pool</span>
                <h3>Five stamps. Reset at 07:30 Berlin.</h3>
                <p>
                  The stamp day starts at 07:30 Europe/Berlin, winter and summer. When the pool is empty, send_email returns
                  a clear message and your agent stops instead of looping.
                </p>
                <div className="stamp-row" aria-hidden="true">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <span className="stamp-tile is-live" key={n}>
                      {n}
                    </span>
                  ))}
                </div>
              </div>
              <div className="stamp-explain-side">
                <div className="quote-card reveal reveal-1">
                  <span className="quote-label">What the agent sees when stamps run out</span>
                  <blockquote>no stamps left today, reset at 07:30 Berlin (in 3h 12m). No email was sent.</blockquote>
                  <small>
                    The tool result is marked as an error with that message, so a careful agent stops and tells its owner.
                    The count resets at 07:30 Berlin time, winter or summer.
                  </small>
                </div>
                <div className="quote-card reveal reveal-2">
                  <span className="quote-label">The owner account</span>
                  <blockquote>One owner account. No daily cap.</blockquote>
                  <small>
                    The founder&apos;s account sends without a stamp limit. Everyone else shares the same five a day. A send
                    that Resend refuses does not spend a stamp.
                  </small>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="section">
          <div className="wrap">
            <div className="section-head">
              <div>
                <span className="eyebrow">Safe by default</span>
                <h2>Nothing goes out by accident.</h2>
              </div>
              <div>
                <p>
                  Postbox is built for agents that retry, misread instructions or get tricked by a web page. There is no
                  setting that lets an agent skip the allowlist, and no tool that reads your Resend key back.
                </p>
              </div>
            </div>
            <div className="safety-grid">
              {safety.map((item) => (
                <article className="safety" key={item.title}>
                  <span className="safety-icon">{item.icon}</span>
                  <h3>{item.title}</h3>
                  <p>{item.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section className="section section-last">
          <div className="wrap">
            <div className="cta-panel reveal">
              <div>
                <h2>Give your agent a postbox.</h2>
                <p>
                  Sign in with GitHub or Google, add a Resend key and connect your first client in about three minutes.
                  Open sign up. Free while in v1.
                </p>
              </div>
              <div className="cta-actions">
                <Link href="/dashboard" className="btn btn-primary btn-lg">
                  Open the dashboard
                  <ArrowRightIcon size={17} />
                </Link>
                <a
                  href="https://github.com/sarang-cmd/postbox#readme"
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-ghost btn-lg"
                >
                  Read the README
                  <ArrowUpRightIcon size={16} />
                </a>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
