/**
 * The listener of the connector for agents on this device (TEAM_OUTCOMES standard 8). It speaks MCP over
 * HTTP on 127.0.0.1 only, and only while the owner's switch is on. It refuses a request from another machine,
 * one addressed to another host name (a web page rebinding a name to this device), one from a browser page,
 * and one without the token the owner was given. It answers with read-only company context
 * (db/repos/agentConnector.js) and never opens a connection of its own.
 */
import http from "node:http";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { ListToolsRequestSchema, CallToolRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import * as connector from "./db/repos/agentConnector.js";

export const HOST = "127.0.0.1";
const LOOPBACK = new Set(["127.0.0.1", "::ffff:127.0.0.1", "::1"]);
const MAX_BODY = 64 * 1024;
const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false };
export const TOOL_LIST = Object.freeze([
  { name: "list_teams", description: "The teams of the owner's company on this device, and whether each one's context is served. A team that keeps records about people or companies is served only when the owner turned on its providers switch.",
    inputSchema: { type: "object", properties: {}, additionalProperties: false }, annotations: READ_ONLY },
  { name: "search_register", description: "Search the company register (customers, sites, people, suppliers, terms, who decides) of the served teams. Each value cites the record it came from and its date. A DISPUTED fact has no value: the records disagree and the owner has not chosen, so use none.",
    inputSchema: { type: "object", properties: { query: { type: "string", description: "A name, an address, an email or any word of a fact; at least two letters." } }, required: ["query"], additionalProperties: false }, annotations: READ_ONLY },
  { name: "list_open_tasks", description: "The open tasks of the served teams: title, role, status and creation date.",
    inputSchema: { type: "object", properties: { team: { type: "string", description: "Only this team, by its name." } }, additionalProperties: false }, annotations: READ_ONLY },
]);
const INSTRUCTIONS = "Read-only context from the owner's BonzAI company on this device. It changes nothing, sends nothing and serves no team whose records the owner keeps on this device. Every call is listed for the owner.";

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => { size += c.length; if (size > MAX_BODY) { reject(Object.assign(new Error("Request too large."), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on("end", () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString("utf8") || "null")); } catch { reject(Object.assign(new Error("Send JSON."), { status: 400 })); } });
    req.on("error", reject);
  });
}

/** `port` overrides the saved port (0 picks a free one, for tests). `onServed` is told after each served call. */
export function createAgentConnectorServer({ port: fixedPort = null, onServed = null } = {}) {
  let server = null, port = null, error = null;
  const deny = (res, status, message) => { if (res.headersSent) return; res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify({ error: message })); };

  async function handle(req, res) {
    if (!LOOPBACK.has(req.socket.remoteAddress)) return deny(res, 403, "This connector serves agents on this device only.");
    const host = String(req.headers.host || "").toLowerCase();
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) return deny(res, 403, "Unexpected host.");
    if (req.headers.origin) return deny(res, 403, "A web page cannot use this connector.");
    if (new URL(req.url || "/", "http://127.0.0.1").pathname !== "/mcp") return deny(res, 404, "Not found.");
    if (req.method !== "POST") { res.writeHead(405, { allow: "POST" }); return res.end(); }
    const auth = String(req.headers.authorization || "");
    if (!connector.verify(auth.startsWith("Bearer ") ? auth.slice(7).trim() : "")) return deny(res, 401, "Give the token BonzAI showed when you switched the connector on.");
    let body;
    try { body = await readBody(req); } catch (e) { return deny(res, e.status || 400, e.message); }
    const client = String((body?.method === "initialize" && body.params?.clientInfo?.name) || req.headers["user-agent"] || "agent").slice(0, 120);
    const mcp = new Server({ name: "bonzai-company", version: "1.0.0" }, { capabilities: { tools: {} }, instructions: INSTRUCTIONS });
    mcp.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOL_LIST.map((t) => ({ ...t })) }));
    mcp.setRequestHandler(CallToolRequestSchema, async (request) => {
      try {
        const result = connector.call(request.params.name, request.params.arguments || {}, { client });
        onServed?.(result);
        return { content: [{ type: "text", text: result.text }] };
      } catch (e) { return { isError: true, content: [{ type: "text", text: e.message }] }; }
    });
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on("close", () => { transport.close().catch(() => {}); mcp.close().catch(() => {}); });
    await mcp.connect(transport);
    await transport.handleRequest(req, res, body);
  }

  function start(wanted) {
    return new Promise((resolve) => {
      const next = http.createServer({ requestTimeout: 30000, headersTimeout: 10000, maxHeaderSize: 8192 }, (req, res) => {
        handle(req, res).catch(() => deny(res, 500, "The connector could not answer."));
      });
      next.once("error", (e) => { error = e.code === "EADDRINUSE" ? "in_use" : "failed"; resolve(); });
      next.listen(wanted, HOST, () => { server = next; port = next.address().port; error = null; resolve(); });
    });
  }

  function stop() {
    const s = server;
    server = null; port = null;
    if (!s) return Promise.resolve();
    return new Promise((resolve) => { s.close(() => resolve()); s.closeAllConnections?.(); });
  }

  /** Listening exactly while the owner's switch is on. */
  async function sync() {
    const { enabled, port: saved } = connector.settings();
    if (!enabled) { error = null; await stop(); }
    else if (!server) await start(fixedPort ?? saved);
    return status();
  }

  function status() {
    const s = connector.settings();
    return { enabled: s.enabled, hasToken: s.hasToken, listening: !!server, port: port ?? s.port, address: server ? `http://${HOST}:${port}/mcp` : null, error, tools: TOOL_LIST.map((t) => t.name) };
  }

  return { sync, stop, status, boundAddress: () => server?.address() || null };
}
