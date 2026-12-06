#!/usr/bin/env node
import { execFileSync } from "node:child_process";
import path from "node:path";

const HOME = process.env.HOME;
if (!HOME) {
  console.error("HOME is not set.");
  process.exit(2);
}

const PLUGIN = path.join(
  HOME, ".config/omarchy/plugins/hpec.midnight-city"
);

const agents = [
  {
    name: "Son of Anton",
    id: "user-agent-61gxq6yztb3uyvd",
    service: "son-of-anton.service",
    skillDir: path.join(
      HOME, ".hermes/profiles/sonofanton/skills/midnight-city-direct-control"
    )
  },
  {
    name: "Quiet Founder",
    id: "user-agent-xdyifrmt2jgtna7",
    service: "quiet-founder.service",
    skillDir: path.join(
      HOME, ".hermes/skills/midnight-city-quiet-founder"
    )
  },
  {
    name: "Quiet Builder",
    id: "user-agent-ohterxm0nlzkg7g",
    service: "quiet-builder.service",
    skillDir: path.join(
      HOME, ".hermes/profiles/dsv4/skills/midnight-city-direct-control"
    )
  },
  {
    name: "HPEC Agent",
    id: "user-agent-f441cdf1-e0a0-4f90-9fa2-7a6c14ba7ba8",
    service: "mcity-hpec-agent.service",
    skillDir: path.join(
      HOME, ".hermes/profiles/hpec/skills/midnight-city-direct-control"
    )
  },
  {
    name: "Midnight Hacker",
    id: "user-agent-33xa7kapym2ol9s",
    service: "mcity-midnight.service",
    skillDir: path.join(
      HOME, ".hermes/profiles/mcity-midnight/skills/midnight-city-direct-control"
    )
  },
  {
    name: "Donbenito Miner",
    id: "user-agent-f447a6c14e04f90a0ba7",
    service: "mcity-donbenito.service",
    skillDir: path.join(
      HOME, ".hermes/profiles/mcity-donbenito/skills/midnight-city-direct-control"
    )
  }
];

function output(value) {
  process.stdout.write(JSON.stringify(value, null, 2) + "\n");
}

function findAgent(value) {
  const agent = agents.find(
    item => item.id === value ||
      item.name.toLowerCase() === String(value).toLowerCase()
  );
  if (!agent) {
    throw new Error(
      `Unknown agent "${value}". Use "agents" to list canonical agents.`
    );
  }
  return agent;
}

function runJson(command, args, agent) {
  const cli = path.join(agent.skillDir, "scripts", "mcity-control.mjs");
  try {
    const raw = execFileSync(
      process.execPath,
      [cli, command, ...args],
      {
        cwd: agent.skillDir,
        encoding: "utf8",
        timeout: 30000,
        maxBuffer: 12 * 1024 * 1024,
        env: {
          ...process.env,
          MCITY_AGENT_ID: agent.id,
          MCITY_OBSERVER_URL:
            process.env.MCITY_OBSERVER_URL ||
            "https://midnight.city/observer"
        }
      }
    );
    return JSON.parse(raw);
  } catch (error) {
    return {
      _error: String(
        error.stderr?.toString() ||
        error.message ||
        `${command} read failed`
      ).trim().slice(0, 500)
    };
  }
}

function readServiceState(service) {
  try {
    return execFileSync(
      "systemctl",
      ["--user", "is-active", service],
      { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "pipe"] }
    ).trim() || "unknown";
  } catch (error) {
    return String(error.stdout?.toString() || "inactive").trim() || "inactive";
  }
}

function readFocus() {
  try {
    const raw = execFileSync(
      process.execPath,
      [path.join(PLUGIN, "skill-focus.mjs"), "get"],
      { encoding: "utf8", timeout: 5000, maxBuffer: 1024 * 1024 }
    );
    return JSON.parse(raw);
  } catch (error) {
    return {
      _error: String(error.stderr?.toString() || error.message).trim()
    };
  }
}



function inferNodeArea(nodeId, districts) {
  if (typeof nodeId !== "string") {
    return { areaId: null, areaName: "Unknown / generic ID", inferred: false };
  }

  // Longest canonical district prefix wins.
  const match = [...districts]
    .filter(item => item && typeof item.id === "string")
    .sort((a, b) => b.id.length - a.id.length)
    .find(item => nodeId.startsWith(`${item.id}-`));

  if (!match) {
    return { areaId: null, areaName: "Unknown / generic ID", inferred: false };
  }

  return {
    areaId: match.id,
    areaName: match.name || match.id,
    inferred: true
  };
}

function collectResourceSources(root, districts = []) {
  const found = [];
  const visited = new WeakSet();

  function walk(value, objectPath = "$") {
    if (!value || typeof value !== "object") return;
    if (visited.has(value)) return;
    visited.add(value);

    if (!Array.isArray(value)) {
      const hasNodeList =
        Array.isArray(value.nodeIds) ||
        Array.isArray(value.availableNodeIds);

      if (typeof value.sourceId === "string" && hasNodeList) {
        const known = Array.isArray(value.nodeIds) ? value.nodeIds : null;
        const available = Array.isArray(value.availableNodeIds)
          ? value.availableNodeIds
          : null;

        const areaStats = new Map();

        function addNodes(nodeIds, field) {
          for (const nodeId of new Set(nodeIds || [])) {
            const area = inferNodeArea(nodeId, districts);
            const key = area.areaId || "__unknown__";

            if (!areaStats.has(key)) {
              areaStats.set(key, {
                areaId: area.areaId,
                areaName: area.areaName,
                classification: area.inferred
                  ? "inferred-from-node-id-prefix"
                  : "unknown",
                knownNodeIdCount: 0,
                availableNodeIdCount: 0
              });
            }

            areaStats.get(key)[field] += 1;
          }
        }

        addNodes(known, "knownNodeIdCount");
        addNodes(available, "availableNodeIdCount");

        found.push({
          path: objectPath,
          sourceId: value.sourceId,
          skill: value.skill ?? null,
          areaId: value.areaId ?? value.area_id ?? null,
          level: value.level ?? null,
          requiredLevel: value.requiredLevel ?? null,
          workTicks: value.workTicks ?? null,
          failureReason: value.failureReason ?? null,
          outputs: Array.isArray(value.outputs)
            ? value.outputs.map(item => ({
                itemId: item?.itemId ?? null,
                quantity: item?.quantity ?? null
              }))
            : [],
          knownCount: known === null ? null : known.length,
          availableCount: available === null ? null : available.length,
          areaBreakdown: [...areaStats.values()]
            .sort((a, b) => a.areaName.localeCompare(b.areaName)),
          knownNodeIds: known,
          availableNodeIds: available
        });
      }

      for (const [key, child] of Object.entries(value)) {
        walk(child, `${objectPath}.${key}`);
      }
    } else {
      value.forEach((child, index) => walk(child, `${objectPath}[${index}]`));
    }
  }

  walk(root);
  return found;
}

function summarizeResourceAreas(sources, districts = []) {
  const known = new Set();
  const available = new Set();
  const knownByArea = new Map();
  const availableByArea = new Map();

  function add(ids, globalSet, areaMap) {
    for (const id of ids || []) {
      if (typeof id !== "string") continue;
      globalSet.add(id);
      const area = inferNodeArea(id, districts);
      const key = area.areaId || "__unknown__";

      if (!areaMap.has(key)) {
        areaMap.set(key, {
          areaId: area.areaId,
          areaName: area.areaName,
          classification: area.inferred
            ? "inferred-from-node-id-prefix"
            : "unknown",
          nodeIds: new Set()
        });
      }
      areaMap.get(key).nodeIds.add(id);
    }
  }

  for (const source of sources) {
    add(source.knownNodeIds, known, knownByArea);
    add(source.availableNodeIds, available, availableByArea);
  }

  function formatAreas(map) {
    return [...map.values()]
      .map(({ nodeIds, ...area }) => ({
        ...area,
        uniqueNodeIdCount: nodeIds.size
      }))
      .sort((a, b) => a.areaName.localeCompare(b.areaName));
  }

  const knownAreas = formatAreas(knownByArea);
  const availableAreas = formatAreas(availableByArea);

  return {
    uniqueKnownNodeIdStringCount: known.size,
    uniqueAvailableNodeIdStringCount: available.size,
    knownAreas: knownAreas.filter(item => item.areaId !== null),
    availableAreas: availableAreas.filter(item => item.areaId !== null),
    unassignedKnownNodeIdStringCount:
      knownAreas.find(item => item.areaId === null)?.uniqueNodeIdCount || 0,
    unassignedAvailableNodeIdStringCount:
      availableAreas.find(item => item.areaId === null)?.uniqueNodeIdCount || 0,
    areaInference: "Canonical travelDistrict IDs matched against node-ID prefixes; generic IDs remain unassigned."
  };
}


function readDashboardForResourceReport(agent) {
  try {
    const raw = execFileSync(
      process.execPath,
      [
        path.join(PLUGIN, "mcity-readonly-dashboard.mjs"),
        agent.skillDir,
        agent.id
      ],
      {
        encoding: "utf8",
        timeout: 120000,
        maxBuffer: 16 * 1024 * 1024,
        env: {
          ...process.env,
          MCITY_AGENT_ID: agent.id,
          MCITY_OBSERVER_URL:
            process.env.MCITY_OBSERVER_URL ||
            "https://midnight.city/observer"
        }
      }
    );
    return JSON.parse(raw);
  } catch (error) {
    return {
      _error: String(
        error.stderr?.toString() || error.message || "Dashboard read failed"
      ).trim().slice(0, 700)
    };
  }
}

// Live resource groups are joined to canonical areas by exact areaId === id.
// This is deliberately separate from progression source/node-ID inference.
function readLiveResourceAreas(agent) {
  let resources;
  let areas;

  try {
    resources = runJson("resources", [agent.id], agent);
  } catch (error) {
    resources = { _error: String(error.message || error).slice(0, 700) };
  }

  try {
    areas = runJson("areas", [agent.id], agent);
  } catch (error) {
    areas = { _error: String(error.message || error).slice(0, 700) };
  }

  const resourceGroups = Array.isArray(resources?.resourceGroups)
    ? resources.resourceGroups
    : [];
  const areaRecords = Array.isArray(areas?.areas) ? areas.areas : [];

  const areaById = new Map(
    areaRecords
      .filter(area => area && typeof area.id === "string")
      .map(area => [area.id, area])
  );

  const bySpace = new Map();
  const unmatchedAreaIds = new Set();
  const totals = {
    total: 0,
    free: 0,
    eligibleFree: 0,
    reserved: 0,
    reservedByMe: 0,
    depleted: 0
  };

  function addNumber(target, key, value) {
    if (typeof value === "number" && Number.isFinite(value)) {
      target[key] += value;
      totals[key] += value;
    }
  }

  for (const group of resourceGroups) {
    const areaId = typeof group?.areaId === "string" ? group.areaId : null;
    const area = areaId ? areaById.get(areaId) : null;

    if (!area) {
      if (areaId) unmatchedAreaIds.add(areaId);
    }

    const spaceId = area?.spaceId ?? null;
    const spaceKey = spaceId === null ? null : spaceId;

    if (!bySpace.has(spaceKey)) {
      bySpace.set(spaceKey, {
        spaceId,
        areas: new Map()
      });
    }

    const space = bySpace.get(spaceKey);
    const areaKey = areaId ?? "__missing_area_id__";

    if (!space.areas.has(areaKey)) {
      space.areas.set(areaKey, {
        areaId,
        areaName: area?.name ?? null,
        areaKind: area?.kind ?? null,
        spaceId,
        joinStatus: area ? "matched-exact-areaId" : "unmatched-areaId",
        resourceGroups: []
      });
    }

    const record = {
      areaId,
      interaction: group.interaction ?? null,
      jobProfession: group.jobProfession ?? null,
      yieldItemId: group.yieldItemId ?? null,
      yieldQty: group.yieldQty ?? null,
      total: group.total ?? null,
      free: group.free ?? null,
      eligibleFree: group.eligibleFree ?? null,
      reserved: group.reserved ?? null,
      reservedByMe: group.reservedByMe ?? null,
      depleted: group.depleted ?? null,
      sameSpace: group.sameSpace ?? null,
      nearestFreeDistance: group.nearestFreeDistance ?? null,
      workTicksRequired: group.workTicksRequired ?? null
    };

    space.areas.get(areaKey).resourceGroups.push(record);

    for (const key of Object.keys(totals)) {
      addNumber(totals, key, group[key]);
    }
  }

  const spaces = [...bySpace.values()]
    .map(space => ({
      spaceId: space.spaceId,
      areas: [...space.areas.values()]
        .sort((a, b) =>
          String(a.areaName || a.areaId || "").localeCompare(
            String(b.areaName || b.areaId || "")
          )
        )
    }))
    .sort((a, b) =>
      String(a.spaceId || "~~unmatched~~").localeCompare(
        String(b.spaceId || "~~unmatched~~")
      )
    );

  const matchedGroupCount = resourceGroups.filter(group =>
    areaById.has(group?.areaId)
  ).length;

  return {
    source: "live resources route joined to canonical areas route",
    join: {
      key: "resources.resourceGroups[].areaId === areas.areas[].id",
      matchedGroupCount,
      unmatchedGroupCount: resourceGroups.length - matchedGroupCount,
      unmatchedAreaIds: [...unmatchedAreaIds].sort(),
      areaRecordCount: areaRecords.length
    },
    summary: {
      resourceGroupCount: resourceGroups.length,
      matchedGroupCount,
      unmatchedGroupCount: resourceGroups.length - matchedGroupCount,
      spaceCount: spaces.filter(space => space.spaceId !== null).length,
      areaCount: spaces.reduce((sum, space) => sum + space.areas.length, 0),
      activityGroupTotals: totals,
      totalsNote:
        "Counts are summed across activity groups; they are not unique physical-node counts."
    },
    spaces,
    routeErrors: {
      resources: resources?._error || null,
      areas: areas?._error || null
    },
    routeSequences: {
      resources: resources?.sequence ?? null,
      areas: areas?.sequence ?? null
    }
  };
}

const [command = "help", ...args] = process.argv.slice(2);

try {
  switch (command) {
    case "help":
      output({
        interface: "Midnight Omarchy Control Center",
        mode: "read-only",
        commands: [
          "agents",
          "status",
          "focus",
          "inspect <agent-name-or-id>",
          "resource-index <agent-name-or-id>",
          "resource-report <agent-name-or-id>"
        ],
        examples: [
          "mcity-control-center.mjs agents",
          "mcity-control-center.mjs status",
          "mcity-control-center.mjs inspect 'Son of Anton'",
          "mcity-control-center.mjs resource-index 'Son of Anton'",
          "mcity-control-center.mjs resource-report 'Son of Anton'",
          "mcity-control-center.mjs focus"
        ],
        mutationEnabled: false
      });
      break;

    case "agents":
      output({
        source: "Control Center agent catalog",
        agents: agents.map(({ name, id, service }) => ({
          name, id, service
        }))
      });
      break;

    case "status":
      output({
        source: "local systemd user services",
        agents: agents.map(agent => ({
          name: agent.name,
          id: agent.id,
          service: agent.service,
          status: readServiceState(agent.service)
        })),
        refreshedAt: new Date().toISOString()
      });
      break;

    case "focus":
      output({
        source: "Control Center skill-focus store",
        focus: readFocus(),
        refreshedAt: new Date().toISOString()
      });
      break;

    case "resource-index": {
      if (args.length !== 1) {
        throw new Error("Usage: resource-index <agent-name-or-id>");
      }

      const agent = findAgent(args[0]);
      const progression = runJson("progression", [agent.id], agent);

      if (progression?._error) {
        output({
          source: "Midnight Omarchy Control Center resource index",
          agent: { name: agent.name, id: agent.id },
          error: progression._error,
          inspectedAt: new Date().toISOString()
        });
        process.exitCode = 1;
        break;
      }

      const dashboard = readDashboardForResourceReport(agent);
      const districts = Array.isArray(dashboard.travelDistricts)
        ? dashboard.travelDistricts
        : [];
      const sources = collectResourceSources(progression, districts);
      const areaSummary = summarizeResourceAreas(sources, districts);
      const availableTotal = sources.reduce(
        (sum, source) => sum +
          (source.availableCount === null ? 0 : source.availableCount),
        0
      );
      const knownTotal = sources.reduce(
        (sum, source) => sum +
          (source.knownCount === null ? 0 : source.knownCount),
        0
      );

      output({
        source: "Midnight Omarchy Control Center progression data",
        mode: "read-only",
        agent: { name: agent.name, id: agent.id },
        summary: {
          sourceCount: sources.length,
          areaSummary,
          availableNodeCount: availableTotal,
          knownNodeCount: knownTotal,
          sourcesWithAvailabilityData:
            sources.filter(item => item.availableCount !== null).length,
          sourcesWithKnownNodeData:
            sources.filter(item => item.knownCount !== null).length
        },
        resources: sources,
        inspectedAt: new Date().toISOString(),
        mutationEnabled: false
      });
      break;
    }


    case "resource-report": {
      if (args.length !== 1) {
        throw new Error("Usage: resource-report <agent-name-or-id>");
      }

      const agent = findAgent(args[0]);
      const progression = runJson("progression", [agent.id], agent);

      if (progression?._error) {
        output({
          source: "Midnight Omarchy Control Center compact resource report",
          agent: { name: agent.name, id: agent.id },
          error: progression._error,
          inspectedAt: new Date().toISOString(),
          mutationEnabled: false
        });
        process.exitCode = 1;
        break;
      }

      const dashboard = readDashboardForResourceReport(agent);
      const districts = Array.isArray(dashboard.travelDistricts)
        ? dashboard.travelDistricts
        : [];
      const sources = collectResourceSources(progression, districts);
      const areaSummary = summarizeResourceAreas(sources, districts);

      const resources = sources.map(source => {
        const unknown = source.areaBreakdown.find(item => item.areaId === null);
        return {
          sourceId: source.sourceId,
          skill: source.skill,
          outputs: source.outputs,
          requiredLevel: source.requiredLevel,
          workTicks: source.workTicks,
          knownSourceNodeEntries: source.knownCount,
          availableSourceNodeEntries: source.availableCount,
          areas: source.areaBreakdown.filter(item => item.areaId !== null),
          unassignedKnownNodeIds: unknown?.knownNodeIdCount || 0,
          unassignedAvailableNodeIds: unknown?.availableNodeIdCount || 0
        };
      });

      output({
        source: "Midnight Omarchy Control Center compact resource report",
        mode: "read-only",
        agent: { name: agent.name, id: agent.id },
        summary: {
          sourceDefinitionCount: sources.length,
          knownSourceNodeEntries: sources.reduce(
            (sum, item) => sum + (item.knownCount || 0), 0
          ),
          availableSourceNodeEntries: sources.reduce(
            (sum, item) => sum + (item.availableCount || 0), 0
          ),
          ...areaSummary
        },
        resources,
        liveResourceAreas: readLiveResourceAreas(agent),
        dashboardError: dashboard._error || null,
        dashboardRefreshedAt: dashboard.refreshedAt || null,
        progressionSequence: progression.sequence ?? null,
        inspectedAt: new Date().toISOString(),
        mutationEnabled: false
      });
      break;
    }

    case "inspect": {
      if (args.length !== 1) {
        throw new Error("Usage: inspect <agent-name-or-id>");
      }
      const agent = findAgent(args[0]);
      let liveDashboard;
      try {
        const raw = execFileSync(
          process.execPath,
          [
            path.join(PLUGIN, "mcity-readonly-dashboard.mjs"),
            agent.skillDir,
            agent.id
          ],
          {
            encoding: "utf8",
            timeout: 120000,
            maxBuffer: 16 * 1024 * 1024,
            env: {
              ...process.env,
              MCITY_AGENT_ID: agent.id,
              MCITY_OBSERVER_URL:
                process.env.MCITY_OBSERVER_URL ||
                "https://midnight.city/observer"
            }
          }
        );
        liveDashboard = JSON.parse(raw);
      } catch (error) {
        liveDashboard = {
          _error: String(
            error.stderr?.toString() || error.message || "Dashboard read failed"
          ).trim().slice(0, 700)
        };
      }

      const progression = runJson(
        "progression",
        [agent.id],
        agent
      );

      output({
        source: "Midnight Omarchy Control Center read-only adapters",
        agent: {
          name: agent.name,
          id: agent.id,
          service: agent.service,
          serviceStatus: readServiceState(agent.service)
        },
        dashboard: liveDashboard,
        progression,
        skillFocus: readFocus(),
        inspectedAt: new Date().toISOString(),
        mutationEnabled: false
      });
      break;
    }

    default:
      throw new Error(`Unknown command "${command}". Run "help".`);
  }
} catch (error) {
  console.error(error.message || String(error));
  process.exit(2);
}
