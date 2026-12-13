import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { AddressInfo } from "node:net";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { server, closeMcp } from "./http.js";

// Сквозная проверка по HTTP: новый клиент (спецификация 2026-07-28) и
// «старый» клиент 2025 года, каким пока могут ходить Claude и ChatGPT.

let base = "";

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  await closeMcp();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

const text = (r: { content?: unknown }) => JSON.parse((r.content as Array<{ text: string }>)[0].text);

describe("modern client (2026-07-28)", () => {
  it("lists the four tools and calls them", async () => {
    const client = new Client({ name: "test", version: "0" });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(["check_wordforms", "fix_sakha_letters", "lookup_word", "sakha_keyboard_info"]);
    for (const t of tools) expect(t.annotations?.readOnlyHint).toBe(true);

    const fixed = text(await client.callTool({ name: "fix_sakha_letters", arguments: { text: "Улэн хайда5ый" } }));
    expect(fixed.text).toBe("Үлэҥ хайдаҕый");

    const looked = text(await client.callTool({ name: "lookup_word", arguments: { word: "оголор" } }));
    expect(looked.word).toBe("оҕолор");
    await client.close();
  }, 60_000);
});

describe("legacy client (2025-06-18, stateless)", () => {
  const post = (body: unknown, extra: Record<string, string> = {}) =>
    fetch(`${base}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...extra },
      body: JSON.stringify(body)
    });

  async function parse(res: Response) {
    const raw = await res.text();
    if (res.headers.get("content-type")?.includes("text/event-stream")) {
      const data = raw.split("\n").filter((l) => l.startsWith("data:")).map((l) => l.slice(5).trim()).at(-1)!;
      return JSON.parse(data);
    }
    return JSON.parse(raw);
  }

  it("initializes and calls a tool", async () => {
    const init = await parse(await post({
      jsonrpc: "2.0", id: 1, method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "legacy", version: "0" } }
    }));
    expect(init.result.serverInfo.name).toBe("sakha-language");
    expect(init.result.protocolVersion).toBe("2025-06-18");

    const headers = { "mcp-protocol-version": "2025-06-18" };
    const list = await parse(await post({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }, headers));
    expect(list.result.tools).toHaveLength(4);

    const call = await parse(await post({ jsonrpc: "2.0", id: 3, method: "tools/call", params: { name: "check_wordforms", arguments: { text: "Улэ элбэх." } } }, headers));
    const out = JSON.parse(call.result.content[0].text);
    expect(out.letters_to_restore[0].suggestion).toBe("үлэ");
  }, 60_000);

  it("serves health and about pages", async () => {
    expect((await fetch(`${base}/health`)).status).toBe(200);
    expect(await (await fetch(`${base}/`)).text()).toContain("/mcp");
    expect((await fetch(`${base}/metrics`)).status).toBe(404);
  });
});
