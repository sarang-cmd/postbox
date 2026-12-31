import type { Db } from "./db";
import { audit } from "./audit";
import {
  EncryptionKeyError,
  generateApiToken,
  hashToken,
  keyAad,
  loadEncryptionKey,
  open,
  providerIdempotencyKey,
  seal,
} from "./crypto";
import {
  DEFAULT_SENDER_FROM,
  MAX_ALLOWLIST,
  normalizeEmail,
  validateBody,
  validateHtml,
  validateHttpUrl,
  validateIdempotencyKey,
  validateResendKeyFormat,
  validateSenderFrom,
  validateSubject,
  validateTokenName,
} from "./email";
import { appendObsidianLine, discoverObsidianAppendTool } from "./obsidian";
import { sendResendEmail, validateResendKey } from "./resend";
import {
  berlinStampDay,
  formatBerlinDateTime,
  nextStampReset,
  quotaErrorMessage,
  RESET_LABEL,
  STAMP_LIMIT_FREE,
  stampDaysBack,
} from "./stamps";

export class ServiceError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = "bad_request") {
    super(message);
    this.name = "ServiceError";
    this.status = status;
    this.code = code;
  }
}

export class SignupBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignupBlockedError";
  }
}

export type Ctx = {
  actorType: "user" | "token" | "system";
  actorId?: string | null;
  ipHash?: string | null;
};

export type UserRow = {
  id: string;
  email: string;
  email_lower: string;
  name: string | null;
  image: string | null;
  github_login: string | null;
  is_owner: boolean;
  killed: boolean;
  killed_at: Date | string | null;
  resend_key_ct: string | null;
  resend_key_iv: string | null;
  resend_key_tag: string | null;
  resend_key_last4: string | null;
  resend_key_scope: string | null;
  resend_key_added_at: Date | string | null;
  sender_from: string;
  obsidian_url: string | null;
  obsidian_enabled: boolean;
  obsidian_tool: string | null;
  obsidian_path_param: string | null;
  obsidian_content_param: string | null;
  obsidian_path: string;
  created_at: Date | string;
  last_login_at: Date | string | null;
};

export type TokenRow = {
  id: string;
  user_id: string;
  name: string;
  prefix: string;
  token_hash: string;
  created_at: Date | string;
  last_used_at: Date | string | null;
  revoked_at: Date | string | null;
};

export type OutboxStatus = "pending" | "sent" | "failed" | "draft";

export type OutboxRow = {
  id: string;
  user_id: string;
  recipient: string;
  subject: string;
  body: string;
  html: string | null;
  body_chars: number;
  status: OutboxStatus;
  error: string | null;
  resend_id: string | null;
  idempotency_key: string;
  provider_key: string;
  client_name: string;
  token_id: string | null;
  source: string;
  stamp_day: string;
  created_at: Date | string;
  sent_at: Date | string | null;
  obsidian_status: string | null;
};

export function iso(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  const d = value instanceof Date ? value : new Date(String(value));
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function envList(name: string): string[] {
  return (process.env[name] || "")
    .split(",")
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);
}

export function computeIsOwner(email: string, githubLogin: string | null): boolean {
  if (envList("POSTBOX_OWNER_EMAILS").includes(email.toLowerCase())) return true;
  return Boolean(githubLogin && envList("POSTBOX_OWNER_GITHUB_LOGINS").includes(githubLogin.toLowerCase()));
}

export async function getUser(db: Db, userId: string): Promise<UserRow | null> {
  const res = await db.query<UserRow>("SELECT * FROM users WHERE id = $1", [userId]);
  return res.rows[0] ?? null;
}

export async function upsertOAuthUser(
  db: Db,
  input: {
    provider: string;
    providerAccountId: string;
    email: string;
    name?: string | null;
    image?: string | null;
    githubLogin?: string | null;
    now?: Date;
  },
): Promise<UserRow> {
  const email = normalizeEmail(input.email);
  if (!email) throw new ServiceError("Your sign-in provider did not share a usable email address.", 400, "no_email");
  const now = input.now ?? new Date();
  const githubLogin = input.githubLogin ? input.githubLogin.trim().slice(0, 80) : null;
  const name = input.name ? input.name.trim().slice(0, 120) : null;
  const image = input.image && /^https:\/\//.test(input.image) ? input.image.slice(0, 500) : null;
  const isOwner = computeIsOwner(email, githubLogin);

  return db.withTx(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`oauth:${email}`]);
    const acct = await tx.query<{ user_id: string }>(
      "SELECT user_id FROM oauth_accounts WHERE provider = $1 AND provider_account_id = $2",
      [input.provider, input.providerAccountId],
    );
    let userId: string;
    if (acct.rows[0]) {
      userId = acct.rows[0].user_id;
      await tx.query(
        `UPDATE users SET name = COALESCE($2, name), image = COALESCE($3, image),
           github_login = COALESCE($4, github_login), is_owner = (is_owner OR $5), last_login_at = $6
         WHERE id = $1`,
        [userId, name, image, githubLogin, isOwner, now],
      );
    } else {
      const existing = await tx.query<{ id: string }>("SELECT id FROM users WHERE email_lower = $1", [email]);
      if (existing.rows[0]) {
        userId = existing.rows[0].id;
        await tx.query(
          "INSERT INTO oauth_accounts (provider, provider_account_id, user_id) VALUES ($1, $2, $3) ON CONFLICT (provider, provider_account_id) DO NOTHING",
          [input.provider, input.providerAccountId, userId],
        );
        await tx.query(
          `UPDATE users SET name = COALESCE($2, name), image = COALESCE($3, image),
             github_login = COALESCE($4, github_login), is_owner = (is_owner OR $5), last_login_at = $6
           WHERE id = $1`,
          [userId, name, image, githubLogin, isOwner, now],
        );
      } else {
        const capRaw = Number(process.env.POSTBOX_SIGNUP_DAILY_CAP);
        const cap = Number.isFinite(capRaw) && capRaw > 0 ? capRaw : 100;
        const since = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        const created = await tx.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM users WHERE created_at >= $1", [since]);
        if (Number(created.rows[0]?.n ?? 0) >= cap) {
          throw new SignupBlockedError("Postbox is at its daily sign up limit. Try again tomorrow.");
        }
        const ins = await tx.query<{ id: string }>(
          `INSERT INTO users (email, email_lower, name, image, github_login, is_owner, last_login_at, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id`,
          [email, email, name, image, githubLogin, isOwner, now],
        );
        userId = ins.rows[0].id;
        await tx.query(
          "INSERT INTO oauth_accounts (provider, provider_account_id, user_id) VALUES ($1, $2, $3)",
          [input.provider, input.providerAccountId, userId],
        );
        await tx.query("INSERT INTO allowlist (user_id, email) VALUES ($1, $2) ON CONFLICT DO NOTHING", [userId, email]);
        await audit(tx, {
          userId,
          actorType: "system",
          action: "user.created",
          detail: { provider: input.provider, owner: isOwner },
        });
      }
    }
    const user = await tx.query<UserRow>("SELECT * FROM users WHERE id = $1", [userId]);
    return user.rows[0];
  });
}

// ---------------------------------------------------------------------------
// Quota and views
// ---------------------------------------------------------------------------

export type QuotaInfo = {
  unlimited: boolean;
  daily_limit: number | null;
  used_today: number;
  stamps_left: number | null;
  stamp_day: string;
  resets_at: string;
  resets_at_local: string;
};

// A send uses a stamp when Resend accepts it (sent) or while delivery is unconfirmed (pending).
// Failed sends do not count. The quota check, the send guard and the chart share this rule.
const COUNTED_SEND = "status IN ('sent', 'pending')";

export async function getQuota(db: Db, user: Pick<UserRow, "id" | "is_owner">, now: Date = new Date()): Promise<QuotaInfo> {
  const stampDay = berlinStampDay(now);
  const res = await db.query<{ n: number }>(
    `SELECT COUNT(*)::int AS n FROM outbox WHERE user_id = $1 AND stamp_day = $2 AND ${COUNTED_SEND}`,
    [user.id, stampDay],
  );
  const used = Number(res.rows[0]?.n ?? 0);
  const base = {
    used_today: used,
    stamp_day: stampDay,
    resets_at: nextStampReset(now).toISOString(),
    resets_at_local: RESET_LABEL,
  };
  if (user.is_owner) {
    return { ...base, unlimited: true, daily_limit: null, stamps_left: null };
  }
  return {
    ...base,
    unlimited: false,
    daily_limit: STAMP_LIMIT_FREE,
    stamps_left: Math.max(0, STAMP_LIMIT_FREE - used),
  };
}

export type OutboxView = {
  id: string;
  recipient: string;
  subject: string;
  status: OutboxStatus;
  error: string | null;
  resend_id: string | null;
  idempotency_key: string;
  client: string;
  source: string;
  stamp_day: string;
  created_at: string | null;
  sent_at: string | null;
  obsidian_status: string | null;
};

export type EmailDetailView = OutboxView & { body: string; html: string | null };

export type ActivityResult = "ok" | "rejected" | "failed";

export type ActivityView = {
  id: string;
  tool: string;
  result: ActivityResult;
  detail: string;
  client: string;
  created_at: string | null;
};

export function toOutboxView(row: OutboxRow): OutboxView {
  return {
    id: row.id,
    recipient: row.recipient,
    subject: row.subject,
    status: row.status,
    error: row.error,
    resend_id: row.resend_id,
    idempotency_key: row.idempotency_key,
    client: row.client_name,
    source: row.source,
    stamp_day: row.stamp_day,
    created_at: iso(row.created_at),
    sent_at: iso(row.sent_at),
    obsidian_status: row.obsidian_status,
  };
}

export function toEmailDetail(row: OutboxRow): EmailDetailView {
  return { ...toOutboxView(row), body: row.body ?? "", html: row.html ?? null };
}

export async function listOutbox(
  db: Db,
  userId: string,
  limit = 20,
  opts: { includeDrafts?: boolean } = {},
): Promise<OutboxView[]> {
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
  const draftClause = opts.includeDrafts === false ? " AND status <> 'draft'" : "";
  const res = await db.query<OutboxRow>(
    `SELECT * FROM outbox WHERE user_id = $1${draftClause} ORDER BY created_at DESC, id DESC LIMIT $2`,
    [userId, safeLimit],
  );
  return res.rows.map(toOutboxView);
}

// Search sent, pending and failed records by recipient or subject. Drafts are excluded.
export async function searchOutbox(db: Db, userId: string, rawQuery: string, limit = 20): Promise<OutboxView[]> {
  const query = rawQuery.trim().slice(0, 200);
  if (!query) return [];
  const safeLimit = Math.min(50, Math.max(1, Math.trunc(limit)));
  const pattern = `%${query.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
  const res = await db.query<OutboxRow>(
    `SELECT * FROM outbox
     WHERE user_id = $1 AND status <> 'draft' AND (recipient ILIKE $2 ESCAPE '\\' OR subject ILIKE $2 ESCAPE '\\')
     ORDER BY created_at DESC, id DESC LIMIT $3`,
    [userId, pattern, safeLimit],
  );
  return res.rows.map(toOutboxView);
}

// One outbox entry in full, including the stored body and HTML. Always scoped by owner.
export async function getEmail(db: Db, userId: string, rawId: unknown): Promise<EmailDetailView | null> {
  if (typeof rawId !== "string" || !UUID_RE.test(rawId)) return null;
  const res = await db.query<OutboxRow>("SELECT * FROM outbox WHERE id = $1 AND user_id = $2", [rawId, userId]);
  return res.rows[0] ? toEmailDetail(res.rows[0]) : null;
}

// Best effort log of MCP tool calls for the live activity view. Keeps the last 200 rows per account.
export async function recordActivity(
  db: Db,
  input: {
    userId: string;
    tokenId?: string | null;
    clientName: string;
    tool: string;
    result: ActivityResult;
    detail: string;
    now?: Date;
  },
): Promise<void> {
  await db.query(
    `INSERT INTO mcp_activity (user_id, token_id, client_name, tool, result, detail, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)`,
    [
      input.userId,
      input.tokenId ?? null,
      input.clientName.slice(0, 80),
      input.tool.slice(0, 60),
      input.result,
      input.detail.slice(0, 200),
      input.now ?? new Date(),
    ],
  );
  await db
    .query(
      `DELETE FROM mcp_activity WHERE user_id = $1 AND id NOT IN (
         SELECT id FROM mcp_activity WHERE user_id = $1 ORDER BY id DESC LIMIT 200
       )`,
      [input.userId],
    )
    .catch(() => undefined);
}

export async function listActivity(db: Db, userId: string, limit = 30): Promise<ActivityView[]> {
  const safeLimit = Math.min(100, Math.max(1, Math.trunc(limit)));
  const res = await db.query<{
    id: string | number;
    tool: string;
    result: ActivityResult;
    detail: string;
    client_name: string;
    created_at: Date | string;
  }>(
    "SELECT id, tool, result, detail, client_name, created_at FROM mcp_activity WHERE user_id = $1 ORDER BY id DESC LIMIT $2",
    [userId, safeLimit],
  );
  return res.rows.map((row) => ({
    id: String(row.id),
    tool: row.tool,
    result: row.result,
    detail: row.detail,
    client: row.client_name,
    created_at: iso(row.created_at),
  }));
}

export type TokenView = {
  id: string;
  name: string;
  prefix: string;
  created_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
};

export function toTokenView(row: TokenRow): TokenView {
  return {
    id: row.id,
    name: row.name,
    prefix: row.prefix,
    created_at: iso(row.created_at),
    last_used_at: iso(row.last_used_at),
    revoked_at: iso(row.revoked_at),
  };
}

export type ObsidianView = {
  available: boolean;
  enabled: boolean;
  url: string | null;
  tool: string | null;
  path: string;
};

function obsidianView(user: UserRow): ObsidianView {
  return {
    available: user.is_owner,
    enabled: user.is_owner && user.obsidian_enabled,
    url: user.is_owner ? user.obsidian_url : null,
    tool: user.is_owner ? user.obsidian_tool : null,
    path: user.obsidian_path,
  };
}

export async function getDailyCounts(
  db: Db,
  userId: string,
  now: Date = new Date(),
  days = 14,
): Promise<Array<{ day: string; sent: number }>> {
  const list = stampDaysBack(now, days);
  const res = await db.query<{ stamp_day: string; n: number }>(
    `SELECT stamp_day, COUNT(*)::int AS n FROM outbox WHERE user_id = $1 AND ${COUNTED_SEND} AND stamp_day >= $2 GROUP BY stamp_day`,
    [userId, list[0]],
  );
  const map = new Map<string, number>();
  for (const row of res.rows) map.set(String(row.stamp_day), Number(row.n));
  return list.map((day) => ({ day, sent: map.get(day) ?? 0 }));
}

export async function getDashboardState(db: Db, userId: string, now: Date = new Date()) {
  const user = await getUser(db, userId);
  if (!user) return null;
  const [quota, allow, tokens, outbox, chart, activity] = await Promise.all([
    getQuota(db, user, now),
    db.query<{ email: string; created_at: Date | string }>(
      "SELECT email, created_at FROM allowlist WHERE user_id = $1 ORDER BY created_at ASC, email ASC",
      [userId],
    ),
    db.query<TokenRow>("SELECT * FROM api_tokens WHERE user_id = $1 ORDER BY (revoked_at IS NOT NULL), created_at DESC", [userId]),
    listOutbox(db, userId, 50),
    getDailyCounts(db, userId, now, 14),
    listActivity(db, userId, 30),
  ]);
  return {
    user: {
      email: user.email,
      name: user.name,
      image: user.image,
      isOwner: user.is_owner,
      killed: user.killed,
      senderFrom: user.sender_from,
      createdAt: iso(user.created_at),
    },
    quota,
    key: {
      hasKey: Boolean(user.resend_key_ct),
      last4: user.resend_key_last4,
      scope: user.resend_key_scope,
      addedAt: iso(user.resend_key_added_at),
    },
    allowlist: allow.rows.map((row) => ({ email: row.email, created_at: iso(row.created_at) })),
    tokens: tokens.rows.map(toTokenView),
    outbox,
    chart,
    activity,
    obsidian: obsidianView(user),
  };
}

// ---------------------------------------------------------------------------
// Resend key, sender, kill switch
// ---------------------------------------------------------------------------

export async function saveResendKey(
  db: Db,
  userId: string,
  rawKey: unknown,
  ctx: Ctx & { now?: Date },
): Promise<{ last4: string; scope: "full" | "sending"; replaced: boolean }> {
  const fmt = validateResendKeyFormat(rawKey);
  if (!fmt.ok) throw new ServiceError(fmt.message, 400, "invalid_key");
  const key = fmt.value;
  let encKey: Buffer;
  try {
    encKey = loadEncryptionKey();
  } catch (err) {
    if (err instanceof EncryptionKeyError) {
      throw new ServiceError("Server encryption key is not configured. The key was not saved.", 500, "encryption_unavailable");
    }
    throw err;
  }
  const check = await validateResendKey(key);
  if (!check.ok) throw new ServiceError(check.message, 400, "key_rejected");
  const sealed = seal(key, keyAad(userId), encKey);
  const last4 = key.slice(-4);
  const now = ctx.now ?? new Date();
  return db.withTx(async (tx) => {
    const cur = await tx.query<{ resend_key_ct: string | null }>(
      "SELECT resend_key_ct FROM users WHERE id = $1 FOR UPDATE",
      [userId],
    );
    if (!cur.rows[0]) throw new ServiceError("Account not found.", 404, "not_found");
    const replaced = Boolean(cur.rows[0].resend_key_ct);
    await tx.query(
      `UPDATE users SET resend_key_ct = $2, resend_key_iv = $3, resend_key_tag = $4,
         resend_key_last4 = $5, resend_key_scope = $6, resend_key_added_at = $7 WHERE id = $1`,
      [userId, sealed.ct, sealed.iv, sealed.tag, last4, check.scope, now],
    );
    await audit(tx, {
      userId,
      actorType: ctx.actorType,
      actorId: ctx.actorId ?? null,
      action: replaced ? "key.replaced" : "key.set",
      detail: { last4, scope: check.scope },
      ipHash: ctx.ipHash ?? null,
    });
    return { last4, scope: check.scope, replaced };
  });
}

export async function saveSenderFrom(db: Db, userId: string, rawFrom: unknown, ctx: Ctx): Promise<{ senderFrom: string }> {
  const checked = validateSenderFrom(rawFrom);
  if (!checked.ok) throw new ServiceError(checked.message, 400, "invalid_sender");
  return db.withTx(async (tx) => {
    const res = await tx.query<{ sender_from: string }>(
      "UPDATE users SET sender_from = $2 WHERE id = $1 RETURNING sender_from",
      [userId, checked.value],
    );
    if (!res.rows[0]) throw new ServiceError("Account not found.", 404, "not_found");
    await audit(tx, {
      userId,
      actorType: ctx.actorType,
      actorId: ctx.actorId ?? null,
      action: "sender.set",
      detail: { from: checked.value === DEFAULT_SENDER_FROM ? DEFAULT_SENDER_FROM : checked.value },
      ipHash: ctx.ipHash ?? null,
    });
    return { senderFrom: res.rows[0].sender_from };
  });
}

export async function setKillSwitch(db: Db, userId: string, paused: boolean, ctx: Ctx): Promise<{ killed: boolean }> {
  const now = new Date();
  return db.withTx(async (tx) => {
    const res = await tx.query<{ killed: boolean }>(
      "UPDATE users SET killed = $2::boolean, killed_at = CASE WHEN $2::boolean THEN $3::timestamptz ELSE NULL END WHERE id = $1 RETURNING killed",
      [userId, paused, now],
    );
    if (!res.rows[0]) throw new ServiceError("Account not found.", 404, "not_found");
    await audit(tx, {
      userId,
      actorType: ctx.actorType,
      actorId: ctx.actorId ?? null,
      action: paused ? "kill_switch.on" : "kill_switch.off",
      detail: {},
      ipHash: ctx.ipHash ?? null,
    });
    return { killed: res.rows[0].killed };
  });
}

// ---------------------------------------------------------------------------
// Allowlist
// ---------------------------------------------------------------------------

export async function listAllowlist(db: Db, userId: string): Promise<string[]> {
  const res = await db.query<{ email: string }>(
    "SELECT email FROM allowlist WHERE user_id = $1 ORDER BY created_at ASC, email ASC",
    [userId],
  );
  return res.rows.map((row) => row.email);
}

export async function allowlistAdd(
  db: Db,
  userId: string,
  rawEmail: unknown,
  ctx: Ctx,
): Promise<{ added: boolean; email: string; allowlist: string[] }> {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new ServiceError("Enter a valid email address, like friend@example.com.", 400, "invalid_email");
  return db.withTx(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`user:${userId}`]);
    const countRes = await tx.query<{ n: number }>("SELECT COUNT(*)::int AS n FROM allowlist WHERE user_id = $1", [userId]);
    const count = Number(countRes.rows[0]?.n ?? 0);
    const ins = await tx.query<{ id: string }>(
      "INSERT INTO allowlist (user_id, email) VALUES ($1, $2) ON CONFLICT (user_id, email) DO NOTHING RETURNING id",
      [userId, email],
    );
    const added = ins.rowCount > 0;
    if (!added && count >= MAX_ALLOWLIST) {
      // already present, no error needed
    } else if (added && count >= MAX_ALLOWLIST) {
      throw new ServiceError(`Allowlist is full. The limit is ${MAX_ALLOWLIST} addresses.`, 400, "allowlist_full");
    }
    if (added) {
      await audit(tx, {
        userId,
        actorType: ctx.actorType,
        actorId: ctx.actorId ?? null,
        action: "allowlist.add",
        detail: { email },
        ipHash: ctx.ipHash ?? null,
      });
    }
    return { added, email, allowlist: await listAllowlist(tx, userId) };
  });
}

export async function allowlistRemove(
  db: Db,
  userId: string,
  rawEmail: unknown,
  ctx: Ctx,
): Promise<{ removed: boolean; email: string; allowlist: string[] }> {
  const email = normalizeEmail(rawEmail);
  if (!email) throw new ServiceError("Enter a valid email address.", 400, "invalid_email");
  return db.withTx(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`user:${userId}`]);
    const del = await tx.query<{ id: string }>(
      "DELETE FROM allowlist WHERE user_id = $1 AND email = $2 RETURNING id",
      [userId, email],
    );
    const removed = del.rowCount > 0;
    if (removed) {
      await audit(tx, {
        userId,
        actorType: ctx.actorType,
        actorId: ctx.actorId ?? null,
        action: "allowlist.remove",
        detail: { email },
        ipHash: ctx.ipHash ?? null,
      });
    }
    return { removed, email, allowlist: await listAllowlist(tx, userId) };
  });
}

// ---------------------------------------------------------------------------
// Bearer tokens (connected clients)
// ---------------------------------------------------------------------------

export async function createToken(
  db: Db,
  userId: string,
  rawName: unknown,
  ctx: Ctx,
): Promise<{ token: string; record: TokenView }> {
  const name = validateTokenName(rawName);
  if (!name.ok) throw new ServiceError(name.message, 400, "invalid_name");
  return db.withTx(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`tokens:${userId}`]);
    const active = await tx.query<{ n: number }>(
      "SELECT COUNT(*)::int AS n FROM api_tokens WHERE user_id = $1 AND revoked_at IS NULL",
      [userId],
    );
    if (Number(active.rows[0]?.n ?? 0) >= 20) {
      throw new ServiceError("You already have 20 active tokens. Revoke one before you create another.", 400, "token_limit");
    }
    const token = generateApiToken();
    const prefix = token.slice(0, 12);
    const ins = await tx.query<TokenRow>(
      "INSERT INTO api_tokens (user_id, name, prefix, token_hash) VALUES ($1, $2, $3, $4) RETURNING *",
      [userId, name.value, prefix, hashToken(token)],
    );
    await audit(tx, {
      userId,
      actorType: ctx.actorType,
      actorId: ctx.actorId ?? null,
      action: "token.create",
      detail: { token_id: ins.rows[0].id, name: name.value, prefix },
      ipHash: ctx.ipHash ?? null,
    });
    return { token, record: toTokenView(ins.rows[0]) };
  });
}

export async function listTokens(db: Db, userId: string): Promise<TokenView[]> {
  const res = await db.query<TokenRow>(
    "SELECT * FROM api_tokens WHERE user_id = $1 ORDER BY (revoked_at IS NOT NULL), created_at DESC",
    [userId],
  );
  return res.rows.map(toTokenView);
}

export async function revokeToken(db: Db, userId: string, tokenId: unknown, ctx: Ctx): Promise<boolean> {
  if (typeof tokenId !== "string" || !UUID_RE.test(tokenId)) {
    throw new ServiceError("Token not found.", 404, "not_found");
  }
  return db.withTx(async (tx) => {
    const res = await tx.query<{ id: string; name: string }>(
      "UPDATE api_tokens SET revoked_at = now() WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL RETURNING id, name",
      [tokenId, userId],
    );
    if (!res.rows[0]) return false;
    await audit(tx, {
      userId,
      actorType: ctx.actorType,
      actorId: ctx.actorId ?? null,
      action: "token.revoke",
      detail: { token_id: tokenId, name: res.rows[0].name },
      ipHash: ctx.ipHash ?? null,
    });
    return true;
  });
}

export type AuthToken = { tokenId: string; tokenName: string; prefix: string; user: UserRow };

export async function authenticateToken(db: Db, rawToken: string): Promise<AuthToken | null> {
  if (!/^pbx_[A-Za-z0-9_-]{40,60}$/.test(rawToken)) return null;
  const res = await db.query<UserRow & { token_id: string; token_name: string; token_prefix: string }>(
    `SELECT t.id AS token_id, t.name AS token_name, t.prefix AS token_prefix, u.*
     FROM api_tokens t JOIN users u ON u.id = t.user_id
     WHERE t.token_hash = $1 AND t.revoked_at IS NULL`,
    [hashToken(rawToken)],
  );
  const row = res.rows[0];
  if (!row) return null;
  await db
    .query(
      "UPDATE api_tokens SET last_used_at = now() WHERE id = $1 AND (last_used_at IS NULL OR last_used_at < now() - interval '60 seconds')",
      [row.token_id],
    )
    .catch(() => undefined);
  const { token_id, token_name, token_prefix, ...user } = row;
  return { tokenId: token_id, tokenName: token_name, prefix: token_prefix, user };
}

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

export type SendErrorCode =
  | "invalid_input"
  | "not_found"
  | "killed"
  | "no_key"
  | "server_key_missing"
  | "key_unreadable"
  | "not_allowlisted"
  | "quota_empty"
  | "provider_rejected"
  | "provider_unavailable"
  | "interrupted"
  | "in_progress"
  | "draft_exists"
  | "idempotency_used";

export type SendResult =
  | {
      ok: true;
      duplicate: boolean;
      draft?: boolean;
      outbox: OutboxView;
      stamps_left: number | null;
      unlimited: boolean;
    }
  | {
      ok: false;
      code: SendErrorCode;
      message: string;
      duplicate?: boolean;
      outbox?: OutboxView;
    };

export type SendInput = {
  userId: string;
  tokenId?: string | null;
  clientName: string;
  source: "mcp" | "dashboard" | "test";
  to: unknown;
  subject: unknown;
  body: unknown;
  html?: unknown;
  draft?: boolean;
  idempotencyKey: unknown;
  now?: Date;
  ipHash?: string | null;
  actorType?: "user" | "token" | "system";
  actorId?: string | null;
};

type Prep =
  | { kind: "existing"; row: OutboxRow }
  | { kind: "draft"; row: OutboxRow; user: UserRow }
  | { kind: "error"; code: SendErrorCode; message: string }
  | { kind: "ready"; row: OutboxRow; user: UserRow; key: string };

async function mapExisting(db: Db, row: OutboxRow, now: Date, wantDraft: boolean): Promise<SendResult> {
  const user = await getUser(db, row.user_id);
  const quota = user ? await getQuota(db, user, now) : null;
  if (row.status === "draft") {
    if (wantDraft) {
      return {
        ok: true,
        duplicate: true,
        draft: true,
        outbox: toOutboxView(row),
        stamps_left: quota?.stamps_left ?? null,
        unlimited: quota?.unlimited ?? false,
      };
    }
    return {
      ok: false,
      code: "draft_exists",
      duplicate: true,
      outbox: toOutboxView(row),
      message: "This idempotency_key belongs to a stored draft. Use a new idempotency_key to send the email. No email was sent.",
    };
  }
  if (wantDraft) {
    return {
      ok: false,
      code: "idempotency_used",
      duplicate: true,
      outbox: toOutboxView(row),
      message: `This idempotency_key was already used for a ${row.status} send. Use a new idempotency_key to save a draft. No draft was saved.`,
    };
  }
  if (row.status === "sent") {
    return {
      ok: true,
      duplicate: true,
      outbox: toOutboxView(row),
      stamps_left: quota?.stamps_left ?? null,
      unlimited: quota?.unlimited ?? false,
    };
  }
  if (row.status === "failed") {
    return {
      ok: false,
      code: "provider_rejected",
      duplicate: true,
      outbox: toOutboxView(row),
      message: `This idempotency_key already failed: ${row.error || "Resend refused the message."} Use a new idempotency_key to try again. No email was sent.`,
    };
  }
  if (row.error) {
    return {
      ok: false,
      code: "interrupted",
      duplicate: true,
      outbox: toOutboxView(row),
      message:
        "This idempotency_key is already in use and the last attempt did not confirm delivery. Check list_sent before you send again with a new idempotency_key.",
    };
  }
  return {
    ok: false,
    code: "in_progress",
    duplicate: true,
    outbox: toOutboxView(row),
    message: "A send with this idempotency_key is already in progress or was interrupted. No email was sent twice. Check list_sent.",
  };
}

export async function sendEmail(db: Db, input: SendInput): Promise<SendResult> {
  const to = normalizeEmail(input.to);
  if (!to) return { ok: false, code: "invalid_input", message: "to must be one valid email address." };
  const subject = validateSubject(input.subject);
  if (!subject.ok) return { ok: false, code: "invalid_input", message: `Invalid subject: ${subject.message}.` };
  const body = validateBody(input.body);
  if (!body.ok) return { ok: false, code: "invalid_input", message: `Invalid body: ${body.message}.` };
  const html = validateHtml(input.html);
  if (!html.ok) return { ok: false, code: "invalid_input", message: `Invalid html: ${html.message}.` };
  const idem = validateIdempotencyKey(input.idempotencyKey);
  if (!idem.ok) return { ok: false, code: "invalid_input", message: `Invalid idempotency_key: ${idem.message}.` };

  const now = input.now ?? new Date();
  const clientName = input.clientName.trim().slice(0, 80) || "Unknown client";

  const prep = await db.withTx<Prep>(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`user:${input.userId}`]);
    const userRes = await tx.query<UserRow>("SELECT * FROM users WHERE id = $1", [input.userId]);
    const user = userRes.rows[0];
    if (!user) return { kind: "error", code: "not_found", message: "Account not found." };

    const existing = await tx.query<OutboxRow>(
      "SELECT * FROM outbox WHERE user_id = $1 AND idempotency_key = $2",
      [user.id, idem.value],
    );
    if (existing.rows[0]) return { kind: "existing", row: existing.rows[0] };

    const stampDay = berlinStampDay(now);
    if (input.draft === true) {
      // Drafts store the message without sending: no stamp, no Resend call and no kill switch check.
      // The allowlist still applies, so an agent cannot use drafts to collect arbitrary addresses.
      const draftAllowed = await tx.query<{ id: string }>(
        "SELECT id FROM allowlist WHERE user_id = $1 AND email = $2",
        [user.id, to],
      );
      if (!draftAllowed.rows[0]) {
        return {
          kind: "error",
          code: "not_allowlisted",
          message: `${to} is not on the allowlist. Add it in the Postbox dashboard or with allowlist_add first. No email was sent.`,
        };
      }
      const insDraft = await tx.query<OutboxRow>(
        `INSERT INTO outbox
           (user_id, recipient, subject, body, html, body_chars, status, idempotency_key, provider_key, client_name, token_id, source, stamp_day, created_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'draft', $7, $8, $9, $10, $11, $12, $13)
         RETURNING *`,
        [
          user.id,
          to,
          subject.value,
          body.value,
          html.value,
          body.value.length,
          idem.value,
          providerIdempotencyKey(user.id, idem.value),
          clientName,
          input.tokenId ?? null,
          input.source,
          stampDay,
          now,
        ],
      );
      await audit(tx, {
        userId: user.id,
        actorType: input.actorType ?? "token",
        actorId: input.actorId ?? input.tokenId ?? null,
        action: "send.draft",
        detail: { outbox_id: insDraft.rows[0].id, recipient: to, subject: subject.value, client: clientName, source: input.source },
        ipHash: input.ipHash ?? null,
      });
      return { kind: "draft", row: insDraft.rows[0], user };
    }

    if (user.killed) {
      return {
        kind: "error",
        code: "killed",
        message: "Sending is paused. The owner turned on the Postbox kill switch. No email was sent.",
      };
    }
    if (!user.resend_key_ct || !user.resend_key_iv || !user.resend_key_tag) {
      return {
        kind: "error",
        code: "no_key",
        message: "No Resend key is saved. Add one in the Postbox dashboard. No email was sent.",
      };
    }
    let key: string;
    try {
      key = open({ ct: user.resend_key_ct, iv: user.resend_key_iv, tag: user.resend_key_tag }, keyAad(user.id));
    } catch (err) {
      if (err instanceof EncryptionKeyError) {
        return {
          kind: "error",
          code: "server_key_missing",
          message: "The server encryption key is not configured, so the saved Resend key cannot be used. No email was sent.",
        };
      }
      return {
        kind: "error",
        code: "key_unreadable",
        message: "The saved Resend key cannot be decrypted. Replace it in the Postbox dashboard. No email was sent.",
      };
    }

    const allowed = await tx.query<{ id: string }>(
      "SELECT id FROM allowlist WHERE user_id = $1 AND email = $2",
      [user.id, to],
    );
    if (!allowed.rows[0]) {
      return {
        kind: "error",
        code: "not_allowlisted",
        message: `${to} is not on the allowlist. Add it in the Postbox dashboard or with allowlist_add first. No email was sent.`,
      };
    }

    if (!user.is_owner) {
      const used = await tx.query<{ n: number }>(
        `SELECT COUNT(*)::int AS n FROM outbox WHERE user_id = $1 AND stamp_day = $2 AND ${COUNTED_SEND}`,
        [user.id, stampDay],
      );
      if (Number(used.rows[0]?.n ?? 0) >= STAMP_LIMIT_FREE) {
        return { kind: "error", code: "quota_empty", message: quotaErrorMessage(now) };
      }
    }

    const ins = await tx.query<OutboxRow>(
      `INSERT INTO outbox
         (user_id, recipient, subject, body, html, body_chars, status, idempotency_key, provider_key, client_name, token_id, source, stamp_day, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, 'pending', $7, $8, $9, $10, $11, $12, $13)
       RETURNING *`,
      [
        user.id,
        to,
        subject.value,
        body.value,
        html.value,
        body.value.length,
        idem.value,
        providerIdempotencyKey(user.id, idem.value),
        clientName,
        input.tokenId ?? null,
        input.source,
        stampDay,
        now,
      ],
    );
    return { kind: "ready", row: ins.rows[0], user, key };
  });

  if (prep.kind === "existing") return mapExisting(db, prep.row, now, input.draft === true);
  if (prep.kind === "error") return { ok: false, code: prep.code, message: prep.message };
  if (prep.kind === "draft") {
    const quota = await getQuota(db, prep.user, now);
    return {
      ok: true,
      duplicate: false,
      draft: true,
      outbox: toOutboxView(prep.row),
      stamps_left: quota.stamps_left,
      unlimited: quota.unlimited,
    };
  }

  const { row, user, key } = prep;
  const actorType = input.actorType ?? "token";
  const actorId = input.actorId ?? input.tokenId ?? null;

  const result = await sendResendEmail({
    key,
    from: user.sender_from,
    to,
    subject: subject.value,
    text: body.value,
    html: html.value,
    idempotencyKey: row.provider_key,
  });

  if (result.ok) {
    const upd = await db.query<OutboxRow>(
      "UPDATE outbox SET status = 'sent', sent_at = $2, resend_id = $3, error = NULL WHERE id = $1 RETURNING *",
      [row.id, now, result.id],
    );
    let finalRow = upd.rows[0] ?? row;
    await audit(db, {
      userId: user.id,
      actorType,
      actorId,
      action: "send.sent",
      detail: {
        outbox_id: row.id,
        recipient: to,
        subject: subject.value,
        client: clientName,
        resend_id: result.id,
        source: input.source,
      },
      ipHash: input.ipHash ?? null,
    });
    finalRow = await mirrorToObsidian(db, user, finalRow, now, input.ipHash ?? null);
    const quota = await getQuota(db, user, now);
    return {
      ok: true,
      duplicate: false,
      outbox: toOutboxView(finalRow),
      stamps_left: quota.stamps_left,
      unlimited: quota.unlimited,
    };
  }

  if (result.kind === "rejected") {
    const reason = (result.message || "Resend refused the message.").slice(0, 300);
    const upd = await db.query<OutboxRow>(
      "UPDATE outbox SET status = 'failed', error = $2 WHERE id = $1 RETURNING *",
      [row.id, reason],
    );
    await audit(db, {
      userId: user.id,
      actorType,
      actorId,
      action: "send.failed",
      detail: {
        outbox_id: row.id,
        recipient: to,
        client: clientName,
        code: "provider_rejected",
        status: result.status ?? null,
        source: input.source,
      },
      ipHash: input.ipHash ?? null,
    });
    return {
      ok: false,
      code: "provider_rejected",
      message: `${reason} No email was sent.`,
      outbox: toOutboxView(upd.rows[0] ?? row),
    };
  }

  const detail = (result.message || "Resend did not confirm the send.").slice(0, 300);
  const upd = await db.query<OutboxRow>(
    "UPDATE outbox SET error = $2 WHERE id = $1 RETURNING *",
    [row.id, detail],
  );
  await audit(db, {
    userId: user.id,
    actorType,
    actorId,
    action: "send.failed",
    detail: {
      outbox_id: row.id,
      recipient: to,
      client: clientName,
      code: "provider_unavailable",
      ambiguous: true,
      status: result.status ?? null,
      source: input.source,
    },
    ipHash: input.ipHash ?? null,
  });
  return {
    ok: false,
    code: "provider_unavailable",
    message: `${detail} Delivery is unconfirmed, so the stamp is held and the send stays pending. Check list_sent before you try again with a new idempotency_key.`,
    outbox: toOutboxView(upd.rows[0] ?? row),
  };
}

async function mirrorToObsidian(
  db: Db,
  user: UserRow,
  row: OutboxRow,
  now: Date,
  ipHash: string | null,
): Promise<OutboxRow> {
  if (!user.is_owner || !user.obsidian_enabled || !user.obsidian_url || !user.obsidian_tool) return row;
  try {
    const line = `- ${formatBerlinDateTime(now)} Berlin | ${row.recipient} | ${row.subject.replace(/[\r\n]+/g, " ")}`;
    const res = await appendObsidianLine({
      url: user.obsidian_url,
      tool: user.obsidian_tool,
      pathParam: user.obsidian_path_param || "filename",
      contentParam: user.obsidian_content_param || "content",
      notePath: user.obsidian_path,
      line,
    });
    const status = res.ok ? "mirrored" : "failed";
    const upd = await db.query<OutboxRow>("UPDATE outbox SET obsidian_status = $2 WHERE id = $1 RETURNING *", [row.id, status]);
    await audit(db, {
      userId: user.id,
      actorType: "system",
      action: res.ok ? "obsidian.mirrored" : "obsidian.mirror_failed",
      detail: { outbox_id: row.id, ...(res.ok ? {} : { error: res.message }) },
      ipHash,
    });
    return upd.rows[0] ?? row;
  } catch {
    // The mirror must never break a send. Leave the outbox row as is.
    return row;
  }
}

// ---------------------------------------------------------------------------
// Obsidian mirror settings (owner only)
// ---------------------------------------------------------------------------

export async function enableObsidianMirror(
  db: Db,
  userId: string,
  rawUrl: unknown,
  ctx: Ctx,
): Promise<ObsidianView> {
  const user = await getUser(db, userId);
  if (!user) throw new ServiceError("Account not found.", 404, "not_found");
  if (!user.is_owner) {
    throw new ServiceError("The Obsidian mirror is available on the owner account only. Use the Markdown export instead.", 403, "owner_only");
  }
  const url = validateHttpUrl(rawUrl);
  if (!url.ok) throw new ServiceError(url.message, 400, "invalid_url");
  const found = await discoverObsidianAppendTool(url.value);
  if (!found.ok) throw new ServiceError(found.message, 400, "obsidian_unreachable");
  const upd = await db.query<UserRow>(
    `UPDATE users SET obsidian_url = $2, obsidian_enabled = true, obsidian_tool = $3,
       obsidian_path_param = $4, obsidian_content_param = $5 WHERE id = $1 RETURNING *`,
    [userId, url.value, found.choice.tool, found.choice.pathParam, found.choice.contentParam],
  );
  await audit(db, {
    userId,
    actorType: ctx.actorType,
    actorId: ctx.actorId ?? null,
    action: "obsidian.enabled",
    detail: { tool: found.choice.tool, path: user.obsidian_path },
    ipHash: ctx.ipHash ?? null,
  });
  return obsidianView(upd.rows[0] ?? user);
}

export async function disableObsidianMirror(db: Db, userId: string, ctx: Ctx): Promise<ObsidianView> {
  const user = await getUser(db, userId);
  if (!user) throw new ServiceError("Account not found.", 404, "not_found");
  if (!user.is_owner) throw new ServiceError("Owner account only.", 403, "owner_only");
  const upd = await db.query<UserRow>("UPDATE users SET obsidian_enabled = false WHERE id = $1 RETURNING *", [userId]);
  await audit(db, {
    userId,
    actorType: ctx.actorType,
    actorId: ctx.actorId ?? null,
    action: "obsidian.disabled",
    detail: {},
    ipHash: ctx.ipHash ?? null,
  });
  return obsidianView(upd.rows[0] ?? user);
}

// ---------------------------------------------------------------------------
// Markdown export
// ---------------------------------------------------------------------------

function mdCell(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/\|/g, "\\|").replace(/[\r\n]+/g, " ").trim();
}

export async function exportOutboxMarkdown(db: Db, userId: string, now: Date = new Date()): Promise<string> {
  const res = await db.query<OutboxRow>(
    "SELECT * FROM outbox WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT 5000",
    [userId],
  );
  const rows = res.rows;
  const lines: string[] = [
    "# Postbox outbox",
    "",
    `Exported ${formatBerlinDateTime(now)} Berlin. ${rows.length} ${rows.length === 1 ? "entry" : "entries"}.`,
    "",
    "| Time (Berlin) | Recipient | Subject | Status | Client |",
    "| --- | --- | --- | --- | --- |",
  ];
  for (const row of rows) {
    const when = formatBerlinDateTime(row.sent_at ? new Date(row.sent_at) : new Date(row.created_at));
    lines.push(`| ${when} | ${mdCell(row.recipient)} | ${mdCell(row.subject)} | ${row.status} | ${mdCell(row.client_name)} |`);
  }
  lines.push("");
  return lines.join("\n");
}
