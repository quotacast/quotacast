# Changelog

## 0.1.0 (not released yet)

First prototype. Everything runs on your machine; nothing is sent over the network.

### Added
- Cost tables per project and per command from Claude Code history (read-only, de-duplicated).
- Forecast of each command as a range, with conversion to % of the 5-hour limit when enough data exists.
- Block-once prompt when the forecast's upper end exceeds what is left of the limit; resend to accept; `/tf dont-ask`.
- Status line with forecast, in-run updates, big-command warning, "remaining limit may not be enough" and low-battery notices.
- `[tf]` labels written by the agent; the tool records measured facts only and does not guess intent.
- `/tf` control commands, including `/tf overhead` (real cost of the tool itself).
- Interval widening from recent errors (did not reach its pre-set accuracy bar; see `docs/accuracy-log.md`).
- Claude Code plugin packaging (`.claude-plugin`, `hooks`, `commands`).
- Telemetry preview (`/tf telemetry show`). Nothing is sent.

### Fixed
- Commands run with `claude -p` (non-interactive) were not counted as commands.

### Known limits
- Forecast hit rate on new commands at send time is about 67% against an 80% target. See README.
- Not yet run on a real macOS or Linux machine.
