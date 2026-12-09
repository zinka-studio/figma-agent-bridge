// Run: node bridge/test/server.test.mjs bridge/server.js  (fake plugin on port 3866, Figma not needed)
// Fake plugin + agent against server.js on a test port. Jobs: code "sleep:<ms>" → plugin answers after ms.
import { spawn } from 'node:child_process';
const PORT = 3866, U = 'http://127.0.0.1:' + PORT, OWNER_TTL = 400;
const srv = spawn(process.execPath, [process.argv[2]], { env: { ...process.env, PICASSO_PORT: String(PORT), PICASSO_OWNER_TTL: String(OWNER_TTL) }, stdio: 'ignore' });
const wait = ms => new Promise(r => setTimeout(r, ms));
const post = (p, b) => fetch(U + p, { method: 'POST', body: JSON.stringify(b || {}) }).then(async r => ({ code: r.status, ...(await r.json()) }));
const get = p => fetch(U + p).then(r => r.json());
let pluginOn = true, busy = false;
async function plugin() {
  while (pluginOn) {
    await post('/beat', { busy });
    if (!busy) { const j = await get('/next'); if (j.id) { busy = true; const ms = +j.code.split(':')[1];
      setTimeout(async () => { await post('/result', { id: j.id, ok: true, value: 'done ' + j.id }); busy = false; }, ms); } }
    await wait(300);
  }
}
const results = []; const check = (name, cond, extra) => { results.push((cond ? 'PASS ' : 'FAIL ') + name + (extra ? '  ' + JSON.stringify(extra) : '')); };
await wait(500);
await post('/hello', { boot: true, fileKey: 'test' });
plugin();
await wait(700);
let r = await post('/run', { code: 'sleep:200', timeout: 5000 }); check('1 normal job returns', r.ok === true, r);
// 2: a second /run while one is running → 409, not queued
const p1 = post('/run', { code: 'sleep:3000', timeout: 10000 }); await wait(800);
r = await post('/run', { code: 'sleep:10', timeout: 5000 }); check('2 second job refused while busy (409)', r.code === 409 && r.busy, { code: r.code, v: r.value });
let st = await get('/status'); check('2b status shows busy + connected while plugin works', st.busy && st.connected, { busy: st.busy, c: st.connected });
r = await p1; check('2c first job still completes', r.ok === true, r);
// 3: caller timeout while job runs in Figma → 504, job stays current, next /run gets 409, then clears
const p3 = post('/run', { code: 'sleep:7000', timeout: 5000 }); r = await p3; check('3 timeout → 504', r.code === 504, { code: r.code, v: r.value });
r = await post('/run', { code: 'sleep:10', timeout: 5000 }); check('3b no stacking after timeout (409)', r.code === 409, { code: r.code });
await wait(2500); r = await post('/run', { code: 'sleep:10', timeout: 5000 }); check('3c clears once Figma answers', r.ok === true, r);
// 4: plugin closes mid-job, reopens → boot hello clears the job
pluginOn = false; await wait(400);
st = await get('/status'); await wait(4500); st = await get('/status'); check('4 plugin gone → not connected', st.connected === false, { c: st.connected });
r = await post('/run', { code: 'sleep:10' }); check('4b run refused while plugin closed (503)', r.code === 503, { code: r.code });
await post('/hello', { boot: true, fileKey: 'test' }); pluginOn = true; busy = false; plugin(); await wait(700);
r = await post('/run', { code: 'sleep:10', timeout: 5000 }); check('4c works after reopen', r.ok === true, r);
// 5: --cancel before dispatch; --reset clears a stuck job
pluginOn = false; await wait(400); // plugin stops polling but heartbeat still fresh for <4s
const p5 = post('/run', { code: 'sleep:10', timeout: 20000 }); await wait(200);
r = await post('/cancel'); check('5 cancel before dispatch', r.ok === true && r.value === 'cancelled', r); r = await p5; check('5b caller told it was cancelled', r.ok === false, r);
st = await get('/status'); check('5c nothing current after cancel', !st.busy, st.job);
// 6: two plugin windows (two files). The one that booted last owns the bridge; the other is told to close.
await post('/hello', { boot: true, iid: 'A', fileKey: 'fileA', fileName: 'A' });
await post('/hello', { boot: true, iid: 'B', fileKey: 'fileB', fileName: 'B' });
r = await post('/beat', { iid: 'A' }); check('6 old window gets close on /beat', r.close === true, r);
// /next is denied but never closes (26.10.2026): it polls before /hello can claim ownership, so
// closing here killed each newly opened window a second after it appeared. /beat does the closing.
let n = await get('/next?iid=A'); check('6b old window denied work on /next, not closed', !n.id && n.close === undefined, n);
r = await post('/hello', { iid: 'A', fileKey: 'fileA', fileName: 'A' }); st = await get('/status'); check('6c old window refresh does not steal the session', r.close === true && st.session.fileKey === 'fileB', { r, f: st.session.fileKey });
r = await post('/beat', { iid: 'B' }); check('6d new window keeps working', r.ok === true && !r.close, r);
const p6 = post('/run', { code: 'sleep:10', timeout: 5000 }); await wait(200);
n = await get('/next?iid=A'); check('6e job never goes to the old window', !n.id, n);
n = await get('/next?iid=B'); check('6f job goes to the new window', !!n.id, n);
await post('/result', { id: n.id, ok: true, value: 'B ran it' }); r = await p6; check('6g result comes back', r.value === 'B ran it', r);
// 7: ownership expires. This is the bug of 26.10.2026: a server outliving its plugin window held the
// dead window's iid forever, so every window opened afterwards was closed one second after it appeared.
await wait(OWNER_TTL + 150); // B goes silent, as a closed Figma window does
r = await post('/beat', { iid: 'C' }); check('7 dead owner released to a fresh window', r.ok === true && !r.close, r);
r = await post('/beat', { iid: 'C' }); check('7b fresh window stays open', !r.close, r);
r = await post('/beat', { iid: 'B' }); check('7c the window that went silent is now the foreign one', r.close === true, r);
console.log(results.join('\n')); srv.kill(); process.exit(results.some(x => x.startsWith('FAIL')) ? 1 : 0);
