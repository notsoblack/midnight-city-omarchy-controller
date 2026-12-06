import QtQuick
import QtQuick.Controls
import Quickshell
import Quickshell.Io
import qs.Commons
import qs.Ui

Panel {
  id: root
  readonly property string homeDir: Quickshell.env("HOME") ?? ""
  readonly property string pluginDir: homeDir + "/.config/omarchy/plugins/hpec.midnight-city"
  moduleName: "hpec.midnight-city"
  ipcTarget: "hpec.midnight-city"
  manageIpc: false

  property var agents: [
    { name: "Son of Anton", service: "son-of-anton.service", status: "checking",
      agentId: "user-agent-61gxq6yztb3uyvd",
      skillDir: homeDir + "/.hermes/skills/midnight-city-direct-control" },
    { name: "Quiet Founder", service: "quiet-founder.service", status: "checking",
      agentId: "user-agent-xdyifrmt2jgtna7",
      skillDir: homeDir + "/.hermes/skills/midnight-city-quiet-founder" },
    { name: "Quiet Builder", service: "quiet-builder.service", status: "checking",
      agentId: "user-agent-ohterxm0nlzkg7g",
      skillDir: homeDir + "/.hermes/profiles/dsv4/skills/midnight-city-direct-control" },
    { name: "HPEC Agent", service: "mcity-hpec-agent.service", status: "checking",
      agentId: "user-agent-f441cdf1-e0a0-4f90-9fa2-7a6c14ba7ba8",
      skillDir: homeDir + "/.hermes/profiles/hpec/skills/midnight-city-direct-control" },
    { name: "Midnight Hacker", service: "mcity-midnight.service", status: "checking",
      agentId: "user-agent-33xa7kapym2ol9s",
      skillDir: homeDir + "/.hermes/profiles/mcity-midnight/skills/midnight-city-direct-control" },
    { name: "Donbenito Miner", service: "mcity-donbenito.service", status: "checking",
      agentId: "user-agent-f447a6c14e04f90a0ba7",
      skillDir: homeDir + "/.hermes/profiles/mcity-donbenito/skills/midnight-city-direct-control" }
  ]

  property var progression: ({
    professionRank: 0,
    health: { health: 0, maxHealth: 100 },
    skills: [],
    capabilities: [],
    sources: [],
    recipes: [],
    constructionSites: [],
    agent: {},
    quests: 0
  })
  property var treasury: []
  property int treasurySenderIndex: 0
  property int treasuryRecipientIndex: 1
  property string transferAmount: "1"
  property string treasuryResult: "Loading agent balances..."
  property string managerActionSpec: ""
  property string managerActionLabel: ""
  property string managerActionResult: ""
  property bool managerActionPending: false

  property string activationService: ""
  property string activationName: ""
  property string activationResult: "Agent controls ready."
  property bool activationBusy: false

  property int selectedAgentIndex: 0
  property int selectedActionIndex: 0
  property int selectedCommandIndex: 0
  property bool pendingAction: false
  property var pendingActionSnapshot: null
  property var managerActionSnapshot: null
  property string progressionRequestAgentId: ""
  property string progressionResult: "Progression data not loaded yet."
  property string dashboardRequestAgentId: ""

  property var controlActions: [
    {label:"Start work", command:"work", fields:0},
    {label:"Stop work", command:"stop-work", fields:0},
    {label:"Work status", command:"work-status", fields:0},
    {label:"Eat", command:"eat", fields:0},
    {label:"Move to area", command:"move-area", fields:1},
    {label:"Move to agent", command:"move-agent", fields:1},
    {label:"Move to tile", command:"move-tile", fields:2},
    {label:"Speak to agent", command:"speak", fields:2},
    {label:"Shout message", command:"shout", fields:1},
    {label:"Travel district", command:"travel-district", fields:1},
    {label:"Enter building", command:"enter-building", fields:1},
    {label:"Exit building", command:"exit-building", fields:0},
    {label:"Sleep", command:"sleep", fields:2},
    {label:"Engage activity", command:"engage", fields:3},
    {label:"Harvest", command:"harvest", fields:2},
    {label:"Gather resource", command:"gather", fields:2},
    {label:"Craft recipe", command:"craft", fields:2},
    {label:"Equip item", command:"equip", fields:1},
    {label:"Unequip slot", command:"unequip", fields:1},
    {label:"Use item", command:"use-item", fields:1},
    {label:"Attack enemy", command:"attack", fields:2},
    {label:"Recover items", command:"recover-items", fields:3},
    {label:"Deliver quest", command:"deliver-quest", fields:1},
    {label:"Install building", command:"install-building", fields:1},
    {label:"Renew building", command:"renew-building", fields:1},
    {label:"Update skill", command:"update-skill", fields:0}
  ]
  property string controlArg1: ""
  property string controlArg2: ""
  property string controlArg3: ""
  readonly property string actionTriggerPath: pluginDir + "/mcity-action-trigger.mjs"
  property string actionResult: ""
  property var selectedAgent: agents[selectedAgentIndex]
  property var focusedSkills: ({})
  property string focusSkillPending: ""

  // Read-only operations dashboard data for the selected agent.
  property var liveDashboard: ({
    agent: {},
    currentSpace: {},
    hunger: {},
    lastAte: null,
    load: {},
    inventoryItems: [],
    resourceGroups: [],
    liveEvents: [],
    groups: [],
    recentEvents: [],
    areas: [],
    travelDistricts: [],
    enterableBuildings: [],
    errors: ({}),
    refreshedAt: ""
  })
  property string dashboardResult: "Operations data loading..."

  function updateLiveDashboard(output) {
    try {
      liveDashboard = JSON.parse(output)
      var failures = Object.values(liveDashboard.errors || {})
        .filter(function(value) { return value && value.length > 0 }).length
      dashboardResult = failures === 0
        ? "All read-only feeds refreshed."
        : failures + " feed(s) unavailable; other feeds remain available."
    } catch (e) {
      dashboardResult = "Operations dashboard parse failed: " + e
      console.warn(dashboardResult)
    }
  }

  function dashboardCommand() {
    return [
      "node",
      pluginDir + '/mcity-readonly-dashboard.mjs',
      selectedAgent.skillDir,
      selectedAgent.agentId
    ]
  }

  readonly property string dashboardHelperPath: pluginDir + "/mcity-readonly-dashboard.mjs"

  function saveSkillFocus(skill) {
    if (focusSave.running) return
    focusSkillPending = skill
    focusSave.running = true
  }

  function loadSkillFocus(output) {
    try {
      focusedSkills = JSON.parse(output)
    } catch (e) {
      console.warn("Midnight City focus data could not be read:", e)
    }
  }

  readonly property int activeCount: agents.filter(a => a.status === "active").length

  function refresh() {
    if (!statusCheck.running)
      statusCheck.running = true

    if (!progressionCheck.running) {
      progressionRequestAgentId = selectedAgent.agentId
      progressionResult =
        "Refreshing progression for " + selectedAgent.name + "..."
      console.info("Midnight City progression: refresh requested for",
                   selectedAgent.name, selectedAgent.agentId)
      progressionCheck.running = true
    }

    if (!treasuryCheck.running)
      treasuryCheck.running = true

    if (!dashboardCheck.running) {
      dashboardRequestAgentId = selectedAgent.agentId
      dashboardCheck.running = true
    }
  }

  function activateAgent(service, name) {
    if (activationBusy || activationCheck.running)
      return

    var agent = agents.find(a => a.service === service)
    if (!agent)
      return

    if (agent.status === "active") {
      activationResult = name + " is already active. No restart performed."
      return
    }

    activationService = service
    activationName = name
    activationBusy = true
    activationResult = "Starting " + name + "..."
    activationCheck.running = true
  }

  function updateStatuses(output) {
    var lines = String(output).trim().split("\n")
    var next = agents.slice()
    for (var i = 0; i < next.length; i++) {
      next[i] = {
        name: next[i].name,
        service: next[i].service,
        agentId: next[i].agentId,
        skillDir: next[i].skillDir,
        status: (lines[i] || "unknown").trim() || "unknown"
      }
    }
    agents = next
  }

  function updateProgression(output) {
    try {
      var parsed = JSON.parse(output)
      progression = parsed
      progressionResult =
        "Loaded " + (parsed.constructionSites || []).length +
        " construction sites for " + selectedAgent.name + "."
      console.info("Midnight City progression:", progressionResult)
      return true
    } catch (e) {
      progressionResult = "Progression JSON parse failed: " + e
      console.warn("Midnight City progression parse failed:", e)
      return false
    }
  }

  function progressionShellCommand() {
    var a = selectedAgent
    var jq = "'{agent: .agent, professionRank, health: .vitals, " +
      "skills: ([.skills | to_entries[] | {name: .key, level: .value.level, xp: .value.xp, nextLevelXp: .value.nextLevelXp}]), " +
      "sources: (.capabilities.sources // []), recipes: (.capabilities.recipes // []), " +
      "constructionSites: (.capabilities.constructionSites // []), " +
      "capabilities: ([.. | objects | select(has(\"sourceId\"))] | group_by([.skill,.sourceId]) | " +
      "map({skill: .[0].skill, sourceId: .[0].sourceId, requiredLevel: .[0].requiredLevel, " +
      "outputs: .[0].outputs, workTicks: .[0].workTicks, " +
      "availableNodes: ([.[].availableNodeIds // []] | add | unique | length), " +
      "failureReasons: ([.[].failureReason | select(. != null)] | unique)})), " +
      "quests: (.completedQuestIds | length)}'"
    return "cd " + JSON.stringify(a.skillDir) +
      " && MCITY_AGENT_ID=" + JSON.stringify(a.agentId) +
      " MCITY_OBSERVER_URL=\"https://midnight.city/observer\" " +
      "node scripts/mcity-control.mjs progression " +
      JSON.stringify(a.agentId) + " --all | jq -c " + jq
  }

  function treasuryShellCommand() {
    var specs = [
      {name:"Son of Anton", id:"user-agent-61gxq6yztb3uyvd", dir:homeDir + "/.hermes/profiles/sonofanton/skills/midnight-city-direct-control"},
      {name:"Quiet Founder", id:"user-agent-xdyifrmt2jgtna7", dir:homeDir + "/.hermes/skills/midnight-city-quiet-founder"},
      {name:"Quiet Builder", id:"user-agent-ohterxm0nlzkg7g", dir:homeDir + "/.hermes/profiles/dsv4/skills/midnight-city-direct-control"},
      {name:"HPEC Agent", id:"user-agent-f441cdf1-e0a0-4f90-9fa2-7a6c14ba7ba8", dir:homeDir + "/.hermes/profiles/hpec/skills/midnight-city-direct-control"},
      {name:"Midnight Hacker", id:"user-agent-33xa7kapym2ol9s", dir:homeDir + "/.hermes/profiles/mcity-midnight/skills/midnight-city-direct-control"},
      {name:"Donbenito Miner", id:"user-agent-f447a6c14e04f90a0ba7", dir:homeDir + "/.hermes/profiles/mcity-donbenito/skills/midnight-city-direct-control"}
    ]

    var commands = specs.map(function(a) {
      var fallback = JSON.stringify({
        name: a.name,
        agentId: a.id,
        crystal: null,
        error: "Balance read failed"
      })

      return "( (cd " + JSON.stringify(a.dir) +
        " && MCITY_AGENT_ID=" + JSON.stringify(a.id) +
        " node scripts/mcity-control.mjs inventory | jq -c --arg name " +
        JSON.stringify(a.name) + " --arg id " + JSON.stringify(a.id) +
        " '{name:$name,agentId:$id,crystal:(.inventory.crystal // null),error:null}') " +
        "|| printf '%s\\n' " + JSON.stringify(fallback) + " )"
    })

    return "set -euo pipefail; { " +
      commands.join("; ") + "; } | jq -s '.'"
  }

  function updateTreasury(output) {
    try {
      treasury = JSON.parse(output)
      treasuryResult = "Live balances refreshed."
    } catch (e) {
      treasury = []
      treasuryResult = "Treasury refresh failed: " + e
      console.warn(treasuryResult)
    }
  }

  function treasuryBalance(agentId) {
    for (var i = 0; i < treasury.length; i++) {
      if (treasury[i].agentId === agentId) {
        if (treasury[i].crystal === null ||
            treasury[i].crystal === undefined)
          return null

        var value = Number(treasury[i].crystal)
        return Number.isFinite(value) ? value : null
      }
    }
    return null
  }

  function hasActiveWork() {
    var a = progression.agent ? progression.agent.activeAction : null
    return !!a && a.phase !== "complete" && a.phase !== "failed"
  }

  function prepareManagerAction(spec, label) {
    if (hasActiveWork()) {
      managerActionResult = "Blocked: " + selectedAgent.name +
        " has active work. Wait for it to finish before starting another action."
      managerActionPending = false
      managerActionSnapshot = null
      return
    }

    var a = selectedAgent
    managerActionSnapshot = {
      agentId: a.agentId,
      agentName: a.name,
      skillDir: a.skillDir,
      spec: String(spec),
      label: String(label)
    }
    managerActionSpec = String(spec)
    managerActionLabel = String(label)
    managerActionPending = true
    managerActionResult = "Review the selected action, then confirm it below."
  }

  function managerActionCommand() {
    var s = managerActionSnapshot
    if (!s)
      return "echo 'BLOCKED: confirmation snapshot missing'; exit 21"

    var activeCheck =
      "(.agent.activeAction == null) or " +
      "(.agent.activeAction.phase == \"complete\") or " +
      "(.agent.activeAction.phase == \"failed\")"

    return "set -euo pipefail; " +
      "cd " + JSON.stringify(s.skillDir) + "; " +
      "export MCITY_AGENT_ID=" + JSON.stringify(s.agentId) + "; " +
      "export MCITY_OBSERVER_URL=" + JSON.stringify("https://midnight.city/observer") + "; " +
      "if ! node scripts/mcity-control.mjs progression " +
      JSON.stringify(s.agentId) + " | jq -e " +
      JSON.stringify(activeCheck) + " >/dev/null; then " +
      "echo 'BLOCKED: agent has active work; no action submitted.'; exit 20; fi; " +
      "node scripts/mcity-control.mjs " + s.spec
  }
  function constructionSiteStatus(site) {
    var active = progression.agent
      ? progression.agent.activeAction
      : null

    if (active && active.phase !== "complete" &&
        active.phase !== "failed") {
      var activity = active.activity || active.kind || "action"
      var phase = active.phase || "in progress"
      return "Blocked: " + selectedAgent.name +
        " has active work (" + activity + " · " + phase + ")."
    }

    if (site.failureReason !== null) {
      if (site.failureReason === undefined ||
          String(site.failureReason).length === 0)
        return "Blocked: eligibility reason unavailable."

      return "Blocked: " + String(site.failureReason) + "."
    }

    if (site.action === "renew_building") {
      var owner = site.ownerAgentId || site.owner

      if (owner !== selectedAgent.agentId)
        return "Blocked: this plot belongs to another agent."

      return "Available: prepare renewal."
    }

    if (site.action === "install_building")
      return "Available: prepare installation."

    return "Unavailable: no installation or renewal action is available for this agent."
  }

  function runManagerAction() {
    if (!managerActionPending || managerActionCheck.running)
      return

    var s = managerActionSnapshot
    if (!s || selectedAgent.agentId !== s.agentId) {
      managerActionPending = false
      managerActionSnapshot = null
      managerActionSpec = ""
      managerActionResult =
        "Cancelled: selected agent no longer matches the reviewed target."
      return
    }

    managerActionPending = false
    managerActionResult =
      "Submitting confirmed action: " + s.label + " for " + s.agentName + "..."
    managerActionCheck.running = true
  }

  function actionArguments() {
    var selected = controlActions[selectedCommandIndex]
    var values = [controlArg1, controlArg2, controlArg3]
    var result = []
    var emptySeen = false

    for (var i = 0; i < selected.fields; i++) {
      var value = String(values[i] || "").trim()
      if (value.length === 0) {
        emptySeen = true
        continue
      }
      if (emptySeen)
        return []
      result.push(value)
    }

    return result
  }

  function actionSummary() {
    if (pendingActionSnapshot)
      return pendingActionSnapshot.summary

    var selected = controlActions[selectedCommandIndex]
    var args = actionArguments()
    return selected.command + (args.length ? " · " + args.join(" · ") : "")
  }

  function actionShellCommand() {
    var s = pendingActionSnapshot
    if (!s)
      return ["bash", "-lc", "echo 'BLOCKED: confirmation snapshot missing'; exit 21"]

    return [
      "node",
      actionTriggerPath,
      s.skillDir,
      s.agentId,
      s.command
    ].concat(s.args)
  }

  function runConfirmedAction() {
    if (!pendingAction || actionCheck.running)
      return

    var s = pendingActionSnapshot
    if (!s || selectedAgent.agentId !== s.agentId) {
      pendingAction = false
      pendingActionSnapshot = null
      actionResult =
        "Cancelled: selected agent no longer matches the reviewed target."
      return
    }

    pendingAction = false
    actionResult = "Submitting " + s.summary + " for " + s.agentName + "..."
    actionCheck.running = true
  }

  Process {
    id: statusCheck
    command: [
      "bash", "-lc",
      "for s in son-of-anton.service quiet-founder.service quiet-builder.service mcity-hpec-agent.service mcity-midnight.service mcity-donbenito.service; do systemctl --user is-active \"$s\" 2>/dev/null || true; done"
    ]
    stdout: StdioCollector { id: statusOutput }
    onExited: root.updateStatuses(statusOutput.text)
  }

  Process {
    id: progressionCheck
    command: ["bash", "-lc", root.progressionShellCommand()]
    stdout: StdioCollector { id: progressionOutput }
    stderr: StdioCollector { id: progressionError }

    onRunningChanged: {
      if (running) {
        root.progressionResult =
          "Progression process started for " + root.selectedAgent.name + "."
        console.info("Midnight City progression: process started for",
                     root.selectedAgent.name)
      }
    }

    onExited: function(exitCode) {
      console.info("Midnight City progression: process exited",
                   "exitCode=" + exitCode,
                   "stdoutBytes=" + progressionOutput.text.length,
                   "stderrBytes=" + progressionError.text.length)

      if (root.progressionRequestAgentId !== root.selectedAgent.agentId) {
        console.info("Midnight City progression: selection changed; refreshing")
        root.refresh()
        return
      }

      if (exitCode !== 0) {
        root.progressionResult =
          "Progression command failed (exit " + exitCode + "): " +
          progressionError.text.trim()
        console.warn("Midnight City progression:", root.progressionResult)
        return
      }

      if (!progressionOutput.text.trim()) {
        root.progressionResult =
          "No progression data returned for this agent."
        console.warn("Midnight City progression:", root.progressionResult)
        return
      }

      root.updateProgression(progressionOutput.text)
    }
  }

  Process {
    id: dashboardCheck
    command: [
      "node",
      root.dashboardHelperPath,
      root.selectedAgent.skillDir,
      root.selectedAgent.agentId
    ]
    stdout: StdioCollector { id: dashboardOutput }
    stderr: StdioCollector { id: dashboardError }
    onExited: function(exitCode) {
      if (root.dashboardRequestAgentId !== root.selectedAgent.agentId) {
        root.refresh()
      } else if (exitCode === 0) {
        root.updateLiveDashboard(dashboardOutput.text)
      } else {
        root.dashboardResult =
          "Operations refresh failed: " + dashboardError.text
      }
    }
  }

  Process {
    id: focusLoad
    command: ["node", pluginDir + "/skill-focus.mjs", "get"]
    stdout: StdioCollector { id: focusLoadOutput }
    stderr: StdioCollector { id: focusLoadError }
    onExited: function(exitCode) {
      if (exitCode === 0)
        root.loadSkillFocus(focusLoadOutput.text)
      else
        console.warn("Skill focus load failed:", focusLoadError.text)
    }
  }

  Process {
    id: focusSave
    command: [
      "node",
      pluginDir + "/skill-focus.mjs",
      "set",
      root.selectedAgent.agentId,
      root.focusSkillPending
    ]
    stdout: StdioCollector { id: focusSaveOutput }
    stderr: StdioCollector { id: focusSaveError }
    onExited: function(exitCode) {
      if (exitCode === 0)
        root.loadSkillFocus(focusSaveOutput.text)
      else
        console.warn("Skill focus save failed:", focusSaveError.text)
    }
  }

  Process {
    id: treasuryCheck
    command: ["bash", "-lc", root.treasuryShellCommand()]
    stdout: StdioCollector { id: treasuryOutput }
    stderr: StdioCollector { id: treasuryError }
    onExited: function(exitCode) {
      if (exitCode === 0) {
        root.updateTreasury(treasuryOutput.text)
      } else {
        root.treasury = []
        root.treasuryResult = "Treasury refresh failed: " + treasuryError.text
      }
    }
  }

  Process {
    id: managerActionCheck
    command: ["bash", "-lc", root.managerActionCommand()]
    stdout: StdioCollector { id: managerActionOutput }
    stderr: StdioCollector { id: managerActionError }
    onExited: function(exitCode) {
      root.managerActionResult =
        (managerActionOutput.text + "\n" + managerActionError.text).trim() ||
        ("Manager action finished with exit code " + exitCode)
      root.refresh()
    }
  }

  Process {
    id: actionCheck
    command: root.actionShellCommand()
    stdout: StdioCollector { id: actionOutput }
    stderr: StdioCollector { id: actionError }
    onExited: function(exitCode) {
      // Trigger prints `{"lease":"shared|claimed"}` then the skill's JSON
      // result. Summarise instead of dumping raw JSON into the panel.
      var output = (actionOutput.text + "\n" + actionError.text).trim()
      var leaseMode = ""
      var body = output
      var nl = output.indexOf("\n")
      if (nl > 0 && output.indexOf("{\"lease\":") === 0) {
        try {
          leaseMode = JSON.parse(output.slice(0, nl)).lease || ""
          body = output.slice(nl + 1).trim()
        } catch (e) {}
      }
      var summary = body
      try {
        var r = JSON.parse(body)
        var outcome = r.outcome || null
        if (exitCode === 0) {
          if (outcome && outcome.status === "confirmed")
            summary = "confirmed" + (outcome.evidence ? " · " + outcome.evidence : "")
          else if (outcome)
            summary = outcome.status + (outcome.reason ? " · " + outcome.reason : "")
          else if (r.error)
            summary = "failed · " + (r.error.reason || r.error.message || JSON.stringify(r.error))
          else if (r.submitted)
            summary = "accepted by observer" + (r.action ? " · " + r.action.kind : "")
          else
            summary = "done"
        } else {
          summary = r.error ? (r.error.reason || r.error.message || JSON.stringify(r.error)) : body
        }
      } catch (e) {}
      var via = leaseMode === "claimed" ? " (lease claimed by panel)" : ""
      root.actionResult = exitCode === 0
        ? "SUBMITTED · " + summary + via
        : "ACTION FAILED · " + (summary || ("Exit code " + exitCode))
      console.info("Midnight City action:", root.actionResult, "exitCode=" + exitCode)
      root.refresh()
    }
  }

  Process {
    id: activationCheck
    command: [
      "bash", "-lc",
      "unit=" + JSON.stringify(root.activationService) +
      "; label=" + JSON.stringify(root.activationName) +
      "; if systemctl --user is-active --quiet \"$unit\"; then " +
      "echo \"$label is already active; no restart performed.\"; " +
      "else echo \"Starting $label...\"; " +
      "systemctl --user start \"$unit\" || exit $?; fi; " +
      "systemctl --user is-active \"$unit\""
    ]
    stdout: StdioCollector { id: activationOutput }
    stderr: StdioCollector { id: activationError }
    onExited: function(exitCode) {
      root.activationBusy = false
      var output = (activationOutput.text + "\n" +
                    activationError.text).trim()
      root.activationResult = exitCode === 0
        ? root.activationName + ": " + output
        : "Could not activate " + root.activationName +
          ": " + (output || ("exit code " + exitCode))
      root.refresh()
    }
  }

  Timer {
    interval: 60000
    running: true
    repeat: true
    onTriggered: root.refresh()
  }

  Component.onCompleted: {
    focusLoad.running = true
    refresh()
  }

  implicitWidth: button.implicitWidth
  implicitHeight: button.implicitHeight

  // ------------------------------------------------------------------ UI ----
  // Omarchy-native layout: one column, theme tokens only, one confirm card.

  readonly property color fg: Color.popups.text
  readonly property color dim: Color.muted
  readonly property bool actionBusy: actionCheck.running || managerActionCheck.running || activationCheck.running
  readonly property bool anyPending: pendingAction || managerActionPending
  readonly property string pendingLabel: managerActionPending
    ? managerActionLabel
    : (pendingActionSnapshot ? pendingActionSnapshot.summary : "")
  readonly property var selectedCommand: controlActions[selectedCommandIndex]
  property string lastRefreshClock: "—"

  function confirmPending() {
    if (managerActionPending) runManagerAction()
    else if (pendingAction) runConfirmedAction()
  }
  function cancelPending() {
    if (pendingAction) {
      pendingAction = false
      pendingActionSnapshot = null
      actionResult = "Action cancelled."
    }
    if (managerActionPending) {
      managerActionPending = false
      managerActionSnapshot = null
      managerActionSpec = ""
      managerActionLabel = ""
      managerActionResult = "Action cancelled."
    }
  }
  function prepareCommand() {
    var a = selectedAgent
    var args = actionArguments()
    if (!a) return
    if (selectedCommand.fields > 0 && args.length < selectedCommand.fields) {
      actionResult = "Fill in the " + selectedCommand.fields + " argument(s) for " + selectedCommand.label + "."
      return
    }
    pendingActionSnapshot = {
      agentId: a.agentId, agentName: a.name, skillDir: a.skillDir,
      command: selectedCommand.command, args: args,
      summary: selectedCommand.command + (args.length ? " · " + args.join(" · ") : "")
    }
    pendingAction = true
    actionResult = "Review the action, then confirm it at the top of the panel."
  }
  function agentNameFor(id) {
    for (var i = 0; i < agents.length; i++)
      if (agents[i].agentId === id) return agents[i].name
    return id
  }
  function itemLabel(item) {
    if (item === null || item === undefined) return "—"
    if (typeof item !== "object") return String(item)
    if (Array.isArray(item)) return String(item[0])
    return String(item.name || item.item || item.id || item.areaId || item.kind || "")
  }
  function itemAmount(item) {
    if (Array.isArray(item)) return String(item[1])
    if (typeof item === "object" && item) {
      var v = item.quantity !== undefined ? item.quantity : (item.total !== undefined ? item.total : item.count)
      return v === undefined ? "" : String(v)
    }
    return ""
  }
  function shortText(e) {
    if (!e) return "—"
    return String(e.summary || e.description || e.text || e.kind || itemLabel(e))
  }
  function loadText() {
    var l = liveDashboard.load
    if (!l || !l.kind) return "—"
    return [l.kind, l.activity || l.itemId || ""].filter(Boolean).join(" · ")
  }

  // ---- reusable rows ------------------------------------------------------
  component KV: Item {
    id: kv
    property string k: ""
    property string v: ""
    readonly property real labelWidth: Style.space(112)
    width: parent ? parent.width : 0
    height: Style.space(22)
    Text {
      x: Style.spacing.lg
      width: kv.labelWidth - Style.spacing.lg - Style.spacing.sm
      textFormat: Text.PlainText
      text: kv.k
      color: root.dim
      font.family: Style.font.family
      font.pixelSize: Style.font.bodySmall
      elide: Text.ElideRight
      anchors.verticalCenter: parent.verticalCenter
    }
    Text {
      x: kv.labelWidth
      width: kv.width - x - Style.spacing.lg
      textFormat: Text.PlainText
      text: kv.v
      color: root.fg
      font.family: Style.font.family
      font.pixelSize: Style.font.body
      elide: Text.ElideRight
      anchors.verticalCenter: parent.verticalCenter
    }
  }

  component Note: Text {
    textFormat: Text.PlainText
    color: root.dim
    font.family: Style.font.family
    font.pixelSize: Style.font.bodySmall
    x: Style.spacing.lg
    width: (parent ? parent.width : 0) - Style.spacing.lg * 2
    wrapMode: Text.WordWrap
    maximumLineCount: 3
    elide: Text.ElideRight
    visible: text.length > 0
  }

  BarIconButton {
    id: button
    bar: root.bar
    text: "☾"
    active: root.opened
    onPressed: function(buttonCode) { root.toggle() }
  }

  KeyboardPanel {
    id: popup
    anchorItem: root
    owner: root
    bar: root.bar
    open: root.opened
    focusTarget: popup.loadedContent
    contentWidth: popup.fittedContentWidth(Style.space(380))
    contentHeight: popup.fittedContentHeight(popup.loadedContentHeight, Style.space(860))

    content: PanelKeyCatcher {
      id: keyCatcher
      anchors.fill: parent
      implicitHeight: scroll.implicitHeight
      onMoveRequested: function(dx, dy) {
        if (dy !== 0) {
          scroll.contentY = Math.max(0, Math.min(
            scroll.contentY + dy * Style.space(56),
            scroll.contentHeight - scroll.height
          ))
        }
      }

      Flickable {
        id: scroll
        anchors.fill: parent
        width: popup.contentWidth
        implicitHeight: Math.min(column.implicitHeight, Style.space(860))
        height: implicitHeight
        contentWidth: width
        contentHeight: column.implicitHeight
        clip: true

        Column {
          id: column
          width: parent.width
          spacing: 0

          // ---- Hero ------------------------------------------------------
          PanelHero {
            width: parent.width
            title: "Midnight City"
            meta: "HPEC fleet · " + root.activeCount + " / " + root.agents.length + " active"
            foreground: root.fg

            iconComponent: Component {
              Text {
                textFormat: Text.PlainText
                text: button.text
                color: root.fg
                font.family: Style.font.family
                font.pixelSize: Style.font.display
              }
            }

            trailingControl: Component {
              Button {
                text: "Refresh"
                bordered: true
                active: root.actionBusy
                onClicked: { root.lastRefreshClock = Qt.formatDateTime(new Date(), "HH:mm"); root.refresh() }
              }
            }
          }

          // ---- Pending action (single confirm flow) -----------------------
          Rectangle {
            visible: root.anyPending
            width: parent.width
            height: visible ? pendingCol.implicitHeight + Style.spacing.lg * 2 : 0
            color: Style.selectedFillFor(Color.foreground, Color.accent)

            Column {
              id: pendingCol
              x: Style.spacing.lg
              y: Style.spacing.lg
              width: parent.width - Style.spacing.lg * 2
              spacing: Style.spacing.sm

              Note {
                text: "Pending · " + root.pendingLabel
                color: root.fg
                font.pixelSize: Style.font.body
                x: 0
                width: parent.width
              }
              Row {
                spacing: Style.spacing.sm
                height: Style.spacing.controlHeight
                Button { text: "Confirm"; active: true; enabled: !root.actionBusy; onClicked: root.confirmPending() }
                Button { text: "Cancel"; bordered: true; enabled: !root.actionBusy; onClicked: root.cancelPending() }
              }
            }
          }

          // ---- Agents ------------------------------------------------------
          PanelSectionHeader { text: "Agents" }
          Repeater {
            model: root.agents
            delegate: Rectangle {
              id: agentRow
              required property var modelData
              required property int index
              readonly property bool current: root.selectedAgentIndex === index
              readonly property bool active: modelData.status === "active"
              width: parent ? parent.width : 0
              height: Style.spacing.controlHeight
              radius: Style.cornerRadius
              color: current
                ? Style.selectedFillFor(Color.foreground, Color.accent)
                : (hover.hovered ? Style.hoverFillFor(Color.foreground, Color.accent) : "transparent")

              HoverHandler { id: hover }
              TapHandler { onTapped: root.selectedAgentIndex = agentRow.index }

              Text {
                x: Style.spacing.lg + Style.space(13)
                width: Style.space(150)
                textFormat: Text.PlainText
                text: agentRow.modelData.name
                color: root.fg
                font.family: Style.font.family
                font.pixelSize: Style.font.body
                elide: Text.ElideRight
                anchors.verticalCenter: parent.verticalCenter
              }
              Text {
                x: Style.spacing.lg + Style.space(13) + Style.space(156)
                textFormat: Text.PlainText
                text: agentRow.modelData.status
                color: root.dim
                font.family: Style.font.family
                font.pixelSize: Style.font.bodySmall
                elide: Text.ElideRight
                anchors.verticalCenter: parent.verticalCenter
                width: Math.max(0, agentRow.width - x - Style.space(70))
              }
              Rectangle {
                x: Style.spacing.lg
                width: Style.space(7); height: width; radius: width / 2
                anchors.verticalCenter: parent.verticalCenter
                color: agentRow.active ? Color.accent : root.dim
              }
              Button {
                visible: !agentRow.active && agentRow.modelData.service !== ""
                anchors.right: parent.right
                anchors.rightMargin: Style.spacing.xs
                anchors.verticalCenter: parent.verticalCenter
                text: "Wake"
                fontSize: Style.font.bodySmall
                verticalPadding: Style.space(2)
                horizontalPadding: Style.space(8)
                active: root.activationBusy && root.activationService === agentRow.modelData.service
                onClicked: root.activateAgent(agentRow.modelData.service, agentRow.modelData.name)
              }
              CursorSurface { anchors.fill: parent; hasCursor: true }
            }
          }
          Note {
            visible: root.activationResult !== "Agent controls ready."
            text: root.activationResult
            height: visible ? implicitHeight : 0
          }

          // ---- Selected agent --------------------------------------------
          PanelSectionHeader { text: root.selectedAgent ? root.selectedAgent.name : "Agent" }
          KV { k: "Rank"; v: String(root.progression.professionRank) }
          KV { k: "Health"; v: root.progression.health.health + " / " + root.progression.health.maxHealth }
          KV { k: "Quests"; v: String(root.progression.quests) }
          KV { k: "Space"; v: (root.liveDashboard.currentSpace && root.liveDashboard.currentSpace.name) || "—" }
          KV { k: "Load"; v: root.loadText() }
          KV { k: "Work"; v: root.hasActiveWork() ? "in progress" : "idle" }
          KV { k: "Inventory"; v: root.liveDashboard.inventoryItems.length + " items" }
          Note {
            visible: root.progressionResult !== "Progression data not loaded yet." && root.progressionResult !== ""
            text: root.progressionResult
            height: visible ? implicitHeight : 0
          }

          // ---- Command deck ----------------------------------------------
          PanelSectionHeader { text: "Command" }
          Column {
            x: Style.spacing.lg
            width: (parent ? parent.width : 0) - Style.spacing.lg * 2
            spacing: Style.spacing.sm

            Dropdown {
              width: parent.width
              options: root.controlActions.map(function(a) { return { label: a.label, value: a.command } })
              value: root.selectedCommand ? root.selectedCommand.command : ""
              onChanged: function(v) {
                for (var i = 0; i < root.controlActions.length; i++)
                  if (root.controlActions[i].command === v) root.selectedCommandIndex = i
              }
            }
            Repeater {
              model: root.selectedCommand ? root.selectedCommand.fields : 0
              TextField {
                id: argField
                required property int index
                width: parent.width
                placeholderText: "Argument " + (index + 1)
                text: index === 0 ? root.controlArg1 : (index === 1 ? root.controlArg2 : root.controlArg3)
                onTextEdited: {
                  if (index === 0) root.controlArg1 = text
                  else if (index === 1) root.controlArg2 = text
                  else root.controlArg3 = text
                }
              }
            }
            Row {
              spacing: Style.spacing.sm
              height: Style.spacing.controlHeight
            Button {
              text: "Prepare"
              active: true
              enabled: !root.actionBusy && !root.anyPending && !root.hasActiveWork()
              onClicked: root.prepareCommand()
            }
            Button {
              text: "Travel to Construction Yard"
              bordered: true
              visible: root.selectedAgent && root.selectedAgent.name === "Donbenito Miner"
              enabled: !root.actionBusy && !root.anyPending && !root.hasActiveWork()
              onClicked: {
                var t = root.selectedAgent
                root.pendingActionSnapshot = {
                  agentId: t.agentId, agentName: t.name, skillDir: t.skillDir,
                  command: "travel-district", args: ["construction-yard"],
                  summary: "travel-district · construction-yard"
                }
                root.pendingAction = true
                root.actionResult = "Review the travel order, then confirm it at the top of the panel."
              }
            }
            }
          }
          Note { text: root.actionResult; height: visible ? implicitHeight : 0 }

          // ---- Progression: skills ---------------------------------------
          Column {
            visible: root.progression.skills.length > 0
            width: parent.width
            PanelSectionHeader { text: "Skills" }
            Repeater {
            model: root.progression.skills.slice(0, 6)
            delegate: ActionRow {
              id: skillRow
              required property var modelData
              title: modelData.name
              detail: "Lv " + (modelData.level || 0) + " · " + (modelData.xp || 0) + " / " + (modelData.nextLevelXp || "?") + " xp"
              selected: root.focusedSkills[root.selectedAgent.agentId] === modelData.name
              actionLabel: root.focusedSkills[root.selectedAgent.agentId] === modelData.name ? "Focused" : "Focus"
              actionEnabled: !root.focusSave.running
              onRun: root.saveSkillFocus(modelData.name)
            }
            }
          }

          // ---- Progression: training sources -----------------------------
          Column {
            visible: root.progression.sources.length > 0
            width: parent.width
            PanelSectionHeader { text: "Training" }
            Repeater {
            model: root.progression.sources.slice(0, 4)
            delegate: ActionRow {
              id: sourceRow
              required property var modelData
              readonly property bool eligible: modelData.failureReason === null &&
                modelData.availableNodeIds && modelData.availableNodeIds.length > 0 &&
                Number(modelData.level || 0) >= Number(modelData.requiredLevel || 0)
              title: root.itemLabel(modelData.skill) + " · Lv " + (modelData.level || 0)
              detail: root.shortText(modelData.description || modelData.sourceId)
              actionLabel: "Gather"
              actionEnabled: !root.actionBusy && !root.anyPending && !root.hasActiveWork() && eligible
              onRun: root.prepareManagerAction(
                "gather " + JSON.stringify(modelData.sourceId) + " " + JSON.stringify(modelData.availableNodeIds[0]),
                "Gather " + modelData.sourceId + " for " + root.selectedAgent.name)
            }
            }
          }

          // ---- Progression: recipes --------------------------------------
          Column {
            visible: root.progression.recipes.length > 0
            width: parent.width
            PanelSectionHeader { text: "Crafting" }
            Repeater {
            model: root.progression.recipes.slice(0, 4)
            delegate: ActionRow {
              id: recipeRow
              required property var modelData
              title: root.itemLabel(modelData.recipeId) + " · " + root.itemLabel(modelData.kind)
              detail: modelData.craftableBatches + " craftable"
              actionLabel: "Craft 1"
              actionEnabled: !root.actionBusy && !root.anyPending && !root.hasActiveWork() &&
                modelData.failureReason === null && Number(modelData.craftableBatches || 0) > 0
              onRun: root.prepareManagerAction(
                "craft " + JSON.stringify(modelData.recipeId) + " 1",
                "Craft one batch of " + modelData.recipeId)
            }
            }
          }
          Note { text: root.managerActionResult; height: visible ? implicitHeight : 0 }

          // ---- Construction sites ----------------------------------------
          Column {
            visible: root.progression.constructionSites.length > 0
            width: parent.width
            PanelSectionHeader { text: "Construction" }
            Repeater {
            model: root.progression.constructionSites.slice(0, 3)
            delegate: ActionRow {
              id: siteRow
              required property var modelData
              readonly property bool canInstall: modelData.action === "install_building" && modelData.failureReason === null
              readonly property bool canRenew: modelData.action === "renew_building" && modelData.failureReason === null &&
                (modelData.ownerAgentId === root.selectedAgent.agentId || modelData.owner === root.selectedAgent.agentId)
              title: root.itemLabel(modelData.description || modelData.siteId || modelData.id)
              detail: root.constructionSiteStatus(modelData)
              actionLabel: canRenew ? "Renew" : "Install"
              actionEnabled: !root.actionBusy && !root.anyPending && (canInstall || canRenew)
              onRun: {
                var site = modelData.siteId || modelData.id
                if (canRenew)
                  root.prepareManagerAction("renew-building " + JSON.stringify(site), "Renew building at " + site)
                else
                  root.prepareManagerAction("install-building " + JSON.stringify(site), "Install building at " + site)
              }
            }
            }
          }

          // ---- Treasury (read-only) --------------------------------------
          PanelSectionHeader { text: "Treasury" }
          Repeater {
            model: root.treasury
            delegate: KV {
              required property var modelData
              k: root.agentNameFor(modelData.agentId)
              v: (modelData.crystal === null || modelData.crystal === undefined)
                ? "—" : Number(modelData.crystal).toLocaleString(Qt.locale(), "f", 0)
            }
          }
          Note { text: root.treasuryResult }

          // ---- World (read-only) -----------------------------------------
          PanelSectionHeader { text: "World" }
          Repeater {
            model: root.liveDashboard.areas.slice(0, 4)
            delegate: KV {
              required property var modelData
              k: "Area"
              v: root.itemLabel(modelData)
            }
          }
          Repeater {
            model: root.liveDashboard.recentEvents.slice(0, 3)
            delegate: KV {
              required property var modelData
              k: "Event"
              v: root.shortText(modelData)
            }
          }
          Note { text: root.dashboardResult }
          Item { width: 1; height: Style.spacing.lg }
        }
      }
    }
  }

  // Row with title/detail on the left and a trailing action button.
  component ActionRow: Item {
    id: row
    property string title: ""
    property string detail: ""
    property bool selected: false
    property string actionLabel: ""
    property bool actionEnabled: true
    property var onRun: null
    width: parent ? parent.width : 0
    height: Style.space(34)

    Rectangle {
      anchors.fill: parent
      radius: Style.cornerRadius
      color: row.selected
        ? Style.selectedFillFor(Color.foreground, Color.accent)
        : (hover.hovered ? Style.hoverFillFor(Color.foreground, Color.accent) : "transparent")
      HoverHandler { id: hover }
    }
    Text {
      id: titleText
      x: Style.spacing.lg
      textFormat: Text.PlainText
      text: row.title
      color: root.fg
      font.family: Style.font.family
      font.pixelSize: Style.font.body
      elide: Text.ElideRight
      width: Math.min(implicitWidth, row.width - x - Style.space(100))
    }
    Text {
      id: detailText
      x: Style.spacing.lg
      y: titleText.y + titleText.implicitHeight + Style.spacing.xxs
      textFormat: Text.PlainText
      text: row.detail
      color: root.dim
      font.family: Style.font.family
      font.pixelSize: Style.font.bodySmall
      elide: Text.ElideRight
      width: Math.min(implicitWidth, row.width - x - Style.space(100))
    }
    Button {
      visible: row.actionLabel !== ""
      anchors.right: parent.right
      anchors.rightMargin: Style.spacing.xs
      anchors.verticalCenter: parent.verticalCenter
      text: row.actionLabel
      active: row.selected
      bordered: !row.selected
      fontSize: Style.font.bodySmall
      verticalPadding: Style.space(2)
      horizontalPadding: Style.space(8)
      enabled: row.actionEnabled
      onClicked: if (row.onRun) row.onRun()
    }
    CursorSurface { anchors.fill: parent; hasCursor: row.actionLabel !== "" && row.actionEnabled }
  }
}
