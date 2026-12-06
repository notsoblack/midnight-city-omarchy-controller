# Contributing

Thanks for helping improve the Midnight City Omarchy Controller.

## Getting started

1. Fork the repository and clone your fork into `~/.config/omarchy/plugins/hpec.midnight-city`.
2. Put your own agents in the configuration (see the README) — you need a leased `midnight-city-direct-control` skill on your machine to exercise the controls.
3. Create a branch per change (`git switch -c <topic>`), commit, and open a pull request against `main`.

## Rules of thumb

- **Keep it portable.** Resolve paths from `$HOME` or from the plugin's own directory; never hardcode a home directory.
- **No secrets.** Do not commit API tokens, lease files (`direct-control-lease-*.json`) or agent credentials. Agent ids are public identifiers and fine; anything that grants control of an agent is not.
- **Keep it a plugin.** The controller drives agents through the skill's CLI (`mcity-control.mjs`, `mcity-work.mjs`); it should not grow its own copy of the Midnight City API client.
- **Match the existing style.** QML follows Omarchy shell conventions (the `Panel` wrapper from `qs.Ui`, theme colours from `qs.Commons`); scripts are plain ES modules with no runtime dependencies.

## Testing your change

- `node --check <file>.mjs` for every script you touched.
- Restart the Omarchy shell and watch the log while opening the panel:

  ```bash
  journalctl -f | grep -i 'MidnightCityPanel\|Plugin widget'
  ```

  A stack of `WARN scene: … MidnightCityPanel.qml[line]` messages at your line numbers means a binding or scope problem.
- Exercise the action you changed (start/stop work, focus a skill) and confirm the agent's state actually changed, not just that the button stopped spinning.

## Reporting a bug

Open an issue with the Omarchy version, the steps to reproduce, what you expected, and the relevant `omarchy-shell` log lines (with agent ids trimmed if you prefer).
