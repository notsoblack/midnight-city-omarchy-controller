#!/usr/bin/env node
// Engineer pass for one Midnight City agent: train Engineering by crafting, keep
// owned plots leased, and install on vacant plots when a budget allows.
//
// Dry-run by default: it reads live state and prints what it would do. Pass
// --live to act. Nothing is spent unless a budget flag allows it:
//   --max-upkeep <crystals/pass>   renewals of owned plots (default 0 = none)
//   --install-budget <plots>      new installations at 1,000,000 crystals each (default 0)
// Crafting is the only live action without a budget: it consumes gathered inputs.
import { spawnSync } from "node:child_process";
import os from "node:os";
import path from "node:path";

const USAGE = "usage: mcity-engineer.mjs --agent <id> --skill <dir> [--live] [--max-upkeep <crystals/day>] [--install-budget <plots>] [--max-batches <n>] [--loop] [--every <minutes>]";

function parseArgs(argv) {
  const out = { live: false, upkeep: 0, installs: 0, maxBatches: 5, loop: false, every: 30 };
  const flags = new Set(["--live", "--loop"]);
  for (let i = 0; i < argv.length; i += 1) {
    const value = argv[i + 1];
    if (argv[i] === "--agent" && value) out.agent = value;
    else if (argv[i] === "--skill" && value) out.skill = path.resolve(value);
    else if (argv[i] === "--live") out.live = true;
    else if (argv[i] === "--max-upkeep" && value) out.upkeep = Number(value);
    else if (argv[i] === "--install-budget" && value) out.installs = Number(value);
    else if (argv[i] === "--max-batches" && value) out.maxBatches = Number(value);
    else if (argv[i] === "--loop") out.loop = true;
    else if (argv[i] === "--every" && value) out.every = Number(value);
    else if (argv[i] === "--help" || argv[i] === "-h") return process.stdout.write(USAGE + "\n");
    else throw new Error(`unknown argument ${argv[i]}\n${USAGE}`);
    if (!flags.has(argv[i])) i += 1; // skip the value consumed above
  }
  if (!out.agent || !out.skill) throw new Error(`--agent and --skill are required\n${USAGE}`);
  for (const key of ["upkeep", "installs", "maxBatches", "every"]) {
    if (!Number.isFinite(out[key]) || out[key] < 0) throw new Error(`invalid value for ${key}\n${USAGE}`);
  }
  return out;
}

function log(msg) {
  process.stdout.write(`[${new Date().toISOString().slice(11, 19)}] ${msg}\n`);
}

const HOUR = 3600000;
const DAY = 24 * HOUR;

function createCli(skill, agent) {
  const cli = path.join(skill, "scripts", "mcity-control.mjs");
  const env = { ...process.env, MCITY_AGENT_ID: agent };
  const call = (argv, timeout = 60000) => {
    const r = spawnSync(process.execPath, [cli, ...argv], { cwd: skill, env, encoding: "utf8", timeout, maxBuffer: 16 * 1024 * 1024 });
    try { return JSON.parse(r.stdout || ""); } catch { return { _error: true, reason: (r.stderr || r.stdout || "").trim().slice(0, 200) }; }
  };
  return { call };
}

// What the server actually did with an action: "submitted" alone only means the
// request was sent, not that the action completed.
function describeOutcome(outcome) {
  if (outcome?._error) return `error ${JSON.stringify(outcome).slice(0, 160)}`;
  if (outcome?.submitted !== true) return `rejected ${JSON.stringify(outcome).slice(0, 160)}`;
  const result = outcome.outcome ?? null;
  if (!result) return "submitted, no outcome";
  return `submitted, ${result.status ?? "no status"}${result.confirmed === true ? " (confirmed)" : ""}${result.reason ? `: ${String(result.reason).slice(0, 140)}` : ""}`;
}

// One pass. Returns a short summary line for the log.
function engineerPass({ agent, skill, live, upkeep, installs, maxBatches }, cli) {
  const spent = { upkeep: 0, installs: 0 };
  const progression = cli.call(["progression", agent]);
  const caps = progression.capabilities;
  if (!caps) throw new Error(`progression failed: ${JSON.stringify(progression).slice(0, 200)}`);
  const mode = live ? "live" : "dry-run";

  // 1. Train Engineering: craft every engineering recipe that is craftable now.
  const engineering = (caps.recipes || []).filter((r) => r.skill === "engineering");
  const craftable = engineering.filter((r) => r.failureReason === null && r.craftableBatches > 0);
  const xp = (progression.skills || {}).engineering?.xp ?? "?";
  log(`${mode} | engineering xp=${xp} | engineering recipes unlocked=${engineering.length} craftable=${craftable.map((r) => r.recipeId).join(",") || "none"}`);
  for (const r of craftable) {
    const batches = Math.min(r.craftableBatches, maxBatches);
    if (!live) { log(`would craft ${r.recipeId} x${batches}`); continue; }
    // Another controller (behavior loop or work supervisor) may hold this agent's
    // direct-control lease; re-claim right before acting so the craft is not rejected.
    cli.call(["connect", agent], 45000);
    const outcome = cli.call(["craft", r.recipeId, String(batches)], 90000);
    log(`craft ${r.recipeId} x${batches} -> ${describeOutcome(outcome)}`);
  }

  // 2. Plots: renew owned ones that run out within 24h, install on vacant ones.
  const sites = caps.constructionSites || [];
  const owned = sites.filter((s) => s.action === "renew_building");
  const expiring = owned.filter((s) => s.paidThroughAtMs !== undefined && s.paidThroughAtMs - Date.now() < DAY);
  log(`${mode} | plots: ${sites.length} listed, ${owned.length} owned, ${expiring.length} expiring within 24h`);
  for (const s of expiring) {
    const cost = s.nextUpkeepCost ?? null;
    if (cost === null) { log(`plot ${s.siteId}: no upkeep cost in state; skipped`); continue; }
    if (spent.upkeep + cost > upkeep) { log(`plot ${s.siteId}: renewal ${cost} exceeds remaining upkeep budget ${upkeep - spent.upkeep}; skipped`); continue; }
    if (!live) { log(`would renew ${s.siteId} for ${cost}`); continue; }
    const outcome = cli.call(["renew-building", s.siteId], 90000);
    const ok = outcome.submitted === true;
    if (ok) spent.upkeep += cost;
    log(`renew ${s.siteId} -> ${ok ? "submitted" : JSON.stringify(outcome).slice(0, 160)}`);
  }
  const vacant = sites.filter((s) => s.action === "install_building" && s.failureReason === null);
  if (spent.installs < installs && vacant.length) {
    const s = vacant[0];
    const cost = s.installCost ?? null;
    if (!live) log(`would install on ${s.siteId}${cost === null ? "" : ` for ${cost}`}`);
    else {
      const outcome = cli.call(["install-building", s.siteId], 90000);
      const ok = outcome.submitted === true;
      if (ok) spent.installs += 1;
      log(`install ${s.siteId} -> ${ok ? "submitted" : JSON.stringify(outcome).slice(0, 160)}`);
    }
  }
  return spent;
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  const cli = createCli(opts.skill, opts.agent);
  do {
    try {
      const claim = cli.call(["connect", opts.agent], 45000);
      if (!claim.connected) log(`claim failed: ${JSON.stringify(claim).slice(0, 160)}`);
      engineerPass(opts, cli);
    } catch (error) {
      log(`error: ${error.message}`);
      process.exitCode = 1;
    }
    if (!opts.loop) break;
    await new Promise((resolve) => setTimeout(resolve, Math.max(opts.every, 1) * 60000));
  } while (opts.loop);
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) main();
