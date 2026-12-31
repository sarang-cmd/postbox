import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from "node:crypto";

const ALGO = "aes-256-gcm";
const IV_BYTES = 12;

export class EncryptionKeyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "EncryptionKeyError";
  }
}

export function loadEncryptionKey(raw: string | undefined = process.env.POSTBOX_ENCRYPTION_KEY): Buffer {
  if (!raw || !raw.trim()) throw new EncryptionKeyError("POSTBOX_ENCRYPTION_KEY is not set");
  const value = raw.trim();
  let key: Buffer;
  if (/^[0-9a-fA-F]{64}$/.test(value)) {
    key = Buffer.from(value, "hex");
  } else {
    key = Buffer.from(value, "base64");
  }
  if (key.length !== 32) {
    throw new EncryptionKeyError("POSTBOX_ENCRYPTION_KEY must be 32 bytes, as base64 or 64 hex characters");
  }
  return key;
}

export type Sealed = { ct: string; iv: string; tag: string };

export function seal(plaintext: string, aad: string, key: Buffer = loadEncryptionKey()): Sealed {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGO, key, iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(aad, "utf8"));
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return {
    ct: ct.toString("base64"),
    iv: iv.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  };
}

export function open(sealed: Sealed, aad: string, key: Buffer = loadEncryptionKey()): string {
  const decipher = createDecipheriv(ALGO, key, Buffer.from(sealed.iv, "base64"), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(aad, "utf8"));
  decipher.setAuthTag(Buffer.from(sealed.tag, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(sealed.ct, "base64")), decipher.final()]).toString("utf8");
}

export function keyAad(userId: string): string {
  return `postbox:user:${userId}:resend-key`;
}

export function generateApiToken(): string {
  return `pbx_${randomBytes(32).toString("base64url")}`;
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function providerIdempotencyKey(userId: string, idempotencyKey: string): string {
  return `pbx_${createHash("sha256").update(`${userId}:${idempotencyKey}`, "utf8").digest("hex")}`;
}

export function hashIp(ip: string): string {
  const salt = process.env.POSTBOX_IP_SALT || process.env.AUTH_SECRET || "postbox-local-salt";
  return createHmac("sha256", salt).update(ip, "utf8").digest("hex").slice(0, 24);
}
