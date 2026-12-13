# Contributing

Thanks for your interest. The project is an early prototype (v0.1) with one maintainer.

**Contributions from outside are not being accepted yet.** The terms for taking outside code (a contributor agreement) are still being decided. Until that is published here, please open an issue to report a bug or suggest an idea instead of sending a pull request.

## Rules any change must follow

These come from the project's privacy and product rules.

1. **Privacy first.** Nothing may be sent over the network. Nothing may print, store or send the content of prompts, answers, code or tool results. Only numbers, codes and pointers (paths, line ranges, command names, success or error). Anything that could ever be sent must go through the allow-list in `src/privacy.ts`.
2. **Claude Code's history files are read-only.** Never edit, move or delete them.
3. **No credentials.** Never read or store login data or API keys.
4. **Tests use made-up data only.** Never real history, never real paths or names. Sample data lives in `test/fixtures`.
5. **Forecasts are ranges**, never a single number, and never based on keyword lists or prompt length.
6. **Accuracy claims need evidence.** Write the pass bar in `docs/accuracy-log.md` *before* running a measurement, and log the result even when it is bad.
7. **No new dependencies** without discussion. Development uses only `typescript` and `@types/node`.

## Working on it

```
npm install
npm run typecheck
npm test
```

Needs Node.js 22.18 or newer. Both checks must pass. Keep commits small with a clear message.
