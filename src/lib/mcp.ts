import { z } from "zod";
import type { Db } from "./db";
import { LIMITS, rateLimit } from "./ratelimit";
import {
  allowlistAdd,
  allowlistRemove,
  authenticateToken,
  getQuota,
  listOutbox,
  sendEmail,
  ServiceError,
  type AuthToken,
} from "./postbox";
import { formatBerlinDateTime } from "./stamps";

export const MCP_SERVER_INFO = { name: "postbox", title: "Postbox", version: "1.0.0" };
const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2024-11-05"];
const MAX_BATCH = 20;

export const MCP_TOOLS = [
  {
    name: "send_email",
    description:
      "Send one plain text email for the account owner through their own Resend key. The recipient must be on the allowlist. idempotency_key is required: reuse the same key on a retry and Postbox returns the first result without sending twice. Each send spends one stamp from the owner's daily pool of 5 (free accounts), reset at 07:30 Europe/Berlin. Owner accounts have unlimited sends. When the pool is empty, stop and tell the owner; do not retry.",
    inputSchema: {
      type: "object",
      properties: {
        to: { type: "string", description: "One recipient email address. It must already be on the allowlist." },
        subject: { type: "string", minLength: 1, maxLength: 200, description: "Subject line, one line, at most 200 characters." },
        body: { type: "string", minLength: 1, maxLength: 20000, description: "Plain text email body, at most 20000 characters." },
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
    description: "List recent sends from this account's outbox: time, recipient, subject, status and which connected client spent it.",
    inputSchema: {
      type: "object",
      properties: {
        limit: { type: "integer", minimum: 1, maximum: 50, default: 20, description: "How many recent entries to return." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "quota_left",
    description: "Show the stamps left today, the reset time (07:30 Europe/Berlin), and whether the kill switch is on or a Resend key is missing.",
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
});
const listSchema = z.strictObject({
  limit: z.number().int().min(1).max(50).optional(),
});
const quotaSchema = z.strictObject({});
const emailSchema = z.strictObject({ email: z.string() });

type ToolContext = { db: Db; auth: AuthToken; ipHash: string; now: Date };

function errorOutcome(message: string, structured: Record<string, unknown> = {}): ToolOutcome {
  return outcome(message, true, { status: "error", message, ...structured });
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
    idempotencyKey: a.idempotency_key,
    now: ctx.now,
    ipHash: ctx.ipHash,
    actorType: "token",
    actorId: ctx.auth.tokenId,
  });
  const quota = await getQuota(ctx.db, ctx.auth.user, ctx.now);
  if (res.ok) {
    const lines: string[] = [];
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
  const rows = await listOutbox(ctx.db, ctx.auth.user.id, limit);
  const structured = {
    sends: rows.map((row) => ({
      time_berlin: formatBerlinDateTime(new Date(row.sent_at || row.created_at || Date.now())),
      recipient: row.recipient,
      subject: row.subject,
      status: row.status,
      client: row.client,
      resend_id: row.resend_id,
      idempotency_key: row.idempotency_key,
    })),
  };
  if (rows.length === 0) return outcome("No emails sent yet.", false, structured);
  const lines = [`Recent sends (${rows.length}):`];
  for (const row of rows) {
    const when = formatBerlinDateTime(new Date(row.sent_at || row.created_at || Date.now()));
    lines.push(`- ${when} Berlin | ${row.status} | ${row.recipient} | ${row.subject} | via ${row.client}`);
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
    case "quota_left":
      return runQuota(ctx, args);
    case "allowlist_add":
      return runAllowlistAdd(ctx, args);
    case "allowlist_remove":
      return runAllowlistRemove(ctx, args);
    default:
      return { protocolError: `Unknown tool: ${name}` };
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
  "Postbox sends email on behalf of the account owner through their own Resend key. Recipients must be on the allowlist. send_email requires an idempotency_key: retry with the same key and Postbox returns the first result without sending twice. Free accounts have 5 stamps per day, reset at 07:30 Europe/Berlin. When stamps are empty, stop and tell the owner. Use quota_left before you plan several sends.";

async function handleMessage(
  raw: unknown,
  ctx: ToolContext,
): Promise<Record<string, unknown> | null> {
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
      return { jsonrpc: "2.0", id, error: { code: -32602, message: result.protocolError } };
    }
    return { jsonrpc: "2.0", id, result };
  }
  if (isNotification) return null;
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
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
