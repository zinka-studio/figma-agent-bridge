// Figma Agent Bridge server — local only (127.0.0.1:3855). Node built-ins, no dependencies.
//
// Plugin side:  GET /next (job or {}), POST /result, POST /hello, POST /beat (every second), POST /progress.
// Agent side:   POST /run {code, timeout?} → waits for the result
//               GET  /status → connected, busy, current job, session
//               POST /cancel → drops a job that was not handed to the plugin yet
//               POST /reset  → forgets the current job (use after closing/reopening the plugin)
//
// Stability rules (10.10.2026):
// - Exactly one job in flight. /run while a job runs → 409 with the job's id and age. Nothing piles up.
// - Alive = a heartbeat in the last 4s. The UI iframe beats even while the main thread is busy,
//   so a long job no longer reads as "plugin closed".
// - Each job carries a budget (timeout − 5s). Scripts that use step()/walk() stop themselves at the budget.
// - A caller that times out or disconnects does not kill a job that already reached Figma; the job stays
//   "current" until its result arrives (or /reset), so the next /run can't stack a second job behind it.
// - A fresh plugin instance (hello with boot:true) clears the current job: the old instance is gone.
// - Single instance (22.10.2026): every plugin window sends its own instance id (iid). The last one that booted
//   owns the bridge. Any other window gets {close:true} on /beat and /hello and closes itself, and it is
//   never handed a job. Before this, a window left open in another file kept taking the jobs.
// - Ownership expires after 6s of silence (26.10.2026), and /next never closes a window. Permanent
//   ownership meant a server outliving its plugin window rejected every new window forever, and /next
//   (which polls before /hello can claim ownership) closed fresh windows a second after they opened.
const http = require('http');
const fs = require('fs');
const path = require('path');
// every job's start/end and every plugin (re)connect go to log/jobs.log, so a crash can be traced afterwards
const LOG = path.join(__dirname, 'log', 'jobs.log');
try { fs.mkdirSync(path.dirname(LOG), { recursive: true }); } catch (_) {}
const log = (...a) => { try { fs.appendFileSync(LOG, new Date().toISOString() + ' ' + a.map(x => typeof x === 'string' ? x : JSON.stringify(x)).join(' ').slice(0, 600) + String.fromCharCode(10)); } catch (_) {} };
const PORT = +process.env.FAB_PORT || 3855;
const DEFAULT_TIMEOUT = 120000, MAX_TIMEOUT = 600000;

let session = null, seq = 0, lastBeat = 0, lastPoll = 0, beat = null;
let owner = null, ownerSeen = 0; // iid of the plugin window that booted last, and when it last spoke
let current = null; // { id, code, budget, created, dispatched, dispatchedAt, progress, waiter, timer }

const alive = () => Date.now() - Math.max(lastBeat, lastPoll) < 4000;
const send = (res, code, obj) => {
  if (res.writableEnded) return;
  res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*' });
  res.end(JSON.stringify(obj));
};
const body = req => new Promise(r => { let d = ''; req.on('data', c => d += c); req.on('end', () => { try { r(JSON.parse(d || '{}')); } catch (_) { r({}); } }); });
const jobInfo = j => j && { id: j.id, dispatched: j.dispatched, ageMs: Date.now() - j.created, runningMs: j.dispatchedAt ? Date.now() - j.dispatchedAt : 0, budget: j.budget, progress: j.progress || null, callerWaiting: !!j.waiter };
// Ownership expires (26.10.2026). It used to be permanent, so a server left running after its plugin
// window closed kept the dead window's iid forever and answered every NEW window with {close:true} —
// the plugin shut itself down a second after opening, over and over, and nothing could reconnect
// without restarting the server. An owner that has not spoken for OWNER_TTL no longer exists, so the
// next window that speaks takes over.
const OWNER_TTL = +process.env.FAB_OWNER_TTL || 6000; // lowered by the test suite so it need not wait 6s
const stale = iid => {
  if (!iid) return false;
  if (!owner || Date.now() - ownerSeen > OWNER_TTL) {
    if (owner && owner !== iid) log('ownership expired, bridge released to', iid);
    owner = iid; ownerSeen = Date.now();
    return false;
  }
  if (iid === owner) { ownerSeen = Date.now(); return false; }
  return true;
};
const finish = () => { if (current && current.timer) clearTimeout(current.timer); current = null; };

http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') return send(res, 204, {});
  const url = req.url.split('?')[0];
  const query = new URLSearchParams(req.url.split('?')[1] || '');

  // ---- plugin side ----
  if (url === '/beat') { const bb = await body(req); if (stale(bb.iid)) return send(res, 200, { ok: true, close: true }); if (lastBeat && Date.now() - lastBeat > 6000) log('heartbeat resumed after', Date.now() - lastBeat + 'ms'); lastBeat = Date.now(); beat = bb; return send(res, 200, { ok: true }); }
  if (url === '/next') {
    // /next starts polling the moment the UI iframe loads, BEFORE /hello can claim ownership (that
    // needs a round-trip through the main thread). Closing here killed brand-new windows in the race,
    // so a foreign window is only denied work; /beat, a second later, is what closes it.
    if (stale(query.get('iid'))) return send(res, 200, {});
    lastPoll = Date.now();
    if (current && !current.dispatched) {
      current.dispatched = true; current.dispatchedAt = Date.now();
      log('dispatch', current.id, current.code.split(String.fromCharCode(10)).filter(l => l.startsWith('//')).slice(-1)[0] || '');
      return send(res, 200, { id: current.id, code: current.code, budget: current.budget });
    }
    return send(res, 200, {});
  }
  if (url === '/hello') {
    const b = await body(req);
    if (b.boot && b.iid) {
      if (owner && owner !== b.iid) log('plugin takeover', (session && session.fileName) || '', '->', b.fileName || '');
      owner = b.iid; ownerSeen = Date.now();
    } else if (stale(b.iid)) return send(res, 200, { ok: true, close: true });
    if (b.boot && current) { // a new plugin instance: whatever was running died with the old one
      if (current.waiter) current.waiter({ ok: false, value: 'the plugin was reopened while job ' + current.id + ' was running; the job was lost' });
      finish();
    }
    if (b.boot) log('plugin boot', b.fileName || '', b.currentPage ? b.currentPage.name : '');
    delete b.boot; delete b.iid; session = { ...b, at: new Date().toISOString() };
    return send(res, 200, { ok: true });
  }
  if (url === '/progress') { const m = await body(req); if (current && current.id === m.id) { current.progress = { msg: m.msg, ms: m.ms }; log('progress', m.id, m.ms + 'ms', m.msg); } return send(res, 200, { ok: true }); }
  if (url === '/result') {
    lastPoll = Date.now();
    const m = await body(req);
    log('result', m.id, m.ok ? 'ok' : 'FAIL', (m.ms || '') + 'ms', m.ok ? '' : String(m.value).slice(0, 400));
    if (current && current.id === m.id) { const w = current.waiter; finish(); if (w) w(m); }
    return send(res, 200, { ok: true });
  }

  // ---- agent side ----
  if (url === '/status') return send(res, 200, { connected: alive(), busy: !!current, job: jobInfo(current), pluginBusy: beat ? beat.busy : null, lastBeatMs: lastBeat ? Date.now() - lastBeat : null, session });
  if (url === '/cancel' && req.method === 'POST') {
    if (!current) return send(res, 200, { ok: true, value: 'nothing to cancel' });
    if (!current.dispatched) { const w = current.waiter; finish(); if (w) w({ ok: false, value: 'cancelled before it reached the plugin' }); return send(res, 200, { ok: true, value: 'cancelled' }); }
    return send(res, 409, { ok: false, value: 'job ' + current.id + ' is already running inside Figma and cannot be stopped from here. Wait for it, or close and reopen the plugin, then POST /reset.', job: jobInfo(current) });
  }
  if (url === '/reset' && req.method === 'POST') { const j = jobInfo(current); if (current && current.waiter) current.waiter({ ok: false, value: 'reset' }); finish(); return send(res, 200, { ok: true, cleared: j }); }
  if (url === '/run' && req.method === 'POST') {
    const b = await body(req);
    const timeout = Math.min(Math.max(+b.timeout || DEFAULT_TIMEOUT, 5000), MAX_TIMEOUT);
    if (!alive()) return send(res, 503, { ok: false, value: 'Figma Agent Bridge plugin is not open in Figma.' });
    if (current) return send(res, 409, { ok: false, busy: true, value: 'busy: job ' + current.id + ' is still ' + (current.dispatched ? 'running in Figma' : 'waiting for the plugin') + '. Do not resend; check --status.', job: jobInfo(current) });
    const id = String(++seq);
    current = { id, code: b.code || '', budget: timeout - 5000, created: Date.now(), dispatched: false };
    const job = current;
    job.waiter = m => { job.waiter = null; send(res, m.ok === false && /^busy/.test(String(m.value)) ? 409 : 200, m); };
    job.timer = setTimeout(() => {
      if (current !== job) return;
      const w = job.waiter; job.waiter = null;
      if (!job.dispatched) { finish(); return send(res, 504, { ok: false, value: 'timeout: the plugin never picked the job up (' + timeout + 'ms)' }); }
      // Already in Figma: keep it as current so nothing stacks behind it; the result will clear it.
      if (w) send(res, 504, { ok: false, value: 'timeout after ' + timeout + 'ms; job ' + id + ' is still running in Figma. Do not resend. Wait (--status) or reopen the plugin and --reset.', job: jobInfo(job) });
    }, timeout);
    // Caller went away before the job reached the plugin → drop it instead of running it for nobody.
    res.on('close', () => { if (current === job && !job.dispatched && !res.writableEnded) finish(); else if (current === job) job.waiter = null; });
    return;
  }
  send(res, 404, { error: 'not found' });
}).listen(PORT, '127.0.0.1', () => console.log('Figma Agent Bridge server on http://localhost:' + PORT));
