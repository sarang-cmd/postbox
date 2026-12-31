// Minimal MCP Streamable HTTP client for the owner-only Obsidian mirror.
// It discovers an "append" tool with tools/list, then calls it with tools/call.

const DEFAULT_PROTOCOL = "2025-03-26";
const rpcId = { value: 0 };

type McpTool = {
  name?: unknown;
  description?: unknown;
  inputSchema?: { type?: unknown; properties?: Record<string, unknown>; required?: unknown };
};

type Session = {
  url: string;
  sessionId: string | null;
  protocolVersion: string;
  initialized: boolean;
};

export type AppendToolChoice = {
  tool: string;
  pathParam: string;
  contentParam: string;
  description: string;
};

export type DiscoverResult =
  | { ok: true; choice: AppendToolChoice }
  | { ok: false; message: string };

function friendlyError(err: unknown): string {
  const name = (err as Error)?.name;
  if (name === "TimeoutError" || name === "AbortError") return "The Obsidian MCP server did not answer in time.";
  const message = (err as Error)?.message || "Unknown error";
  if (/fetch failed|ECONNREFUSED|ENOTFOUND|network/i.test(message)) {
    return "Could not reach the Obsidian MCP server. Check that the address is public from the internet and is running.";
  }
  return message.replace(/[\u0000-\u001f\u007f]+/g, " ").slice(0, 200);
}

async function readRpcResponse(res: Response, id: number): Promise<Record<string, unknown>> {
  const contentType = (res.headers.get("content-type") || "").toLowerCase();
  const text = await res.text();
  if (contentType.includes("text/event-stream")) {
    for (const block of text.split(/\r?\n\r?\n/)) {
      const data = block
        .split(/\r?\n/)
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trim())
        .join("\n");
      if (!data) continue;
      try {
        const parsed = JSON.parse(data) as unknown;
        const list = Array.isArray(parsed) ? parsed : [parsed];
        for (const item of list) {
          if (item && typeof item === "object" && (item as { id?: unknown }).id === id) {
            return item as Record<string, unknown>;
          }
        }
      } catch {
        // ignore non JSON events
      }
    }
    throw new Error("The MCP server sent an event stream without a matching response.");
  }
  const parsed = JSON.parse(text) as unknown;
  if (Array.isArray(parsed)) {
    const found = parsed.find((item) => item && typeof item === "object" && (item as { id?: unknown }).id === id);
    if (found) return found as Record<string, unknown>;
    throw new Error("The MCP server returned no matching response.");
  }
  if (!parsed || typeof parsed !== "object") throw new Error("The MCP server returned an unexpected response.");
  return parsed as Record<string, unknown>;
}

async function rpc(
  session: Session,
  method: string,
  params: unknown,
  opts: { notification?: boolean; timeoutMs: number },
): Promise<unknown> {
  const payload: Record<string, unknown> = { jsonrpc: "2.0", method };
  if (params !== undefined) payload.params = params;
  let id = 0;
  if (!opts.notification) {
    rpcId.value += 1;
    id = rpcId.value;
    payload.id = id;
  }
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
  };
  if (session.sessionId) headers["Mcp-Session-Id"] = session.sessionId;
  if (session.initialized) headers["MCP-Protocol-Version"] = session.protocolVersion;
  const res = await fetch(session.url, {
    method: "POST",
    headers,
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(opts.timeoutMs),
    redirect: "error",
  });
  const sid = res.headers.get("mcp-session-id");
  if (sid) session.sessionId = sid;
  if (opts.notification) return null;
  if (!res.ok) {
    let detail = "";
    try {
      const body = (await res.json()) as { error?: { message?: string }; message?: string };
      detail = body?.error?.message || body?.message || "";
    } catch {
      // ignore
    }
    throw new Error(`The MCP server returned HTTP ${res.status}${detail ? `: ${String(detail).slice(0, 140)}` : ""}.`);
  }
  const message = await readRpcResponse(res, id);
  if (message.error) {
    const err = message.error as { message?: string };
    throw new Error(err.message ? String(err.message).slice(0, 200) : "The MCP server returned an error.");
  }
  return message.result;
}

async function openSession(url: string, timeoutMs: number): Promise<{ session: Session; tools: McpTool[] }> {
  const session: Session = { url, sessionId: null, protocolVersion: DEFAULT_PROTOCOL, initialized: false };
  const init = (await rpc(
    session,
    "initialize",
    {
      protocolVersion: DEFAULT_PROTOCOL,
      capabilities: {},
      clientInfo: { name: "postbox", version: "1.0.0" },
    },
    { timeoutMs },
  )) as { protocolVersion?: unknown } | null;
  if (init && typeof init.protocolVersion === "string") session.protocolVersion = init.protocolVersion;
  session.initialized = true;
  try {
    await rpc(session, "notifications/initialized", undefined, { notification: true, timeoutMs });
  } catch {
    // Some servers do not accept notifications. Continue.
  }
  const list = (await rpc(session, "tools/list", {}, { timeoutMs })) as { tools?: unknown } | null;
  const tools = Array.isArray(list?.tools) ? (list.tools as McpTool[]) : [];
  return { session, tools };
}

const TOOL_PREFERENCE = [
  "obsidian_append_content",
  "append_content",
  "append_to_note",
  "append_note",
  "vault_append",
  "obsidian_append_note",
];

const PATH_PARAMS = ["filename", "filepath", "file_path", "path", "note_path", "notePath", "file", "note"];
const CONTENT_PARAMS = ["content", "text", "data", "body"];

export function selectAppendTool(tools: McpTool[]): AppendToolChoice | null {
  const named = tools.filter((t) => typeof t?.name === "string" && (t.name as string).length > 0);
  let picked = named.find((t) => TOOL_PREFERENCE.includes((t.name as string).toLowerCase()));
  if (!picked) picked = named.find((t) => /append/i.test(t.name as string));
  if (!picked) return null;
  const props = picked.inputSchema?.properties && typeof picked.inputSchema.properties === "object"
    ? Object.keys(picked.inputSchema.properties)
    : [];
  const lower = props.map((p) => p.toLowerCase());
  let pathParam = PATH_PARAMS.find((p) => props.includes(p));
  if (!pathParam) {
    const index = lower.findIndex((p) => PATH_PARAMS.includes(p));
    pathParam = index >= 0 ? props[index] : "filename";
  }
  let contentParam = CONTENT_PARAMS.find((p) => props.includes(p));
  if (!contentParam) {
    const index = lower.findIndex((p) => CONTENT_PARAMS.includes(p));
    contentParam = index >= 0 ? props[index] : "content";
  }
  return {
    tool: picked.name as string,
    pathParam,
    contentParam,
    description: typeof picked.description === "string" ? picked.description.slice(0, 200) : "",
  };
}

export async function discoverObsidianAppendTool(url: string, timeoutMs = 6000): Promise<DiscoverResult> {
  try {
    const { tools } = await openSession(url, timeoutMs);
    if (tools.length === 0) {
      return { ok: false, message: "The MCP server answered but listed no tools." };
    }
    const choice = selectAppendTool(tools);
    if (!choice) {
      return { ok: false, message: "The MCP server has no tool with append in its name. Postbox needs an append tool." };
    }
    return { ok: true, choice };
  } catch (err) {
    return { ok: false, message: friendlyError(err) };
  }
}

export async function appendObsidianLine(
  input: {
    url: string;
    tool: string;
    pathParam: string;
    contentParam: string;
    notePath: string;
    line: string;
  },
  timeoutMs = 6000,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const { session, tools } = await openSession(input.url, timeoutMs);
    const args: Record<string, string> = {
      [input.pathParam]: input.notePath,
      [input.contentParam]: `${input.line}\n`,
    };
    // Some Obsidian MCP servers expose several vaults and take a vault argument.
    // When the append tool declares one, target the owner's "brain" vault.
    const picked = tools.find((t) => t?.name === input.tool);
    const props =
      picked?.inputSchema?.properties && typeof picked.inputSchema.properties === "object"
        ? Object.keys(picked.inputSchema.properties)
        : [];
    const vaultParam = props.find((p) => p.toLowerCase() === "vault");
    if (vaultParam) args[vaultParam] = "brain";
    const result = (await rpc(
      session,
      "tools/call",
      {
        name: input.tool,
        arguments: args,
      },
      { timeoutMs },
    )) as { isError?: boolean; content?: Array<{ text?: string }> } | null;
    if (result?.isError) {
      const detail = Array.isArray(result.content) ? result.content.map((c) => c?.text || "").join(" ") : "";
      return { ok: false, message: (detail || "The Obsidian tool returned an error.").slice(0, 200) };
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, message: friendlyError(err) };
  }
}
