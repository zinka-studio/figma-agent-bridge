// Figma Agent Bridge — stays open in Figma Desktop and executes jobs sent by the local bridge server.
// Runs locally, so fonts installed on this computer (e.g. Talent FS) are available.
//
// Stability rules (10.10.2026, after the DESIGN 2 freezes):
// - One job at a time. A second job that arrives while one runs is refused, never queued here.
// - Every job gets a time budget from the server. Scripts that loop over nodes should use the
//   cooperative helpers below (step / walk / findAllSafe): they yield to the event loop every ~40ms,
//   so Figma never shows "plugin not responding", and they throw "deadline" once the budget is spent,
//   so a slow script ends itself instead of running on after the caller gave up.
// - A plain node.findAll() over a big tree is one synchronous call and cannot be interrupted.
//   Prefer walk()/findAllSafe() for anything bigger than one section.
figma.showUI(__html__, { width: 300, height: 180, title: 'Figma Agent Bridge' });

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
const MAX_RESULT_CHARS = 8000000;
let running = null; // { id, start }

function info() {
  return {
    fileKey: figma.fileKey || null,
    fileName: figma.root.name,
    currentPage: { id: figma.currentPage.id, name: figma.currentPage.name },
    pages: figma.root.children.map(p => ({ id: p.id, name: p.name })),
    selection: figma.currentPage.selection.map(n => ({ id: n.id, name: n.name, type: n.type })),
  };
}

const tick = () => new Promise(r => setTimeout(r, 0));

function makeCtx(id, budgetMs) {
  const start = Date.now();
  let last = start, steps = 0;
  const progress = msg => figma.ui.postMessage({ type: 'progress', id, msg: String(msg).slice(0, 300), ms: Date.now() - start });
  // Call inside long loops: yields every ~40ms and aborts once the budget is spent.
  async function step() {
    steps++;
    const now = Date.now();
    if (budgetMs && now - start > budgetMs) throw new Error('deadline: job exceeded ' + budgetMs + 'ms (step ' + steps + '). Split the work into smaller jobs.');
    if (now - last > 40) { last = now; await tick(); }
  }
  // Depth-first walk that yields between nodes. visit(node) may return false to skip that node's children.
  // o.skip(node) → true skips the node and its subtree entirely (e.g. TEXT_PATH, huge vectors).
  async function walk(root, visit, o = {}) {
    const skip = o.skip || (() => false);
    const stack = [root];
    while (stack.length) {
      const n = stack.pop();
      await step();
      if (n !== root && skip(n)) continue;
      let r;
      try { r = await visit(n); } catch (e) { if (o.onError) o.onError(n, e); else throw e; }
      if (r === false) continue;
      if ('children' in n) for (let i = n.children.length - 1; i >= 0; i--) stack.push(n.children[i]);
    }
  }
  async function findAllSafe(root, pred = () => true, o = {}) {
    const out = [];
    await walk(root, n => { if (n !== root && pred(n)) out.push(n); }, o);
    return out;
  }
  return { progress, step, walk, findAllSafe };
}

// Results cross postMessage, which cannot carry a Symbol. figma.mixed IS a Symbol (mixed radius,
// stroke weight, font…), and before 10.10.2026 one of those inside a result made postMessage throw,
// so no result was ever sent and the job looked frozen forever. Now every result is round-tripped
// through JSON: symbols become "mixed", functions/undefined drop, cycles become a string.
function safeValue(value) {
  let s;
  try { s = JSON.stringify(value, (k, v) => typeof v === 'symbol' ? 'mixed' : typeof v === 'bigint' ? String(v) : v); }
  catch (e) { return 'unserializable result: ' + String(e && e.message || e); }
  if (s === undefined) return null;
  if (s.length > MAX_RESULT_CHARS) return { truncated: true, chars: s.length, head: s.slice(0, 20000) };
  return JSON.parse(s);
}
// Last line of defence: if posting still fails, post a plain error so the server always gets an answer.
function postResult(m) {
  try { figma.ui.postMessage(m); }
  catch (e) { figma.ui.postMessage({ type: 'result', id: m.id, ok: false, ms: m.ms, value: 'result could not be sent: ' + String(e && e.message || e) }); }
}

async function runJob(msg) {
  if (running) {
    figma.ui.postMessage({ type: 'result', id: msg.id, ok: false, value: 'busy: job ' + running.id + ' is still running (' + (Date.now() - running.start) + 'ms)' });
    return;
  }
  running = { id: msg.id, start: Date.now() };
  let ok = true, value;
  try {
    const ctx = makeCtx(msg.id, msg.budget || 0);
    const fn = new AsyncFunction('figma', 'info', 'progress', 'step', 'walk', 'findAllSafe', 'tick', msg.code);
    value = await fn(figma, info, ctx.progress, ctx.step, ctx.walk, ctx.findAllSafe, tick);
  } catch (e) {
    ok = false;
    value = e && e.stack ? String(e.stack) : (e && e.message ? e.message : String(e));
  }
  const ms = Date.now() - running.start;
  running = null;
  postResult({ type: 'result', id: msg.id, ok, ms, value: safeValue(value) });
}

figma.ui.onmessage = msg => {
  if (!msg || !msg.type) return;
  if (msg.type === 'close') { figma.closePlugin('Figma Agent Bridge נפתח בקובץ אחר, החלון הזה נסגר'); return; }
  if (msg.type === 'hello') { figma.ui.postMessage({ type: 'hello', info: info() }); return; }
  if (msg.type === 'job') { runJob(msg).catch(e => figma.ui.postMessage({ type: 'result', id: msg.id, ok: false, value: 'runner crashed: ' + String(e) })); }
};

// Selection/page changes only refresh the session info; never during a job (the UI would be flooded).
const refresh = () => { if (!running) figma.ui.postMessage({ type: 'hello', info: info() }); };
figma.on('selectionchange', refresh);
figma.on('currentpagechange', refresh);
