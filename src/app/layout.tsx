import type { Metadata, Viewport } from "next";
import { Instrument_Sans, Instrument_Serif, JetBrains_Mono } from "next/font/google";
import "./globals.css";
import "./pages.css";

const sans = Instrument_Sans({
  subsets: ["latin"],
  variable: "--font-instrument-sans",
  display: "swap",
});

const serif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-instrument-serif",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains-mono",
  display: "swap",
});

function siteUrl(): string {
  const explicit = process.env.POSTBOX_PUBLIC_URL;
  if (explicit) return explicit.replace(/\/+$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

const description =
  "Postbox is a hosted MCP server and dashboard that lets any agent send email for its owner through the owner's own Resend key. Allowlist only, five stamps a day, one click kill switch.";

// Icon links are generated from the app files src/app/favicon.ico, src/app/icon.svg and src/app/apple-icon.png.
export const metadata: Metadata = {
  metadataBase: new URL(siteUrl()),
  title: {
    default: "Postbox. Email for your agents, sent with your own key.",
    template: "%s | Postbox",
  },
  description,
  applicationName: "Postbox",
  openGraph: {
    type: "website",
    siteName: "Postbox",
    title: "Postbox. Your agent can send email now.",
    description,
    images: [{ url: "/og.png", width: 1200, height: 630, alt: "Postbox. Your agent can send email now. Hosted MCP server with your own Resend key." }],
  },
  twitter: {
    card: "summary_large_image",
    title: "Postbox. Your agent can send email now.",
    description,
    images: ["/og.png"],
  },
};

export const viewport: Viewport = {
  themeColor: "#0a0b0d",
  colorScheme: "dark",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${sans.variable} ${serif.variable} ${mono.variable}`}>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
