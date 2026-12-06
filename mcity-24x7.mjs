#!/usr/bin/env node
// mcity-24x7.mjs — persistent 24/7 work for one Midnight City agent.
//
// This is the control loop of the "Son of Anton V6" ore miner, rebuilt on top
// of the midnight-city-direct-control skill scripts so the agent has ONE
// controller: the systemd service below shares its lease file with the
// controller panel and the Midnight Addon instead of competing with them.
//
//   claim session  →  clear stale work  →  work one slice  →  eat / heal  →  repeat
//
// Everything the original loop did is kept: reclaim on lease loss with
// backoff, drift correction, occupied-state backoff and the periodic status
// line are inside the work worker (scripts/mcity-work.mjs). What this
// supervisor adds is what the original could not do alone: it never gives up
// on a transient claim failure, it clears the state a crashed worker leaves
// behind, and it runs the survival behaviors between slices so the agent
// never starves mid-shift.
//
// Usage:
//   node mcity-24x7.mjs [--agent <id>] [--skill <dir>] [--name <label>] [--slice <duration>]
//     --agent  agent id (default: MCITY_AGENT_ID)
//     --skill  skill directory holding scripts/mcity-*.mjs (default: cwd)
//     --slice  one work session before the survival step (default: 4h)
//
// Start/stop:  systemctl --user start|stop <agent>.service  — a SIGTERM
// stops the current slice gracefully and exits 0. It is the backend of
// "Start work" / "Stop work" in MidnightCityPanel.qml and the Midnight Addon.
import { spawn, spawnSync } from "node:child_process";
import { readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import path from "node:path";
import os from "node:os";

const USAGE = "usage: mcity-24x7.mjs [--agent <id>] [--skill <dir>] [--name <label>] [--slice <duration>]";

function parseArgs(argv) {
  const out = { agent: process.env.MCITY_AGENT_ID || "", skill: process.cwd(), name: "", slice: "4h" };
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i + 1];
    if (argv[i] === "--agent" && value) out.agent = value;
    else if (argv[i] === "--skill" && value) out.skill = path.resolve(value);
    else if (argv[i] === "--name" && value) out.name = value;
    else if (argv[i] === "--slice" && value) out.slice = value;
    else if (argv[i] === "--help" || argv[i] === "-h") return process.stdout.write(USAGE + "\n");
    else throw new Error(`unknown argument ${argv[i]}\n${USAGE}`);
    i += 1; // skip the value consumed above
  }
  if (!out.agent) throw new Error("missing agent id (--agent or MCITY_AGENT_ID)");
  out.name = out.name || out.agent.slice(-6);
  return out;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const now = () => new Date().toISOString().slice(11, 19);

// A crashed writer can leave a 0-byte lease file; every client then fails with
// "Unexpected end of JSON input" until the file is gone. An empty lease is
// useless to every controller, so removing it is always safe.
function removeEmptyLeaseFiles() {
  const dir = path.join(os.homedir(), ".midnight-city");
  let removed = 0;
  try {
    for (const name of readdirSync(dir)) {
      if (!name.startsWith("direct-control-lease-") || !name.endsWith(".json")) continue;
      const file = path.join(dir, name);
      if (statSync(file).size === 0) {
        rmSync(file, { force: true });
        removed += 1;
      }
    }
  } catch { /* no state dir yet */ }
  return removed;
}

function processAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
}

// An orphaned worker: its saved work session belongs to a control session that
// no longer exists, so `mcity-work stop` refuses ("control session changed")
// and the dead worker's lock file blocks every new slice. This is what put the
// old units into 4000+ restart loops. Server work is stopped with the current
// session first; then the dead worker's lock is dropped so a fresh slice starts.
function dropDeadWorkerLock(agentId) {
  const dir = path.join(os.homedir(), ".midnight-city");
  try {
    for (const name of readdirSync(dir)) {
      if (!/^work-session-[0-9a-f]{64}\.json$/.test(name)) continue;
      let state;
      try { state = JSON.parse(readFileSync(path.join(dir, name), "utf8")); } catch { continue; }
      if (state?.agentId !== agentId) continue;
      const lockFile = `${path.join(dir, name)}.lock`;
      let lock;
      try { lock = JSON.parse(readFileSync(lockFile, "utf8")); } catch { continue; }
      if (lock.runId !== state.runId || processAlive(lock.pid)) continue;
      rmSync(lockFile, { force: true });
      return true;
    }
  } catch { /* no state dir yet */ }
  return false;
}

async function main() {
  const { agent, skill, name, slice } = parseArgs(process.argv.slice(2));
  const cli = path.join(skill, "scripts", "mcity-control.mjs");
  const workCli = path.join(skill, "scripts", "mcity-work.mjs");
  const behaviorCli = path.join(skill, "scripts", "mcity-behavior.mjs");
  const childEnv = {
    ...process.env,
    MCITY_AGENT_ID: agent,
    MCITY_OBSERVER_URL: process.env.MCITY_OBSERVER_URL || "https://midnight.city/observer"
  };
  const log = (message) => console.log(`[${now()}] ${message}`);
  let stopping = false;
  let child = null;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    log("Stop requested. Finishing the current action...");
    if (child && child.exitCode === null) child.kill("SIGTERM");
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);

  const run = (file, argv, timeout = 60000) =>
    spawnSync(process.execPath, [file, ...argv], { cwd: skill, encoding: "utf8", timeout, env: childEnv, maxBuffer: 8 * 1024 * 1024 });
  const brief = (result) => [result.stderr, result.stdout].filter(Boolean).join(" ").replace(/\s+/g, " ").trim().slice(0, 240);
  const workerStatus = () => {
    const result = run(workCli, ["status"], 20000);
    try { return JSON.parse(result.stdout); } catch { return null; }
  };

  // Runs one child to completion, echoing its output into the journal.
  async function runLive(file, argv) {
    child = spawn(process.execPath, [file, ...argv], { cwd: skill, env: childEnv, stdio: ["ignore", "pipe", "pipe"] });
    child.stdout.on("data", (data) => String(data).trim().split("\n").forEach((line) => line && console.log(`  ${String(line).slice(0, 300)}`)));
    child.stderr.on("data", (data) => String(data).trim().split("\n").forEach((line) => line && console.log(`  ! ${String(line).slice(0, 300)}`)));
    const code = await new Promise((resolve) => child.on("exit", resolve));
    child = null;
    return code;
  }

  log(`Son of Anton V6 loop | ${name} | agent=${agent} | slice=${slice} | skill=${skill}`);
  let backoff = 5;
  let slices = 0;

  while (!stopping) {
    // 1. Claim session (V6 claim_session). Transient claim failures were the
    //    main cause of the old crash loops; back off and retry instead of exit.
    let claim = run(cli, ["connect", agent], 45000);
    if (claim.status !== 0 && /JSON|Unexpected end/i.test(brief(claim))) {
      const removed = removeEmptyLeaseFiles();
      if (removed) log(`Removed ${removed} empty lease file(s); claiming again`);
      claim = run(cli, ["connect", agent], 45000);
    }
    if (claim.status !== 0) {
      log(`Claim failed: ${brief(claim) || `exit ${claim.status}`} | retry in ${backoff}s`);
      await sleep(backoff * 1000);
      backoff = Math.min(backoff * 2, 60);
      continue;
    }
    backoff = 5;

    // 2. Clear the state a crashed previous worker left behind, so the next
    //    run never stalls on "previous worker exited".
    if (workerStatus()?.state === "worker_exited") {
      log("Previous worker exited; clearing its state");
      const stop = run(workCli, ["stop"], 95000);
      if (stop.status !== 0 && /control session changed/i.test(brief(stop))) {
        const serverStop = run(cli, ["stop-work"], 60000);
        log(`Orphaned work session: server stop-work -> ${brief(serverStop) || "ok"}`);
        if (dropDeadWorkerLock(agent)) log("Removed the dead worker's lock");
      }
    }

    // 3. Work one slice. Reclaim on lease loss, drift correction and the
    //    occupied backoff are handled inside the worker.
    slices += 1;
    const startedAt = Date.now();
    log(`Slice ${slices} starting (${slice})`);
    const code = await runLive(workCli, ["run", slice, "--keep-lease"]);
    const ranMs = Date.now() - startedAt;
    const status = workerStatus();
    const xp = status?.xpGained ? JSON.stringify(status.xpGained) : "{}";
    log(`Slice ${slices} ended | exit=${code} | ran=${Math.round(ranMs / 1000)}s | state=${status?.state ?? "?"} | reason=${status?.reason ?? "-"} | xp=${xp}`);
    if (stopping) break;

    // 4. Survive (not in the original loop). Only after a real slice and
    //    outside any work session, so eating never interrupts a job.
    if (ranMs >= 10 * 60 * 1000) {
      log("Survival step: eat when hungry, heal when hurt");
      await runLive(behaviorCli, ["run", '[{"name":"eat-when-hungry","params":{}},{"name":"heal-when-hurt","params":{}}]', "3m"]);
    } else {
      await sleep(5000);
    }
  }
  log("Shutdown.");
  process.exit(0);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
