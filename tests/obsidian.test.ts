import { describe, expect, it } from "vitest";
import { appendObsidianLine, discoverObsidianAppendTool, selectAppendTool } from "@/lib/obsidian";
import { startFakeObsidian } from "./helpers/fakes";

describe("Obsidian MCP client", () => {
  it("picks the standard mcp-obsidian append tool and its parameter names", () => {
    const choice = selectAppendTool([
      { name: "obsidian_get_file_contents", inputSchema: { type: "object", properties: { filename: { type: "string" } } } },
      {
        name: "obsidian_append_content",
        description: "Append content to a note",
        inputSchema: { type: "object", properties: { filename: { type: "string" }, content: { type: "string" } } },
      },
    ]);
    expect(choice).toMatchObject({ tool: "obsidian_append_content", pathParam: "filename", contentParam: "content" });
    expect(selectAppendTool([{ name: "obsidian_get_file_contents" }])).toBeNull();
  });

  it("sends the brain vault when the append tool declares a vault argument, and leaves it out otherwise", async () => {
    const plain = await startFakeObsidian();
    const withVault = await startFakeObsidian({
      tools: [
        {
          name: "obsidian_append_content",
          inputSchema: {
            type: "object",
            properties: { vault: { type: "string" }, filename: { type: "string" }, content: { type: "string" } },
            required: ["vault", "filename", "content"],
          },
        },
      ],
    });
    try {
      const a = await discoverObsidianAppendTool(plain.url);
      expect(a.ok).toBe(true);
      if (!a.ok) return;
      const r1 = await appendObsidianLine({
        url: plain.url,
        tool: a.choice.tool,
        pathParam: a.choice.pathParam,
        contentParam: a.choice.contentParam,
        notePath: "10 Meta/Postbox Outbox.md",
        line: "- line one",
      });
      expect(r1.ok).toBe(true);
      expect(plain.appendArgs[0]).toEqual({ filename: "10 Meta/Postbox Outbox.md", content: "- line one\n" });

      const b = await discoverObsidianAppendTool(withVault.url);
      expect(b.ok).toBe(true);
      if (!b.ok) return;
      const r2 = await appendObsidianLine({
        url: withVault.url,
        tool: b.choice.tool,
        pathParam: b.choice.pathParam,
        contentParam: b.choice.contentParam,
        notePath: "10 Meta/Postbox Outbox.md",
        line: "- line two",
      });
      expect(r2.ok).toBe(true);
      expect(withVault.appendArgs[0]).toEqual({
        vault: "brain",
        filename: "10 Meta/Postbox Outbox.md",
        content: "- line two\n",
      });
    } finally {
      await plain.close();
      await withVault.close();
    }
  });
});
