import http from "node:http";
import type { AddressInfo } from "node:net";

export const FULL_KEY = "re_full_access_key_1234567890";
export const SENDING_KEY = "re_sending_only_key_1234567890";
export const BAD_KEY = "re_invalid_key_0000000000000000";

export type FakeResendMode = "ok" | "reject" | "server-error" | "hang";

export type FakeResend = {
  url: string;
  requests: Array<{ method: string; url: string; headers: http.IncomingHttpHeaders; body: Record<string, unknown> | null }>;
  setMode: (mode: FakeResendMode) => void;
  close: () => Promise<void>;
};

export async function startFakeResend(): Promise<FakeResend> {
  const requests: FakeResend["requests"] = [];
  let mode: FakeResendMode = "ok";
  let counter = 0;
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      let body: Record<string, unknown> | null = null;
      try {
        body = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      } catch {
        body = null;
      }
      requests.push({ method: req.method || "", url: req.url || "", headers: req.headers, body });
      if (req.method === "GET" && req.url === "/domains") {
        const auth = req.headers.authorization || "";
        if (auth === `Bearer ${FULL_KEY}`) {
          res.writeHead(200, { "content-type": "application/json" });
          res.end(JSON.stringify({ data: [] }));
          return;
        }
        if (auth === `Bearer ${SENDING_KEY}`) {
          res.writeHead(401, { "content-type": "application/json" });
          res.end(JSON.stringify({ statusCode: 401, name: "restricted_api_key", message: "This API key is restricted to only send emails." }));
          return;
        }
        res.writeHead(401, { "content-type": "application/json" });
        res.end(JSON.stringify({ statusCode: 401, name: "validation_error", message: "API key is invalid" }));
        return;
      }
      if (req.method === "POST" && req.url === "/emails") {
        if (mode === "hang") return; // leave the request open to exercise the timeout
        if (mode === "server-error") {
          res.writeHead(500, { "content-type": "application/json" });
          res.end(JSON.stringify({ statusCode: 500, name: "application_error", message: "Internal error" }));
          return;
        }
        if (mode === "reject") {
          res.writeHead(403, { "content-type": "application/json" });
          res.end(
            JSON.stringify({
              statusCode: 403,
              name: "validation_error",
              message: "You can only send testing emails to your own email address (free@example.com).",
            }),
          );
          return;
        }
        counter += 1;
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ id: `re_fake_${counter}` }));
        return;
      }
      res.writeHead(404, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: "not found" }));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}`,
    requests,
    setMode: (next) => {
      mode = next;
    },
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export type FakeObsidian = {
  url: string;
  calls: Array<{ method: string; params: Record<string, unknown> | undefined }>;
  appendArgs: Array<Record<string, unknown>>;
  close: () => Promise<void>;
};

export async function startFakeObsidian(opts: { sse?: boolean; tools?: unknown[] } = {}): Promise<FakeObsidian> {
  const calls: FakeObsidian["calls"] = [];
  const appendArgs: FakeObsidian["appendArgs"] = [];
  const tools = opts.tools ?? [
    {
      name: "obsidian_append_content",
      description: "Append content to a note in the vault",
      inputSchema: {
        type: "object",
        properties: { filename: { type: "string" }, content: { type: "string" } },
        required: ["filename", "content"],
      },
    },
  ];
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (chunk) => {
      raw += chunk;
    });
    req.on("end", () => {
      if (req.method !== "POST") {
        res.writeHead(405);
        res.end();
        return;
      }
      let msg: { id?: number; method?: string; params?: Record<string, unknown> };
      try {
        msg = JSON.parse(raw) as typeof msg;
      } catch {
        res.writeHead(400);
        res.end();
        return;
      }
      calls.push({ method: msg.method || "", params: msg.params });
      if (msg.id === undefined) {
        res.writeHead(202);
        res.end();
        return;
      }
      let result: unknown;
      if (msg.method === "initialize") {
        result = { protocolVersion: "2025-03-26", capabilities: { tools: {} }, serverInfo: { name: "fake-obsidian", version: "0.1.0" } };
      } else if (msg.method === "tools/list") {
        result = { tools };
      } else if (msg.method === "tools/call") {
        appendArgs.push((msg.params?.arguments as Record<string, unknown>) || {});
        result = { content: [{ type: "text", text: "ok" }] };
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "Method not found" } }));
        return;
      }
      const payload = JSON.stringify({ jsonrpc: "2.0", id: msg.id, result });
      if (opts.sse) {
        res.writeHead(200, { "content-type": "text/event-stream", "mcp-session-id": "sess-1" });
        res.end(`event: message\ndata: ${payload}\n\n`);
      } else {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(payload);
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const port = (server.address() as AddressInfo).port;
  return {
    url: `http://127.0.0.1:${port}/mcp`,
    calls,
    appendArgs,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

export function setTestEnv(resendUrl: string, extra: Record<string, string> = {}): void {
  process.env.POSTBOX_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
  process.env.POSTBOX_OWNER_EMAILS = "owner@example.com";
  process.env.POSTBOX_OWNER_GITHUB_LOGINS = "sarang-cmd";
  process.env.POSTBOX_RESEND_BASE_URL = resendUrl;
  process.env.POSTBOX_RESEND_TIMEOUT_MS = "500";
  process.env.POSTBOX_SIGNUP_DAILY_CAP = "100";
  process.env.POSTBOX_IP_SALT = "test-salt";
  Object.assign(process.env, extra);
}

let ipCounter = 0;
export function uniqueIpHash(): string {
  ipCounter += 1;
  return `test-ip-${ipCounter}`;
}
