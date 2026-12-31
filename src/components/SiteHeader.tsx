import Link from "next/link";
import { BrandMark, GithubIcon } from "./icons";
import { SignOutButton } from "./SignOutButton";

export type HeaderUser = { email: string; image: string | null; name: string | null } | null;

export function SiteHeader({
  user = null,
  active,
}: {
  user?: HeaderUser;
  active?: "home" | "dashboard" | "connect";
}) {
  const initial = (user?.name || user?.email || "?").trim().charAt(0).toUpperCase();
  return (
    <header className="site-header">
      <div className="wrap site-header-inner">
        <Link href="/" className="brand" aria-label="Postbox home">
          <BrandMark size={30} className="brand-mark" />
          <span>Postbox</span>
        </Link>
        <nav className="nav nav-desktop" aria-label="Main">
          {user ? (
            <>
              <Link href="/dashboard" aria-current={active === "dashboard" ? "page" : undefined}>
                Dashboard
              </Link>
              <Link href="/connect" aria-current={active === "connect" ? "page" : undefined}>
                Connect
              </Link>
            </>
          ) : (
            <>
              <Link href="/#how" aria-current={undefined}>
                How it works
              </Link>
              <Link href="/#tools">Tools</Link>
              <Link href="/#stamps">Stamps</Link>
            </>
          )}
          <a href="https://github.com/sarang-cmd/postbox" target="_blank" rel="noreferrer">
            GitHub
          </a>
        </nav>
        <div className="header-actions">
          {user ? (
            <>
              <span className="account-chip" title={user.email}>
                <span className="avatar" aria-hidden="true">
                  {user.image ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={user.image} alt="" referrerPolicy="no-referrer" />
                  ) : (
                    initial
                  )}
                </span>
                <span>{user.email}</span>
              </span>
              <SignOutButton />
            </>
          ) : (
            <>
              <Link href="/signin" className="btn btn-primary btn-sm">
                Sign in
              </Link>
            </>
          )}
        </div>
      </div>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="wrap footer-grid">
        <div>
          <Link href="/" className="brand" style={{ marginBottom: 12 }}>
            <BrandMark size={26} className="brand-mark" />
            <span>Postbox</span>
          </Link>
          <p className="footer-note">
            A hosted MCP server and dashboard for agent email. Your key, your allowlist, your call. Built in Dresden by Sarang.
          </p>
        </div>
        <nav className="footer-links" aria-label="Footer">
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/abuse">Report abuse</Link>
          <Link href="/connect">Connect</Link>
          <Link href="/templates">Templates</Link>
          <Link href="/signin">Sign in</Link>
          <a href="https://github.com/sarang-cmd/postbox" target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
            <GithubIcon size={15} /> GitHub
          </a>
        </nav>
      </div>
    </footer>
  );
}
