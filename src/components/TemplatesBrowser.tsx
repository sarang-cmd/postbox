"use client";

import { useEffect, useRef, useState } from "react";
import { CopyButton } from "@/components/CopyButton";
import { EMAIL_TEMPLATES, TEMPLATE_FONT_BASE, type EmailTemplate } from "@/lib/templates";

const LIGHT_PREVIEW = `<style>
body, .pb-bg { background: #f1ede4 !important; }
.pb-card { background: #fffdf8 !important; border-color: #e2dcd0 !important; }
.pb-ink { color: #16181c !important; }
.pb-text { color: #34383f !important; }
.pb-muted { color: #6b6f77 !important; }
.pb-line { border-top-color: #e2dcd0 !important; }
.pb-accent { background: #c8421c !important; }
.pb-accent-text { color: #c8421c !important; }
.pb-link { color: #c8421c !important; }
.pb-btn { background: #c8421c !important; }
.pb-btn a { color: #fffaf5 !important; }
</style>`;

const DARK_PREVIEW = `<style>
body, .pb-bg { background: #0a0b0d !important; }
.pb-card { background: #13161a !important; border-color: #262a30 !important; }
.pb-ink { color: #f3f0ea !important; }
.pb-text { color: #c8c4bc !important; }
.pb-muted { color: #8f949c !important; }
.pb-line { border-top-color: #262a30 !important; }
.pb-accent { background: #ff5a36 !important; }
.pb-accent-text { color: #ff7c5e !important; }
.pb-link { color: #ff7c5e !important; }
.pb-btn { background: #ff5a36 !important; }
.pb-btn a { color: #1d0a04 !important; }
</style>`;

function previewDoc(template: EmailTemplate, scheme: "light" | "dark"): string {
  // The copied HTML points at the production font files. The preview loads the same files from this site
  // so the frames show the real fonts on any host, including local development.
  const html = (template.html ?? "").replaceAll(TEMPLATE_FONT_BASE, "/fonts/");
  return html.replace("</head>", `${scheme === "dark" ? DARK_PREVIEW : LIGHT_PREVIEW}</head>`);
}

// The templates are static and trusted, so the frame keeps the same origin for measuring but never runs scripts.
function measureFrame(frame: HTMLIFrameElement | null) {
  if (!frame) return;
  try {
    const doc = frame.contentDocument;
    if (doc && doc.documentElement) {
      const height = Math.max(420, Math.min(900, doc.documentElement.scrollHeight + 2));
      frame.style.height = `${height}px`;
    }
  } catch {
    // Keep the CSS fallback height when the frame cannot be measured.
  }
}

function fitFrame(frame: HTMLIFrameElement | null) {
  measureFrame(frame);
  try {
    const doc = frame?.contentDocument;
    if (doc?.fonts?.ready) {
      // Measure again after the web fonts load, because the line breaks move.
      void doc.fonts.ready.then(() => measureFrame(frame)).catch(() => {});
    }
  } catch {
    // Keep the measured height when the font list cannot be read.
  }
}

export function TemplatesBrowser() {
  const [scheme, setScheme] = useState<"light" | "dark">("light");
  const frames = useRef(new Map<string, HTMLIFrameElement>());

  // Iframes can finish loading before hydration, so measure on mount, after a scheme change and once more later.
  useEffect(() => {
    const measure = () => frames.current.forEach((frame) => fitFrame(frame));
    const timers = [0, 200, 700].map((ms) => setTimeout(measure, ms));
    return () => timers.forEach((timer) => clearTimeout(timer));
  }, [scheme]);

  return (
    <div className="stack template-stack">
      {EMAIL_TEMPLATES.map((template, index) => (
        <section className="card template-card" id={template.id} key={template.id} aria-labelledby={`${template.id}-title`}>
          <div className="card-head">
            <div>
              <span className="eyebrow">Template 0{index + 1}</span>
              <h2 className="template-title" id={`${template.id}-title`}>
                {template.name}
              </h2>
              <p className="card-desc">{template.summary}</p>
            </div>
            <span className="pill">{template.html ? "HTML and text" : "Text only"}</span>
          </div>

          <div className="template-layout">
            <div className="template-info">
              <h3 className="template-label">What it is for</h3>
              <p>{template.purpose}</p>

              <h3 className="template-label">What to change</h3>
              <ul className="template-change">
                {template.change.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>

              <h3 className="template-label">Send it with MCP</h3>
              <p>{template.send}</p>
              <p className="template-subject">
                Subject: <code>{template.subject}</code>
              </p>

              <div className="template-actions">
                {template.html && <CopyButton text={template.html} label="Copy HTML" />}
                <CopyButton text={template.text} label={template.html ? "Copy text" : "Copy plain text"} />
              </div>
            </div>

            <div className="template-preview">
              <div className="template-preview-bar">
                <span className="template-preview-label">Preview</span>
                {template.html && (
                  <div className="seg" role="group" aria-label="Preview color scheme">
                    <button
                      type="button"
                      className={`seg-btn ${scheme === "light" ? "is-on" : ""}`}
                      aria-pressed={scheme === "light"}
                      onClick={() => setScheme("light")}
                    >
                      Light
                    </button>
                    <button
                      type="button"
                      className={`seg-btn ${scheme === "dark" ? "is-on" : ""}`}
                      aria-pressed={scheme === "dark"}
                      onClick={() => setScheme("dark")}
                    >
                      Dark
                    </button>
                  </div>
                )}
              </div>
              {template.html ? (
                <iframe
                  ref={(el) => {
                    if (el) {
                      frames.current.set(template.id, el);
                      fitFrame(el);
                    } else {
                      frames.current.delete(template.id);
                    }
                  }}
                  className="template-frame"
                  title={`${template.name} email preview, ${scheme} mode`}
                  srcDoc={previewDoc(template, scheme)}
                  sandbox="allow-same-origin"
                  onLoad={(event) => fitFrame(event.currentTarget)}
                />
              ) : (
                <pre className="template-plain">{template.text}</pre>
              )}
            </div>
          </div>
        </section>
      ))}
    </div>
  );
}
