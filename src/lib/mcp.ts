import { z } from "zod";
import type { Db } from "./db";
import { LIMITS, rateLimit } from "./ratelimit";
import {
  allowlistAdd,
  allowlistRemove,
  authenticateToken,
  getEmail,
  getQuota,
  listAllowlist,
  listOutbox,
  recordActivity,
  searchOutbox,
  sendEmail,
  ServiceError,
  type ActivityResult,
  type AuthToken,
  type OutboxView,
} from "./postbox";
import { formatBerlinDateTime } from "./stamps";

export const MCP_SERVER_INFO = { name: "postbox", title: "Postbox", version: "1.0.0" };
const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_BATCH = 20;

export const MCP_TOOLS = [
  {
    name: "send_email",
    description:
      "Send one email for the account owner through their own Resend key. The recipient must be on the allowlist. idempotency_key is required: reuse the same key on a retry and Postbox returns the first result without sending twice. body is the plain text version. html is optional: pass the formatted version from an email template, up to 40000 characters. Set draft to true to store a draft without sending it: no Resend call, no stamp and no kill switch check, but the recipient must still be on the allowlist. Each real send spends one stamp from the owner's daily pool of 5 (free accounts), reset at 07:30 Europe/Berlin. Owner accounts have unlimited sends. When the pool is empty, stop and tell the owner; do not retry.",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "One recipient email address. It must already be on the allowlist." },
        subject: { type: "string", minLength: 1, maxLength: 200, description: "Subject line, one line, at most 200 characters." },
        body: { type: "string", minLength: 1, maxLength: 20000, description: "Plain text email body, at most 20000 characters." },
        html: {
          type: "string",
          maxLength: 40000,
          description: "Optional HTML version of the email, at most 40000 characters. Scripts, iframes and embedded objects are refused. The plain text body is still required.",
        },
        draft: {
          type: "boolean",
          default: false,
          description: "When true, store the message as a draft without sending it. No stamp is spent and no email leaves Postbox.",
        },
        idempotency_key: {
          type: "string",
          minLength: 1,
          maxLength: 200,
          description: "Required. A unique key for this email, for example an order id or a UUID. Reuse it to retry safely.",
        },
      },
      required: ["to", "subject", "body", "idempotency_key"],
      additionalProperties: false,
    },
  },
  {
    name: "list_sent",
    description: "List recent sends from this account's outbox: id, time, recipient, subject, status and which connected client spent it. Drafts are not listed.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20, description: "How many recent entries to return." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_email",
    description: "Get one outbox entry in full, including the stored plain text body and HTML version. Use an id from send_email, list_sent or search_sent. Only entries from this account are visible. Works for drafts too.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string", description: "The outbox entry id (UUID)." } },
      required: ["id"],
      additionalProperties: false,
    },
  },
  {
    name: "search_sent",
    description: "Search sent email records by recipient or subject (case insensitive, newest first). Returns matching entries with their ids so you can call get_email. Drafts are not included.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string", minLength: 1, maxLength: 200, description: "Text to find in the recipient address or the subject." },
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20, description: "How many matches to return." },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
  {
    name: "quota_left",
    description: "Show the stamps left today, the reset time (07:30 Europe/Berlin), and whether the kill switch is on or a Resend key is missing.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_quota",
    description: "Show the full quota summary: stamps left and used today, daily limit, stamp day, reset time (07:30 Europe/Berlin), kill switch state and whether a Resend key is saved. quota_left is the short form.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "list_allowlist",
    description: "List every recipient email address on this account's allowlist, oldest first. Postbox refuses sends to any address outside this list.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "allowlist_add",
    description: "Add one recipient email address to the owner's allowlist. Postbox refuses to send to addresses that are not on the allowlist.",
    inputSchema: {
      type: "object",
      properties: { email: { type: "string", description: "The recipient email address to allow." } },
      required: ["email"],
      additionalProperties: false,
    },
  },
  {
    name: "allowlist_remove",
    description: "Remove one recipient email address from the owner's allowlist. Matching is case insensitive.",
    inputSchema: {
      type: "object",
      properties: { email: { type: "string", description: "The recipient email address to remove." } },
      required: ["email"],
      additionalProperties: false,
    },
  },
] as const;

export type McpHttpResult = { status: number; body?: unknown; headers?: Record<string, string> };

type RpcId = string | number | null;

function rpcError(status: number, id: RpcId, code: number, message: string, headers: Record<string, string> = {}): McpHttpResult {
  return { status, body: { jsonrpc: "2.0", id, error: { code, message } }, headers };
}

function extractId(body: unknown): RpcId {
  if (body && typeof body === "object" && !Array.isArray(body) && "id" in body) {
    const id = (body as { id?: unknown }).id;
    if (typeof id === "string" || typeof id === "number" || id === null) return id;
  }
  return null;
}

type ToolOutcome = { content: Array<{ type: "text"; text: string }>; structuredContent: Record<string, unknown>; isError: boolean };

function outcome(text: string, isError: boolean, structured: Record<string, unknown>): ToolOutcome {
  return { content: [{ type: "text", text }], structuredContent: structured, isError };
}

function errorOutcome(message: string, structured: Record<string, unknown> = {}): ToolOutcome {
  return outcome(message, true, { status: "error", message, ...structured });
}

function zodMessage(err: z.ZodError): string {
  return err.issues
    .map((issue) => `${issue.path.length ? issue.path.join(".") : "arguments"}: ${issue.message}`)
    .join("; ");
}

const sendSchema = z.strictObject({
  to: z.string(),
  subject: z.string(),
  body: z.string(),
  idempotency_key: z.string(),
  html: z.string().optional(),
  draft: z.boolean().optional(),
});
const listSchema = z.strictObject({
  limit: z.number().int().min(1).max(50).optional(),
});
const getEmailSchema = z.strictObject({ id: z.string() });
const searchSchema = z.strictObject({
  query: z.string(),
  limit: z.number().int().min(1).max(50).optional(),
});
const quotaSchema = z.strictObject({});
const emailSchema = z.strictObject({ email: z.string() });

type ToolContext = { db: Db; auth: AuthToken; ipHash: string; now: Date };

function whenOf(row: OutboxView): string {
  return formatBerlinDateTime(new Date(row.sent_at || row.created_at || Date.now()));
}

function sendSummary(row: OutboxView) {
  return {
    id: row.id,
    time_berlin: whenOf(row),
    recipient: row.recipient,
    subject: row.subject,
    status: row.status,
    client: row.client,
    resend_id: row.resend_id,
    idempotency_key: row.idempotency_key,
  };
}

async function runSend(ctx: ToolContext, args: unknown): Promise<ToolOutcome> {
  const parsed = sendSchema.safeParse(args ?? {});
  if (!parsed.success) return errorOutcome(`Invalid arguments: ${zodMessage(parsed.error)}. No email was sent.`, { code: "invalid_input" });
  const a = parsed.data;
  const res = await sendEmail(ctx.db, {
    userId: ctx.auth.user.id,
    tokenId: ctx.auth.tokenId,
    clientName: ctx.auth.tokenName,
    source: "mcp",
    to: a.to,
    subject: a.subject,
    body: a.body,
    html: a.html,
    draft: a.draft === true,
    idempotencyKey: a.idempotency_key,
    now: ctx.now,
    ipHash: ctx.ipHash,
    actorType: "token",
    actorId: ctx.auth.tokenId,
  });
  const quota = await getQuota(ctx.db, ctx.auth.user, ctx.now);
  if (res.ok) {
    const lines: string[] = [];
    if (res.draft) {
      lines.push(
        res.duplicate
          ? `Draft already saved for ${res.outbox.recipient}. No new draft was stored.`
          : `Draft saved for ${res.outbox.recipient}. No email was sent.`,
      );
      lines.push(`Subject: ${res.outbox.subject}`);
      lines.push(`Draft id: ${res.outbox.id}`);
      lines.push(`Idempotency key: ${res.outbox.idempotency_key}`);
      lines.push(
        res.unlimited
          ? "Stamps: unlimited on this account. No stamp was spent."
          : `No stamp was spent. Stamps left today: ${res.stamps_left} of ${quota.daily_limit}. Reset at 07:30 Berlin (${quota.resets_at}).`,
      );
      return outcome(lines.join("\n"), false, {
        status: "draft",
        duplicate: res.duplicate,
        draft: true,
        id: res.outbox.id,
        recipient: res.outbox.recipient,
        subject: res.outbox.subject,
        idempotency_key: res.outbox.idempotency_key,
        stamps_left: res.stamps_left,
        unlimited: res.unlimited,
        resets_at: quota.resets_at,
        resets_at_local: "07:30 Berlin",
      });
    }
    if (res.duplicate) {
      lines.push(`Already handled with idempotency_key "${res.outbox.idempotency_key}". No new email was sent.`);
      lines.push(
        `Original result: ${res.outbox.status} to ${res.outbox.recipient}, subject "${res.outbox.subject}"${res.outbox.resend_id ? `, Resend id ${res.outbox.resend_id}` : ""}.`,
      );
    } else {
      lines.push(`Sent to ${res.outbox.recipient}.`);
      lines.push(`Subject: ${res.outbox.subject}`);
      lines.push(`Resend id: ${res.outbox.resend_id ?? "unknown"}`);
      lines.push(`Idempotency key: ${res.outbox.idempotency_key}`);
    }
    lines.push(
      res.unlimited
        ? "Stamps: unlimited on this account."
        : `Stamps left today: ${res.stamps_left} of ${quota.daily_limit}. Reset at 07:30 Berlin (${quota.resets_at}).`,
    );
    return outcome(lines.join("\n"), false, {
      status: res.duplicate ? "duplicate" : "sent",
      original_status: res.outbox.status,
      duplicate: res.duplicate,
      id: res.outbox.id,
      recipient: res.outbox.recipient,
      subject: res.outbox.subject,
      resend_id: res.outbox.resend_id,
      idempotency_key: res.outbox.idempotency_key,
      stamps_left: res.stamps_left,
      unlimited: res.unlimited,
      resets_at: quota.resets_at,
      resets_at_local: "07:30 Berlin",
    });
  }
  return outcome(`Not sent: ${res.message}`, true, {
    status: "not_sent",
    code: res.code,
    message: res.message,
    duplicate: res.duplicate ?? false,
    recipient: res.outbox?.recipient ?? a.to,
    id: res.outbox?.id ?? null,
    idempotency_key: res.outbox?.idempotency_key ?? a.idempotency_key,
    stamps_left: quota.stamps_left,
    unlimited: quota.unlimited,
    resets_at: quota.resets_at,
    resets_at_local: "07:30 Berlin",
  });
}

async function runList(ctx: ToolContext, args: unknown): Promise<ToolOutcome> {
  const parsed = listSchema.safeParse(args ?? {});
  if (!parsed.success) return errorOutcome(`Invalid arguments: ${zodMessage(parsed.error)}.`, { code: "invalid_input" });
  const limit = parsed.data.limit ?? 20;
  const rows = await listOutbox(ctx.db, ctx.auth.user.id, limit, { includeDrafts: false });
  const structured = { sends: rows.map(sendSummary) };
  if (rows.length === 0) return outcome("No emails sent yet.", false, structured);
  const lines = [`Recent sends (${rows.length}):`];
  for (const row of rows) {
    lines.push(`- ${whenOf(row)} Berlin | ${row.status} | ${row.recipient} | ${row.subject} | via ${row.client} | id ${row.id}`);
  }
  return outcome(lines.join("\n"), false, structured);
}

async function runGetEmail(ctx: ToolContext, args: unknown): Promise<ToolOutcome> {
  const parsed = getEmailSchema.safeParse(args ?? {});
  if (!parsed.success) return errorOutcome(`Invalid arguments: ${zodMessage(parsed.error)}.`, { code: "invalid_input" });
  const email = await getEmail(ctx.db, ctx.auth.user.id, parsed.data.id);
  if (!email) return errorOutcome("Email not found for this account. Use an id from list_sent or search_sent.", { code: "not_found" });
  const when = formatBerlinDateTime(new Date(email.sent_at || email.created_at || ctx.now.getTime()));
  const lines = [`To: ${email.recipient}`, `Subject: ${email.subject}`, `Status: ${email.status}`, `Client: ${email.client}`, `Created: ${when} Berlin`];
  if (email.resend_id) lines.push(`Resend id: ${email.resend_id}`);
  if (email.error) lines.push(`Error: ${email.error}`);
  lines.push(`Idempotency key: ${email.idempotency_key}`);
  lines.push(email.html ? "Format: plain text and HTML. The HTML version is in structuredContent.email.html." : "Format: plain text.");
  lines.push("", email.body);
  return outcome(lines.join("\n"), false, { email });
}

async function runSearch(ctx: ToolContext, args: unknown): Promise<ToolOutcome> {
  const parsed = searchSchema.safeParse(args ?? {});
  if (!parsed.success) return errorOutcome(`Invalid arguments: ${zodMessage(parsed.error)}.`, { code: "invalid_input" });
  const query = parsed.data.query.trim();
  if (!query) return errorOutcome("Invalid arguments: query must not be empty.", { code: "invalid_input" });
  const limit = parsed.data.limit ?? 20;
  const rows = await searchOutbox(ctx.db, ctx.auth.user.id, query, limit);
  const structured = { query, count: rows.length, results: rows.map(sendSummary) };
  if (rows.length === 0) return outcome(`No sent emails match "${query}".`, false, structured);
  const lines = [`Matches (${rows.length}) for "${query}":`];
  for (const row of rows) {
    lines.push(`- ${whenOf(row)} Berlin | ${row.status} | ${row.recipient} | ${row.subject} | via ${row.client} | id ${row.id}`);
  }
  return outcome(lines.join("\n"), false, structured);
}

async function runQuota(ctx: ToolContext, args: unknown): Promise<ToolOutcome> {
  const parsed = quotaSchema.safeParse(args ?? {});
  if (!parsed.success) return errorOutcome(`Invalid arguments: ${zodMessage(parsed.error)}.`, { code: "invalid_input" });
  const quota = await getQuota(ctx.db, ctx.auth.user, ctx.now);
  const lines: string[] = [];
  if (quota.unlimited) {
    lines.push("Stamps: unlimited on this account.");
  } else if (quota.stamps_left === 0) {
    lines.push(`no stamps left today, reset at 07:30 Berlin (${quota.resets_at}).`);
  } else {
    lines.push(`Stamps left today: ${quota.stamps_left} of ${quota.daily_limit}. Reset at 07:30 Berlin (${quota.resets_at}).`);
  }
  if (ctx.auth.user.killed) lines.push("Kill switch: sending is paused by the owner. send_email will not send.");
  if (!ctx.auth.user.resend_key_ct) lines.push("No Resend key is saved. The owner must add one in the Postbox dashboard.");
  return outcome(lines.join("\n"), false, {
    stamps_left: quota.stamps_left,
    daily_limit: quota.daily_limit,
    used_today: quota.used_today,
    unlimited: quota.unlimited,
    stamp_day: quota.stamp_day,
    resets_at: quota.resets_at,
    resets_at_local: "07:30 Berlin",
    paused: ctx.auth.user.killed,
    has_resend_key: Boolean(ctx.auth.user.resend_key_ct),
  });
}

async function runGetQuota(ctx: ToolContext, args: unknown): Promise<ToolOutcome> {
  const parsed = quotaSchema.safeParse(args ?? {});
  if (!parsed.success) return errorOutcome(`Invalid arguments: ${zodMessage(parsed.error)}.`, { code: "invalid_input" });
  const quota = await getQuota(ctx.db, ctx.auth.user, ctx.now);
  const lines: string[] = [];
  if (quota.unlimited) {
    lines.push(`Stamps: unlimited on this account. Used today: ${quota.used_today}.`);
  } else {
    lines.push(
      `Stamps: ${quota.stamps_left} of ${quota.daily_limit} left today (${quota.used_today} used). Stamp day: ${quota.stamp_day}. Reset at 07:30 Berlin (${quota.resets_at}).`,
    );
  }
  if (ctx.auth.user.killed) lines.push("Kill switch: sending is paused by the owner. Real sends are refused.");
  if (!ctx.auth.user.resend_key_ct) lines.push("No Resend key is saved. The owner must add one in the Postbox dashboard.");
  return outcome(lines.join("\n"), false, {
    stamps_left: quota.stamps_left,
    daily_limit: quota.daily_limit,
    used_today: quota.used_today,
    unlimited: quota.unlimited,
    stamp_day: quota.stamp_day,
    resets_at: quota.resets_at,
    resets_at_local: "07:30 Berlin",
    paused: ctx.auth.user.killed,
    has_resend_key: Boolean(ctx.auth.user.resend_key_ct),
  });
}

async function runListAllowlist(ctx: ToolContext, args: unknown): Promise<ToolOutcome> {
  const parsed = quotaSchema.safeParse(args ?? {});
  if (!parsed.success) return errorOutcome(`Invalid arguments: ${zodMessage(parsed.error)}.`, { code: "invalid_input" });
  const emails = await listAllowlist(ctx.db, ctx.auth.user.id);
  const structured = { count: emails.length, allowlist: emails };
  if (emails.length === 0) return outcome("The allowlist is empty. Add an address with allowlist_add before sending.", false, structured);
  return outcome([`Allowlist (${emails.length}):`, ...emails.map((email) => `- ${email}`)].join("\n"), false, structured);
}

async function runAllowlistAdd(ctx: ToolContext, args: unknown): Promise<ToolOutcome> {
  const parsed = emailSchema.safeParse(args ?? {});
  if (!parsed.success) return errorOutcome(`Invalid arguments: ${zodMessage(parsed.error)}.`, { code: "invalid_input" });
  try {
    const res = await allowlistAdd(ctx.db, ctx.auth.user.id, parsed.data.email, {
      actorType: "token",
      actorId: ctx.auth.tokenId,
      ipHash: ctx.ipHash,
    });
    const count = res.allowlist.length;
    const text = res.added
      ? `Added to allowlist: ${res.email}. Allowlist now has ${count} ${count === 1 ? "address" : "addresses"}.`
      : `Already on the allowlist: ${res.email}. Allowlist has ${count} ${count === 1 ? "address" : "addresses"}.`;
    return outcome(text, false, { added: res.added, email: res.email, count, allowlist: res.allowlist });
  } catch (err) {
    if (err instanceof ServiceError) return errorOutcome(err.message, { code: err.code, email: parsed.data.email });
    throw err;
  }
}

async function runAllowlistRemove(ctx: ToolContext, args: unknown): Promise<ToolOutcome> {
  const parsed = emailSchema.safeParse(args ?? {});
  if (!parsed.success) return errorOutcome(`Invalid arguments: ${zodMessage(parsed.error)}.`, { code: "invalid_input" });
  try {
    const res = await allowlistRemove(ctx.db, ctx.auth.user.id, parsed.data.email, {
      actorType: "token",
      actorId: ctx.auth.tokenId,
      ipHash: ctx.ipHash,
    });
    const count = res.allowlist.length;
    const text = res.removed
      ? `Removed from allowlist: ${res.email}. Allowlist now has ${count} ${count === 1 ? "address" : "addresses"}.`
      : `Not on the allowlist: ${res.email}. Allowlist has ${count} ${count === 1 ? "address" : "addresses"}.`;
    return outcome(text, false, { removed: res.removed, email: res.email, count, allowlist: res.allowlist });
  } catch (err) {
    if (err instanceof ServiceError) return errorOutcome(err.message, { code: err.code, email: parsed.data.email });
    throw err;
  }
}

async function callTool(ctx: ToolContext, name: string, args: unknown): Promise<ToolOutcome | { protocolError: string }> {
  switch (name) {
    case "send_email":
      return runSend(ctx, args);
    case "list_sent":
      return runList(ctx, args);
    case "get_email":
      return runGetEmail(ctx, args);
    case "search_sent":
      return runSearch(ctx, args);
    case "quota_left":
      return runQuota(ctx, args);
    case "get_quota":
      return runGetQuota(ctx, args);
    case "list_allowlist":
      return runListAllowlist(ctx, args);
    case "allowlist_add":
      return runAllowlistAdd(ctx, args);
    case "allowlist_remove":
      return runAllowlistRemove(ctx, args);
    default:
      return { protocolError: `Unknown tool: ${name}` };
  }
}

function clip(value: string, max = 140): string {
  const clean = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 3)}...` : clean;
}

// Turns a tool outcome into the short entry shown in the live activity view.
function describeActivity(name: string, args: unknown, out: ToolOutcome): { result: ActivityResult; detail: string } {
  const sc = out.structuredContent;
  const a = (args && typeof args === "object" ? args : {}) as Record<string, unknown>;
  if (out.isError) {
    const code = String(sc.code ?? "");
    const failed = code === "provider_rejected" || code === "provider_unavailable";
    return { result: failed ? "failed" : "rejected", detail: clip(String(sc.message ?? out.content[0]?.text ?? "Request failed")) };
  }
  switch (name) {
    case "send_email": {
      const recipient = String(sc.recipient ?? a.to ?? "recipient");
      const subject = String(sc.subject ?? a.subject ?? "");
      if (sc.status === "draft") {
        return { result: "ok", detail: clip(`${sc.duplicate ? "Draft already saved for" : "Draft saved for"} ${recipient}: ${subject}`) };
      }
      if (sc.status === "duplicate") return { result: "ok", detail: clip(`Duplicate key, returned the earlier result for ${recipient}`) };
      return { result: "ok", detail: clip(`Sent to ${recipient}: ${subject}`) };
    }
    case "list_sent": {
      const n = Array.isArray(sc.sends) ? sc.sends.length : 0;
      return { result: "ok", detail: `Listed ${n} ${n === 1 ? "send" : "sends"}` };
    }
    case "search_sent":
      return { result: "ok", detail: clip(`${Number(sc.count ?? 0)} ${Number(sc.count ?? 0) === 1 ? "match" : "matches"} for "${String(sc.query ?? "")}"`) };
    case "get_email": {
      const email = (sc.email ?? {}) as Record<string, unknown>;
      return { result: "ok", detail: clip(`Opened ${String(email.recipient ?? "email")}: ${String(email.subject ?? "")}`) };
    }
    case "quota_left":
    case "get_quota":
      return {
        result: "ok",
        detail: sc.unlimited ? `Unlimited stamps, ${String(sc.used_today ?? 0)} used today` : `${String(sc.stamps_left)} of ${String(sc.daily_limit)} stamps left`,
      };
    case "list_allowlist": {
      const n = Number(sc.count ?? 0);
      return { result: "ok", detail: `${n} ${n === 1 ? "address" : "addresses"} on the allowlist` };
    }
    case "allowlist_add":
      return { result: "ok", detail: clip(sc.added ? `Added ${String(sc.email ?? "")}` : `Already on the allowlist: ${String(sc.email ?? "")}`) };
    case "allowlist_remove":
      return { result: "ok", detail: clip(sc.removed ? `Removed ${String(sc.email ?? "")}` : `Not on the allowlist: ${String(sc.email ?? "")}`) };
    default:
      return { result: "ok", detail: "" };
  }
}

async function logToolActivity(ctx: ToolContext, tool: string, result: ActivityResult, detail: string): Promise<void> {
  try {
    await recordActivity(ctx.db, {
      userId: ctx.auth.user.id,
      tokenId: ctx.auth.tokenId,
      clientName: ctx.auth.tokenName,
      tool: clip(tool, 60),
      result,
      detail: clip(detail, 200),
      now: ctx.now,
    });
  } catch {
    // The activity view is a convenience. It must never break a tool call.
  }
}

type ParsedMessage = { id: RpcId; hasId: boolean; method: string; params: Record<string, unknown> };

function parseMessage(raw: unknown): ParsedMessage | { error: { code: number; message: string }; id: RpcId } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { error: { code: -32600, message: "Invalid Request: expected a JSON-RPC object." }, id: null };
  }
  const msg = raw as Record<string, unknown>;
  const id: RpcId =
    typeof msg.id === "string" || typeof msg.id === "number" || msg.id === null ? (msg.id as RpcId) : null;
  const hasId = "id" in msg;
  if (msg.jsonrpc !== "2.0" || typeof msg.method !== "string" || msg.method.length === 0 || msg.method.length > 100) {
    return { error: { code: -32600, message: "Invalid Request: jsonrpc must be 2.0 and method must be a string." }, id };
  }
  if (hasId && !(typeof msg.id === "string" || typeof msg.id === "number" || msg.id === null)) {
    return { error: { code: -32600, message: "Invalid Request: id must be a string, number or null." }, id: null };
  }
  const params =
    msg.params && typeof msg.params === "object" && !Array.isArray(msg.params) ? (msg.params as Record<string, unknown>) : {};
  return { id, hasId, method: msg.method, params };
}

const INSTRUCTIONS =
  "Postbox sends email on behalf of the account owner through their own Resend key. Recipients must be on the allowlist. send_email requires an idempotency_key: retry with the same key and Postbox returns the first result without sending twice. body is plain text; html is optional for formatted templates. Set draft: true to store a draft without sending it: no stamp is spent and no email leaves Postbox. Free accounts have 5 stamps per day, reset at 07:30 Europe/Berlin. When stamps are empty, stop and tell the owner. Use quota_left or get_quota before you plan several sends, list_sent, search_sent and get_email to review the outbox, and list_allowlist to see who can receive mail.";

async function handleMessage(raw: unknown, ctx: ToolContext): Promise<Record<string, unknown> | null> {
  const parsed = parseMessage(raw);
  if ("error" in parsed) return { jsonrpc: "2.0", id: parsed.id, error: parsed.error };
  const { id, hasId, method, params } = parsed;
  const isNotification = !hasId;

  if (method === "initialize") {
    const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
    const protocolVersion = SUPPORTED_PROTOCOLS.includes(requested) ? requested : SUPPORTED_PROTOCOLS[0];
    if (isNotification) return null;
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion,
        capabilities: { tools: { listChanged: false } },
        serverInfo: MCP_SERVER_INFO,
        instructions: INSTRUCTIONS,
      },
    };
  }
  if (method === "ping") {
    return isNotification ? null : { jsonrpc: "2.0", id, result: {} };
  }
  if (method === "tools/list") {
    if (isNotification) return null;
    return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
  }
  if (method === "tools/call") {
    if (isNotification) return null;
    if (typeof params.name !== "string" || params.name.length === 0) {
      return { jsonrpc: "2.0", id, error: { code: -32602, message: "Invalid params: tools/call needs a tool name." } };
    }
    const args = params.arguments === undefined ? {} : params.arguments;
    const result = await callTool(ctx, params.name, args);
    if ("protocolError" in result) {
      await logToolActivity(ctx, params.name, "rejected", `Unknown tool: ${params.name}`);
      return { jsonrpc: "2.0", id, error: { code: -32602, message: result.protocolError } };
    }
    const info = describeActivity(params.name, args, result);
    await logToolActivity(ctx, params.name, info.result, info.detail);
    return { jsonrpc: "2.0", id, result };
  }
  if (isNotification) return null;
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
}

function toolCallNames(body: unknown): string[] {
  const messages = Array.isArray(body) ? body : [body];
  const names: string[] = [];
  for (const message of messages) {
    if (!message || typeof message !== "object") continue;
    const msg = message as { method?: unknown; params?: unknown };
    if (msg.method !== "tools/call" || !msg.params || typeof msg.params !== "object") continue;
    const name = (msg.params as { name?: unknown }).name;
    if (typeof name === "string" && name.length > 0) names.push(name);
    if (names.length >= MAX_BATCH) break;
  }
  return names;
}

export async function handleMcpRequest(opts: {
  db: Db;
  authHeader: string | null;
  body: unknown;
  ipHash: string;
  now?: Date;
}): Promise<McpHttpResult> {
  const now = opts.now ?? new Date();
  const id = extractId(opts.body);

  const ipLimit = await rateLimit(opts.db, `ip:${opts.ipHash}:mcp`, LIMITS.mcpPerIpPerMin, 60, now);
  if (!ipLimit.allowed) {
    return rpcError(429, id, -32029, `Rate limit exceeded for this IP address. Retry after ${ipLimit.retryAfterSec} seconds.`, {
      "Retry-After": String(ipLimit.retryAfterSec),
    });
  }

  const header = (opts.authHeader || "").trim();
  const match = /^Bearer\s+([A-Za-z0-9._~+/=-]{10,200})$/i.exec(header);
  const auth = match ? await authenticateToken(opts.db, match[1]) : null;
  if (!auth) {
    const badLimit = await rateLimit(opts.db, `ip:${opts.ipHash}:mcp-unauth`, LIMITS.mcpUnauthorizedPerIpPerMin, 60, now);
    if (!badLimit.allowed) {
      return rpcError(429, id, -32029, `Too many failed authorization attempts. Retry after ${badLimit.retryAfterSec} seconds.`, {
        "Retry-After": String(badLimit.retryAfterSec),
      });
    }
    return rpcError(401, id, -32001, "Unauthorized. Send Authorization: Bearer <your Postbox token>.", {
      "WWW-Authenticate": 'Bearer realm="postbox", error="invalid_token"',
    });
  }

  const tokenLimit = await rateLimit(opts.db, `token:${auth.tokenId}:mcp`, LIMITS.mcpPerTokenPerMin, 60, now);
  if (!tokenLimit.allowed) {
    const ctx: ToolContext = { db: opts.db, auth, ipHash: opts.ipHash, now };
    for (const toolName of toolCallNames(opts.body)) {
      await logToolActivity(ctx, toolName, "rejected", "Rate limit reached for this token");
    }
    return rpcError(429, id, -32029, `Rate limit exceeded for this token. Retry after ${tokenLimit.retryAfterSec} seconds.`, {
      "Retry-After": String(tokenLimit.retryAfterSec),
    });
  }

  const ctx: ToolContext = { db: opts.db, auth, ipHash: opts.ipHash, now };
  const batch = Array.isArray(opts.body);
  if (batch && (opts.body as unknown[]).length === 0) {
    return rpcError(400, null, -32600, "Invalid Request: empty batch.");
  }
  if (batch && (opts.body as unknown[]).length > MAX_BATCH) {
    return rpcError(400, null, -32600, `Invalid Request: a batch can hold at most ${MAX_BATCH} messages.`);
  }
  const messages = batch ? (opts.body as unknown[]) : [opts.body];
  const responses: Array<Record<string, unknown>> = [];
  for (const message of messages) {
    const response = await handleMessage(message, ctx);
    if (response !== null) responses.push(response);
  }
  if (responses.length === 0) return { status: 202 };
  return { status: 200, body: batch ? responses : responses[0] };
}
