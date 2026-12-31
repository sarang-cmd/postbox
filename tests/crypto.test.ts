import { describe, expect, it } from "vitest";
import {
  EncryptionKeyError,
  generateApiToken,
  hashToken,
  keyAad,
  loadEncryptionKey,
  open,
  providerIdempotencyKey,
  seal,
} from "@/lib/crypto";

const KEY_A = Buffer.alloc(32, 1);
const KEY_B = Buffer.alloc(32, 2);

describe("Resend key encryption at rest", () => {
  it("round trips with AES-256-GCM and a fresh IV each time", () => {
    const a = seal("re_secret_key_value_123456", keyAad("user-1"), KEY_A);
    const b = seal("re_secret_key_value_123456", keyAad("user-1"), KEY_A);
    expect(a.iv).not.toBe(b.iv);
    expect(a.ct).not.toBe(b.ct);
    expect(a.ct).not.toContain("re_secret");
    expect(open(a, keyAad("user-1"), KEY_A)).toBe("re_secret_key_value_123456");
  });

  it("binds ciphertext to the user id through AAD", () => {
    const sealed = seal("re_secret_key_value_123456", keyAad("user-1"), KEY_A);
    expect(() => open(sealed, keyAad("user-2"), KEY_A)).toThrow();
  });

  it("rejects a wrong server key and tampered ciphertext, IV or tag", () => {
    const sealed = seal("re_secret_key_value_123456", keyAad("user-1"), KEY_A);
    expect(() => open(sealed, keyAad("user-1"), KEY_B)).toThrow();
    const flip = (s: string) => {
      const buf = Buffer.from(s, "base64");
      buf[0] ^= 0xff;
      return buf.toString("base64");
    };
    expect(() => open({ ...sealed, ct: flip(sealed.ct) }, keyAad("user-1"), KEY_A)).toThrow();
    expect(() => open({ ...sealed, iv: flip(sealed.iv) }, keyAad("user-1"), KEY_A)).toThrow();
    expect(() => open({ ...sealed, tag: flip(sealed.tag) }, keyAad("user-1"), KEY_A)).toThrow();
  });

  it("loads 32-byte keys from base64 or hex and rejects anything else", () => {
    const b64 = KEY_A.toString("base64");
    expect(loadEncryptionKey(b64).equals(KEY_A)).toBe(true);
    expect(loadEncryptionKey(KEY_A.toString("hex")).equals(KEY_A)).toBe(true);
    expect(() => loadEncryptionKey("")).toThrow(EncryptionKeyError);
    expect(() => loadEncryptionKey(Buffer.alloc(16, 1).toString("base64"))).toThrow(EncryptionKeyError);
    expect(() => loadEncryptionKey("not-a-key")).toThrow(EncryptionKeyError);
  });
});

describe("bearer tokens and idempotency keys", () => {
  it("creates pbx_ tokens with 256 bits of randomness and hashes them with SHA-256", () => {
    const a = generateApiToken();
    const b = generateApiToken();
    expect(a).toMatch(/^pbx_[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
    expect(hashToken(a)).not.toBe(hashToken(b));
    expect(hashToken(a)).not.toContain(a.slice(4));
  });

  it("derives a stable provider idempotency key per user and key", () => {
    const one = providerIdempotencyKey("user-1", "order-1");
    expect(providerIdempotencyKey("user-1", "order-1")).toBe(one);
    expect(providerIdempotencyKey("user-2", "order-1")).not.toBe(one);
    expect(providerIdempotencyKey("user-1", "order-2")).not.toBe(one);
    expect(one.length).toBeLessThanOrEqual(256);
  });
});
