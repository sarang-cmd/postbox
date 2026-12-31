const DEFAULT_BASE = "https://api.resend.com";

function baseUrl(): string {
  return (process.env.POSTBOX_RESEND_BASE_URL || DEFAULT_BASE).replace(/\/+$/, "");
}

function timeoutMs(envName: string, fallback: number): number {
  const n = Number(process.env[envName]);
  return Number.isFinite(n) && n >= 200 && n <= 30000 ? n : fallback;
}

function sanitize(input: unknown, max = 300): string {
  if (typeof input !== "string") return "";
  return input.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
}

async function readJson(res: Response): Promise<Record<string, unknown> | null> {
  try {
    const data = (await res.json()) as unknown;
    return data && typeof data === "object" ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function errorInfo(body: Record<string, unknown> | null): { name: string; message: string } {
  if (!body) return { name: "", message: "" };
  const nested = body.error && typeof body.error === "object" ? (body.error as Record<string, unknown>) : body;
  return {
    name: typeof nested.name === "string" ? nested.name : "",
    message: sanitize(typeof nested.message === "string" ? nested.message : ""),
  };
}

export type ResendKeyCheck =
  | { ok: true; scope: "full" | "sending" }
  | { ok: false; message: string };

// One call to Resend to prove the key works. Sending-only keys cannot list domains:
// Resend answers 401 restricted_api_key, which still proves the key exists.
export async function validateResendKey(key: string): Promise<ResendKeyCheck> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}/domains`, {
      method: "GET",
      headers: { Authorization: `Bearer ${key}`, Accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs("POSTBOX_RESEND_TIMEOUT_MS", 8000)),
      redirect: "error",
    });
  } catch (err) {
    const name = (err as Error)?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      return { ok: false, message: "Resend did not answer in time. The key was not saved. Try again." };
    }
    return { ok: false, message: "Could not reach Resend. The key was not saved. Try again." };
  }
  if (res.ok) return { ok: true, scope: "full" };
  const info = errorInfo(await readJson(res));
  if (res.status === 401 && (info.name === "restricted_api_key" || /restricted/i.test(info.message))) {
    return { ok: true, scope: "sending" };
  }
  if (res.status === 401 || res.status === 403) {
    return { ok: false, message: "Resend rejected this key. Check or recreate it in the Resend dashboard. The key was not saved." };
  }
  if (res.status === 429) {
    return { ok: false, message: "Resend rate limited the check. Wait a moment and try again. The key was not saved." };
  }
  return { ok: false, message: `Resend could not verify the key right now (HTTP ${res.status}). The key was not saved.` };
}

export type ResendSendResult =
  | { ok: true; id: string }
  | { ok: false; kind: "rejected" | "ambiguous"; message: string; status?: number };

export async function sendResendEmail(input: {
  key: string;
  from: string;
  to: string;
  subject: string;
  text: string;
  html?: string | null;
  idempotencyKey: string;
}): Promise<ResendSendResult> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl()}/emails`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${input.key}`,
        "Content-Type": "application/json",
        Accept: "application/json",
        "Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        from: input.from,
        to: [input.to],
        subject: input.subject,
        text: input.text,
        ...(input.html ? { html: input.html } : {}),
      }),
      signal: AbortSignal.timeout(timeoutMs("POSTBOX_RESEND_TIMEOUT_MS", 10000)),
      redirect: "error",
    });
  } catch (err) {
    const name = (err as Error)?.name;
    const detail = name === "TimeoutError" || name === "AbortError" ? "timeout" : "network error";
    return {
      ok: false,
      kind: "ambiguous",
      message: `Resend did not confirm the send (${detail}).`,
    };
  }
  const body = await readJson(res);
  if (res.ok) {
    const id = body && typeof body.id === "string" ? body.id : "";
    if (id) return { ok: true, id: sanitize(id, 120) };
    return { ok: false, kind: "ambiguous", message: "Resend returned an unexpected response without an email id.", status: res.status };
  }
  const info = errorInfo(body);
  if (res.status === 429) {
    return {
      ok: false,
      kind: "rejected",
      status: 429,
      message: "Resend rate limit reached. Wait a moment, then retry with a new idempotency_key.",
    };
  }
  if (res.status >= 500) {
    return { ok: false, kind: "ambiguous", status: res.status, message: `Resend had a server error (HTTP ${res.status}).` };
  }
  if (res.status === 401) {
    return { ok: false, kind: "rejected", status: 401, message: "Resend rejected the saved key. Replace it in the Postbox dashboard." };
  }
  const fallback =
    res.status === 403
      ? "Resend refused the send. Check the from address and the verified domain in Resend."
      : `Resend refused the message (HTTP ${res.status}).`;
  return { ok: false, kind: "rejected", status: res.status, message: info.message || fallback };
}
