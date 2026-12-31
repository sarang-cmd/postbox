import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { validateHtml } from "@/lib/email";
import { EMAIL_TEMPLATES, TEMPLATE_FONT_BASE, getTemplate } from "@/lib/templates";

describe("email templates", () => {
  it("ships four templates: first email, short note, longer letter and plain text", () => {
    expect(EMAIL_TEMPLATES.map((template) => template.id)).toEqual(["first-email", "short-note", "longer-letter", "plain-text"]);
    for (const template of EMAIL_TEMPLATES) {
      expect(template.name.length).toBeGreaterThan(2);
      expect(template.summary.length).toBeGreaterThan(20);
      expect(template.purpose.length).toBeGreaterThan(40);
      expect(template.change.length).toBeGreaterThanOrEqual(3);
      expect(template.send).toContain("send_email");
      expect(template.subject.length).toBeGreaterThan(2);
      expect(template.text).toContain("[Name]");
    }
    expect(getTemplate("plain-text")?.html).toBeNull();
    expect(getTemplate("nope")).toBeUndefined();
  });

  it("formatted templates carry Postbox fonts, light and dark schemes, and pass HTML validation", () => {
    const htmlTemplates = EMAIL_TEMPLATES.filter((template) => template.html);
    expect(htmlTemplates).toHaveLength(3);
    for (const template of htmlTemplates) {
      const html = template.html!;
      expect(html.startsWith("<!doctype html>")).toBe(true);
      expect(html).toContain('name="color-scheme" content="light dark"');
      expect(html).toContain("@media (prefers-color-scheme: dark)");
      expect(html).toContain("Instrument Sans");
      expect(html).toContain("Instrument Serif");
      expect(html).toContain("JetBrains Mono");
      expect(html).toContain("@font-face");
      expect(html).toContain(TEMPLATE_FONT_BASE);
      const fontFiles = [...html.matchAll(/url\('https:\/\/postbox-mcp\.vercel\.app\/fonts\/([a-z-]+\.woff2)'\)/g)].map((match) => match[1]);
      expect(fontFiles).toEqual([
        "instrument-sans-latin.woff2",
        "instrument-serif-latin.woff2",
        "instrument-serif-latin-italic.woff2",
        "jetbrains-mono-latin.woff2",
      ]);
      for (const file of fontFiles) {
        expect(existsSync(join(process.cwd(), "public", "fonts", file))).toBe(true);
      }
      expect(html.replace(/url\('https:\/\/postbox-mcp\.vercel\.app\/fonts\/[a-z-]+\.woff2'\)/g, "")).not.toMatch(/url\(/i);
      expect(html).toContain("background: #f1ede4");
      expect(html).toContain("background: #0a0b0d");
      expect(html).not.toMatch(/<img|<script/i);
      expect(html.length).toBeLessThanOrEqual(40000);
      expect(validateHtml(html)).toEqual({ ok: true, value: html });
    }
  });

  it("stays plain: no dashes, emoji, gradients, purple, scripts or fake proof", () => {
    const emoji = /[\u{1F000}-\u{1FAFF}\u2600-\u27BF\uFE0F]/u;
    for (const template of EMAIL_TEMPLATES) {
      const fields = [template.name, template.summary, template.subject, template.purpose, template.send, template.text, template.html ?? "", ...template.change];
      for (const field of fields) {
        expect(field).not.toContain("\u2014");
        expect(field).not.toContain("\u2013");
        expect(field).not.toMatch(emoji);
        expect(field.toLowerCase()).not.toContain("gradient");
        expect(field.toLowerCase()).not.toContain("purple");
        expect(field.toLowerCase()).not.toMatch(/#(7c3aed|8b5cf6|a855f7|9333ea)/);
        expect(field.toLowerCase()).not.toContain("testimonial");
        expect(field.toLowerCase()).not.toContain("trusted by");
      }
    }
  });
});
