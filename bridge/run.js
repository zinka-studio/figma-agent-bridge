// Agent CLI: node run.js <script.js> [more.js…] [--timeout=ms]  (files are concatenated)
//   --status | --project | --link "figma-agent://…" | --registry | --cancel | --reset
// Long jobs: inside the script use step() in loops, or walk()/findAllSafe() instead of node.findAll(), so the job
// yields to Figma and stops itself at the budget (timeout − 5s). Never resend a job that timed out: check --status.
// Sends a Plugin API script to the open Figma Agent Bridge plugin and prints the result as JSON.
// The script body runs inside an async function with `figma` and `info()` in scope; `return` a JSON-able value.
const fs = require('fs');
const http = require('http');
const path = require('path');
const arg = process.argv[2];
const req = (path, method, data) => new Promise((resolve, reject) => {
  const r = http.request({ host: '127.0.0.1', port: 3855, path, method, headers: { 'Content-Type': 'application/json' } }, res => {
    let d = ''; res.setEncoding('utf8'); res.on('data', c => d += c); res.on('end', () => { if (res.statusCode >= 400) process.exitCode = 1; resolve(d); });
  });
  r.on('error', reject); if (data) r.write(data); r.end();
});
const ROOT = path.join(__dirname, '..');
const REG = path.join(ROOT, 'projects', '_registry.json');
// Resolve the registry row for a fileKey and validate its paths on disk.
// `warn` lists anything that will break a round: a scripts dir or a spec file that does not exist.
function project(session) {
  try {
    const reg = JSON.parse(fs.readFileSync(REG, 'utf8')); const p = reg[session && session.fileKey];
    if (!p) return null;
    const out = { ...p, fileKey: session.fileKey }; const warn = [];
    if (p.spec && !fs.existsSync(path.join(ROOT, p.spec))) warn.push('spec file missing: ' + p.spec);
    if (p.scripts && !fs.existsSync(p.scripts)) warn.push('scripts dir missing: ' + p.scripts);
    if (p.scripts && /\n|\r/.test(p.scripts)) warn.push('scripts path contains a newline — fix the JSON escaping (\\\\ not \\)');
    if (warn.length) out.warn = warn;
    return out;
  } catch (e) { return { error: 'registry unreadable: ' + e.message }; }
}
(async () => {
  try {
    if (!arg || arg === '--status') {
      const st = JSON.parse(await req('/status', 'GET'));
      st.project = project(st.session);
      if (st.connected && !st.project) st.hint = 'unknown fileKey — add it to projects/_registry.json (or work read-only on the current page)';
      if (st.project && st.project.warn) st.warn = st.project.warn;
      return console.log(JSON.stringify(st));
    }
    if (arg === '--link') {
      // node run.js --link "figma-agent://<fileKey>/<pageId>?sel=..&name=..&page=.."  → resolves the link, checks it against the live session
      const raw = process.argv[3] || ''; const m = raw.match(/^figma-agent:\/\/([^/]+)\/([^?]+)(?:\?(.*))?$/);
      if (!m) { console.log(JSON.stringify({ ok: false, value: 'not a figma-agent:// link' })); process.exitCode = 1; return; }
      const q = Object.fromEntries(new URLSearchParams(m[3] || ''));
      const link = { fileKey: m[1], pageId: m[2], pageName: q.page || null, fileName: q.name || null, selection: q.sel ? q.sel.split(',') : [] };
      const st = JSON.parse(await req('/status', 'GET'));
      const live = st.session || {};
      const out = { ok: true, link, project: project({ fileKey: link.fileKey }), bridge: { connected: st.connected, sameFile: live.fileKey === link.fileKey, samePage: live.currentPage && live.currentPage.id === link.pageId, liveFile: live.fileName || null, livePage: live.currentPage ? live.currentPage.name : null } };
      const warn = [];
      if (!out.project) out.hint = 'unknown fileKey — add it to projects/_registry.json';
      if (out.project && out.project.warn) warn.push(...out.project.warn);
      if (st.connected && !out.bridge.sameFile) warn.push('the bridge is open in a different file than the link');
      if (warn.length) out.warn = warn;
      return console.log(JSON.stringify(out));
    }
    if (arg === '--project') { const st = JSON.parse(await req('/status', 'GET')); return console.log(JSON.stringify(project(st.session))); }
    if (arg === '--registry') {
      // offline check of every registry row (no bridge needed)
      const reg = JSON.parse(fs.readFileSync(REG, 'utf8'));
      const rows = Object.keys(reg).filter(k => k[0] !== '_').map(k => { const p = project({ fileKey: k }); return { fileKey: k, slug: p.slug, ok: !p.warn, warn: p.warn || [] }; });
      return console.log(JSON.stringify(rows, null, 1));
    }
    if (arg === '--cancel') return console.log(await req('/cancel', 'POST', '{}'));
    if (arg === '--reset') return console.log(await req('/reset', 'POST', '{}'));
    // one or more script files: concatenated in order (e.g. <project>/_lib.js bridge/lib/_core.js <section.js>)
    const files = process.argv.slice(2).filter(f => !f.startsWith('--'));
    const code = files.map(f => fs.readFileSync(f, 'utf8')).join('\n');
    console.log(await req('/run', 'POST', JSON.stringify({ code })));
  } catch (e) { console.log(JSON.stringify({ ok: false, value: 'bridge server not running: ' + e.message })); process.exitCode = 1; }
})();
