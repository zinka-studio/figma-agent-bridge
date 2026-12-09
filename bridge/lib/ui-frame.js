// Figma Agent Bridge — UI frame builder (route A, step 9 of references/design-language.md).
// Reads the approved homepage, finds every repeating design pattern ("component" = any repeating pattern, not only
// technical Figma components), and builds a frame "UI / <slug>" beside the homepage: one row per category, one cell per
// pattern (clone of a representative instance + label), each cell turned into a real Figma component, with a colour
// variable collection bound to the components' fills where a paint style matches 1:1. Originals are never touched.
//
// Run:  node bridge/run.js <ui-frame.cfg.js> bridge/lib/ui-frame.js        (run.js concatenates its file arguments)
// Config (define before this file):
//   const UI_CFG = { slug: 'ogen-katan', homepageId: '21196:107', dry: true,
//     rowWidth: 3400, maxPerCategory: 24, labelFont: { family: 'Inter', style: 'Regular' },
//     rules: { header: /header|nav|menu|תפריט/i, hero: /hero|הירו/i, faq: /faq|שאלות/i, form: /form|contact|cta|טופס|צור קשר|הרשמ/i,
//              footer: /footer|פוטר/i, button: /button|btn|cta|כפתור/i, icon: /icon|אייקון/i, graphic: /plus|ribbon|loop|decor|shape|חתימה|גרפיקה|קישוט/i } }
// dry: true  → returns the proposed inventory as JSON and creates nothing. Review it, then run with dry: false.
// Self-contained: needs only `figma`; works with or without bridge/lib/_core.js in front of it.
const U = Object.assign({ dry: true, rowWidth: 3400, maxPerCategory: 24, labelFont: { family: 'Inter', style: 'Regular' }, rules: {} }, typeof UI_CFG !== 'undefined' ? UI_CFG : {});
const R = Object.assign({ header: /header|nav|menu|תפריט/i, hero: /hero|הירו/i, faq: /faq|שאלות/i, form: /form|contact|cta|טופס|צור קשר|הרשמ|השאירו/i,
  footer: /footer|פוטר/i, button: /button|btn|cta|כפתור/i, icon: /icon|אייקון/i, graphic: /plus|ribbon|loop|decor|shape|wave|blob|חתימה|גרפיקה|קישוט|פלוס|סרט/i }, U.rules);
if (!U.slug || !U.homepageId) throw new Error('UI_CFG.slug and UI_CFG.homepageId are required');
const CATS = ['כותרות וטקסט', 'כפתורים וניווט', 'כרטיסים', 'הירו ואזורי תוכן', 'טפסים ו-CTA', 'שאלות נפוצות', 'חתימות וגרפיקה', 'אייקונים'];
const home = await figma.getNodeByIdAsync(U.homepageId);
if (!home || !('children' in home)) throw new Error('homepage not found: ' + U.homepageId);
const VEC = new Set(['VECTOR', 'BOOLEAN_OPERATION', 'ELLIPSE', 'STAR', 'POLYGON', 'LINE', 'RECTANGLE']);
// local style names by id (getStyleByIdAsync needs Figma's servers and fails offline; local lookups do not)
const TSTYLES = {}; for (const s of await figma.getLocalTextStylesAsync()) TSTYLES[s.id] = s.name;
// main component of an instance without a server round-trip when possible
const mainOf = async inst => { try { return await inst.getMainComponentAsync(); } catch (_) { try { return inst.mainComponent; } catch (__) { return null; } } };
const has = n => 'children' in n;
const stem = s => (s || '').replace(/\s*\d+$/, '').replace(/\s*copy.*$/i, '').trim().toLowerCase();
const r10 = v => Math.round(v / 10) * 10;
const texts = n => has(n) ? n.findAll(c => c.type === 'TEXT') : (n.type === 'TEXT' ? [n] : []);
const vectors = n => has(n) ? n.findAll(c => VEC.has(c.type) && c.type !== 'RECTANGLE') : (VEC.has(n.type) ? [n] : []);
const fillHex = n => { const f = Array.isArray(n.fills) && n.fills.find(p => p.type === 'SOLID' && p.visible !== false); if (!f) return '-'; const h = v => Math.round(v * 255).toString(16).padStart(2, '0'); return '#' + h(f.color.r) + h(f.color.g) + h(f.color.b); };

// ---- 1. sections (descend one wrapper level if the homepage has a single big child) ----
let sections = home.children.filter(n => has(n));
if (sections.length === 1 && has(sections[0]) && sections[0].children.length > 2) sections = sections[0].children.filter(has);
const sorted = [...sections].sort((a, b) => a.y - b.y);
const inv = []; const seen = new Set();
const push = (cat, node, name, appearsIn, extra = {}) => {
  const key = cat + '|' + (extra.key || (stem(node.name) + ':' + r10(node.width) + 'x' + r10(node.height)));
  if (seen.has(key)) { const row = inv.find(r => r.key === key); if (row && !row.appearsIn.includes(appearsIn)) row.appearsIn.push(appearsIn); if (row) row.count++; return; }
  seen.add(key); inv.push({ category: cat, name, sourceId: node.id, type: node.type, w: Math.round(node.width), h: Math.round(node.height), appearsIn: [appearsIn], count: 1, key, note: extra.note || '' });
};
function sectionCategory(s, i) {
  const n = s.name, t = texts(s).map(x => x.characters);
  if (R.header.test(n) || (s.height <= 140 && i === 0)) return ['כפתורים וניווט', 'header'];
  if (R.faq.test(n) || t.filter(x => x.trim().endsWith('?')).length >= 3) return ['שאלות נפוצות', ''];
  if (R.form.test(n) || t.some(x => /^(שלח|שליחה|הרשמה|השאירו פרטים|דברו איתנו)/.test(x.trim()))) return ['טפסים ו-CTA', ''];
  if (R.footer.test(n) || i === sorted.length - 1) return ['הירו ואזורי תוכן', 'footer'];
  if (R.hero.test(n) || i === 0 || (i === 1 && sorted[0].height <= 140)) return ['הירו ואזורי תוכן', 'hero'];
  return ['הירו ואזורי תוכן', ''];
}
sorted.forEach((s, i) => { const [cat, note] = sectionCategory(s, i); push(cat, s, (note ? note + ' · ' : '') + s.name, s.name, { note, key: 'section:' + s.id }); });

// ---- 2. repeated children (cards), buttons, icons, graphics, text styles ----
for (const s of sorted) {
  const area = s.width * s.height;
  // cards: ≥2 siblings with the same stem + size, under any container up to depth 3
  const walk = (n, d) => { if (!has(n) || d > 3) return; const g = {}; for (const c of n.children) { if (!has(c) && c.type !== 'INSTANCE') continue; const k = stem(c.name) + ':' + r10(c.width) + 'x' + r10(c.height); (g[k] = g[k] || []).push(c); }
    for (const k in g) { const c0 = g[k][0]; if (g[k].length >= 2 && c0.width * c0.height < area * 0.5 && texts(c0).length >= 1 && !(c0.height <= 96 && texts(c0).length === 1)) push('כרטיסים', c0, stem(c0.name) || 'card', s.name, { note: g[k].length + '× ב-' + n.name }); }
    for (const c of n.children) walk(c, d + 1); };
  walk(s, 0);
  // buttons
  for (const c of s.findAll(n => (n.type === 'FRAME' || n.type === 'INSTANCE' || n.type === 'GROUP') && n.height <= 96 && n.width <= 480 && n.width >= 60)) {
    const tx = texts(c); if (tx.length !== 1) continue; const vs = vectors(c); if (vs.length > 2) continue;
    const solid = Array.isArray(c.fills) && c.fills.some(p => p.type === 'SOLID' && p.visible !== false); const stroked = Array.isArray(c.strokes) && c.strokes.length > 0;
    if (R.button.test(c.name) || ((solid || stroked) && (c.cornerRadius > 0 || c.cornerRadius === figma.mixed))) push('כפתורים וניווט', c, (stem(c.name) || 'button') + ' · ' + fillHex(c) + (stroked ? ' · קו' : ''), s.name, { key: 'btn:' + fillHex(c) + ':' + (stroked ? 's' : 'f') + ':' + r10(c.height) });
  }
  // icons: small vector-bearing nodes without text
  for (const c of s.findAll(n => Math.max(n.width, n.height) <= 72 && Math.min(n.width, n.height) >= 12 && (VEC.has(n.type) && n.type !== 'RECTANGLE' || ((has(n) || n.type === 'INSTANCE') && vectors(n).length > 0 && texts(n).length === 0)))) {
    if (c.parent && (VEC.has(c.parent.type) || (Math.max(c.parent.width, c.parent.height) <= 72 && c.parent !== s))) continue; // keep the outermost icon node
    push('אייקונים', c, stem(c.name) || c.type.toLowerCase(), s.name, { key: 'icon:' + stem(c.name) + ':' + r10(c.width) });
  }
  // signatures / graphics: big vector-only nodes or decoratively named nodes
  for (const c of s.findAll(n => n !== s && Math.max(n.width, n.height) > 72 && Math.min(n.width, n.height) >= 2 && texts(n).length === 0 && (R.graphic.test(n.name) || (VEC.has(n.type) && n.type !== 'RECTANGLE') || (has(n) && n.children.length > 0 && n.children.every(k => VEC.has(k.type) || has(k)) && vectors(n).length > 0)))) {
    if (c.parent && c.parent !== s && texts(c.parent).length === 0 && Math.max(c.parent.width, c.parent.height) > 72 && c.parent.type !== 'FRAME') continue;
    if (c.type === 'FRAME' && c.width >= s.width * 0.9 && c.height >= s.height * 0.9) continue; // the section's own background wrapper
    push('חתימות וגרפיקה', c, stem(c.name) || c.type.toLowerCase(), s.name, { key: 'gfx:' + stem(c.name) + ':' + r10(c.width) + 'x' + r10(c.height) });
  }
  // text styles: one representative text node per style (or per font/size when unstyled)
  for (const t of texts(s)) {
    const sid = t.textStyleId; let k, label;
    if (typeof sid === 'string' && sid) { k = sid; label = TSTYLES[sid] || ('style ' + sid); }
    else if (sid === figma.mixed) { k = 'mixed:' + t.id; label = 'מעורב (שני סגנונות)'; }
    else { const fs = t.fontSize === figma.mixed ? 'mixed' : Math.round(t.fontSize); const fn = t.fontName === figma.mixed ? 'mixed' : t.fontName.family + ' ' + t.fontName.style; k = 'font:' + fn + ':' + fs; label = fn + ' ' + fs + ' (ללא סגנון)'; }
    push('כותרות וטקסט', t, label, s.name, { key: 'text:' + k });
  }
}
for (const c of CATS) { const rows = inv.filter(r => r.category === c); rows.slice(U.maxPerCategory).forEach(r => { r.skipped = true; }); }
const inventory = CATS.flatMap(c => inv.filter(r => r.category === c && !r.skipped)).map(({ key, ...r }) => r);
if (U.dry) return { dry: true, slug: U.slug, homepage: home.name, sections: sorted.map(s => s.name), proposed: inventory.length, skipped: inv.filter(r => r.skipped).length, inventory };

// ---- 3. build the frame ----
const LF = U.labelFont; await figma.loadFontAsync(LF); let LB = { family: LF.family, style: 'Bold' }; try { await figma.loadFontAsync(LB); } catch (_) { LB = LF; }
const page = home.parent.type === 'PAGE' ? home.parent : figma.currentPage;
const frameName = 'UI / ' + U.slug;
let ui = page.findChild(n => n.name === frameName);
if (ui) throw new Error('frame "' + frameName + '" already exists (' + ui.id + '). Remove or rename it first; this script never merges into an existing frame.');
const maxX = Math.max(...page.children.map(n => n.x + n.width));
ui = figma.createFrame(); ui.name = frameName; ui.x = maxX + 400; ui.y = Math.min(...page.children.map(n => n.y)); ui.fills = [{ type: 'SOLID', color: { r: 0.97, g: 0.97, b: 0.97 } }];
ui.layoutMode = 'VERTICAL'; ui.itemSpacing = 120; ui.paddingTop = ui.paddingBottom = ui.paddingLeft = ui.paddingRight = 80; ui.primaryAxisSizingMode = 'AUTO'; ui.counterAxisSizingMode = 'AUTO'; ui.counterAxisAlignItems = 'MAX';
const txt = (chars, font, size, parent) => { const t = figma.createText(); t.fontName = font; t.characters = chars; t.fontSize = size; t.textAlignHorizontal = 'RIGHT'; t.textAutoResize = 'WIDTH_AND_HEIGHT'; t.fills = [{ type: 'SOLID', color: { r: 0.2, g: 0.2, b: 0.2 } }]; parent.appendChild(t); return t; };
const cells = []; const failures = [];
for (const cat of CATS) {
  const rows = inventory.filter(r => r.category === cat); if (!rows.length) continue;
  const row = figma.createFrame(); row.name = cat; row.fills = []; row.layoutMode = 'VERTICAL'; row.itemSpacing = 24; row.primaryAxisSizingMode = 'AUTO'; row.counterAxisSizingMode = 'AUTO'; row.counterAxisAlignItems = 'MAX'; ui.appendChild(row);
  txt(cat, LB, 28, row);
  const grid = figma.createFrame(); grid.name = 'cells'; grid.fills = []; grid.layoutMode = 'HORIZONTAL'; grid.layoutWrap = 'WRAP'; grid.itemSpacing = 60; grid.counterAxisSpacing = 60; grid.primaryAxisSizingMode = 'FIXED'; grid.counterAxisSizingMode = 'AUTO'; grid.primaryAxisAlignItems = 'MAX'; grid.counterAxisAlignItems = 'MIN'; row.appendChild(grid); grid.resize(U.rowWidth, 10); grid.layoutSizingVertical = 'HUG';
  for (const r of rows) {
    try {
      const src = await figma.getNodeByIdAsync(r.sourceId); if (!src) throw new Error('source vanished ' + r.sourceId);
      const cell = figma.createFrame(); cell.name = 'cell · ' + r.name; cell.fills = []; cell.layoutMode = 'VERTICAL'; cell.itemSpacing = 12; cell.primaryAxisSizingMode = 'AUTO'; cell.counterAxisSizingMode = 'AUTO'; cell.counterAxisAlignItems = 'MAX'; grid.appendChild(cell);
      txt(r.name + ' · מופיע ב: ' + r.appearsIn.join(', ') + ' · מקור: ' + r.sourceId, LF, 14, cell).name = 'label';
      let clone = src.clone(); let compId, how;
      if (clone.type === 'INSTANCE') { const mc = await mainOf(clone); compId = mc ? mc.id : null; how = 'instance (קומפוננטה קיימת)'; cell.appendChild(clone); }
      else if (clone.type === 'COMPONENT') { compId = clone.id; how = 'component (שוכפל)'; cell.appendChild(clone); }
      else {
        if (!has(clone) || clone.type === 'GROUP') { const w = figma.createFrame(); w.name = r.name; w.fills = []; w.clipsContent = false; w.resize(Math.max(clone.width, 1), Math.max(clone.height, 1)); cell.appendChild(w); w.appendChild(clone); clone.x = 0; clone.y = 0; clone = w; } else cell.appendChild(clone);
        if (clone.layoutPositioning === 'ABSOLUTE') clone.layoutPositioning = 'AUTO';
        const comp = figma.createComponentFromNode(clone); comp.name = cat + ' / ' + r.name; compId = comp.id; how = 'createComponentFromNode';
      }
      cells.push({ ...r, componentId: compId, how, cellId: cell.id });
    } catch (e) { failures.push({ step: 'cell', name: r.name, sourceId: r.sourceId, error: String(e && e.message || e) }); }
  }
}

// ---- 4. colour variables from paint styles, bound inside the UI frame ----
const vars = { collection: null, created: [], existing: [], bound: 0, failed: [] };
try {
  const styles = (await figma.getLocalPaintStylesAsync()).filter(s => s.paints.length === 1 && s.paints[0].type === 'SOLID');
  let col = (await figma.variables.getLocalVariableCollectionsAsync()).find(c => c.name === U.slug);
  if (!col) col = figma.variables.createVariableCollection(U.slug);
  vars.collection = col.id; const mode = col.modes[0].modeId;
  const existing = (await figma.variables.getLocalVariablesAsync('COLOR')).filter(v => v.variableCollectionId === col.id);
  const byStyle = {};
  for (const s of styles) {
    const name = s.name.replace(/\s*\/\s*/g, '/'); let v = existing.find(x => x.name === name);
    if (!v) { v = figma.variables.createVariable(name, col, 'COLOR'); vars.created.push(name); } else vars.existing.push(name);
    const p = s.paints[0]; v.setValueForMode(mode, { r: p.color.r, g: p.color.g, b: p.color.b, a: p.opacity == null ? 1 : p.opacity });
    byStyle[s.id] = v;
  }
  for (const n of ui.findAll(x => 'fills' in x || 'strokes' in x)) {
    for (const prop of ['fills', 'strokes']) {
      const sid = n[prop + 'StyleId'] ?? n[prop === 'fills' ? 'fillStyleId' : 'strokeStyleId']; const v = typeof sid === 'string' && byStyle[sid];
      if (!v || !Array.isArray(n[prop])) continue;
      try { n[prop] = n[prop].map(p => p.type === 'SOLID' ? figma.variables.setBoundVariableForPaint(p, 'color', v) : p); vars.bound++; }
      catch (e) { vars.failed.push({ node: n.id, name: n.name, prop, error: String(e && e.message || e) }); }
    }
  }
} catch (e) { vars.failed.push({ step: 'collection', error: String(e && e.message || e) }); }
return { dry: false, frame: { id: ui.id, name: frameName, x: ui.x, y: ui.y }, cells, failures, variables: vars };
