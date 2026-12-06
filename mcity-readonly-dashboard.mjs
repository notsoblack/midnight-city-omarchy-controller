#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import path from "node:path";

const [skillDir, agentId] = process.argv.slice(2);

if (!skillDir || !agentId) {
  console.error("Usage: mcity-readonly-dashboard.mjs <skillDir> <agentId>");
  process.exit(2);
}

const cli = path.join(skillDir, "scripts", "mcity-control.mjs");

function read(command, args = []) {
  try {
    const raw = execFileSync(
      process.execPath,
      [cli, command, ...args],
      {
        cwd: skillDir,
        encoding: "utf8",
        timeout: 25000,
        maxBuffer: 12 * 1024 * 1024,
        env: {
          ...process.env,
          MCITY_AGENT_ID: agentId,
          MCITY_OBSERVER_URL:
            process.env.MCITY_OBSERVER_URL || "https://midnight.city/observer"
        }
      }
    );
    return JSON.parse(raw);
  } catch (error) {
    return {
      _error: String(error.stderr || error.message || "Read failed")
        .trim()
        .slice(0, 240)
    };
  }
}

const context = read("context", [agentId]);
const needs = read("needs", [agentId]);
const inventory = read("inventory", [agentId]);
const resources = read("resources", [agentId]);
const events = read("live-events", [agentId]);
const social = read("social", [agentId]);
const recent = read("recent-events", [agentId]);
const navigation = read("navigation-options", [agentId]);
const areas = read("areas", [agentId]);

const inv = inventory.inventory || {};
const inventoryItems = Object.entries(inv)
  .filter(([, quantity]) => Number(quantity) > 0)
  .sort((a, b) => Number(b[1]) - Number(a[1]))
  .slice(0, 14)
  .map(([item, quantity]) => ({ item, quantity }));

const resourceGroups = Array.isArray(resources.resourceGroups)
  ? resources.resourceGroups.slice(0, 10).map(group => ({
      areaId: group.areaId,
      interaction: group.interaction,
      profession: group.jobProfession,
      yieldItemId: group.yieldItemId,
      yieldQty: group.yieldQty,
      free: group.free,
      reserved: group.reserved,
      depleted: group.depleted,
      total: group.total,
      distance: group.nearestFreeDistance,
      reservedByMe: group.reservedByMe
    }))
  : [];

const liveEvents = Array.isArray(events.liveEvents)
  ? events.liveEvents.slice(0, 6).map(event => ({
      id: event.id || event.eventId,
      name: event.name || event.title || event.eventId || "Live event",
      status: event.status,
      description: event.description
    }))
  : [];

const groups = Array.isArray(social.groups)
  ? social.groups.slice(0, 8).map(group => ({
      name: group.name,
      description: group.description,
      memberCount: group.memberCount,
      groupId: group.groupId
    }))
  : [];

const recentEvents = Array.isArray(recent.recentEvents)
  ? recent.recentEvents.slice(0, 8).map(event => ({
      kind: event.payload?.kind || "event",
      tick: event.tick,
      emittedAt: event.emittedAt,
      summary: event.payload?.activity ||
        event.payload?.itemId ||
        event.payload?.kind ||
        "Activity recorded"
    }))
  : [];

const areaList = Array.isArray(areas.areas)
  ? areas.areas.slice(0, 8).map(area => ({
      name: area.name,
      kind: area.kind,
      distance: area.distance,
      reachableByTeleport: area.reachableByTeleport
    }))
  : [];

const output = {
  agent: context.agent || inventory.agent || {},
  currentSpace: context.currentSpace || navigation.currentSpace || {},
  hunger: needs.hunger || {},
  lastAte: needs.lastAte || null,
  load: inventory.load || {},
  inventoryItems,
  inventoryCount: inventoryItems.length,
  resourceGroups,
  liveEvents,
  groups,
  recentEvents,
  areas: areaList,
  travelDistricts: navigation.travelDistricts || [],
  enterableBuildings: navigation.enterableBuildings || [],
  errors: {
    context: context._error || "",
    needs: needs._error || "",
    inventory: inventory._error || "",
    resources: resources._error || "",
    liveEvents: events._error || "",
    social: social._error || "",
    recentEvents: recent._error || "",
    navigation: navigation._error || "",
    areas: areas._error || ""
  },
  refreshedAt: new Date().toISOString()
};

process.stdout.write(JSON.stringify(output));
