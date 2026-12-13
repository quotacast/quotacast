# Security

## What this tool touches

- It **reads** Claude Code's history files (read-only) and writes its own summary files to `~/.token-forecast`.
- It runs as hooks and a status-line command inside Claude Code, on your machine, with your user rights.
- It has **no network code** in v0.1.
- It never reads or stores credentials or API keys.

## Reporting a problem

Please do **not** open a public issue for a security problem or a privacy leak (for example, anything that stores or prints prompt text, code or credentials).

Report it privately: use GitHub's "Report a vulnerability" (private security advisory) on the repository once it is public. A direct contact address will be added here before publication.

Please include: what you did, what you expected, what happened, your Claude Code and Node versions, and your operating system. Do not attach real history files or secrets.

You can expect a first answer within about 7 days. This is a one-person project, so there is no guaranteed fix time.

## Supported versions

Only the latest release.

## Known limits

- The summary files in `~/.token-forecast` hold session names, recap lines and short label descriptions (turn off with `/tf config save-text=off`). Anyone with access to your user account can read them.
- Plugin hooks run the code in this repository. Install only from a source you trust.
