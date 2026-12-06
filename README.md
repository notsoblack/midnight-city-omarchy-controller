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

## Contributing

Issues and pull requests are welcome — see [CONTRIBUTING.md](CONTRIBUTING.md). Good first issues:

- Unify the three agent lists into the single `mcity-agents.json` registry.
- Move the per-agent systemd service names into the registry-driven control paths.
- Packaging as an installable Omarchy plugin (published manifest) instead of a git clone.

## License

[MIT](LICENSE)
