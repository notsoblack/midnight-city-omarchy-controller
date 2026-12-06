#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import os from "node:os";

const file = path.join(
  os.homedir(),
  ".local", "state", "hpec-midnight-city", "skill-focus.json"
);

const agents = new Set([
  "user-agent-61gxq6yztb3uyvd",
  "user-agent-xdyifrmt2jgtna7",
  "user-agent-ohterxm0nlzkg7g",
  "user-agent-f441cdf1-e0a0-4f90-9fa2-7a6c14ba7ba8",
  "user-agent-33xa7kapym2ol9s",
  "user-agent-f447a6c14e04f90a0ba7"
]);

const skills = new Set([
  "woodcutting", "mining", "hacking", "smithing", "crafting",
  "fishing", "farming", "scavenging", "cooking", "chemistry",
  "energy", "engineering", "agility", "infiltration", "combat",
  "defence", "ranged", "vitality", "bounty_hunting"
]);

function read() {
  if (!fs.existsSync(file)) return {};
  const value = JSON.parse(fs.readFileSync(file, "utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error("Focus file has an invalid structure; refusing to overwrite it.");
  }
  return value;
}

const command = process.argv[2];

try {
  if (command === "get") {
    process.stdout.write(JSON.stringify(read()));
  } else if (command === "set") {
    const agentId = process.argv[3];
    const skill = process.argv[4];

    if (!agents.has(agentId)) throw new Error("Unknown agent.");
    if (!skills.has(skill)) throw new Error("Unknown skill.");

    const data = read();
    data[agentId] = skill;

    fs.mkdirSync(path.dirname(file), { recursive: true });
    const temporary = file + ".tmp";
    fs.writeFileSync(temporary, JSON.stringify(data, null, 2) + "\n", {
      mode: 0o600
    });
    fs.renameSync(temporary, file);

    process.stdout.write(JSON.stringify(data));
  } else {
    throw new Error("Usage: skill-focus.mjs get | set <agentId> <skill>");
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
