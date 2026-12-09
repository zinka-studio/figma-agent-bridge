// Figma Agent Bridge scratch cleanup — moves one-off probe scripts out of a project's agent-pages dir.
//   node bridge/clean-scratch.js <agent-pages dir>           → dry run: lists what would move
//   node bridge/clean-scratch.js <agent-pages dir> --apply   → moves them into <dir>/scratch/
// A file `_*.js` is KEPT when it is `_lib.js` or when its name appears in run.sh, shot.sh, _lib.js,
// any `sNN_*.js` or `v*_*.js` build script. Everything else that starts with `_` and ends with `.js`
// is a probe (one-off read/fix script) and goes to scratch/. Run at the end of every round.
const fs = require('fs');
const path = require('path');
const dir = process.argv[2]; const apply = process.argv.includes('--apply');
if (!dir || !fs.existsSync(dir)) { console.error('usage: clean-scratch.js <agent-pages dir> [--apply]'); process.exit(1); }
const files = fs.readdirSync(dir).filter(f => fs.statSync(path.join(dir, f)).isFile());
const keepers = files.filter(f => /^(run\.sh|shot\.sh|_lib\.js|s\d\d_.*\.js|v\d+_.*\.js)$/.test(f));
const text = keepers.map(f => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
const probes = files.filter(f => /^_.*\.js$/.test(f) && f !== '_lib.js' && !text.includes(f));
if (!probes.length) { console.log('nothing to clean'); process.exit(0); }
if (apply) { fs.mkdirSync(path.join(dir, 'scratch'), { recursive: true }); for (const f of probes) fs.renameSync(path.join(dir, f), path.join(dir, 'scratch', f)); }
console.log((apply ? 'moved to scratch/: ' : '[dry] would move to scratch/: ') + probes.length + '\n' + probes.join('\n'));
