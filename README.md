# Figma Agent Bridge

A local bridge that lets an AI agent (Claude Code, Codex, Cursor, any agent with a shell) run **Figma Plugin API** scripts inside a Figma file you have open — create, edit and read nodes, with local fonts, without the Figma REST API.

```
agent ──node bridge/run.js script.js──▶ local server (127.0.0.1:3855) ◀──polls── Figma plugin (open in your file)
```

## Why not the REST API or Figma MCP?

| | Figma REST API | Figma MCP | Figma Agent Bridge |
|---|---|---|---|
| Where code runs | Figma servers, over the internet | Figma's server / desktop app | Inside your open file, as a local development plugin |
| Needs | Access token | Plan with MCP access | Figma Desktop only |
| Write to the file | Very limited | Whatever tools Figma exposes | Full Plugin API |
| Local fonts | No | Partial | Yes |
| Rate limits | Yes | Yes | None — all local |

It uses Figma's own, official **Plugin API** — the same API every Figma plugin uses. Nothing is bypassed; the agent just sends the script to a plugin you opened.

- Node 18+, zero dependencies.
- Local only: the server listens on 127.0.0.1, the plugin may only reach `http://localhost:3855`.
- One job at a time, heartbeat, per-job time budget — a long script can't silently freeze Figma.

## Install (once)

1. `git clone <this repo>` (or unzip) anywhere.
2. Start the server: `npm start` (or `node bridge/server.js`). Leave it running.
3. In **Figma Desktop**: menu → Plugins → Development → **Import plugin from manifest…** → choose `bridge/plugin/manifest.json`.
   This is once per Figma account; afterwards the plugin is listed in every file under Plugins → Development.
4. Open your file → Plugins → Development → **Figma Agent Bridge**. Keep its window open while the agent works.
5. Check: `npm run status` → `connected: true` with the fileKey and page.

## Use

```bash
node bridge/run.js examples/hello.js            # run a script, prints JSON result
node bridge/run.js a.js b.js --timeout=300000   # files are concatenated; timeout up to 600000 ms
node bridge/run.js --status                     # connected, busy, current job, progress
node bridge/run.js --link "figma-agent://<fileKey>/<pageId>?sel=..."   # resolve a link copied from the plugin
node bridge/run.js --cancel | --reset
```

A script is the **body of an async function** with `figma` in scope. `return` any JSON value.
Helpers available inside: `await step()` (yield to Figma; call inside loops), `await walk(root, visit, {skip})`,
`await findAllSafe(root, pred, {skip})`, `progress('text')`, `info()`.

## Rules that keep Figma alive

- **Never** `figma.currentPage.findAll()` over a whole page — use `walk`/`findAllSafe` frame by frame.
- A job that timed out on your side may still be running in Figma. **Do not resend it.** Check `--status`.
- Stuck: close and reopen the plugin window; the server clears the job (`--reset` forces it).
- Only one plugin window owns the bridge (the last opened). Close it in other files.
- Load fonts (`await figma.loadFontAsync(...)`) before editing text.

## Optional

- `projects/_registry.json` maps a fileKey to a project (see `_registry.example.json`); `--status` then reports the project.
- `bridge/lib/_core.js` — shared builder helpers (`T`, `AL`, `button`, `section`, `replaceSection`…), configured by a `CFG` object (`bridge/lib/CFG.example.js`). Concatenate: `run.js cfg.js bridge/lib/_core.js build.js`.
- `bridge/lib/ui-frame.js`, `bridge/lib/mobile.js` — component-inventory frame and desktop→mobile conversion, each with a `*.cfg.example.js`.
- Tests: `npm test`.

For agents: read `AGENTS.md`. Hebrew install guide: `INSTALL-HE.md`.

## License

MIT — see `LICENSE`.
