import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Db } from "@/lib/db";
import { handleMcpRequest } from "@/lib/mcp";
import {
  allowlistAdd,
  createToken,
  getDashboardState,
  revokeToken,
  saveResendKey,
  setKillSwitch,
  upsertOAuthUser,
} from "@/lib/postbox";
import { FULL_KEY, setTestEnv, startFakeResend, uniqueIpHash, type FakeResend } from "./helpers/fakes";
import { createTestDb } from "./helpers/pglite-db";

const NOON = new Date("2026-12-30T11:00:00Z");

let resend: FakeResend;
let db: Db;
let closeDb: () => Promise<void> = async () => undefined;

beforeEach(async () => {
  resend = await startFakeResend();
  setTestEnv(resend.url);
  const t = await createTestDb();
  db = t.db;
  closeDb = t.close;
});

afterEach(async () => {
  await closeDb();
  await resend.close();
});

async function seed(clientName = "Claude") {
  const user = await upsertOAuthUser(db, {
    provider: "google",
    providerAccountId: `g-${clientName}`,
    email: "free@example.com",
  });
  await saveResendKey(db, user.id, FULL_KEY, { actorType: "user", actorId: user.id });
  const token = await createToken(db, user.id, clientName, { actorType: "user", actorId: user.id });
  return { user, token: token.token, tokenId: token.record.id };
}

let rpcId = 0;

function req(token: string | null, payload: unknown, ipHash = uniqueIpHash(), now = NOON) {
  return handleMcpRequest({ db, authHeader: token ? `Bearer ${token}` : null, body: payload, ipHash, now });
}

function call(token: string, name: string, args: Record<string, unknown> = {}, ipHash?: string, now = NOON) {
  rpcId += 1;
  return req(token, { jsonrpc: "2.0", id: rpcId, method: "tools/call", params: { name, arguments: args } }, ipHash, now);
}

type RpcBody = { jsonrpc: string; id: unknown; result?: Record<string, any>; error?: { code: number; message: string } };

function bodyOf(res: { body?: unknown }): RpcBody {
  return res.body as RpcBody;
}

type ToolResult = { content: Array<{ type: string; text: string }>; structuredContent: Record<string, any>; isError: boolean };

function toolOf(res: { body?: unknown }): ToolResult {
  return bodyOf(res).result as ToolResult;
}

function emailPosts() {
  return resend.requests.filter((r) => r.method === "POST" && r.url === "/emails");
}

describe("MCP endpoint auth", () => {
  it("requires a valid bearer token and lists the nine Postbox tools", async () => {
    const { token } = await seed();
    const noAuth = await handleMcpRequest({ db, authHeader: null, body: { jsonrpc: "2.0", id: 1, method: "tools/list" }, ipHash: uniqueIpHash(), now: NOON });
    expect(noAuth.status).toBe(401);
    expect(noAuth.headers?.["WWW-Authenticate"]).toContain("Bearer");
    expect(bodyOf(noAuth).error?.code).toBe(-32001);

    expect((await req(`pbx_${"x".repeat(43)}`, { jsonrpc: "2.0", id: 1, method: "tools/list" })).status).toBe(401);
    expect((await req(null, { jsonrpc: "2.0", id: 1, method: "tools/list" })).status).toBe(401);

    const ok = await req(token, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(ok.status).toBe(200);
    expect(bodyOf(ok).result!.tools.map((t: { name: string }) => t.name)).toEqual([
      "send_email",
      "list_sent",
      "get_email",
      "search_sent",
      "quota_left",
      "get_quota",
      "list_allowlist",
      "allowlist_add",
      "allowlist_remove",
    ]);
  });
});

describe("MCP protocol", () => {
  it("handles initialize, initialized notification, ping, tools/list and protocol errors", async () => {
    const { token } = await seed();
    const init = await req(token, {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-03-26", capabilities: {}, clientInfo: { name: "vitest", version: "1.0.0" } },
    });
    expect(init.status).toBe(200);
    expect(bodyOf(init).result).toMatchObject({
      protocolVersion: "2025-03-26",
      serverInfo: { name: "postbox", version: "1.0.0" },
      capabilities: { tools: { listChanged: false } },
    });
    expect(typeof bodyOf(init).result!.instructions).toBe("string");

    const notif = await req(token, { jsonrpc: "2.0", method: "notifications/initialized" });
    expect(notif.status).toBe(202);
    expect(notif.body).toBeUndefined();

    const ping = await req(token, { jsonrpc: "2.0", id: "p1", method: "ping" });
    expect(bodyOf(ping)).toEqual({ jsonrpc: "2.0", id: "p1", result: {} });

    const list = await req(token, { jsonrpc: "2.0", id: 2, method: "tools/list" });
    const tools = bodyOf(list).result!.tools as Array<{ name: string; inputSchema: Record<string, any> }>;
    expect(tools).toHaveLength(9);
    expect(tools[0].inputSchema.required).toEqual(["to", "subject", "body", "idempotency_key"]);
    expect(tools[0].inputSchema.additionalProperties).toBe(false);
    expect(tools[0].inputSchema.properties.html.maxLength).toBe(40000);
    expect(tools[0].inputSchema.properties.draft).toMatchObject({ type: "boolean", default: false });

    const unknownMethod = await req(token, { jsonrpc: "2.0", id: 3, method: "does/not/exist" });
    expect(bodyOf(unknownMethod).error?.code).toBe(-32601);
    const unknownTool = await req(token, { jsonrpc: "2.0", id: 4, method: "tools/call", params: { name: "nope" } });
    expect(bodyOf(unknownTool).error?.code).toBe(-32602);
    const invalid = await req(token, { id: 5, method: "ping" });
    expect(bodyOf(invalid).error?.code).toBe(-32600);

    const batch = await req(token, [
      { jsonrpc: "2.0", id: 6, method: "ping" },
      { jsonrpc: "2.0", method: "notifications/initialized" },
    ]);
    expect(batch.status).toBe(200);
    expect(Array.isArray(batch.body)).toBe(true);
    expect((batch.body as unknown[]).length).toBe(1);
  });
});

describe("MCP tools", () => {
  it("quota_left reports stamps, reset time and paused state", async () => {
    const { token, user } = await seed();
    const r = toolOf(await call(token, "quota_left"));
    expect(r.isError).toBe(false);
    expect(r.content[0].text).toContain("Stamps left today: 5 of 5. Reset at 07:30 Berlin");
    expect(r.structuredContent).toMatchObject({
      stamps_left: 5,
      daily_limit: 5,
      used_today: 0,
      unlimited: false,
      resets_at: "2026-12-31T06:30:00.000Z",
      resets_at_local: "07:30 Berlin",
      paused: false,
      has_resend_key: true,
    });

    await setKillSwitch(db, user.id, true, { actorType: "user", actorId: user.id });
    const paused = toolOf(await call(token, "quota_left"));
    expect(paused.content[0].text).toContain("Kill switch: sending is paused");
    expect(paused.structuredContent.paused).toBe(true);
  });

  it("sends with a bearer token, is idempotent on retry, and lists the send", async () => {
    const { token } = await seed("Claude");
    const ip = uniqueIpHash();
    const args = { to: "free@example.com", subject: "Hi from Claude", body: "Hello there.", idempotency_key: "mcp-order-1" };
    const first = toolOf(await call(token, "send_email", args, ip));
    expect(first.isError).toBe(false);
    expect(first.content[0].text).toContain("Sent to free@example.com.");
    expect(first.content[0].text).toContain("Stamps left today: 4 of 5");
    expect(first.structuredContent).toMatchObject({
      status: "sent",
      recipient: "free@example.com",
      stamps_left: 4,
      unlimited: false,
      idempotency_key: "mcp-order-1",
      resend_id: "re_fake_1",
    });

    const retry = toolOf(await call(token, "send_email", args, ip));
    expect(retry.isError).toBe(false);
    expect(retry.content[0].text).toContain("No new email was sent.");
    expect(retry.structuredContent).toMatchObject({ status: "duplicate", stamps_left: 4, resend_id: "re_fake_1" });
    expect(emailPosts()).toHaveLength(1);

    const list = toolOf(await call(token, "list_sent", { limit: 5 }));
    expect(list.content[0].text).toContain("Recent sends (1):");
    expect(list.content[0].text).toContain("sent | free@example.com | Hi from Claude | via Claude");
    expect(list.structuredContent.sends).toHaveLength(1);
    expect(list.structuredContent.sends[0].id).toBe(first.structuredContent.id);
  });

  it("stores drafts without sending, spends no stamp and returns them from get_email", async () => {
    const { token, user } = await seed();
    const draft = toolOf(
      await call(token, "send_email", {
        to: "free@example.com",
        subject: "Draft hello",
        body: "Plain draft body.",
        html: "<p>Plain <b>draft</b> body.</p>",
        draft: true,
        idempotency_key: "draft-1",
      }),
    );
    expect(draft.isError).toBe(false);
    expect(draft.content[0].text).toContain("Draft saved for free@example.com. No email was sent.");
    expect(draft.structuredContent).toMatchObject({ status: "draft", draft: true, duplicate: false, stamps_left: 5, idempotency_key: "draft-1" });
    expect(emailPosts()).toHaveLength(0);
    expect(toolOf(await call(token, "quota_left")).structuredContent.stamps_left).toBe(5);

    const again = toolOf(
      await call(token, "send_email", { to: "free@example.com", subject: "Draft hello", body: "Plain draft body.", draft: true, idempotency_key: "draft-1" }),
    );
    expect(again.isError).toBe(false);
    expect(again.structuredContent).toMatchObject({ status: "draft", duplicate: true });

    const list = toolOf(await call(token, "list_sent"));
    expect(list.content[0].text).toBe("No emails sent yet.");
    expect(toolOf(await call(token, "search_sent", { query: "Draft" })).structuredContent.count).toBe(0);

    const detail = toolOf(await call(token, "get_email", { id: draft.structuredContent.id }));
    expect(detail.isError).toBe(false);
    expect(detail.content[0].text).toContain("Status: draft");
    expect(detail.content[0].text).toContain("Plain draft body.");
    expect(detail.structuredContent.email).toMatchObject({
      id: draft.structuredContent.id,
      recipient: "free@example.com",
      subject: "Draft hello",
      body: "Plain draft body.",
      html: "<p>Plain <b>draft</b> body.</p>",
      status: "draft",
    });

    // Drafts work while the kill switch is on, but still respect the allowlist.
    await setKillSwitch(db, user.id, true, { actorType: "user", actorId: user.id });
    const paused = toolOf(await call(token, "send_email", { to: "free@example.com", subject: "Paused draft", body: "Body", draft: true, idempotency_key: "draft-2" }));
    expect(paused.isError).toBe(false);
    expect(paused.structuredContent.status).toBe("draft");
    const blocked = toolOf(await call(token, "send_email", { to: "stranger@example.com", subject: "No", body: "Body", draft: true, idempotency_key: "draft-3" }));
    expect(blocked.isError).toBe(true);
    expect(blocked.structuredContent.code).toBe("not_allowlisted");
    expect(emailPosts()).toHaveLength(0);

    const unsafe = toolOf(await call(token, "send_email", { to: "free@example.com", subject: "Bad", body: "Body", html: "<script>alert(1)</script>", idempotency_key: "draft-4" }));
    expect(unsafe.isError).toBe(true);
    expect(unsafe.content[0].text).toContain("Not sent:");

    const state = await getDashboardState(db, user.id);
    expect(state!.outbox.map((row) => row.status)).toEqual(["draft", "draft"]);
  });

  it("reads one email in full and searches sent email by recipient or subject", async () => {
    const { token } = await seed();
    const sent = toolOf(
      await call(token, "send_email", {
        to: "free@example.com",
        subject: "Invoice 42 for December",
        body: "Full body with the invoice details.",
        html: "<p>Full body with the <b>invoice</b> details.</p>",
        idempotency_key: "inv-42",
      }),
    );
    expect(sent.isError).toBe(false);
    const id = sent.structuredContent.id;
    expect(typeof id).toBe("string");

    const detail = toolOf(await call(token, "get_email", { id }));
    expect(detail.isError).toBe(false);
    expect(detail.structuredContent.email).toMatchObject({
      id,
      recipient: "free@example.com",
      subject: "Invoice 42 for December",
      body: "Full body with the invoice details.",
      html: "<p>Full body with the <b>invoice</b> details.</p>",
      status: "sent",
      idempotency_key: "inv-42",
    });

    const bySubject = toolOf(await call(token, "search_sent", { query: "invoice 42" }));
    expect(bySubject.isError).toBe(false);
    expect(bySubject.structuredContent).toMatchObject({ query: "invoice 42", count: 1 });
    expect(bySubject.structuredContent.results[0].id).toBe(id);
    const byRecipient = toolOf(await call(token, "search_sent", { query: "FREE@example.com" }));
    expect(byRecipient.structuredContent.count).toBe(1);
    const none = toolOf(await call(token, "search_sent", { query: "nothing like this" }));
    expect(none.isError).toBe(false);
    expect(none.content[0].text).toBe('No sent emails match "nothing like this".');

    const missing = toolOf(await call(token, "get_email", { id: "not-a-uuid" }));
    expect(missing.isError).toBe(true);
    expect(missing.structuredContent.code).toBe("not_found");

    const other = await upsertOAuthUser(db, { provider: "github", providerAccountId: "gh-other", email: "other@example.com" });
    const otherToken = await createToken(db, other.id, "Other agent", { actorType: "user", actorId: other.id });
    const peek = toolOf(await call(otherToken.token, "get_email", { id }));
    expect(peek.isError).toBe(true);
    expect(peek.structuredContent.code).toBe("not_found");
    expect(toolOf(await call(otherToken.token, "search_sent", { query: "invoice" })).structuredContent.count).toBe(0);
  });

  it("lists the allowlist and returns the full quota", async () => {
    const { token } = await seed();
    const initial = toolOf(await call(token, "list_allowlist"));
    expect(initial.isError).toBe(false);
    expect(initial.structuredContent).toEqual({ count: 1, allowlist: ["free@example.com"] });
    expect(initial.content[0].text).toBe("Allowlist (1):\n- free@example.com");

    await call(token, "allowlist_add", { email: "friend@example.com" });
    const both = toolOf(await call(token, "list_allowlist"));
    expect(both.structuredContent).toEqual({ count: 2, allowlist: ["free@example.com", "friend@example.com"] });

    const quota = toolOf(await call(token, "get_quota"));
    expect(quota.isError).toBe(false);
    expect(quota.content[0].text).toContain("Stamps: 5 of 5 left today (0 used).");
    expect(quota.structuredContent).toMatchObject({
      stamps_left: 5,
      daily_limit: 5,
      used_today: 0,
      unlimited: false,
      stamp_day: "2026-12-30",
      resets_at: "2026-12-31T06:30:00.000Z",
      paused: false,
      has_resend_key: true,
    });
  });

  it("logs live activity newest first with ok, rejected and failed results", async () => {
    const { token, user } = await seed("Claude");
    await call(token, "list_allowlist");
    await call(token, "allowlist_add", { email: "not-an-email" });
    await call(token, "send_email", { to: "stranger@example.com", subject: "Hi", body: "Body", idempotency_key: "act-1" });
    resend.setMode("reject");
    await call(token, "send_email", { to: "free@example.com", subject: "Hi", body: "Body", idempotency_key: "act-2" });
    resend.setMode("ok");
    await call(token, "send_email", { to: "free@example.com", subject: "Weekly note", body: "Body", idempotency_key: "act-3" });
    await req(token, { jsonrpc: "2.0", id: 999, method: "tools/call", params: { name: "nope" } });

    const state = await getDashboardState(db, user.id);
    const activity = state!.activity;
    expect(activity.map((entry) => entry.tool)).toEqual(["nope", "send_email", "send_email", "send_email", "allowlist_add", "list_allowlist"]);
    expect(activity.map((entry) => entry.result)).toEqual(["rejected", "ok", "failed", "rejected", "rejected", "ok"]);
    expect(activity[0].detail).toBe("Unknown tool: nope");
    expect(activity[1].detail).toBe("Sent to free@example.com: Weekly note");
    expect(activity[2].detail).toBe("You can only send testing emails to your own email address (free@example.com). No email was sent.");
    expect(activity[3].detail).toContain("not on the allowlist");
    expect(activity[4].detail).toContain("valid email");
    expect(activity[5].detail).toBe("1 address on the allowlist");
    for (const entry of activity) {
      expect(entry.client).toBe("Claude");
      expect(entry.detail.length).toBeLessThanOrEqual(200);
      expect(entry.created_at).toBeTruthy();
    }
    // Activity is owner scoped.
    const other = await upsertOAuthUser(db, { provider: "github", providerAccountId: "gh-act", email: "act-other@example.com" });
    expect((await getDashboardState(db, other.id))!.activity).toEqual([]);
  });

  it("refuses recipients outside the allowlist", async () => {
    const { token } = await seed();
    const r = toolOf(await call(token, "send_email", { to: "stranger@example.com", subject: "Hi", body: "Body", idempotency_key: "k-1" }));
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("Not sent:");
    expect(r.content[0].text).toContain("not on the allowlist");
    expect(emailPosts()).toHaveLength(0);
  });

  it("adds and removes allowlist entries through tools", async () => {
    const { token } = await seed();
    const added = toolOf(await call(token, "allowlist_add", { email: "Friend@Example.com" }));
    expect(added.isError).toBe(false);
    expect(added.content[0].text).toContain("Added to allowlist: friend@example.com");
    expect(added.structuredContent).toMatchObject({ added: true, count: 2, email: "friend@example.com" });

    const sent = toolOf(await call(token, "send_email", { to: "friend@example.com", subject: "Hi friend", body: "Body", idempotency_key: "k-friend" }));
    expect(sent.isError).toBe(false);

    const removed = toolOf(await call(token, "allowlist_remove", { email: "friend@example.com" }));
    expect(removed.isError).toBe(false);
    expect(removed.structuredContent).toMatchObject({ removed: true, count: 1 });
    const blocked = toolOf(await call(token, "send_email", { to: "friend@example.com", subject: "Again", body: "Body", idempotency_key: "k-friend-2" }));
    expect(blocked.isError).toBe(true);

    const invalid = toolOf(await call(token, "allowlist_add", { email: "nope" }));
    expect(invalid.isError).toBe(true);
    expect(invalid.content[0].text).toContain("valid email");
  });

  it("returns a clear stop message when stamps are empty, then resets at 07:30 Berlin", async () => {
    const { token } = await seed();
    for (let i = 1; i <= 5; i += 1) {
      const r = toolOf(await call(token, "send_email", { to: "free@example.com", subject: `S${i}`, body: "Body", idempotency_key: `stamp-${i}` }));
      expect(r.isError).toBe(false);
    }
    const sixth = toolOf(await call(token, "send_email", { to: "free@example.com", subject: "S6", body: "Body", idempotency_key: "stamp-6" }));
    expect(sixth.isError).toBe(true);
    expect(sixth.content[0].text).toContain("no stamps left today, reset at 07:30 Berlin");
    expect(sixth.structuredContent).toMatchObject({ code: "quota_empty", stamps_left: 0 });
    expect(emailPosts()).toHaveLength(5);

    const quota = toolOf(await call(token, "quota_left"));
    expect(quota.content[0].text).toContain("no stamps left today, reset at 07:30 Berlin");

    const nextDay = toolOf(
      await call(token, "send_email", { to: "free@example.com", subject: "S7", body: "Body", idempotency_key: "stamp-7" }, undefined, new Date("2026-12-31T06:30:00Z")),
    );
    expect(nextDay.isError).toBe(false);
    expect(nextDay.structuredContent.stamps_left).toBe(4);
  });

  it("validates tool arguments and rejects unknown fields", async () => {
    const { token } = await seed();
    const missing = toolOf(await call(token, "send_email", { to: "free@example.com", subject: "Hi", body: "Body" }));
    expect(missing.isError).toBe(true);
    expect(missing.content[0].text).toContain("idempotency_key");

    const extra = toolOf(
      await call(token, "send_email", { to: "free@example.com", subject: "Hi", body: "Body", idempotency_key: "x-1", cc: "boss@example.com" }),
    );
    expect(extra.isError).toBe(true);
    expect(extra.content[0].text).toContain("Invalid arguments");

    const wrongType = toolOf(await call(token, "list_sent", { limit: "10" }));
    expect(wrongType.isError).toBe(true);
    expect(emailPosts()).toHaveLength(0);
  });

  it("stops sending through MCP while the kill switch is on", async () => {
    const { token, user } = await seed();
    await setKillSwitch(db, user.id, true, { actorType: "user", actorId: user.id });
    const r = toolOf(await call(token, "send_email", { to: "free@example.com", subject: "Hi", body: "Body", idempotency_key: "kill-1" }));
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toContain("kill switch");
    expect(emailPosts()).toHaveLength(0);
  });

  it("keeps users isolated and stops working after a token is revoked", async () => {
    const a = await upsertOAuthUser(db, { provider: "github", providerAccountId: "gh-a", email: "a@example.com" });
    const b = await upsertOAuthUser(db, { provider: "github", providerAccountId: "gh-b", email: "b@example.com" });
    await saveResendKey(db, a.id, FULL_KEY, { actorType: "user", actorId: a.id });
    await saveResendKey(db, b.id, FULL_KEY, { actorType: "user", actorId: b.id });
    await allowlistAdd(db, a.id, "client@example.com", { actorType: "user", actorId: a.id });
    const tokenA = await createToken(db, a.id, "A agent", { actorType: "user", actorId: a.id });
    const tokenB = await createToken(db, b.id, "B agent", { actorType: "user", actorId: b.id });

    const sentA = toolOf(await call(tokenA.token, "send_email", { to: "client@example.com", subject: "From A", body: "Body", idempotency_key: "shared-key" }));
    expect(sentA.isError).toBe(false);
    // A spent a stamp; B's pool is untouched.
    expect(toolOf(await call(tokenA.token, "quota_left")).structuredContent.stamps_left).toBe(4);
    expect(toolOf(await call(tokenB.token, "quota_left")).structuredContent.stamps_left).toBe(5);

    // B cannot see A's outbox.
    const listB = toolOf(await call(tokenB.token, "list_sent"));
    expect(listB.content[0].text).toBe("No emails sent yet.");
    // B cannot send to A's allowlisted client, even with the same idempotency key.
    const sendB = toolOf(await call(tokenB.token, "send_email", { to: "client@example.com", subject: "From B", body: "Body", idempotency_key: "shared-key" }));
    expect(sendB.isError).toBe(true);
    expect(sendB.content[0].text).toContain("not on the allowlist");
    // Allowlist tools only ever touch the token owner's list.
    const addB = toolOf(await call(tokenB.token, "allowlist_add", { email: "b-friend@example.com" }));
    expect(addB.structuredContent.allowlist).toEqual(["b@example.com", "b-friend@example.com"]);
    // The same idempotency key is scoped per user: B can use it for its own send.
    const sendBSelf = toolOf(await call(tokenB.token, "send_email", { to: "b@example.com", subject: "From B", body: "Body", idempotency_key: "shared-key" }));
    expect(sendBSelf.isError).toBe(false);
    expect(sendBSelf.structuredContent.status).toBe("sent");
    expect(toolOf(await call(tokenA.token, "quota_left")).structuredContent.stamps_left).toBe(4);
    expect(toolOf(await call(tokenB.token, "quota_left")).structuredContent.stamps_left).toBe(4);

    await revokeToken(db, a.id, tokenA.record.id, { actorType: "user", actorId: a.id });
    const revoked = await req(tokenA.token, { jsonrpc: "2.0", id: 1, method: "tools/list" });
    expect(revoked.status).toBe(401);
    expect((await call(tokenB.token, "quota_left")).status).toBe(200);
  });
});

describe("MCP rate limits", () => {
  it("rate limits per token without affecting other tokens", async () => {
    const { token, user } = await seed();
    const ip = uniqueIpHash();
    for (let i = 0; i < 60; i += 1) {
      const res = await call(token, "quota_left", {}, ip);
      expect(res.status).toBe(200);
    }
    const limited = await call(token, "quota_left", {}, ip);
    expect(limited.status).toBe(429);
    expect(limited.headers?.["Retry-After"]).toBeDefined();
    expect(bodyOf(limited).error?.message).toContain("Rate limit exceeded for this token");

    // The rate limited call is still recorded in the live activity view.
    const state = await getDashboardState(db, user.id);
    expect(state!.activity[0]).toMatchObject({ tool: "quota_left", result: "rejected", detail: "Rate limit reached for this token" });

    const other = await createToken(db, user.id, "Other", { actorType: "user", actorId: user.id });
    const ok = await call(other.token, "quota_left", {}, uniqueIpHash());
    expect(ok.status).toBe(200);
  });

  it("rate limits failed auth attempts per IP", async () => {
    const ip = uniqueIpHash();
    for (let i = 0; i < 30; i += 1) {
      const res = await handleMcpRequest({
        db,
        authHeader: `Bearer pbx_${"z".repeat(43)}`,
        body: { jsonrpc: "2.0", id: i, method: "ping" },
        ipHash: ip,
        now: NOON,
      });
      expect(res.status).toBe(401);
    }
    const limited = await handleMcpRequest({
      db,
      authHeader: `Bearer pbx_${"z".repeat(43)}`,
      body: { jsonrpc: "2.0", id: 99, method: "ping" },
      ipHash: ip,
      now: NOON,
    });
    expect(limited.status).toBe(429);
    expect(bodyOf(limited).error?.message).toContain("Too many failed authorization attempts");
  });
});
