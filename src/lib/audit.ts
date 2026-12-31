import type { Db } from "./db";

export type AuditActor = "user" | "token" | "system";

export type AuditInput = {
  userId: string | null;
  actorType: AuditActor;
  actorId?: string | null;
  action: string;
  detail?: Record<string, unknown>;
  ipHash?: string | null;
};

// Audit rows never hold secrets, email bodies, raw tokens or raw IP addresses.
export async function audit(db: Db, input: AuditInput): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (user_id, actor_type, actor_id, action, detail, ip_hash)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
    [
      input.userId,
      input.actorType,
      input.actorId ?? null,
      input.action,
      JSON.stringify(input.detail ?? {}),
      input.ipHash ?? null,
    ],
  );
}
