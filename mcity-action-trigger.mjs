#!/usr/bin/env node
import { execFileSync, spawn } from "node:child_process";
import path from "node:path";
import { readFileSync } from "node:fs";

const [skillDir, agentId, command, ...args] = process.argv.slice(2);

const allowed = {
  "work": [0, 1],
  "stop-work": [0, 0],
  "work-status": [0, 0],
  "eat": [0, 0],
  "move-area": [1, 1],
  "move-agent": [1, 1],
  "move-tile": [2, 2],
  "speak": [2, 2],
  "shout": [1, 1],
  "travel-district": [1, 1],
  "enter-building": [1, 1],
  "exit-building": [0, 0],
  "sleep": [1, 2],
  "engage": [2, 3],
  "harvest": [2, 2],
  "gather": [1, 2],
  "craft": [2, 2],
  "equip": [1, 1],
  "unequip": [1, 1],
  "use-item": [1, 1],
  "attack": [2, 2],
  "recover-items": [1, 3],
  "deliver-quest": [1, 1],
  "install-building": [1, 1],
  "renew-building": [1, 1],
  "update-skill": [0, 0],
  "action": [2, 2]
};

function fail(message, code = 2) {
  process.stderr.write(message + "\n");
  process.exit(code);
}

if (!skillDir || !agentId || !command)
  fail("Missing selected agent or command.");

if (!Object.hasOwn(allowed, command))
  fail("This command is not enabled in the Human Control deck: " + command);

const [minArgs, maxArgs] = allowed[command];
if (args.length < minArgs || args.length > maxArgs)
  fail(`Invalid arguments for ${command}: expected ${minArgs}-${maxArgs}, received ${args.length}.`);

if (args.some(value => !value || !value.trim()))
  fail("Empty arguments are not allowed. Complete the required fields.");

const cli = path.join(skillDir, "scripts", "mcity-control.mjs");

function runSkill(args, timeout = 90000) {
  return execFileSync(process.execPath, [cli, ...args], {
    cwd: skillDir,
    encoding: "utf8",
    timeout,
    maxBuffer: 8 * 1024 * 1024,
    env: {
      ...process.env,
      MCITY_AGENT_ID: agentId,
      MCITY_OBSERVER_URL:
        process.env.MCITY_OBSERVER_URL || "https://midnight.city/observer"
    }
  });
}

const workCli = path.join(skillDir, "scripts", "mcity-work.mjs");
const childEnv = {
  ...process.env,
  MCITY_AGENT_ID: agentId,
  MCITY_OBSERVER_URL: process.env.MCITY_OBSERVER_URL || "https://midnight.city/observer"
};
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

function workerStatus() {
  try {
    return JSON.parse(execFileSync(process.execPath, [workCli, "status"], { cwd: skillDir, encoding: "utf8", timeout: 15000, env: childEnv }));
  } catch {
    return null;
  }
}

// "Start work" runs the bundled work worker (mcity-work.mjs) as a detached
// process. It walks the agent to its work area, asks the server to loop
// perform_job, and records XP gained until the duration or "Stop work" ends it.
// --keep-lease: the lease also belongs to a running supervisor service, so the
// worker must not release it on exit.
function startWorker(duration) {
  const child = spawn(process.execPath, [workCli, "run", duration, "--keep-lease"], {
    cwd: skillDir, detached: true, stdio: "ignore", env: childEnv
  });
  child.unref();
  sleepSync(1500);
  for (let i = 0; i < 14; i += 1) {
    const status = workerStatus();
    if (status?.workerAlive && status.pid === child.pid) return status;
    sleepSync(500);
  }
  return workerStatus();
}

function report(leaseMode, worker, status) {
  const out = { lease: leaseMode, worker, ...status };
  process.stdout.write(`${JSON.stringify(out)}\n`);
}

// Agents with a systemd work service run the 24/7 supervisor (mcity-24x7.mjs),
// which owns their lease: it claims the session, clears stale state and runs
// work slices forever. "Start work" starts that service when it is not healthy
// and "Stop work" stops it; the lease is left to the service in both cases.
function workService(agentId) {
  try {
    const registry = JSON.parse(readFileSync(new URL("./mcity-agents.json", import.meta.url), "utf8"));
    const entry = registry.find((item) => item.agentId === agentId);
    return typeof entry?.service === "string" && entry.service ? entry.service : "";
  } catch {
    return "";
  }
}

function serviceState(unit) {
  try {
    return execFileSync("systemctl", ["--user", "is-active", unit], {
      encoding: "utf8", timeout: 15000, stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch (error) {
    return String(error.stdout || "unknown").trim();
  }
}

function serviceAction(action, unit) {
  try {
    execFileSync("systemctl", ["--user", action, unit], { encoding: "utf8", timeout: 130000, stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

// The supervisor service normally holds the agent's lease in a shared lease
// file. When it is not running (no lease file), claim one here so the button
// still executes; a 409 from `connect` means another controller holds it.
function ensureLease() {
  let status = null;
  try {
    status = JSON.parse(runSkill(["lease-status"], 15000));
  } catch {
    status = null;
  }
  if (status?.connected && !status.expired) return "shared";
  try {
    runSkill(["connect", agentId], 30000);
    return "claimed";
  } catch (error) {
    fail(
      [
        error.stdout?.toString().trim(),
        error.stderr?.toString().trim(),
        error.message
      ].filter(Boolean).join("\n").slice(0, 1500)
    );
  }
}

try {
  const unit = workService(agentId);
  const viaService = Boolean(unit) && ["work", "stop-work", "work-status"].includes(command);
  const leaseMode = viaService ? "service" : ensureLease();
  let handled = false;
  if (command === "work-status") {
    const status = workerStatus() ?? {};
    if (unit) status.service = serviceState(unit);
    report(leaseMode, "status", status);
    handled = true;
  } else if (command === "work" && viaService) {
    // The service runs the loop; start it when it is not healthy and let the
    // supervisor claim the lease, clear stale state and begin the next slice.
    if (serviceState(unit) !== "active") serviceAction("restart", unit);
    let status = workerStatus();
    for (let i = 0; i < 90 && !status?.workerAlive; i += 1) {
      sleepSync(1000);
      status = workerStatus();
    }
    report(leaseMode, status?.workerAlive ? "started" : "not_confirmed", { ...(status ?? {}), service: serviceState(unit) });
    handled = true;
  } else if (command === "work") {
    const duration = args[0] ?? "24h";
    let status = workerStatus();
    if (status?.workerAlive) {
      report(leaseMode, "already_running", status);
    } else {
      // A dead worker leaves its state behind; `stop` checks server work and clears it.
      if (status && status.state !== "not_started" && !status.stopConfirmed) {
        try {
          execFileSync(process.execPath, [workCli, "stop"], { cwd: skillDir, encoding: "utf8", timeout: 90000, env: childEnv, stdio: "ignore" });
        } catch { /* the lock belonged to a worker that just exited; start anyway */ }
      }
      status = startWorker(duration);
      report(leaseMode, status?.workerAlive ? "started" : "not_confirmed", status ?? {});
    }
    handled = true;
  } else if (command === "stop-work") {
    // With a service, stopping it ends the current slice gracefully; the checks
    // below then confirm the stop and clear any state a crashed worker left.
    if (viaService) serviceAction("stop", unit);
    const status = workerStatus();
    if (status?.workerAlive || (status && status.state !== "not_started" && !status.stopConfirmed)) {
      const output = execFileSync(process.execPath, [workCli, "stop"], { cwd: skillDir, encoding: "utf8", timeout: 90000, env: childEnv });
      report(leaseMode, "stopping", JSON.parse(output.trim().split("\n").pop()));
      handled = true;
    }
    // No worker state: fall through to the skill's server-work stop.
  }
  if (!handled) {
    const output = runSkill([command, ...args]);
    const trimmed = output.trim();
    process.stdout.write(
      JSON.stringify({ lease: leaseMode }) + "\n" + (trimmed || "Command completed.")
    );
  }
} catch (error) {
  const details = [
    error.stdout?.toString().trim(),
    error.stderr?.toString().trim(),
    error.message
  ].filter(Boolean).join("\n");
  process.stderr.write(details.slice(0, 3000));
  process.exit(typeof error.status === "number" ? error.status : 1);
}
