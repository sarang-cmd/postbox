"use client";

import Link from "next/link";
import { CopyButton } from "@/components/CopyButton";
import { ArrowRightIcon, EnvelopeIcon } from "@/components/icons";
import { EMAIL_TEMPLATES } from "@/lib/templates";

export function TemplatesCard() {
  return (
    <section className="card span-12" aria-label="Email templates">
      <div className="card-head">
        <div>
          <h2 className="card-title">
            <EnvelopeIcon size={18} /> Email templates
          </h2>
          <p className="card-desc">
            Four plain, themed emails: a first email, a short note, a longer letter and a plain text note. Copy one, fill in
            the fields in [brackets], then send it with send_email (body for the text, html for the formatted version).
          </p>
        </div>
        <Link href="/templates" className="btn btn-ghost btn-sm">
          Read the guide
          <ArrowRightIcon size={15} />
        </Link>
      </div>
      <div className="template-list">
        {EMAIL_TEMPLATES.map((template) => (
          <div className="template-row" key={template.id}>
            <div className="template-row-main">
              <span className="template-row-title">{template.name}</span>
              <span className="template-row-sub">
                {template.summary} Subject: <span className="mono">{template.subject}</span>
              </span>
            </div>
            <div className="template-row-actions">
              {template.html && <CopyButton text={template.html} label="Copy HTML" compact />}
              <CopyButton text={template.text} label="Copy text" compact />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
