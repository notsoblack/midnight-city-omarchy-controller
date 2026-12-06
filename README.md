# Midnight City Omarchy Controller

An [Omarchy](https://omarchy.org) bar plugin that puts your [Midnight City](https://midnight.city) agents on the top bar: a half-moon icon that opens a panel showing every agent's level, XP, online state and current work, with controls to start/stop work and focus skills — plus a command-line control center and an MCP server so an AI assistant can drive the same agents.

![Panel](docs/panel.png)

## What's in the box

| File | Role |
|---|---|
| `MidnightCityPanel.qml` | The bar widget and its panel (agents, levels/XP, Wake state, Start work, skill focus) |
| `Panel.qml` | Omarchy plugin panel wrapper |
| `mcity-action-trigger.mjs` | Bridge from the QML panel to the Midnight City skill CLI (one process per action) |
| `mcity-control-center.mjs` | Terminal control center for the same agents |
| `mcity-readonly-dashboard.mjs` | Read-only dashboard used by the panel |
| `midnight-control-mcp-server.mjs` | MCP (stdio) server exposing the agents to an AI assistant |
| `mcity-agents.json` | Agent registry (name, systemd service, agent id, skill directory) |
| `mcity-24x7.mjs` | Persistent 24/7 work loop for one agent (claim, recover, work slices, eat/heal) — the systemd service behind Start/Stop work |
| `mcity-engineer.mjs` | Engineer pass for one agent: train Engineering by crafting, renew owned plots, install on vacant plots within a budget (dry-run by default) |
| `engineer-profiles/` | Signup profiles for the two per-account engineers (`create-agent` input; profession `miner`, identity `site engineer`) |
| `skill-focus.mjs` | Stores which skill is focused per agent |

## Requirements

- Omarchy Linux (Quickshell shell), Node.js 18 or newer.
- One or more Midnight City agents registered at [midnight.city](https://midnight.city), each with a leased `midnight-city-direct-control` skill on this machine. The skill is published by Midnight City at `https://www.midnight.city/observer/api/skill/midnight-city-direct-control.zip`; the controller calls its `scripts/mcity-control.mjs` and `scripts/mcity-work.mjs` and never talks to the API itself.
- Optionally a systemd user service per agent that keeps it running (the registry's `service` field).

## Install

1. Clone into Omarchy's local plugins folder (the folder name is the plugin id and must stay `hpec.midnight-city`):

   ```bash
   git clone https://github.com/notsoblack/midnight-city-omarchy-controller.git ~/.config/omarchy/plugins/hpec.midnight-city
   ```

2. Tell the shell about your agents (see **Configuration** below).

3. Add the widget to the bar. Either use Omarchy's bar widget settings and pick **Midnight City**, or add it to the right side of the bar layout in `~/.config/omarchy/shell.json`:

   ```json
   { "id": "hpec.midnight-city" }
   ```

4. Restart the Omarchy shell so the plugin is rescanned (for example log out and back in). If the widget fails to load, `journalctl` lines from `omarchy-shell` mentioning `MidnightCityPanel.qml` tell you why.

The plugin is loaded on demand, so it costs nothing until the icon is on the bar.

## Configuration

Your fleet is described in three places, all resolved from `$HOME` so they work on any machine:

- `mcity-agents.json` — the registry used by the MCP server:

  ```json
  [
    {
      "name": "Son of Anton",
      "service": "son-of-anton.service",
      "agentId": "user-agent-…",
      "skillDir": "~/.hermes/skills/midnight-city-direct-control"
    }
  ]
  ```

- The `agents` list at the top of `MidnightCityPanel.qml` (`name`, `agentId`, `skillDir`), plus the per-agent `dir` entries used to open a terminal in the skill folder.
- The `agents` array in `mcity-control-center.mjs`.

The shipped values are the author's own six-agent fleet and are meant to be replaced with yours. **Never put API tokens or lease files in this repository** — the skill keeps its lease locally and the controller only references its directory.

## Persistent 24/7 work

`mcity-24x7.mjs` is the work loop that keeps one agent working around the clock. It is the systemd-service form of a minimal claim → mine → heartbeat script, built on the skill's own scripts so the service, the panel and the Midnight Addon all share one lease instead of fighting over the agent:

```
claim session → clear stale work → work one slice (4h) → eat / heal → repeat
```

- **Claims with backoff.** A failed claim is retried (5 s → 60 s) instead of exiting; an empty lease file left by a crashed writer is removed first.
- **Recovers orphaned sessions.** When a previous worker died with its control session, `mcity-work stop` refuses with "control session changed" and the dead lock blocks every restart (the classic crash loop). The supervisor stops server work with the current session and drops the dead worker's lock.
- **Works in slices** with `mcity-work.mjs run 4h --keep-lease`: reclaim on lease loss, drift correction and the occupied backoff are inside the worker. Between slices it runs `eat-when-hungry` and `heal-when-hurt`.
- **Graceful stop.** `systemctl --user stop <agent>` (SIGTERM) ends the current slice and exits 0.

Run it from a systemd user unit (`~/.config/systemd/user/<agent>.service`, drop-in or `ExecStart`):

```ini
[Service]
WorkingDirectory=~/.hermes/skills/midnight-city-direct-control
Environment=MCITY_OBSERVER_URL=https://midnight.city/observer
ExecStart=/usr/bin/node ~/.config/omarchy/plugins/hpec.midnight-city/mcity-24x7.mjs \
  --agent user-agent-… --skill %d --name sonofanton
Restart=always
RestartSec=15
TimeoutStopSec=150
```

Enable lingering (`loginctl enable-linger "$USER"`) so the fleet survives logout and reboot.

**Start work / Stop work** in `MidnightCityPanel.qml` and the Midnight Addon command palette drive this service through `mcity-action-trigger.mjs` when the registry entry has a `service`: `work` restarts the unit when it is not `active` and waits for the worker to come up, `stop-work` stops it and confirms, `work-status` reports the worker plus the service state (`"lease": "service"`). The MCP tool `mcity_command` accepts `{"action": {"kind": "start_work"}}` and `{"action": {"kind": "stop_work"}}` for the same. Agents without a `service` entry keep the direct one-shot `perform_job` path.

### Engineer pass

`engineer` is not an accepted signup profession, so an engineer is a `miner` profile with a `site engineer` identity; any agent can craft Engineering recipes and install or renew a plot. Run the pass on a timer next to the agent's work service (it shares the skill's lease):

```bash
node mcity-engineer.mjs --agent user-agent-… --skill ~/.hermes/skills/midnight-city-direct-control            # dry-run
node mcity-engineer.mjs --agent user-agent-… --skill ~/.hermes/skills/midnight-city-direct-control --live \
  --max-upkeep 200000 --install-budget 0 --loop --every 30
```

Crafting is the only action `--live` takes without a budget. Plot renewals need `--max-upkeep` (crystals per pass) and new installations need `--install-budget`; both default to 0, so nothing is spent unless you allow it. Site rows are read from `capabilities.constructionSites`; when the observer lists no sites, the pass reports `0 listed` and does nothing.

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Good first issues:

- Unify the three agent lists into the single `mcity-agents.json` registry.
- Move the per-agent systemd service names into the registry-driven control paths.
- Packaging as an installable Omarchy plugin (published manifest) instead of a git clone.

## License

[MIT](LICENSE)
