// Figma Agent Bridge — shared build helpers (generic). Concatenated by the project's run.sh:
//   <project>/_lib.js (CFG + project helpers)  →  bridge/lib/_core.js (this file)  →  <section script>
// Everything project-specific comes from CFG (see bridge/lib/CFG.example.js). Runs inside the plugin's
// async function with `figma` in scope. No globals are written; everything is top-level const/function.
const CFG_ = Object.assign({
  paintPrefix: '',            // paint styles are looked up as paintPrefix + key   (e.g. 'YM/')
  textPrefix: '',             // text styles as textPrefix + key                   (e.g. 'YM/' → 'D/H2')
  font: { family: null, styles: [] },   // preloaded once; null = load per text node from its style
  icons: { map: {}, color: 'Ink' },     // name → node id of an icon on the file; default colour key
  frame: { name: 'עמוד הבית', width: { D: 1440, M: 390 }, x: { default: { D: 0, M: 0 } }, bg: 'White' },
  graphicsFrame: null,        // name of a frame holding COMPONENTs named g/<name>
  colors: { ink: 'Ink', white: 'White', line: 'Line', soft: 'Ink soft' },
  placeholder: { fill: 'Teal 100', stroke: 'Teal 700', text: 'Teal 800 (text)', radius: 24 },
  button: { pad: { D: [17, 28, 17, 28], M: [15, 24, 15, 24] }, radius: 999, arrow: 'arrowLeft', arrowSize: { D: 20, M: 18 },
    variants: { accent: { bg: 'Teal 600 (logo)', fg: 'Ink' }, ink: { bg: 'Ink', fg: 'White' }, white: { bg: 'White', fg: 'Ink' }, ghost: { stroke: 'Ink', fg: 'Ink', strokeOnDark: 'White', fgOnDark: 'White' } } },
  link: { color: 'Teal 800 (text)', arrow: 'arrowLeft', size: 18 },
}, typeof CFG !== 'undefined' ? CFG : {});

// ---- styles ----
const PS = {}; for (const s of await figma.getLocalPaintStylesAsync()) if (s.name.startsWith(CFG_.paintPrefix)) PS[s.name.slice(CFG_.paintPrefix.length)] = s;
const TS = {}; for (const s of await figma.getLocalTextStylesAsync()) if (s.name.startsWith(CFG_.textPrefix)) TS[s.name.slice(CFG_.textPrefix.length)] = s;
if (CFG_.font.family) for (const st of CFG_.font.styles) await figma.loadFontAsync({ family: CFG_.font.family, style: st });
const hex = h => ({ r: parseInt(h.slice(1, 3), 16) / 255, g: parseInt(h.slice(3, 5), 16) / 255, b: parseInt(h.slice(5, 7), 16) / 255 });
const DESK_X = CFG_.frame.x.default.D, MOB_X = CFG_.frame.x.default.M;

async function paint(node, key, prop = 'fill') {
  const s = PS[key]; if (!s) throw new Error('no paint ' + key);
  if (prop === 'fill') await node.setFillStyleIdAsync(s.id); else await node.setStrokeStyleIdAsync(s.id);
}
// ---- text (create) ----
// style key like 'D/H2', colour paint key like 'Ink'
async function T(parent, chars, style, color = CFG_.colors.ink, opts = {}) {
  const t = figma.createText();
  if (!TS[style]) throw new Error('no text style ' + style);
  await t.setTextStyleIdAsync(TS[style].id);
  t.characters = chars;
  await paint(t, color);
  t.textAlignHorizontal = opts.align || 'RIGHT';
  if (opts.w) { t.textAutoResize = 'HEIGHT'; t.resize(opts.w, t.height); } else t.textAutoResize = 'WIDTH_AND_HEIGHT';
  if (opts.name) t.name = opts.name;
  if (parent) parent.appendChild(t);
  if (opts.fill && parent && parent.layoutMode && parent.layoutMode !== 'NONE') t.layoutSizingHorizontal = 'FILL';
  return t;
}
// ---- text (edit a clone, keeps global styles) ----
async function loadAll(t) { for (const f of t.getRangeAllFontNames(0, t.characters.length)) await figma.loadFontAsync(f); }
// parts[i] inherits the style of source segment i (last one reused). setT(node, ['רגיל ', 'מודגש']) for a two-weight headline.
async function setT(t, parts) {
  if (typeof parts === 'string') parts = [parts];
  await loadAll(t);
  const segs = t.getStyledTextSegments(['fontName', 'fontSize', 'fills', 'textStyleId', 'fillStyleId', 'lineHeight', 'letterSpacing']);
  const pick = parts.map((_, i) => segs[Math.min(i, segs.length - 1)]);
  t.characters = parts.join('');
  let pos = 0;
  for (let i = 0; i < parts.length; i++) {
    const s = pick[i], a = pos, b = pos + parts[i].length; pos = b;
    if (a === b) continue;
    await figma.loadFontAsync(s.fontName);
    if (s.textStyleId) await t.setRangeTextStyleIdAsync(a, b, s.textStyleId);
    t.setRangeFontName(a, b, s.fontName);
    if (s.fillStyleId) await t.setRangeFillStyleIdAsync(a, b, s.fillStyleId); else t.setRangeFills(a, b, s.fills);
  }
  return t;
}
// ---- layout ----
// auto-layout frame. dir 'V' | 'H'. RTL: in 'H' frames call add() which prepends (so first added = rightmost).
function AL(parent, name, dir = 'V', gap = 0, o = {}) {
  const f = figma.createFrame(); f.name = name; f.fills = [];
  f.layoutMode = dir === 'V' ? 'VERTICAL' : 'HORIZONTAL';
  f.itemSpacing = gap; f.clipsContent = !!o.clip;
  const p = o.pad || [0, 0, 0, 0]; f.paddingTop = p[0]; f.paddingRight = p[1]; f.paddingBottom = p[2]; f.paddingLeft = p[3];
  f.primaryAxisSizingMode = 'AUTO'; f.counterAxisSizingMode = 'AUTO';
  f.counterAxisAlignItems = o.cross || (dir === 'V' ? 'MAX' : 'CENTER');
  f.primaryAxisAlignItems = o.main || (dir === 'H' ? 'MAX' : 'MIN');
  if (parent) parent.appendChild(f);
  if (o.w) { f.counterAxisSizingMode = dir === 'V' ? 'FIXED' : f.counterAxisSizingMode; if (dir === 'V') f.resize(o.w, Math.max(f.height, 1)); else { f.primaryAxisSizingMode = 'FIXED'; f.resize(o.w, Math.max(f.height, 1)); } }
  if (o.fillW && parent && parent.layoutMode && parent.layoutMode !== 'NONE') f.layoutSizingHorizontal = 'FILL';
  return f;
}
// RTL add for horizontal rows: insert at index 0 so reading order runs right→left
function add(row, node) { row.insertChild(0, node); return node; }
function rtl(row) { const kids = [...row.children]; kids.reverse().forEach((k, i) => row.insertChild(i, k)); return row; }
const hideParent = n => { if (n) n.parent.visible = false; };

// ---- icons: instance clone from the project's icon set (CFG.icons.map), recoloured to one paint style ----
async function icon(parent, key, size = 24, color = CFG_.icons.color) {
  const id = CFG_.icons.map[key]; if (!id) throw new Error('no icon ' + key + ' in CFG.icons.map');
  const src = await figma.getNodeByIdAsync(id); if (!src) throw new Error('icon node missing ' + id);
  const c = src.clone(); c.name = 'icon/' + key;
  if (parent) parent.appendChild(c);
  c.rescale(size / c.width);
  for (const v of c.findAll(n => 'fills' in n && n.type !== 'INSTANCE' && n.type !== 'FRAME')) {
    if (Array.isArray(v.fills) && v.fills.length) await paint(v, color);
    if (Array.isArray(v.strokes) && v.strokes.length) await paint(v, color, 'stroke');
  }
  return c;
}
// ---- components ----
// pill button. variant from CFG.button.variants (accent | ink | ghost | white by default)
async function button(parent, label, variant = 'accent', m = 'D', o = {}) {
  const B = CFG_.button, V = B.variants[variant]; if (!V) throw new Error('no button variant ' + variant);
  const b = AL(parent, 'button/' + variant, 'H', 10, { pad: B.pad[m], cross: 'CENTER' });
  b.cornerRadius = B.radius;
  const fg = o.onDark && V.fgOnDark ? V.fgOnDark : V.fg;
  if (V.bg) await paint(b, V.bg);
  if (V.stroke) { b.strokeWeight = 1.5; await paint(b, o.onDark && V.strokeOnDark ? V.strokeOnDark : V.stroke, 'stroke'); }
  await T(b, label, m + '/Button', fg);
  if (o.arrow !== false && B.arrow) { const i = await icon(null, B.arrow, B.arrowSize[m], fg); b.appendChild(i); }
  return b;
}
// text link with arrow (RTL: text then arrow on the left)
async function link(parent, label, m = 'D', color = CFG_.link.color) {
  const r = AL(parent, 'link', 'H', 8, { cross: 'CENTER' });
  await T(r, label, m + '/Label', color);
  if (CFG_.link.arrow) { const i = await icon(null, CFG_.link.arrow, CFG_.link.size, color); r.appendChild(i); }
  return r;
}
// marked placeholder for missing media
async function ph(parent, w, h, label, m = 'D', o = {}) {
  const P = CFG_.placeholder;
  const f = figma.createFrame(); f.name = 'PLACEHOLDER – ' + label; f.resize(w, h); f.cornerRadius = o.r ?? P.radius;
  await paint(f, o.fill || P.fill);
  f.layoutMode = 'VERTICAL'; f.primaryAxisAlignItems = 'CENTER'; f.counterAxisAlignItems = 'CENTER'; f.primaryAxisSizingMode = 'FIXED'; f.counterAxisSizingMode = 'FIXED';
  f.dashPattern = [6, 6]; f.strokeWeight = 1.5; await paint(f, P.stroke, 'stroke'); f.strokeAlign = 'INSIDE';
  const t = await T(f, '[' + label + ']', m + '/Small', P.text, { align: 'CENTER', w: Math.min(w - 32, 360) });
  if (parent) parent.appendChild(f);
  return f;
}
// marked placeholder text (missing copy)
async function phText(parent, label, style, o = {}) {
  return T(parent, '[' + label + ']', style, o.color || CFG_.placeholder.text, o);
}
async function section(page, name, w, o = {}) {
  const s = AL(page, name, 'V', o.gap ?? 0, { pad: o.pad || [0, 0, 0, 0], cross: o.cross || 'MAX', w });
  s.counterAxisSizingMode = 'FIXED'; s.resize(w, 10); s.primaryAxisSizingMode = 'AUTO';
  if (o.bg) await paint(s, o.bg);
  if (page && page.layoutMode && page.layoutMode !== 'NONE') s.layoutSizingHorizontal = 'FILL';
  s.clipsContent = o.clip ?? false;
  return s;
}
// page frame (vertical auto-layout) — created once, sections appended; replaces a section with the same name.
// Name: CFG.frame.name [+ ' ' + VERSION] + ' / desktop 1440' | ' / mobile 390'. Position: CFG.frame.x[VERSION] or x.default.
async function pageFrame(m) {
  const F = CFG_.frame, V = (typeof VERSION !== 'undefined') ? VERSION : null;
  const name = F.name + (V ? ' ' + V : '') + (m === 'D' ? ' / desktop ' + F.width.D : ' / mobile ' + F.width.M);
  const PX = ((V && F.x[V]) || F.x.default)[m];
  let p = figma.currentPage.findChild(n => n.name === name);
  if (!p) {
    p = figma.createFrame(); p.name = name; p.layoutMode = 'VERTICAL'; p.primaryAxisSizingMode = 'AUTO'; p.counterAxisSizingMode = 'FIXED';
    p.resize(F.width[m], 100); p.x = PX; p.y = 0; p.clipsContent = true; await paint(p, F.bg);
  }
  return p;
}
function replaceSection(p, name, index) {
  const old = p.findChild(n => n.name === name || n.name.startsWith(name + ' ·')); let idx = index;
  if (old) { idx = p.children.indexOf(old); old.remove(); }
  return idx;
}
async function place(p, s, idx) { if (idx != null && idx <= p.children.length) p.insertChild(idx, s); else p.appendChild(s); s.layoutSizingHorizontal = 'FILL'; return s; }
function line(parent, w, key = CFG_.colors.line) { const r = figma.createRectangle(); r.resize(w, 1); r.name = 'hairline'; parent && parent.appendChild(r); return paint(r, key).then(() => r); }

// ---- graphics: instance of a COMPONENT named g/<name> inside CFG.graphicsFrame ----
async function G(parent, name, o = {}) {
  if (!CFG_.graphicsFrame) throw new Error('CFG.graphicsFrame not set');
  const gf = figma.currentPage.findChild(n => n.name === CFG_.graphicsFrame); if (!gf) throw new Error('no graphics frame ' + CFG_.graphicsFrame);
  const c = gf.findOne(n => n.type === 'COMPONENT' && n.name === 'g/' + name); if (!c) throw new Error('no graphic ' + name);
  const i = c.createInstance(); if (parent) parent.appendChild(i);
  if (o.w) i.rescale(o.w / i.width);
  if (o.rot) i.rotation = o.rot;
  if (o.abs && parent && parent.layoutMode && parent.layoutMode !== 'NONE') i.layoutPositioning = 'ABSOLUTE';
  if (o.x != null) i.x = o.x; if (o.y != null) i.y = o.y;
  if (o.name) i.name = o.name;
  return i;
}
// label + long hairline arrow graphic (RTL: arrow on the left)
async function longLink(parent, label, m = 'D', color = CFG_.colors.ink) {
  const r = AL(parent, 'link (long arrow)', 'H', 14, { cross: 'CENTER' });
  await T(r, label, m + '/Label', color);
  const a = await G(null, 'arrow-line-long', { w: m === 'D' ? 56 : 44 }); r.appendChild(a);
  return r;
}
