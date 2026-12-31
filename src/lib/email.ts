const EMAIL_RE = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i;
const CONTROL_RE = /[\u0000-\u001f\u007f]/;
const IDEMPOTENCY_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;

export const DEFAULT_SENDER_FROM = "Postbox <onboarding@resend.dev>";
export const MAX_SUBJECT = 200;
export const MAX_BODY = 20000;
export const MAX_HTML = 40000;
export const MAX_ALLOWLIST = 200;

export function normalizeEmail(input: unknown): string | null {
  if (typeof input !== "string") return null;
  const email = input.trim().toLowerCase();
  if (email.length < 6 || email.length > 254) return null;
  if (CONTROL_RE.test(email) || /\s/.test(email)) return null;
  if (!EMAIL_RE.test(email)) return null;
  const [local, domain] = email.split("@");
  if (local.length > 64 || domain.length > 253) return null;
  if (email.includes("..")) return null;
  return email;
}

export function validateSubject(input: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof input !== "string") return { ok: false, message: "subject must be a string" };
  const value = input.trim();
  if (value.length < 1) return { ok: false, message: "subject is required" };
  if (value.length > MAX_SUBJECT) return { ok: false, message: `subject must be at most ${MAX_SUBJECT} characters` };
  if (CONTROL_RE.test(value)) return { ok: false, message: "subject must be one line without control characters" };
  return { ok: true, value };
}

export function validateBody(input: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof input !== "string") return { ok: false, message: "body must be a string" };
  const value = input.replace(/\r\n/g, "\n");
  if (value.trim().length < 1) return { ok: false, message: "body is required" };
  if (value.length > MAX_BODY) return { ok: false, message: `body must be at most ${MAX_BODY} characters` };
  if (value.includes("\u0000")) return { ok: false, message: "body must not contain null bytes" };
  return { ok: true, value };
}

// Optional HTML version of the email. This is a guard against obvious injection, not a full sanitizer:
// script, frame, object, embed, SVG, math, form, base and link tags, inline event handlers, meta
// refresh and javascript:, vbscript: and data: URLs are refused.
const UNSAFE_HTML_RE =
  /<\s*(script|iframe|frame|frameset|object|embed|applet|svg|math|form|base|link)\b|\son[a-z]+\s*=|\bhttp-equiv\s*=|\b(?:javascript|vbscript|data)\s*:/i;

export function validateHtml(input: unknown): { ok: true; value: string | null } | { ok: false; message: string } {
  if (input === undefined || input === null) return { ok: true, value: null };
  if (typeof input !== "string") return { ok: false, message: "html must be a string" };
  const value = input.replace(/\r\n/g, "\n");
  if (value.trim().length < 1) return { ok: false, message: "html must not be empty" };
  if (value.length > MAX_HTML) return { ok: false, message: `html must be at most ${MAX_HTML} characters` };
  if (value.includes("\u0000")) return { ok: false, message: "html must not contain null bytes" };
  if (UNSAFE_HTML_RE.test(value)) {
    return {
      ok: false,
      message: "html must not contain scripts, frames, embedded objects, SVG, forms, inline event handlers, meta refresh or script links",
    };
  }
  return { ok: true, value };
}

export function validateIdempotencyKey(input: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof input !== "string") return { ok: false, message: "idempotency_key must be a string" };
  const value = input.trim();
  if (!IDEMPOTENCY_RE.test(value)) {
    return {
      ok: false,
      message: "idempotency_key must be 1 to 200 characters using letters, numbers, dot, underscore, colon, slash or dash",
    };
  }
  return { ok: true, value };
}

export function validateTokenName(input: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof input !== "string") return { ok: false, message: "name must be a string" };
  const value = input.trim().replace(/\s+/g, " ");
  if (value.length < 1) return { ok: false, message: "name is required" };
  if (value.length > 60) return { ok: false, message: "name must be at most 60 characters" };
  if (CONTROL_RE.test(value)) return { ok: false, message: "name must not contain control characters" };
  return { ok: true, value };
}

export function validateResendKeyFormat(input: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof input !== "string") return { ok: false, message: "Resend key must be a string" };
  const value = input.trim();
  if (value.length < 16 || value.length > 200) return { ok: false, message: "That does not look like a Resend key" };
  if (!/^re_[A-Za-z0-9_]+$/.test(value)) {
    return { ok: false, message: "Resend keys start with re_ and contain only letters, numbers and underscores" };
  }
  return { ok: true, value };
}

export function validateSenderFrom(input: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof input !== "string") return { ok: false, message: "From address must be a string" };
  const value = input.trim();
  if (value.length < 6 || value.length > 200) return { ok: false, message: "From address must be 6 to 200 characters" };
  if (CONTROL_RE.test(value) || /[<>]/.test(value.replace(/^[^<>]*<[^<>]+>$/, ""))) {
    return { ok: false, message: "From address has an invalid format" };
  }
  const match = value.match(/^(.*)<([^<>]+)>$/);
  if (match) {
    const display = match[1].trim();
    const address = normalizeEmail(match[2]);
    if (!address) return { ok: false, message: "From address must contain a valid email address" };
    if (display.length > 64) return { ok: false, message: "Display name must be at most 64 characters" };
    if (/["\\]/.test(display)) return { ok: false, message: "Display name must not contain quotes or backslashes" };
    return { ok: true, value: display ? `${display} <${address}>` : address };
  }
  const address = normalizeEmail(value);
  if (!address) return { ok: false, message: "From address must be a valid email address, like Postbox <hello@yourdomain.com>" };
  return { ok: true, value: address };
}

export function validateHttpUrl(input: unknown): { ok: true; value: string } | { ok: false; message: string } {
  if (typeof input !== "string") return { ok: false, message: "Address must be a string" };
  const raw = input.trim();
  if (raw.length < 8 || raw.length > 500) return { ok: false, message: "Address must be 8 to 500 characters" };
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { ok: false, message: "Address must be a valid http or https URL" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, message: "Address must start with http:// or https://" };
  }
  if (url.username || url.password) {
    return { ok: false, message: "Address must not contain a username or password" };
  }
  return { ok: true, value: url.toString() };
}

export function maskEmail(email: string): string {
  const [local, domain] = email.split("@");
  if (!domain) return email;
  const head = local.slice(0, 1);
  return `${head}${"*".repeat(Math.max(1, Math.min(local.length - 1, 3)))}@${domain}`;
}
