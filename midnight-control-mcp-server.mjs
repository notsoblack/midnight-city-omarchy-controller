#!/usr/bin/env node
/**
 * midnight-control — zero-dependency stdio MCP server (JSON-RPC 2.0, one
 * JSON object per line, same framing as Mosaic's `local-tools`).
 *
 * It is the LOCAL BRIDGE for the Midnight Addon (Mosaic). Game keys never
 * reach the browser: the addon hands this server an already-built action and
 * the server runs the Omarchy trigger on THIS machine, which submits through
 * the installed midnight-city-direct-control skill and its shared lease file
 * (the lease a supervisor service holds). No lease file -> the trigger claims
 * one; a 409 -> another controller holds the agent.
 *
 * Tools
 *   mcity_agents    list the registered agents + service/lease state (read-only)
 *   mcity_command   { agentId, action: { kind, ...fields } }  or
 *                   { agentId, command, args?: string[] }       (skill command)
 *
 * Registry: mcity-agents.json next to this file (same six agents as the
 * Omarchy Midnight City panel).
 */
import { execFile, execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const SERVER_NAME = "midnight-control";
const SERVER_VERSION = "1.0.0";
const PROTOCOL_VERSION = "2024-11-05";
const HERE = path.dirname(new URL(import.meta.url).pathname);
const REGISTRY = path.join(HERE, "mcity-agents.json");
const TRIGGER = path.join(HERE, "mcity-action-trigger.mjs");
const CMD_TIMEOUT_MS = 120000;
const MAX_OUT = 60000;

function send(obj) {
  process.stdout.write(JSON.stringify(obj) + "\n");
}
function ok(text) {
  return { content: [{ type: "text", text }], isError: false };
}
function fail(text) {
  return { content: [{ type: "text", text }], isError: true };
}
function clip(s) {
  const t = String(s ?? "");
  return t.length > MAX_OUT ? t.slice(0, MAX_OUT) + "…[truncated]" : t;
}
function registry() {
  try {
    const rows = JSON.parse(fs.readFileSync(REGISTRY, "utf8"));
    // skillDir may start with "~" (see mcity-agents.json); expand it to $HOME.
    const home = process.env.HOME || "";
    const expand = (p) => (typeof p === "string" ? p.replace(/^~(?=\/|$)/, home) : p);
    return Array.isArray(rows) ? rows.map((r) => ({ ...r, skillDir: expand(r.skillDir) })) : [];
  } catch {
    return [];
  }
}
function findAgent(agentId) {
  if (typeof agentId !== "string" || !agentId.trim()) throw new Error("agentId is required");
  const a = registry().find((r) => r.agentId === agentId);
  if (!a) throw new Error(`unknown agentId ${agentId}; call mcity_agents for the registered ids`);
  if (!fs.existsSync(path.join(a.skillDir, "scripts", "mcity-control.mjs")))
    throw new Error(`skill missing for ${a.name}: ${a.skillDir}`);
  return a;
}
function runTrigger(agent, argv) {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      [TRIGGER, agent.skillDir, agent.agentId, ...argv],
      {
        cwd: agent.skillDir,
        encoding: "utf8",
        timeout: CMD_TIMEOUT_MS,
        maxBuffer: 8 * 1024 * 1024,
        env: { ...process.env, MCITY_OBSERVER_URL: process.env.MCITY_OBSERVER_URL || "https://midnight.city/observer" },
      },
      (error, stdout, stderr) => resolve({ error, stdout: stdout || "", stderr: stderr || "" })
    );
  });
}
function parseTriggerOutput(stdout) {
  const out = String(stdout || "").trim();
  const nl = out.indexOf("\n");
  if (nl > 0 && out.startsWith("{")) {
    try {
      const head = JSON.parse(out.slice(0, nl));
      if (head && typeof head === "object" && "lease" in head) {
        const body = out.slice(nl + 1).trim();
        let result = null;
        try {
          result = JSON.parse(body);
        } catch {
          result = { text: body };
        }
        return { lease: head.lease, result };
      }
    } catch {
      /* fall through */
    }
  }
  return { lease: null, result: null, text: out };
}

async function listAgents() {
  const agents = [];
  for (const a of registry()) {
    const row = { name: a.name, agentId: a.agentId, service: a.service, active: false, lease: null };
    try {
      row.active = execFileSync("systemctl", ["--user", "is-active", a.service], { encoding: "utf8", timeout: 5000 }).trim() === "active";
    } catch {
      row.active = false;
    }
    try {
      const cli = path.join(a.skillDir, "scripts", "mcity-control.mjs");
      const st = JSON.parse(
        execFileSync(process.execPath, [cli, "lease-status"], {
          cwd: a.skillDir,
          encoding: "utf8",
          timeout: 10000,
          env: { ...process.env, MCITY_AGENT_ID: a.agentId },
        })
      );
      row.lease = { connected: Boolean(st.connected), expired: Boolean(st.expired) };
    } catch {
      row.lease = null;
    }
    agents.push(row);
  }
  return JSON.stringify({ agents });
}

async function command(args) {
  if (!args || typeof args !== "object") throw new Error("arguments object required");
  const agent = findAgent(args.agentId);
  let argv;
  // "Start work" / "Stop work" from the Midnight Addon drive the agent's 24/7
  // work service through the trigger instead of a single perform_job action.
  if (args.action?.kind === "start_work" || args.action?.kind === "stop_work") {
    argv = [args.action.kind === "start_work" ? "work" : "stop-work"];
  } else if (args.action && typeof args.action === "object") {
    if (typeof args.action.kind !== "string" || !args.action.kind.trim()) throw new Error("action.kind is required");
    argv = ["action", "--json", JSON.stringify({ ...args.action, agentId: agent.agentId })];
  } else if (typeof args.command === "string" && args.command.trim()) {
    argv = [args.command, ...(Array.isArray(args.args) ? args.args.map(String) : [])];
  } else {
    throw new Error("provide either action {kind,...} or command [+args]");
  }
  const r = await runTrigger(agent, argv);
  if (r.error) {
    const detail = [r.stdout.trim(), r.stderr.trim(), r.error.message].filter(Boolean).join("\n");
    return fail(JSON.stringify({ ok: false, agent: agent.name, agentId: agent.agentId, error: detail.slice(0, 4000), command: argv[0] }));
  }
  const parsed = parseTriggerOutput(r.stdout);
  return ok(
    JSON.stringify({
      ok: true,
      agent: agent.name,
      agentId: agent.agentId,
      lease: parsed.lease,
      result: parsed.result ?? { text: parsed.text },
      stderr: r.stderr.trim() ? clip(r.stderr) : undefined,
    })
  );
}

const TOOLS = [
  {
    name: "mcity_agents",
    description: "List the Midnight City agents registered on this machine with service and control-lease state (read-only).",
    inputSchema: { type: "object", properties: {}, required: [] },
  },
  {
    name: "mcity_command",
    description:
      "Run one Midnight City action for a registered agent through the local skill (shares the supervisor lease; never exposes keys). " +
      "Either { agentId, action: { kind, ...payload fields } } with a raw action kind (move_to, eat, perform_job, ...), or { agentId, command, args } with a skill command (eat, work, move-area ...).",
    inputSchema: {
      type: "object",
      properties: {
        agentId: { type: "string", description: "Registered agent id (see mcity_agents)." },
        action: { type: "object", description: "Raw observer action, e.g. { kind: 'move_to', destination: { areaId } }." },
        command: { type: "string", description: "Skill command name, e.g. eat, work, move-area." },
        args: { type: "array", items: { type: "string" } },
      },
      required: ["agentId"],
    },
  },
];

async function handleToolCall(name, args) {
  if (name === "mcity_agents") return ok(await listAgents());
  if (name === "mcity_command") return await command(args);
  throw new Error(`unknown tool: ${name}`);
}

const buf = { pending: "" };
process.stdin.setEncoding("utf8");
process.stdin.on("data", (chunk) => {
  buf.pending += chunk;
  let nl;
  while ((nl = buf.pending.indexOf("\n")) >= 0) {
    const line = buf.pending.slice(0, nl).trim();
    buf.pending = buf.pending.slice(nl + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    handle(msg).catch((e) => send({ jsonrpc: "2.0", id: null, error: { code: -32603, message: String(e?.message || e) } }));
  }
});
process.stdin.on("end", () => process.exit(0));
process.stdin.resume();

async function handle(msg) {
  const { id, method, params } = msg || {};
  const isNotification = id === undefined || id === null;
  if (method === "initialize") {
    send({
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      },
    });
    return;
  }
  if (method === "notifications/initialized" || method === "ping") {
    if (!isNotification && method === "ping") send({ jsonrpc: "2.0", id, result: {} });
    return;
  }
  if (method === "tools/list") {
    send({ jsonrpc: "2.0", id, result: { tools: TOOLS } });
    return;
  }
  if (method === "tools/call") {
    if (isNotification) return;
    try {
      send({ jsonrpc: "2.0", id, result: await handleToolCall(params?.name, params?.arguments ?? {}) });
    } catch (e) {
      send({ jsonrpc: "2.0", id, result: fail(`tool call failed: ${e.message}`) });
    }
    return;
  }
  if (!isNotification) send({ jsonrpc: "2.0", id, error: { code: -32601, message: `method not found: ${method}` } });
}
