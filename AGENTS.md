# Instructions for AI agents using Figma Agent Bridge

You control Figma through this repo. Follow this exactly.

## Setup check (every session)
1. `node bridge/run.js --status`. If the server is not reachable, start it in the background: `node bridge/server.js` (port 3855).
2. If `connected` is false, ask the user to open the file in Figma Desktop and run Plugins → Development → Figma Agent Bridge.
   If the plugin is missing there, walk the user through: Plugins → Development → Import plugin from manifest → `bridge/plugin/manifest.json` (once per account).
3. Confirm the `fileKey` and page in the status output match what the user means before writing.

## Writing scripts
- Script = async function body, `figma` in scope, `return` JSON. Write it to a file, run `node bridge/run.js file.js --timeout=120000`.
- Start read-only: list frames on the page (`examples/list-frames.js`), then work on one frame by id.
- In loops call `await step()`. For searching use `await walk(root, fn, {skip})` or `await findAllSafe(root, pred, {skip})` on one frame — never `findAll` on a page.
- Load every font of a text node before changing it.
- Instances: you cannot resize/reorder inside an instance; edit the main component (`await node.getMainComponentAsync()`).
- Long work: split into several runs; report `progress('...')`.

## When something goes wrong
- HTTP 409 = a job is still running. Do **not** resend. Poll `--status` until `busy` is false, or ask the user to reopen the plugin and run `--reset`.
- Timeout on your side ≠ job stopped in Figma. Check `--status` first.
- Never claim a change is done without reading it back (a second script returning the changed values) or a screenshot.
