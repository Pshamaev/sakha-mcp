import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { createServer as createMcpServer, SERVER_NAME, SERVER_VERSION } from "./server.js";
import { agentFamily, clientKind, count, requestClient, snapshot } from "./metrics.js";
import { RateLimiter } from "./rate-limit.js";

// Удалённый MCP-сервер по Streamable HTTP. SDK v2 обслуживает и спецификацию
// 2026-07-28, и клиентов 2025 года (без сессий, каждый запрос отдельно).
// Без входа; частота ограничена на IP и общая. Тексты не логируются.

const env = process.env;
const TRUST_PROXY = env.TRUST_PROXY === "1";
const ALLOWED_HOSTS = (env.ALLOWED_HOSTS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const ALLOWED_ORIGINS = (env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const METRICS_TOKEN = env.METRICS_TOKEN?.trim();
const MAX_BODY = 256 * 1024;

// Claude и ChatGPT ходят к серверу из своих облаков: много пользователей за
// одним IP. Поэтому лимит на IP мягкий, а расход держит общий потолок.
const perIp = new RateLimiter(Number(env.RATE_PER_IP_PER_MIN ?? 300), 60_000);
const global = new RateLimiter(Number(env.RATE_GLOBAL_PER_MIN ?? 3000), 60_000);

const mcp = createMcpHandler(() => createMcpServer(), {
  responseMode: "json",
  maxRequestBodySize: MAX_BODY,
  onerror: (error) => { count("errors_mcp"); console.error("mcp error:", error.message); },
  logger: { debug() {}, info() {}, warn: (m: unknown) => console.warn("mcp:", typeof m === "string" ? m : "warning"), error: (m: unknown) => console.error("mcp:", typeof m === "string" ? m : "error") } as never
});
const mcpNode = toNodeHandler(mcp, { maxRequestBodySize: MAX_BODY, onerror: (e) => { count("errors_adapter"); console.error("adapter error:", e.message); } });

function clientIp(req: IncomingMessage): string {
  if (TRUST_PROXY) {
    const xff = req.headers["x-forwarded-for"];
    const first = (Array.isArray(xff) ? xff[0] : xff)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress ?? "unknown";
}

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}): void {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "content-type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json; charset=utf-8", ...headers });
  res.end(text);
}

const ABOUT = [
  "Sakha language MCP connector from sakhaai.org.",
  "Connect your AI assistant to: https://mcp.sakhaai.org/mcp",
  "Tools: fix_sakha_letters, check_wordforms, lookup_word, sakha_keyboard_info.",
  "No AI models run here, nothing you send is stored. Source code: Apache-2.0. Data: CC BY-SA 4.0 / CC BY 4.0 with attribution.",
  "About: https://sakhaai.org/mcp"
].join("\n");

export const server = createServer(async (req, res) => {
  try {
    const path = (req.url ?? "/").split("?")[0];
    // /health открыт для проверки хостинга (Railway ходит с другим Host).
    if (req.method === "GET" && path === "/health") return send(res, 200, { ok: true, name: SERVER_NAME, version: SERVER_VERSION });
    const host = (req.headers.host ?? "").split(":")[0].toLowerCase();
    if (ALLOWED_HOSTS.length && !ALLOWED_HOSTS.includes(host)) { count("rejected_host"); return send(res, 403, { error: "forbidden_host" }); }
    const origin = req.headers.origin;
    if (origin && ALLOWED_ORIGINS.length) {
      let ok = false;
      try { ok = ALLOWED_ORIGINS.includes(new URL(origin).hostname.toLowerCase()); } catch { ok = false; }
      if (!ok) { count("rejected_origin"); return send(res, 403, { error: "forbidden_origin" }); }
    }

    if (req.method === "GET" && (path === "/" || path === "")) return send(res, 200, ABOUT);
    if (req.method === "GET" && path === "/metrics") {
      if (!METRICS_TOKEN || req.headers.authorization !== `Bearer ${METRICS_TOKEN}`) return send(res, 404, { error: "not_found" });
      return send(res, 200, snapshot());
    }
    if (path !== "/mcp") return send(res, 404, { error: "not_found" });

    const ip = clientIp(req);
    if (!global.take("all") || !perIp.take(ip)) {
      count("rate_limited");
      return send(res, 429, { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Too many requests, please retry in a minute." } }, { "retry-after": "60" });
    }
    count(`http_${req.method?.toLowerCase()}`);
    const kind = clientKind(req.headers["user-agent"]);
    if (req.method === "POST") {
      count(`client.${kind}`);
      count(`agent.${agentFamily(req.headers["user-agent"])}`);
    }
    await requestClient.run(kind, () => mcpNode(req, res));
  } catch (error) {
    count("errors_http");
    console.error("http error:", error instanceof Error ? error.message : "unknown");
    if (!res.headersSent) send(res, 500, { error: "internal_error" });
  }
});

export function closeMcp(): Promise<void> {
  return mcp.close();
}
