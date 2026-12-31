import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { keyAad, open } from "@/lib/crypto";
import type { Db } from "@/lib/db";
import {
  allowlistAdd,
  allowlistRemove,
  authenticateToken,
  createToken,
  disableObsidianMirror,
  enableObsidianMirror,
  exportOutboxMarkdown,
  getDailyCounts,
  getDashboardState,
  getEmail,
  getQuota,
  listActivity,
  listOutbox,
  recordActivity,
  revokeToken,
  searchOutbox,
  saveResendKey,
  saveSenderFrom,
  sendEmail,
  setKillSwitch,
  SignupBlockedError,
  upsertOAuthUser,
} from "@/lib/postbox";
import { rateLimit } from "@/lib/ratelimit";
import { BAD_KEY, FULL_KEY, SENDING_KEY, setTestEnv, startFakeObsidian, startFakeResend, type FakeResend } from "./helpers/fakes";
import { createTestDb } from "./helpers/pglite-db";

const NOON = new Date("2026-12-30T11:00:00Z"); // 12:00 in Berlin (winter)
const CTX = { actorType: "user" as const, actorId: "actor", ipHash: "ip-hash" };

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

async function seedUsers() {
  const owner = await upsertOAuthUser(db, {
    provider: "github",
    providerAccountId: "gh-1",
    email: "owner@example.com",
    name: "Sarang",
    githubLogin: "sarang-cmd",
  });
  const free = await upsertOAuthUser(db, {
    provider: "google",
    providerAccountId: "g-1",
    email: "free@example.com",
    name: "Free User",
  });
  await saveResendKey(db, owner.id, FULL_KEY, { ...CTX, actorId: owner.id });
  await saveResendKey(db, free.id, SENDING_KEY, { ...CTX, actorId: free.id });
  return { owner, free };
}

function emailRequests() {
  return resend.requests.filter((r) => r.method === "POST" && r.url === "/emails");
}

function send(
  userId: string,
  to: string,
  key: string,
  now: Date = NOON,
  extra: Partial<Parameters<typeof sendEmail>[1]> = {},
) {
  return sendEmail(db, {
    userId,
    clientName: "Claude",
    source: "mcp",
    tokenId: null,
    to,
    subject: `Subject ${key}`,
    body: "Hello from the test.",
    idempotencyKey: key,
    now,
    ipHash: "ip-hash",
    ...extra,
  });
}

describe("Resend key handling", () => {
  it("tests the key with one call, encrypts it at rest, and never returns it", async () => {
    const { free } = await seedUsers();
    // One validation call per saved key: 2 calls for 2 users.
    expect(resend.requests.filter((r) => r.url === "/domains")).toHaveLength(2);

    const row = (
      await db.query<{
        resend_key_ct: string;
        resend_key_iv: string;
        resend_key_tag: string;
        resend_key_last4: string;
        resend_key_scope: string;
      }>("SELECT resend_key_ct, resend_key_iv, resend_key_tag, resend_key_last4, resend_key_scope FROM users WHERE id = $1", [
        free.id,
      ])
    ).rows[0];
    expect(row.resend_key_last4).toBe(SENDING_KEY.slice(-4));
    expect(row.resend_key_scope).toBe("sending");
    expect(row.resend_key_ct).not.toContain(SENDING_KEY);
    expect(JSON.stringify(row)).not.toContain(SENDING_KEY);
    expect(open({ ct: row.resend_key_ct, iv: row.resend_key_iv, tag: row.resend_key_tag }, keyAad(free.id))).toBe(SENDING_KEY);

    // A ciphertext copied to another user cannot be decrypted because the user id is bound as AAD.
    expect(() => open({ ct: row.resend_key_ct, iv: row.resend_key_iv, tag: row.resend_key_tag }, keyAad("someone-else"))).toThrow();

    const state = await getDashboardState(db, free.id);
    const serialized = JSON.stringify(state);
    expect(serialized).not.toContain(SENDING_KEY);
    expect(serialized).not.toContain(row.resend_key_ct);
    expect(serialized).not.toContain("resend_key");
    expect(state!.key).toEqual({ hasKey: true, last4: SENDING_KEY.slice(-4), scope: "sending", addedAt: expect.any(String) });

    // One click replace: same endpoint, new key wins, audit says key.replaced.
    const replaced = await saveResendKey(db, free.id, FULL_KEY, { ...CTX, actorId: free.id });
    expect(replaced).toMatchObject({ replaced: true, scope: "full", last4: FULL_KEY.slice(-4) });
    const after = (await getDashboardState(db, free.id))!;
    expect(after.key.scope).toBe("full");
    const actions = (await db.query<{ action: string }>("SELECT action FROM audit_log WHERE user_id = $1 ORDER BY id", [free.id])).rows.map(
      (r) => r.action,
    );
    expect(actions).toContain("key.set");
    expect(actions).toContain("key.replaced");
    const auditText = JSON.stringify((await db.query("SELECT detail FROM audit_log")).rows);
    expect(auditText).not.toContain(FULL_KEY);
    expect(auditText).not.toContain(SENDING_KEY);
  });

  it("rejects keys Resend does not accept and saves nothing", async () => {
    const user = await upsertOAuthUser(db, { provider: "google", providerAccountId: "g-bad", email: "bad@example.com" });
    await expect(saveResendKey(db, user.id, BAD_KEY, CTX)).rejects.toMatchObject({ status: 400, code: "key_rejected" });
    expect((await getDashboardState(db, user.id))!.key.hasKey).toBe(false);
    await expect(saveResendKey(db, user.id, "not-a-resend-key", CTX)).rejects.toMatchObject({ status: 400, code: "invalid_key" });
    await expect(saveResendKey(db, user.id, "", CTX)).rejects.toMatchObject({ status: 400, code: "invalid_key" });
  });

  it("fails closed when the server encryption key is missing or wrong", async () => {
    const { free } = await seedUsers();
    const saved = process.env.POSTBOX_ENCRYPTION_KEY;
    delete process.env.POSTBOX_ENCRYPTION_KEY;
    try {
      await expect(saveResendKey(db, free.id, FULL_KEY, CTX)).rejects.toMatchObject({ status: 500, code: "encryption_unavailable" });
    } finally {
      process.env.POSTBOX_ENCRYPTION_KEY = saved;
    }
    process.env.POSTBOX_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("base64");
    try {
      const res = await send(free.id, "free@example.com", "wrong-server-key");
      expect(res.ok).toBe(false);
      if (!res.ok) {
        expect(res.code).toBe("key_unreadable");
        expect(res.message).toContain("cannot be decrypted");
      }
      expect(emailRequests()).toHaveLength(0);
      expect((await getQuota(db, free, NOON)).stamps_left).toBe(5);
    } finally {
      process.env.POSTBOX_ENCRYPTION_KEY = saved;
    }
  });
});

describe("sending rules", () => {
  it("starts with an allowlist that holds only the signed-in user's own email", async () => {
    const { free } = await seedUsers();
    const state = await getDashboardState(db, free.id);
    expect(state!.allowlist.map((a) => a.email)).toEqual(["free@example.com"]);
  });

  it("sends to an allowlisted address through Resend with an idempotency key header", async () => {
    const { free } = await seedUsers();
    const res = await send(free.id, "free@example.com", "order-1001");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.duplicate).toBe(false);
    expect(res.unlimited).toBe(false);
    expect(res.stamps_left).toBe(4);
    expect(res.outbox).toMatchObject({
      recipient: "free@example.com",
      subject: "Subject order-1001",
      status: "sent",
      resend_id: "re_fake_1",
      client: "Claude",
      source: "mcp",
    });
    const reqs = emailRequests();
    expect(reqs).toHaveLength(1);
    expect(reqs[0].headers.authorization).toBe(`Bearer ${SENDING_KEY}`);
    expect(reqs[0].headers["idempotency-key"]).toMatch(/^pbx_[0-9a-f]{64}$/);
    expect(reqs[0].body).toEqual({
      from: "Postbox <onboarding@resend.dev>",
      to: ["free@example.com"],
      subject: "Subject order-1001",
      text: "Hello from the test.",
    });
    // The body is stored with the outbox so get_email can return it, without HTML unless it was given.
    const rows = await db.query<{ body: string; html: string | null; body_chars: number }>(
      "SELECT body, html, body_chars FROM outbox WHERE user_id = $1",
      [free.id],
    );
    expect(rows.rows[0]).toEqual({ body: "Hello from the test.", html: null, body_chars: 20 });
  });

  it("rejects a recipient that is not on the allowlist and never calls Resend", async () => {
    const { free } = await seedUsers();
    const res = await send(free.id, "stranger@example.com", "order-1002");
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.code).toBe("not_allowlisted");
    expect(res.message).toContain("not on the allowlist");
    expect(res.message).toContain("No email was sent.");
    expect(emailRequests()).toHaveLength(0);
    expect(await listOutbox(db, free.id)).toHaveLength(0);
    expect((await getQuota(db, free, NOON)).stamps_left).toBe(5);
  });

  it("adds and removes allowlist entries and enforces them on send", async () => {
    const { free } = await seedUsers();
    const added = await allowlistAdd(db, free.id, "Friend@Example.com", CTX);
    expect(added).toMatchObject({ added: true, email: "friend@example.com", allowlist: ["free@example.com", "friend@example.com"] });
    const again = await allowlistAdd(db, free.id, "friend@example.com", CTX);
    expect(again.added).toBe(false);
    expect(again.allowlist).toHaveLength(2);

    const sent = await send(free.id, "FRIEND@example.com", "k-friend");
    expect(sent.ok).toBe(true);
    if (sent.ok) expect(sent.outbox.recipient).toBe("friend@example.com");

    const removed = await allowlistRemove(db, free.id, "friend@example.com", CTX);
    expect(removed).toMatchObject({ removed: true, allowlist: ["free@example.com"] });
    expect((await allowlistRemove(db, free.id, "friend@example.com", CTX)).removed).toBe(false);

    const blocked = await send(free.id, "friend@example.com", "k-friend-2");
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.code).toBe("not_allowlisted");
    await expect(allowlistAdd(db, free.id, "not-an-email", CTX)).rejects.toMatchObject({ status: 400, code: "invalid_email" });
    expect(emailRequests()).toHaveLength(1);
  });

  it("refuses to send when no Resend key is saved and uses no stamp", async () => {
    const user = await upsertOAuthUser(db, { provider: "google", providerAccountId: "g-nokey", email: "nokey@example.com" });
    const res = await send(user.id, "nokey@example.com", "nokey-1");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("no_key");
      expect(res.message).toContain("No Resend key is saved");
    }
    expect(emailRequests()).toHaveLength(0);
    expect((await getQuota(db, user, NOON)).stamps_left).toBe(5);
  });

  it("validates sender, subject, body, idempotency key and recipient inputs", async () => {
    const { free } = await seedUsers();
    expect((await saveSenderFrom(db, free.id, "Postbox <hello@free.example>", CTX)).senderFrom).toBe("Postbox <hello@free.example>");
    await expect(saveSenderFrom(db, free.id, "bad\r\nBcc: x@y.com", CTX)).rejects.toMatchObject({ status: 400, code: "invalid_sender" });
    await expect(saveSenderFrom(db, free.id, "Hello <not-an-email>", CTX)).rejects.toMatchObject({ status: 400, code: "invalid_sender" });

    const badSubject = await send(free.id, "free@example.com", "v-1", NOON, { subject: "line1\nline2" });
    expect(badSubject.ok).toBe(false);
    if (!badSubject.ok) expect(badSubject.code).toBe("invalid_input");
    const badKey = await send(free.id, "free@example.com", "bad key with spaces");
    expect(badKey.ok).toBe(false);
    if (!badKey.ok) expect(badKey.code).toBe("invalid_input");
    const emptyBody = await send(free.id, "free@example.com", "v-2", NOON, { body: "   " });
    expect(emptyBody.ok).toBe(false);
    const badTo = await send(free.id, "not-an-email", "v-3");
    expect(badTo.ok).toBe(false);
    const twoRecipients = await send(free.id, "free@example.com, other@example.com", "v-4");
    expect(twoRecipients.ok).toBe(false);
    expect(emailRequests()).toHaveLength(0);

    const ok = await send(free.id, "free@example.com", "v-5");
    expect(ok.ok).toBe(true);
    expect(emailRequests()[0].body?.from).toBe("Postbox <hello@free.example>");
  });
});

describe("stamps", () => {
  it("counts 5 stamps per stamp day and resets at 07:30 Berlin", async () => {
    const { free } = await seedUsers();
    for (let i = 1; i <= 5; i += 1) {
      await allowlistAdd(db, free.id, `friend${i}@example.com`, CTX);
      const res = await send(free.id, `friend${i}@example.com`, `stamp-${i}`, NOON);
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.stamps_left).toBe(5 - i);
    }
    const quota = await getQuota(db, free, NOON);
    expect(quota).toEqual({
      unlimited: false,
      daily_limit: 5,
      used_today: 5,
      stamps_left: 0,
      stamp_day: "2026-12-30",
      resets_at: "2026-12-31T06:30:00.000Z",
      resets_at_local: "07:30 Berlin",
    });

    const sixth = await send(free.id, "free@example.com", "stamp-6", NOON);
    expect(sixth.ok).toBe(false);
    if (!sixth.ok) {
      expect(sixth.code).toBe("quota_empty");
      expect(sixth.message).toContain("no stamps left today, reset at 07:30 Berlin");
    }
    expect(emailRequests()).toHaveLength(5);
    expect(await listOutbox(db, free.id)).toHaveLength(5);

    // 06:29 Berlin: still the same stamp day, still empty.
    const beforeReset = new Date("2026-12-31T06:29:00Z");
    const stillEmpty = await send(free.id, "free@example.com", "stamp-7", beforeReset);
    expect(stillEmpty.ok).toBe(false);
    if (!stillEmpty.ok) expect(stillEmpty.code).toBe("quota_empty");

    // 07:30 Berlin: the next stamp day starts with 5 fresh stamps.
    const afterReset = new Date("2026-12-31T06:30:00Z");
    const fresh = await send(free.id, "free@example.com", "stamp-8", afterReset);
    expect(fresh.ok).toBe(true);
    if (fresh.ok) {
      expect(fresh.stamps_left).toBe(4);
      expect(fresh.outbox.stamp_day).toBe("2026-12-31");
    }
    const chart = await getDailyCounts(db, free.id, afterReset, 3);
    expect(chart).toEqual([
      { day: "2026-12-29", sent: 0 },
      { day: "2026-12-30", sent: 5 },
      { day: "2026-12-31", sent: 1 },
    ]);
  });

  it("gives the owner account unlimited sends", async () => {
    const { owner } = await seedUsers();
    for (let i = 1; i <= 8; i += 1) {
      const res = await send(owner.id, "owner@example.com", `owner-${i}`);
      expect(res.ok).toBe(true);
      if (res.ok) {
        expect(res.unlimited).toBe(true);
        expect(res.stamps_left).toBeNull();
      }
    }
    const quota = await getQuota(db, owner, NOON);
    expect(quota.unlimited).toBe(true);
    expect(quota.stamps_left).toBeNull();
    expect(quota.used_today).toBe(8);
    expect(emailRequests()).toHaveLength(8);
  });
});

describe("idempotency and provider failures", () => {
  it("never sends twice when the same idempotency key is retried", async () => {
    const { free } = await seedUsers();
    const first = await send(free.id, "free@example.com", "retry-me-1");
    expect(first.ok).toBe(true);
    const second = await send(free.id, "free@example.com", "retry-me-1");
    expect(second.ok).toBe(true);
    if (first.ok && second.ok) {
      expect(second.duplicate).toBe(true);
      expect(second.outbox.id).toBe(first.outbox.id);
      expect(second.outbox.resend_id).toBe(first.outbox.resend_id);
      expect(second.stamps_left).toBe(4);
    }
    const third = await send(free.id, "free@example.com", "retry-me-1");
    expect(third.ok).toBe(true);
    expect(emailRequests()).toHaveLength(1);
    expect(await listOutbox(db, free.id)).toHaveLength(1);

    // Even after the kill switch is on, a retry returns the original result and sends nothing.
    await setKillSwitch(db, free.id, true, CTX);
    const replayAfterKill = await send(free.id, "free@example.com", "retry-me-1");
    expect(replayAfterKill.ok).toBe(true);
    if (replayAfterKill.ok) expect(replayAfterKill.duplicate).toBe(true);
    expect(emailRequests()).toHaveLength(1);
  });

  it("does not spend a stamp when Resend rejects the message", async () => {
    const { free } = await seedUsers();
    resend.setMode("reject");
    const res = await send(free.id, "free@example.com", "reject-1");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("provider_rejected");
      expect(res.message).toContain("You can only send testing emails");
      expect(res.message).toContain("No email was sent.");
    }
    expect((await getQuota(db, free, NOON)).stamps_left).toBe(5);
    // A failed send is not held and does not show up in the sends-per-day chart.
    expect(await getDailyCounts(db, free.id, NOON, 1)).toEqual([{ day: "2026-12-30", sent: 0 }]);
    const rows = await listOutbox(db, free.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("failed");
    expect(rows[0].error).toContain("only send testing emails");

    // Retrying the same key replays the stored failure without calling Resend again.
    const replay = await send(free.id, "free@example.com", "reject-1");
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.duplicate).toBe(true);
    expect(emailRequests()).toHaveLength(1);

    resend.setMode("ok");
    const fixed = await send(free.id, "free@example.com", "reject-2");
    expect(fixed.ok).toBe(true);
    if (fixed.ok) expect(fixed.stamps_left).toBe(4);
  });

  it("holds the stamp and keeps the row pending when Resend does not confirm", async () => {
    const { free } = await seedUsers();
    resend.setMode("server-error");
    const res = await send(free.id, "free@example.com", "unknown-1");
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.code).toBe("provider_unavailable");
      expect(res.message).toContain("unconfirmed");
    }
    expect((await getQuota(db, free, NOON)).stamps_left).toBe(4);
    // The chart counts a held send the same way the stamp pool does.
    expect(await getDailyCounts(db, free.id, NOON, 1)).toEqual([{ day: "2026-12-30", sent: 1 }]);
    const rows = await listOutbox(db, free.id);
    expect(rows).toHaveLength(1);
    expect(rows[0].status).toBe("pending");
    expect(rows[0].error).toContain("server error");
    const replay = await send(free.id, "free@example.com", "unknown-1");
    expect(replay.ok).toBe(false);
    if (!replay.ok) expect(replay.code).toBe("interrupted");
    expect(emailRequests()).toHaveLength(1);

    // Timeout is treated the same way: ambiguous, pending, no automatic resend.
    resend.setMode("hang");
    const timedOut = await send(free.id, "free@example.com", "unknown-2");
    expect(timedOut.ok).toBe(false);
    if (!timedOut.ok) {
      expect(timedOut.code).toBe("provider_unavailable");
      expect(timedOut.message).toContain("timeout");
    }
    expect((await getQuota(db, free, NOON)).stamps_left).toBe(3);
    expect(await getDailyCounts(db, free.id, NOON, 1)).toEqual([{ day: "2026-12-30", sent: 2 }]);
    expect(emailRequests()).toHaveLength(2);
  });
});

describe("kill switch", () => {
  it("stops sending at once and resumes when turned off", async () => {
    const { free } = await seedUsers();
    const on = await setKillSwitch(db, free.id, true, { ...CTX, actorId: free.id });
    expect(on.killed).toBe(true);
    const blocked = await send(free.id, "free@example.com", "killed-1");
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.code).toBe("killed");
      expect(blocked.message).toContain("kill switch");
    }
    expect(emailRequests()).toHaveLength(0);
    expect(await listOutbox(db, free.id)).toHaveLength(0);
    expect((await getQuota(db, free, NOON)).stamps_left).toBe(5);
    // The switch is per user: the owner can still send.
    const { owner } = await seedUsers();
    expect((await send(owner.id, "owner@example.com", "owner-while-free-paused")).ok).toBe(true);

    const off = await setKillSwitch(db, free.id, false, { ...CTX, actorId: free.id });
    expect(off.killed).toBe(false);
    const ok = await send(free.id, "free@example.com", "killed-2");
    expect(ok.ok).toBe(true);
    const actions = (await db.query<{ action: string }>("SELECT action FROM audit_log WHERE user_id = $1", [free.id])).rows.map(
      (r) => r.action,
    );
    expect(actions).toContain("kill_switch.on");
    expect(actions).toContain("kill_switch.off");
  });
});

describe("Obsidian mirror", () => {
  it("mirrors owner sends into Obsidian through MCP and leaves other users alone", async () => {
    const { owner, free } = await seedUsers();
    const obsidian = await startFakeObsidian();
    try {
      await expect(enableObsidianMirror(db, free.id, obsidian.url, CTX)).rejects.toMatchObject({ status: 403, code: "owner_only" });

      const view = await enableObsidianMirror(db, owner.id, obsidian.url, CTX);
      expect(view).toMatchObject({ available: true, enabled: true, tool: "obsidian_append_content", path: "10 Meta/Postbox Outbox.md" });

      const ownerSend = await send(owner.id, "owner@example.com", "mirror-1");
      expect(ownerSend.ok).toBe(true);
      if (ownerSend.ok) expect(ownerSend.outbox.obsidian_status).toBe("mirrored");
      expect(obsidian.appendArgs).toEqual([
        {
          filename: "10 Meta/Postbox Outbox.md",
          content: "- 2026-12-30 12:00 Berlin | owner@example.com | Subject mirror-1\n",
        },
      ]);
      const calls = obsidian.calls.map((c) => c.method);
      expect(calls).toContain("initialize");
      expect(calls).toContain("tools/list");
      expect(calls).toContain("tools/call");

      const freeSend = await send(free.id, "free@example.com", "mirror-free");
      expect(freeSend.ok).toBe(true);
      expect(obsidian.appendArgs).toHaveLength(1);

      await disableObsidianMirror(db, owner.id, CTX);
      await send(owner.id, "owner@example.com", "mirror-2");
      expect(obsidian.appendArgs).toHaveLength(1);

      await expect(enableObsidianMirror(db, owner.id, "http://127.0.0.1:1/mcp", CTX)).rejects.toMatchObject({
        status: 400,
        code: "obsidian_unreachable",
      });
    } finally {
      await obsidian.close();
    }
  });

  it("parses event-stream responses and picks a matching append tool", async () => {
    const { owner } = await seedUsers();
    const obsidian = await startFakeObsidian({
      sse: true,
      tools: [
        { name: "vault_read", inputSchema: { type: "object", properties: { path: { type: "string" } } } },
        {
          name: "notes_append",
          inputSchema: { type: "object", properties: { path: { type: "string" }, text: { type: "string" } } },
        },
      ],
    });
    try {
      const view = await enableObsidianMirror(db, owner.id, obsidian.url, CTX);
      expect(view.tool).toBe("notes_append");
      const res = await send(owner.id, "owner@example.com", "mirror-sse");
      expect(res.ok).toBe(true);
      if (res.ok) expect(res.outbox.obsidian_status).toBe("mirrored");
      expect(obsidian.appendArgs[0]).toEqual({
        path: "10 Meta/Postbox Outbox.md",
        text: "- 2026-12-30 12:00 Berlin | owner@example.com | Subject mirror-sse\n",
      });
    } finally {
      await obsidian.close();
    }
  });
});

describe("HTML email, drafts, search and activity", () => {
  it("sends optional HTML to Resend, stores it, and refuses unsafe HTML", async () => {
    const { free } = await seedUsers();
    const html = "<!doctype html><html><body><p>Hello <b>there</b>.</p></body></html>";
    const res = await send(free.id, "free@example.com", "html-1", NOON, { subject: "HTML hello", body: "Hello there.", html });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.outbox.status).toBe("sent");
    expect(emailRequests()[0].body).toEqual({
      from: "Postbox <onboarding@resend.dev>",
      to: ["free@example.com"],
      subject: "HTML hello",
      text: "Hello there.",
      html,
    });
    const detail = await getEmail(db, free.id, res.outbox.id);
    expect(detail).toMatchObject({
      id: res.outbox.id,
      recipient: "free@example.com",
      subject: "HTML hello",
      body: "Hello there.",
      html,
      status: "sent",
    });

    const badHtml = [
      "<script>alert(1)</script>",
      '<a href="javascript:alert(1)">x</a>',
      '<iframe src="https://example.com"></iframe>',
      '<p onclick="alert(1)">x</p>',
      '<img src="x" onerror="alert(1)">',
      '<svg onload="alert(1)"></svg>',
      '<a href="vbscript:msgbox(1)">x</a>',
      '<meta http-equiv="refresh" content="0;url=https://example.com">',
      "x".repeat(40001),
      "   ",
    ];
    for (const [index, bad] of badHtml.entries()) {
      const out = await send(free.id, "free@example.com", `html-bad-${index}`, NOON, { html: bad });
      expect(out.ok).toBe(false);
      if (!out.ok) {
        expect(out.code).toBe("invalid_input");
        expect(out.message).toContain("Invalid html");
      }
    }
    expect(emailRequests()).toHaveLength(1);
    expect((await getQuota(db, free, NOON)).stamps_left).toBe(4);
    expect(await listOutbox(db, free.id)).toHaveLength(1);
  });

  it("stores drafts without sending, without a stamp, and still enforces the allowlist", async () => {
    const { free } = await seedUsers();
    const draft = await send(free.id, "free@example.com", "draft-1", NOON, {
      subject: "Draft subject",
      body: "Draft body text.",
      html: "<p>Draft body text.</p>",
      draft: true,
    });
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    expect(draft).toMatchObject({ draft: true, duplicate: false, stamps_left: 5, unlimited: false });
    expect(draft.outbox).toMatchObject({ status: "draft", recipient: "free@example.com", subject: "Draft subject", resend_id: null });
    expect(emailRequests()).toHaveLength(0);
    expect(await getQuota(db, free, NOON)).toMatchObject({ stamps_left: 5, used_today: 0 });
    expect(await listOutbox(db, free.id, 20, { includeDrafts: false })).toHaveLength(0);
    expect(await searchOutbox(db, free.id, "Draft")).toHaveLength(0);
    expect(await getDailyCounts(db, free.id, NOON, 1)).toEqual([{ day: "2026-12-30", sent: 0 }]);

    const withDrafts = await listOutbox(db, free.id, 20, { includeDrafts: true });
    expect(withDrafts).toHaveLength(1);
    expect(withDrafts[0].status).toBe("draft");
    const detail = await getEmail(db, free.id, draft.outbox.id);
    expect(detail).toMatchObject({ status: "draft", body: "Draft body text.", html: "<p>Draft body text.</p>" });
    expect((await getDashboardState(db, free.id))!.outbox.map((row) => row.status)).toEqual(["draft"]);

    // Asking again with the same key returns the first draft and stores no second row.
    const replay = await send(free.id, "free@example.com", "draft-1", NOON, { draft: true });
    expect(replay.ok).toBe(true);
    if (replay.ok) expect(replay).toMatchObject({ draft: true, duplicate: true });
    expect(await listOutbox(db, free.id, 20, { includeDrafts: true })).toHaveLength(1);

    // Keys cannot switch between draft and sent.
    const sendFromDraftKey = await send(free.id, "free@example.com", "draft-1");
    expect(sendFromDraftKey.ok).toBe(false);
    if (!sendFromDraftKey.ok) expect(sendFromDraftKey.code).toBe("draft_exists");
    const sent = await send(free.id, "free@example.com", "sent-1");
    expect(sent.ok).toBe(true);
    const draftFromSentKey = await send(free.id, "free@example.com", "sent-1", NOON, { draft: true });
    expect(draftFromSentKey.ok).toBe(false);
    if (!draftFromSentKey.ok) expect(draftFromSentKey.code).toBe("idempotency_used");

    // Drafts work while the kill switch is on, but never for addresses outside the allowlist.
    await setKillSwitch(db, free.id, true, CTX);
    const paused = await send(free.id, "free@example.com", "draft-paused", NOON, { draft: true });
    expect(paused.ok).toBe(true);
    const blocked = await send(free.id, "stranger@example.com", "draft-blocked", NOON, { draft: true });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) expect(blocked.code).toBe("not_allowlisted");
    expect(emailRequests()).toHaveLength(1);

    const actions = (await db.query<{ action: string }>("SELECT action FROM audit_log WHERE user_id = $1", [free.id])).rows.map((r) => r.action);
    expect(actions).toContain("send.draft");
    const auditText = JSON.stringify((await db.query("SELECT detail FROM audit_log")).rows);
    expect(auditText).not.toContain("Draft body text.");
  });

  it("returns one email in full and searches sent records by recipient or subject", async () => {
    const { free } = await seedUsers();
    await send(free.id, "free@example.com", "s1", NOON, { subject: "Invoice 100% paid", body: "Body one." });
    await send(free.id, "free@example.com", "s2", NOON, { subject: "Lunch on Tuesday", body: "Body two." });
    const other = await upsertOAuthUser(db, { provider: "github", providerAccountId: "gh-search-other", email: "search-other@example.com" });

    expect(await searchOutbox(db, free.id, "free@example")).toHaveLength(2);
    const bySubject = await searchOutbox(db, free.id, "invoice");
    expect(bySubject).toHaveLength(1);
    expect(bySubject[0]).toMatchObject({ subject: "Invoice 100% paid", recipient: "free@example.com" });
    expect(await searchOutbox(db, free.id, "100%")).toHaveLength(1);
    expect(await searchOutbox(db, free.id, "tuesday")).toHaveLength(1);
    expect(await searchOutbox(db, free.id, "%")).toHaveLength(1);
    expect(await searchOutbox(db, free.id, "no such thing")).toHaveLength(0);
    expect(await searchOutbox(db, free.id, "   ")).toHaveLength(0);
    expect(await searchOutbox(db, free.id, "invoice", 1)).toHaveLength(1);

    const detail = await getEmail(db, free.id, bySubject[0].id);
    expect(detail).toMatchObject({
      id: bySubject[0].id,
      recipient: "free@example.com",
      subject: "Invoice 100% paid",
      body: "Body one.",
      html: null,
      status: "sent",
      idempotency_key: "s1",
      resend_id: "re_fake_1",
    });

    // Owner scoping and id checks.
    expect(await getEmail(db, other.id, bySubject[0].id)).toBeNull();
    expect(await searchOutbox(db, other.id, "invoice")).toHaveLength(0);
    expect(await getEmail(db, free.id, "not-a-uuid")).toBeNull();
    expect(await getEmail(db, free.id, "00000000-0000-0000-0000-000000000000")).toBeNull();
  });

  it("keeps the last 200 activity rows, newest first, per account", async () => {
    const { free } = await seedUsers();
    for (let i = 1; i <= 205; i += 1) {
      await recordActivity(db, {
        userId: free.id,
        clientName: "Claude",
        tool: `tool-${i}`,
        result: i % 3 === 0 ? "failed" : i % 2 === 0 ? "rejected" : "ok",
        detail: `Detail ${i}`,
        now: new Date(NOON.getTime() + i * 1000),
      });
    }
    const count = (
      await db.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM mcp_activity WHERE user_id = $1", [free.id])
    ).rows[0].n;
    expect(count).toBe(200);
    const latest = await listActivity(db, free.id, 500);
    expect(latest).toHaveLength(100);
    expect(latest[0]).toMatchObject({ tool: "tool-205", detail: "Detail 205", client: "Claude", result: "ok" });
    expect(latest[1]).toMatchObject({ tool: "tool-204", result: "failed" });
    expect(latest[2]).toMatchObject({ tool: "tool-203", result: "ok" });
    expect(latest[3]).toMatchObject({ tool: "tool-202", result: "rejected" });
    expect(latest[latest.length - 1].tool).toBe("tool-106");
    expect((await listActivity(db, free.id)).length).toBe(30);
    expect((await getDashboardState(db, free.id))!.activity).toHaveLength(30);
    expect((await getDashboardState(db, free.id))!.activity[0].tool).toBe("tool-205");

    const other = await upsertOAuthUser(db, { provider: "github", providerAccountId: "gh-activity-other", email: "activity-other@example.com" });
    expect(await listActivity(db, other.id)).toEqual([]);
  });
});

describe("export, tokens, audit and guards", () => {
  it("exports the outbox as plain Markdown", async () => {
    const { free } = await seedUsers();
    await send(free.id, "free@example.com", "md-1", NOON, { subject: "Pipe | in subject" });
    const md = await exportOutboxMarkdown(db, free.id, NOON);
    expect(md).toContain("# Postbox outbox");
    expect(md).toContain("| Time (Berlin) | Recipient | Subject | Status | Client |");
    expect(md).toContain("| 2026-12-30 12:00 | free@example.com | Pipe \\| in subject | sent | Claude |");
    expect(md).toContain("1 entry.");
  });

  it("creates, authenticates and revokes bearer tokens and scopes data per user", async () => {
    const { free } = await seedUsers();
    const other = await upsertOAuthUser(db, { provider: "github", providerAccountId: "gh-2", email: "other@example.com", githubLogin: "other" });
    const created = await createToken(db, free.id, "Claude Code", { ...CTX, actorId: free.id });
    expect(created.token).toMatch(/^pbx_/);
    expect(created.record.prefix).toBe(created.token.slice(0, 12));
    const dbRow = (await db.query<{ token_hash: string }>("SELECT token_hash FROM api_tokens WHERE id = $1", [created.record.id])).rows[0];
    expect(dbRow.token_hash).not.toContain(created.token.slice(4));
    expect(JSON.stringify(await getDashboardState(db, free.id))).not.toContain(created.token);

    const auth = await authenticateToken(db, created.token);
    expect(auth?.user.id).toBe(free.id);
    expect(auth?.tokenName).toBe("Claude Code");
    expect(await authenticateToken(db, `pbx_${"a".repeat(43)}`)).toBeNull();

    // Another user cannot revoke a token they do not own.
    expect(await revokeToken(db, other.id, created.record.id, CTX)).toBe(false);
    expect(await authenticateToken(db, created.token)).not.toBeNull();
    expect(await revokeToken(db, free.id, created.record.id, CTX)).toBe(true);
    expect(await authenticateToken(db, created.token)).toBeNull();
    expect(await revokeToken(db, free.id, created.record.id, CTX)).toBe(false);
    await expect(revokeToken(db, free.id, "not-a-uuid", CTX)).rejects.toMatchObject({ status: 404 });

    // A send by one user never shows up in another user's outbox.
    const sent = await send(free.id, "free@example.com", "iso-1", NOON, { tokenId: created.record.id });
    expect(sent.ok).toBe(true);
    expect(await listOutbox(db, other.id)).toHaveLength(0);
    expect(await listOutbox(db, free.id)).toHaveLength(1);
  });

  it("writes an audit log for sends, key changes, allowlist changes, tokens and the kill switch without secrets", async () => {
    const { free } = await seedUsers();
    await allowlistAdd(db, free.id, "friend@example.com", { ...CTX, actorId: free.id });
    const token = await createToken(db, free.id, "Cursor", { ...CTX, actorId: free.id });
    await send(free.id, "friend@example.com", "audit-1", NOON, { tokenId: token.record.id, clientName: "Cursor" });
    await setKillSwitch(db, free.id, true, { ...CTX, actorId: free.id });
    await revokeToken(db, free.id, token.record.id, { ...CTX, actorId: free.id });
    const rows = (
      await db.query<{ action: string; actor_type: string; detail: Record<string, unknown> }>(
        "SELECT action, actor_type, detail FROM audit_log WHERE user_id = $1 ORDER BY id",
        [free.id],
      )
    ).rows;
    const actions = rows.map((r) => r.action);
    for (const expected of ["key.set", "allowlist.add", "token.create", "send.sent", "kill_switch.on", "token.revoke"]) {
      expect(actions).toContain(expected);
    }
    const sent = rows.find((r) => r.action === "send.sent")!;
    expect(sent.actor_type).toBe("token");
    expect(sent.detail).toMatchObject({ recipient: "friend@example.com", subject: "Subject audit-1", client: "Cursor", source: "mcp" });
    const serialized = JSON.stringify(rows);
    expect(serialized).not.toContain(SENDING_KEY);
    expect(serialized).not.toContain(token.token);
    expect(serialized).not.toContain("Hello from the test.");
  });

  it("blocks new sign ups over the daily cap but lets existing users sign in and link providers", async () => {
    process.env.POSTBOX_SIGNUP_DAILY_CAP = "2";
    const one = await upsertOAuthUser(db, { provider: "github", providerAccountId: "cap-1", email: "one@example.com" });
    await upsertOAuthUser(db, { provider: "github", providerAccountId: "cap-2", email: "two@example.com" });
    await expect(
      upsertOAuthUser(db, { provider: "google", providerAccountId: "cap-3", email: "three@example.com" }),
    ).rejects.toBeInstanceOf(SignupBlockedError);

    const again = await upsertOAuthUser(db, { provider: "github", providerAccountId: "cap-1", email: "one@example.com" });
    expect(again.id).toBe(one.id);
    // Same verified email through a second provider links to the existing account.
    const linked = await upsertOAuthUser(db, { provider: "google", providerAccountId: "cap-4", email: "one@example.com" });
    expect(linked.id).toBe(one.id);
    // The merged account still has one default allowlist entry.
    expect((await getDashboardState(db, one.id))!.allowlist.map((a) => a.email)).toEqual(["one@example.com"]);
    // New users default to the owner flag only when their identity matches.
    expect(one.is_owner).toBe(false);
  });

  it("rate limits with a fixed window", async () => {
    const key = "test:limit";
    const t0 = new Date("2026-12-30T11:00:00Z");
    expect((await rateLimit(db, key, 2, 60, t0)).allowed).toBe(true);
    expect((await rateLimit(db, key, 2, 60, t0)).allowed).toBe(true);
    const third = await rateLimit(db, key, 2, 60, new Date(t0.getTime() + 1000));
    expect(third.allowed).toBe(false);
    expect(third.retryAfterSec).toBeGreaterThan(0);
    const afterWindow = await rateLimit(db, key, 2, 60, new Date(t0.getTime() + 61_000));
    expect(afterWindow.allowed).toBe(true);
    expect(afterWindow.remaining).toBe(1);
  });
});
