import { afterEach, describe, expect, it, vi } from "vitest";

// http.ts imports Auth.js, which pulls in next/server. This unit test needs only the pure origin check.
vi.mock("@/auth", () => ({ auth: async () => null }));

import { sameOrigin } from "@/lib/http";

const ORIGINAL_PUBLIC_URL = process.env.POSTBOX_PUBLIC_URL;

afterEach(() => {
  if (ORIGINAL_PUBLIC_URL === undefined) delete process.env.POSTBOX_PUBLIC_URL;
  else process.env.POSTBOX_PUBLIC_URL = ORIGINAL_PUBLIC_URL;
});

function post(url: string, origin?: string, extra: Record<string, string> = {}): Request {
  const headers = new Headers(extra);
  if (origin !== undefined) headers.set("origin", origin);
  return new Request(url, { method: "POST", headers });
}

describe("sameOrigin", () => {
  it("accepts a request without an Origin header", () => {
    expect(sameOrigin(post("http://localhost:3000/api/tokens"))).toBe(true);
  });

  it("accepts the request origin and the forwarded host only", () => {
    expect(sameOrigin(post("https://postbox.example.com/api/tokens", "https://postbox.example.com"))).toBe(true);
    expect(sameOrigin(post("https://postbox.example.com/api/tokens", "https://other.example.com"))).toBe(false);
    expect(
      sameOrigin(
        post("http://internal:3000/api/tokens", "https://postbox.example.com", {
          "x-forwarded-host": "postbox.example.com",
          "x-forwarded-proto": "https",
        }),
      ),
    ).toBe(true);
    expect(sameOrigin(post("http://localhost:3000/api/tokens", "null"))).toBe(false);
  });

  it("accepts the canonical public origin when a proxy changes the scheme", () => {
    process.env.POSTBOX_PUBLIC_URL = "https://postbox.example.com";
    // The browser sends the public https origin while the app sees the internal http request.
    expect(sameOrigin(post("http://localhost:3000/api/kill-switch", "https://postbox.example.com"))).toBe(true);
    expect(sameOrigin(post("http://localhost:3000/api/kill-switch", "http://postbox.example.com"))).toBe(false);
    expect(sameOrigin(post("http://localhost:3000/api/kill-switch", "https://evil.example"))).toBe(false);
  });

  it("normalizes the public URL and ignores a malformed value", () => {
    process.env.POSTBOX_PUBLIC_URL = "https://postbox.example.com/some/path/";
    expect(sameOrigin(post("http://localhost:3000/api/tokens", "https://postbox.example.com"))).toBe(true);

    process.env.POSTBOX_PUBLIC_URL = "not a url";
    expect(sameOrigin(post("http://localhost:3000/api/tokens", "http://localhost:3000"))).toBe(true);
    expect(sameOrigin(post("http://localhost:3000/api/tokens", "https://postbox.example.com"))).toBe(false);

    delete process.env.POSTBOX_PUBLIC_URL;
    expect(sameOrigin(post("http://localhost:3000/api/tokens", "http://localhost:3000"))).toBe(true);
    expect(sameOrigin(post("http://localhost:3000/api/tokens", "https://postbox.example.com"))).toBe(false);
  });
});
