# quotacast

> **100% local. Zero network code.** Everything runs on your machine — prompts, code, and outputs are never stored or sent anywhere. There are **0 lines of network code in `src/`**, verified automatically by [test/labels.test.ts](test/labels.test.ts#L213-L218) on every `npm test` run.

Know roughly how much of your Claude Code 5-hour limit a command will use **before** it runs, and keep control while the agent works. Early prototype (**v0.2**) — forecasts are wide ranges, not exact prices ([accuracy numbers](#accuracy-real-numbers-including-the-bad-ones)). · [Tiếng Việt](README.vi.md)

## Quick Install (< 1 minute)

Requires **Node.js 22.18+** (runs straight from TypeScript source — no build step, zero runtime dependencies).

1. Install as a Claude Code plugin (sets up hooks and `/tf` commands automatically):

```bash
claude plugin marketplace add quotacast/quotacast
claude plugin install quotacast@quotacast
```

2. Enable the live status line & 5-hour `%` limit tracking inside Claude Code:

```text
/tf setup-statusline
```

This automatically fills in the installed path in `~/.claude/settings.json` and **never overwrites** an existing `statusLine` from another tool. Restart your Claude Code session if the status line does not appear right away. *(If you use a custom status line, add `"statusLine": { "type": "command", "command": "node \"<path-to-quotacast>/src/cli.ts\" log-quota" }` manually.)*

**Uninstall** (run `/tf remove-statusline` first so Claude Code stops calling the plugin after removal):

```bash
# 1. Inside Claude Code:
/tf remove-statusline

# 2. In your terminal:
claude plugin uninstall quotacast
claude plugin marketplace remove quotacast
```

> End-to-end install from GitHub (`marketplace add`, `install`, `setup-statusline`, `remove-statusline`) has been verified on Windows. macOS and Linux path handling is covered by unit tests, but **not yet verified on a real macOS or Linux machine.**
>
> Using Antigravity CLI? See [Antigravity (`--provider antigravity`)](#antigravity---provider-antigravity).

## What it does

- **Forecast per command.** When you send a command, it shows a range of the cost (as % of your 5-hour limit when it can convert). Always a range, never one number. It does not guess from keywords or prompt length; it learns from your own past commands.
- **Asks only when it matters.** If the *upper end* of the forecast is bigger than what is left of your limit, the command is blocked **once**. Send the same command again to say yes. `/tf dont-ask on` turns the blocking off.
- **Status line.** Shows the forecast for the next command, and while the agent works, an updated range. Big commands (default: more than 25% of what is left) only get a warning there.
- **Warnings.** "Remaining limit may not be enough" is always on. Low-battery notices at 20% and 10% left.
- **Cost report.** `node src/cli.ts du-an` and `lenh <project>` print the cost per project and per command from Claude Code's own history (read-only).
- **Its own cost.** `/tf overhead` reports what the tool itself costs you over the last 7 days. Goal: under 1% of project cost.

## What it stores, and what it sends

Everything stays in `~/.token-forecast` on your machine.

| Stored on your machine | Never stored, printed or sent |
|---|---|
| Numbers (tokens, costs, steps, timings) | Your prompts |
| Pointers: file paths, line ranges, command names, success or error | The model's answers |
| Session names, recap lines, the short description an agent writes in a label | Your code and tool outputs |
| Limit samples (% used and when) | Credentials, API keys (never read) |

- **Local history files are read-only.** The tool never edits, moves or deletes Claude Code logs or Antigravity `transcript.jsonl` files.
- **Nothing is sent over the network.** quotacast contains no network code at all. There is a `telemetry` setting (default on) and `/tf telemetry show` previews exactly what *would* be sent later: only rounded numbers and codes from an allow-list ([src/privacy.ts](src/privacy.ts)). Turn it off with `/tf config telemetry=off`. Before any real sending is enabled, the legal side will be checked and this README updated.
- Do not want free text kept on disk? `/tf config save-text=off` stops saving session names, recaps and label descriptions, and removes what was saved.

## Commands

Type in Claude Code (the line must stand alone), or run `node src/cli.ts <command>` in a terminal.

| Command | Does |
|---|---|
| `/tf dont-ask on` / `off` | Stop / resume asking before commands that may exceed what is left |
| `/tf setup-statusline` | Add or update quotacast's `statusLine` in `~/.claude/settings.json` (never overwrites other tools) |
| `/tf remove-statusline` | Remove quotacast's `statusLine` from `~/.claude/settings.json` |
| `/tf config` | Show settings |
| `/tf config big-command=0.25` | Warning threshold for big commands |
| `/tf config language=vi` | Message language (`en` default, or `vi`) |
| `/tf config battery=off` | Turn off low-battery notices |
| `/tf overhead [days]` | What the tool itself cost in the last N days (default 7) |
| `/tf quota` | % of the 5-hour limit used |
| `/tf labels` | How well the `[tf]` labels are being written |
| `/tf telemetry show` | Preview of what could be sent (nothing is sent now) |

## Antigravity (`--provider antigravity`)

`quotacast` also supports local Antigravity history (`transcript.jsonl`, read-only) via CLI commands — 100% on your machine with **0 network calls** (`quotacast` never invokes `agy`; you pipe `agy usage --json` yourself).

1. **Record a quota sample** (pipe `agy usage --json` into `stdin`):

```bash
agy usage --json | node src/cli.ts log-quota --provider antigravity
```

2. **Check the 1-line status & next-task forecast:**

```bash
node src/cli.ts statusline --provider antigravity
```

3. **View detailed quota by model group** (`Gemini Models`, `Claude and GPT models`):

```bash
node src/cli.ts quota --provider antigravity
```

- **Isolated local storage:** Antigravity samples are stored separately in `~/.token-forecast/han-muc-antigravity.jsonl`, kept separate from Claude Code (`han-muc.jsonl`), so the two providers never mix.
- **About `(rough)` and `(little data)`:** Until 30 clean quota intervals are recorded, `quotacast` marks the status line with `(rough)` (using a simple `%` per million tokens rate); once 30 clean intervals accumulate, it automatically switches to learning separate weights for each of the 4 token types. Similarly, `(little data)` is shown until 30 real commands are available.

## About the lines Claude Code prints

When quotacast talks to you, Claude Code adds an English lead-in line that the tool cannot change. **This is the tool reporting, not an error.** The tool's own text always starts with `[quotacast]` or `[tf]`.

| You see | It means | What to do |
|---|---|---|
| `UserPromptSubmit operation blocked by hook:` + "may not fit your limit" | Your command was **not sent**. The tool is asking. | To run it: send the exact same command again. To stop being asked: `/tf dont-ask on`. |
| `UserPromptSubmit operation blocked by hook:` + the result of a `/tf` command | The `/tf` command ran locally. "Blocked" means it was **not sent to the model**, so it cost no usage. | Nothing. |
| `Original prompt:` at the end | Claude Code repeats the blocked prompt so you can resend it. | Up arrow, Enter. |
| `Stop says:` or `Stop hook says:` | A note after the agent finished: price of the next step, low battery, or a task bigger than forecast. | Read only. |
| A `Stop` hook line with `[tf] Missing closing label` | The agent skipped its label line; the tool asks once per command (only if `label-retry` is on). | Nothing. Turn off: `/tf config label-retry=off`. |

## Accuracy: real numbers, including the bad ones

One user (the author), one machine. Small samples. Full logs: [docs/accuracy-log.md](docs/accuracy-log.md) and [docs/bench-log.md](docs/bench-log.md).

"Hit" means the real cost fell inside the forecast range. Target: about 80%.

| Test | Commands | Hit | Typical width (upper / lower) |
|---|---|---|---|
| Backtest on old history, formula method | 686 | 84.7% | 10.1x |
| **New commands, forecast at send time, before widening** (from 2026-12-04) | 30 | **63.3%** | 6.6x |
| **New commands, at send time, after widening to learn from recent errors** | 30 | **66.7%** | 6.9x |
| New commands, after the 3rd step of the run | 19 | 89.5% | 4.7x |
| Forecasts the tool really showed at send time | 11 | 54.5% | 8.6x |

**Antigravity (`Gemini Models`, blind evaluation after `8e7a61b`, 2026-12-15):** **30/30** clean quota intervals collected (automatically switched from rough conversion to separate weights for each of the 4 token types), with the core forecast formula kept unchanged.

| Test (Antigravity — `Gemini Models`) | Commands | Hit | Typical width (upper / lower) |
|---|---|---|---|
| Before running (`ok` commands; 0.0% below, 4.5% above) | 22 | **95.5%** | 11.0x |
| Before running (commands with ≥ 3 steps) | 20 | **95.0%** | 9.1x |
| After the 3rd step of the run (5.0% below, 15.0% above) | 20 | **80.0%** | 5.0x |

Bloat warnings triggered on **0 / 22** commands during this evaluation.

What is not good yet:

- **At send time the hit rate is below the 80% target** (about 67%). Every miss was a cost *higher* than the upper end. A planned fix (widening from recent errors) was tried and **did not meet its pre-set bar** (75%). The next idea is written in the log.
- **Ranges are wide:** the upper end is typically 7 to 10 times the lower end. Useful as "small / medium / big", not as a price.
- The old-history 84.7% was measured on data the method was designed on. The 63-67% on new commands is the honest number.
- Converting cost to "% of the 5-hour limit" rests on 32 intervals from 3 windows, and the limit is a whole number, so the error (median 0.5 points) is large relative to small commands.
- "Warned in time" cannot be scored yet: the 5-hour limit has never run out during measurement.
- Task-type guessing by the tool was poor (3 of 9 right), so the tool no longer guesses intent; it only records what the agent writes in its `[tf]` label.

Cost of the tool itself, measured on real sessions: **0.13% to 0.30%** of project cost (goal: under 1%), on 19 to 26 commands. Details and caveats are in the log.

A benchmark with the tool installed (10 fixed tasks, run non-interactively) passed 10/10 both as 10 separate commands and as one command. Only one run each; it does not prove the tool saves money. See [docs/bench-log.md](docs/bench-log.md).

## Known limits

- Built and measured on one person's usage of Claude Code on a Pro plan. Other plans, models and habits may differ a lot.
- Supports Claude Code (default) and Antigravity CLI (`--provider antigravity`, CLI-only for now without a dedicated IDE plugin UI). Subagent work is not forecast separately.
- Dollar figures are the public API price, **not** what your plan charges. Your plan's real limit is only seen as whole-number percents.
- The % of limit is read from the status line data, so it needs the status line set up. In `claude -p` (non-interactive) mode there is no status line and so no new % samples.
- End-to-end plugin install from GitHub (`marketplace add`, `install`, `setup-statusline`, `remove-statusline`) has been verified on Windows; macOS and Linux path handling is unit-tested but not yet run on a real macOS/Linux machine.

## Development

```
npm install
npm run typecheck
npm test
```

Tests use made-up sample data only, never real history. See [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and [CHANGELOG.md](CHANGELOG.md).

## License

Licensed under the Apache License, Version 2.0. See [LICENSE](LICENSE).
