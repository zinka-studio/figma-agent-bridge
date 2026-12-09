// Figma Agent Bridge — mobile conversion (generic). Reflows an approved desktop frame into a mobile frame:
// desktop→mobile text styles, auto-layout rows that do not fit become columns (RTL: right item first),
// separators follow the axis, over-wide card rows become scroll rows, loose graphics become one cropped
// composite, plus the QA readouts (overflow, text touching an edge, one-sided strokes, padding floor).
//
// Run (run.js concatenates its file arguments, in order):
//   node bridge/run.js <project>/mobile.cfg.js bridge/lib/mobile.js <project>/mobile-design.js --timeout=300000
// The config file must come FIRST: this file reads MOB_CFG at its top (see bridge/lib/mobile.cfg.example.js).
// Everything project-specific lives there: node ids, the style map, the layer-name conventions, the numbers.
//
// Safe to concatenate after <project>/_lib.js and bridge/lib/_core.js: it declares none of their names.
// Node lookup is mnode() (not G — _core.js uses G for graphics instances) and text styles are MTS (not TS).
// The page the frames are built on is MPAGE. Geometry thresholds (600 / 800 / 1200) assume a ~1440 desktop.
const M_ = Object.assign({
  fileKey: null,              // when set, the script refuses to run in any other file
  pageId: null,               // page the mobile frames live on; null = the page the plugin is on
  W: 390,                     // mobile frame width
  padX: 20,                   // side padding of a section body
  padTop: 48, padBottom: 64,  // default section body padding
  gap: 32,                    // default section body itemSpacing
  padCap: 24,                 // no inner padding above this after the reflow
  gapCap: 24, gapFloor: 12,   // itemSpacing bounds on a row that became a column
  padFloor: 12,               // inner padding floor on a box that draws a ground / an outline
  padFloorTall: 16,           // ... on a box taller than 100
  padFloorRow: 8,             // ... side padding on a row up to 60 high
  btnH: 44,                   // pill CTA height — exposed for project scripts, the library does not enforce it
  maxH: 440,                  // tallest photo composite
  cardW: 280,                 // card width inside a scroll row
  radiusCap: 30,              // corner radius cap on tall auto-layout boxes
  radiusCapAbove: 40,         // ... applied only above this radius
  mobilePrefix: 'mobile/',    // a text style already starting with this is left alone
  styleMap: {},               // desktop text style name → mobile text style name
  roles: {},                  // mobile style per size step (see R_ below)
  sizes: {},                  // font-size thresholds of those steps (see Z_ below)
  names: {},                  // layer-name conventions (see N_ below)
  arrows: null,               // { id, child } — a carousel arrows cluster to clone under scroll rows
  flow: null,                 // { cardName, stepsName, padX, padY, gap } — the multi-step form card
}, typeof MOB_CFG !== 'undefined' ? MOB_CFG : {});
// size ladder for text with no mapped style: role → mobile style name, role → smallest font size that takes it
const R_ = Object.assign({ h1: 'mobile/H1', h2: 'mobile/H2', h3: 'mobile/H3', big: 'mobile/big text',
  button: 'mobile/button', text: 'mobile/text', small: 'mobile/small text' }, M_.roles);
const Z_ = Object.assign({ skip: 150, h1: 80, h2: 56, h3: 36, big: 24, button: 19.5, text: 17, small: 15 }, M_.sizes);
const STEPS = ['h1', 'h2', 'h3', 'big', 'button', 'text', 'small'];   // descending
const N_ = Object.assign({
  cta: '^CTA',            // name prefix of a CTA / button wrapper (regex source)
  arrowsChild: 'CTA',     // exact name of a single arrow button inside an arrows cluster
  rotate: 'ROTATE',       // exact name of text on a path — never restyled, never counted as copy
  bg: 'BG',               // exact name of a background-only wrapper: flattened, its fill kept
  chips: null,            // exact name of a chip row (scrolls sideways); null = no chip rows
  post: '^post',          // name prefix of a post card
  postGroup: '^posts',    // ... and of the list that holds them (excluded from the cards)
}, M_.names);
const F_ = Object.assign({ cardName: null, stepsName: null, padX: 20, padY: 24, gap: 24 }, M_.flow);
const CTA_RE = new RegExp(N_.cta), POST_RE = new RegExp(N_.post), POSTS_RE = new RegExp(N_.postGroup);

if (M_.fileKey && figma.fileKey !== M_.fileKey) throw new Error('WRONG FILE ' + figma.fileKey);
const mnode = id => figma.getNodeByIdAsync(id);
const MPAGE = M_.pageId ? await mnode(M_.pageId) : figma.currentPage;
if (!MPAGE) throw new Error('page not found: ' + M_.pageId);
if (figma.currentPage.id !== MPAGE.id) await figma.setCurrentPageAsync(MPAGE);

const LOG = [], UNBOUND = [], SEPS = [];
let FREE = null;              // { textLeft } — where the copy column starts, so a photo can be cropped towards it

// ---------- text styles: desktop -> mobile ----------
const MTS = {}; for (const s of await figma.getLocalTextStylesAsync()) MTS[s.name] = s;
const MTSBYID = {}; for (const s of Object.values(MTS)) MTSBYID[s.id] = s;
function mobStyle(seg) {
  const st = typeof seg.textStyleId === 'string' && MTSBYID[seg.textStyleId];
  if (st && st.name.startsWith(M_.mobilePrefix)) return null;
  if (st && M_.styleMap[st.name]) return MTS[M_.styleMap[st.name]];
  const fs = seg.fontSize;
  if (fs >= Z_.skip) return null;
  for (const k of STEPS) if (fs >= Z_[k]) return MTS[R_[k]];
  return null;
}
const loaded = new Set();
async function lf(f) { const k = f.family + '|' + f.style; if (!loaded.has(k)) { await figma.loadFontAsync(f); loaded.add(k); } }
// bind the style; when Figma is slow to answer (background tab), apply the style's values unbound and log it
let slowStyles = 0;
async function setStyle(t, a, b, st) {
  if (slowStyles < 3) {
    try {
      await Promise.race([t.setRangeTextStyleIdAsync(a, b, st.id), new Promise((_, r) => setTimeout(() => r(new Error('slow')), 6000))]);
      return;
    } catch (e) { slowStyles++; LOG.push('style unbound (' + e.message + '): ' + t.characters.slice(0, 16)); }
  }
  t.setRangeFontSize(a, b, st.fontSize); t.setRangeLineHeight(a, b, st.lineHeight); t.setRangeLetterSpacing(a, b, st.letterSpacing);
  UNBOUND.push(t.id);
}
const isRot = t => t.name === N_.rotate || (t.parent && t.parent.type === 'TEXT_PATH');
async function mtext(t) {
  if (t.type !== 'TEXT' || isRot(t) || !t.characters.length) return;
  if (t.hasMissingFont) { LOG.push('missing font: ' + t.characters.slice(0, 20)); return; }
  const segs = t.getStyledTextSegments(['fontName', 'fontSize', 'textStyleId']);
  for (const s of segs) await lf(s.fontName);
  for (const s of segs) {
    const st = mobStyle(s);
    if (st) {
      await lf(st.fontName); await setStyle(t, s.start, s.end, st);
      if (st.fontName.style !== s.fontName.style || st.fontName.family !== s.fontName.family) t.setRangeFontName(s.start, s.end, s.fontName);
    } else if (s.fontSize >= Z_.skip) t.setRangeFontSize(s.start, s.end, Math.round(s.fontSize * 0.45));
  }
  if (t.textAutoResize === 'NONE') t.textAutoResize = 'HEIGHT';
}
async function mtextAll(root) { for (const t of (root.type === 'TEXT' ? [root] : root.findAll(n => n.type === 'TEXT' && n.visible))) await mtext(t); }

// ---------- classification ----------
const vis = n => n.visible !== false;
const hasImgFill = n => 'fills' in n && Array.isArray(n.fills) && n.fills.some(p => (p.type === 'IMAGE' || p.type === 'VIDEO') && p.visible !== false);
const kidsAll = n => ('findAll' in n) ? n.findAll(x => vis(x)) : [];
const hasPhoto = n => hasImgFill(n) || kidsAll(n).some(hasImgFill);
const texts = n => n.type === 'TEXT' ? (isRot(n) ? [] : [n]) : kidsAll(n).filter(x => x.type === 'TEXT' && !isRot(x));
const hasRot = n => n.name === N_.rotate || kidsAll(n).some(x => x.name === N_.rotate);
const isAL = n => n.layoutMode && n.layoutMode !== 'NONE';
const isCTA = n => CTA_RE.test(n.name);
const solidFill = n => 'fills' in n && Array.isArray(n.fills) && n.fills.some(p => p.type === 'SOLID' && p.visible !== false && (p.opacity == null || p.opacity > 0.05));
const BB = n => n.absoluteBoundingBox;
const inter = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const isArrows = n => n.type === 'FRAME' && !texts(n).length && n.findAll(x => x.name === N_.arrowsChild).length >= 1 && n.width < 400 && n.height < 120;
function similarKids(n) {
  const k = n.children.filter(c => vis(c) && c.layoutPositioning !== 'ABSOLUTE' && (c.type === 'FRAME' || c.type === 'INSTANCE') && texts(c).length);
  if (k.length < 3) return null;
  const w = k[0].width, h = k[0].height;
  const same = k.filter(c => Math.abs(c.width - w) / w < 0.2 && Math.abs(c.height - h) / h < 0.25);
  return same.length >= 3 && same.length >= k.length - 1 && w <= 600 ? same : null;
}

// flatten wrappers (BG frames, plain non-AL containers) into a list of items in reading order
function flatten(node, out, bgFills) {
  for (const c of node.children) {
    if (!vis(c)) continue;
    const plainBox = c.type === 'FRAME' && !isAL(c) && !hasImgFill(c);
    if (plainBox && c.name === N_.bg) { if (solidFill(c) && bgFills) bgFills.push(...c.fills); flatten(c, out, null); continue; }
    if (plainBox && !solidFill(c) && texts(c).length && !similarKids(c) && c.width > 600 && !hasRot(c)) { flatten(c, out, null); continue; }
    out.push(c);
  }
  return out;
}
function kind(n, siblings) {
  if (isArrows(n)) return 'arrows';
  if (n.type === 'TEXT') return isRot(n) ? 'graphic' : 'text';
  const tx = texts(n);
  if (!tx.length) return 'graphic';
  if (POST_RE.test(n.name) || (n.children && n.children.some(c => POST_RE.test(c.name)))) return 'posts';
  if (N_.chips && n.name === N_.chips) return 'chips';
  if (similarKids(n)) return 'row';
  if (hasRot(n) && n.width < 800) return 'badge';
  if (isAL(n) && n.layoutMode === 'VERTICAL' && n.children.filter(c => vis(c) && c.type === 'FRAME' && !isAL(c) && hasPhoto(c) && texts(c).length && c.width > 600).length >= 2) return 'stack';
  if (!isAL(n) && n.type !== 'INSTANCE' && n.width > 600 && (solidFill(n) || hasPhoto(n))) return 'card';
  if (!isAL(n) && n.width < 520) return 'badge';
  if (n.type === 'GROUP' && n.width < 520) return 'badge';
  return 'col';
}

// ---------- builders ----------
// clip defaults to FALSE: we only clip where the desktop source clips (clipsContent / mask).
// Turning it on by default hid overflowing art and cropped images that were meant to bleed.
function vframe(name, w, fills, clip = false) {
  const f = figma.createFrame(); f.name = name; f.fills = fills || []; f.layoutMode = 'VERTICAL'; f.counterAxisAlignItems = 'MAX';
  f.primaryAxisSizingMode = 'AUTO'; f.counterAxisSizingMode = 'FIXED'; f.resize(w, 10); f.primaryAxisSizingMode = 'AUTO'; f.clipsContent = clip === true; return f;
}
function fillW(n) { try { n.layoutSizingHorizontal = 'FILL'; } catch (e) { } }
function capPad(n) { for (const k of ['paddingLeft', 'paddingRight', 'paddingTop', 'paddingBottom']) if (n[k] > M_.padCap) n[k] = M_.padCap; }

// fit an auto-layout tree into width w (RTL: horizontal rows that do not fit become vertical, right item first)
async function fitAL(n, w) {
  if (!isAL(n)) return;
  if (isCTA(n)) {
    for (const t of n.findAll(x => x.type === 'TEXT')) if (t.characters.length < 45) t.textAutoResize = 'WIDTH_AND_HEIGHT';
    const ks = n.children.filter(x => vis(x) && x.layoutPositioning !== 'ABSOLUTE');
    const need = ks.reduce((a, c) => a + c.width, 0) + n.itemSpacing * Math.max(0, ks.length - 1) + n.paddingLeft + n.paddingRight;
    if (need > w + 1) { const t = n.findOne(x => x.type === 'TEXT'); n.primaryAxisSizingMode = 'FIXED'; n.resize(w, n.height); if (t) { t.layoutSizingHorizontal = 'FILL'; t.textAutoResize = 'HEIGHT'; } n.counterAxisSizingMode = 'AUTO'; }
    else if (n.layoutSizingHorizontal === 'FILL') { try { n.layoutSizingHorizontal = 'HUG'; } catch (e) { } }
    return;
  }
  const sk = n.layoutMode === 'HORIZONTAL' || n.layoutWrap === 'WRAP' ? similarKids(n) : null;
  const skW = sk ? sk.reduce((a, c) => a + c.width, 0) + n.itemSpacing * (sk.length - 1) : 0;
  if (sk && skW > w + 1) {
    n.layoutWrap = 'NO_WRAP'; n.layoutMode = 'HORIZONTAL'; n.clipsContent = true; n.primaryAxisAlignItems = 'MAX'; n.counterAxisAlignItems = 'MIN'; n.itemSpacing = 16; capPad(n);
    n.primaryAxisSizingMode = 'FIXED'; n.counterAxisSizingMode = 'AUTO'; n.name = 'row (scroll)';
    for (const c of sk) if (c.width > M_.cardW) c.rescale(M_.cardW / c.width);
    if (n.parent && isAL(n.parent) && n.parent.layoutMode === 'VERTICAL') { fillW(n); const a = await arrowsClone(); if (a) n.parent.insertChild(n.parent.children.indexOf(n) + 1, a); } else n.resize(w, n.height);
    return;
  }
  if (n.layoutMode === 'HORIZONTAL' && n.layoutWrap !== 'WRAP') {
    const kids = n.children.filter(c => vis(c) && c.layoutPositioning !== 'ABSOLUTE');
    const total = kids.reduce((a, c) => a + c.width, 0) + n.itemSpacing * Math.max(0, kids.length - 1) + n.paddingLeft + n.paddingRight;
    if (total > w + 1) {
      for (let i = kids.length - 1; i >= 0; i--) n.appendChild(kids[i]);
      n.layoutMode = 'VERTICAL'; n.counterAxisAlignItems = 'MAX'; n.primaryAxisAlignItems = 'MIN';
      n.primaryAxisSizingMode = 'AUTO'; rotateSeps(n, true); for (const q of n.children) if (q.layoutGrow) q.layoutGrow = 0;
      if (n.width > w + 1) { if (n.parent && isAL(n.parent) && n.parent.layoutMode === 'VERTICAL') fillW(n); else { n.counterAxisSizingMode = 'FIXED'; n.resize(w, n.height); } }
      for (const c of kids) if (c.type !== 'TEXT' && !isCTA(c) && texts(c).length && isAL(c)) { fillW(c); if (c.layoutMode === 'HORIZONTAL') c.primaryAxisAlignItems = 'MAX'; }
      if (n.itemSpacing > M_.gapCap) n.itemSpacing = M_.gapCap; if (n.itemSpacing < M_.gapFloor) n.itemSpacing = M_.gapFloor;
    }
  } else if (n.layoutWrap === 'WRAP') {
    n.layoutWrap = 'NO_WRAP'; n.layoutMode = 'VERTICAL'; n.counterAxisAlignItems = 'MAX'; n.primaryAxisSizingMode = 'AUTO'; if (n.itemSpacing > M_.gapCap) n.itemSpacing = 16; rotateSeps(n, true); for (const q of n.children) if (q.layoutGrow) q.layoutGrow = 0;
    const kids = n.children.filter(vis); for (let i = kids.length - 1; i >= 0; i--) n.appendChild(kids[i]);
    if (n.width > w + 1) { if (n.parent && isAL(n.parent) && n.parent.layoutMode === 'VERTICAL') fillW(n); else { n.counterAxisSizingMode = 'FIXED'; n.resize(w, n.height); } }
    for (const c of kids) if (isAL(c)) { fillW(c); for (const t of c.children.filter(x => x.type === 'TEXT')) { t.textAutoResize = 'HEIGHT'; fillW(t); } }
  }
  if (n.itemSpacing > 40) n.itemSpacing = Math.max(M_.gapCap, Math.round(n.itemSpacing * 0.45));
  if (n.layoutMode === 'VERTICAL') n.primaryAxisSizingMode = 'AUTO';
  capPad(n);
  if (n.width > w + 1) { if (n.parent && isAL(n.parent) && n.parent.layoutMode === 'VERTICAL') fillW(n); else { n.counterAxisSizingMode = 'FIXED'; n.resize(w, n.height); } }
  const inner = Math.min(w, n.width) - n.paddingLeft - n.paddingRight;
  for (const c of [...n.children]) {
    if (!vis(c)) continue;
    if (c.layoutPositioning === 'ABSOLUTE') { if (c.width > inner * 0.6 || c.height > 300) c.visible = false; continue; }
    if (c.type === 'TEXT') {
      if (n.layoutMode === 'VERTICAL' && n.layoutSizingHorizontal !== 'HUG' && (c.width > inner * 0.6 || c.characters.length > 30 || c.width > inner)) { c.textAutoResize = 'HEIGHT'; fillW(c); }
      continue;
    }
    if (isAL(c) && c.type !== 'INSTANCE') {
      if (n.layoutMode === 'VERTICAL' && c.width > inner && !isCTA(c)) fillW(c);
      await fitAL(c, Math.min(c.width, inner));
    } else if (c.type === 'FRAME' && similarKids(c) && n.layoutMode === 'VERTICAL') {
      const sk2 = similarKids(c).sort((a, b) => a.x - b.x);
      const R = figma.createFrame(); R.name = 'row (scroll)'; R.fills = []; R.layoutMode = 'HORIZONTAL'; R.itemSpacing = 16; R.clipsContent = true;
      R.primaryAxisAlignItems = 'MAX'; R.counterAxisAlignItems = 'MIN'; R.primaryAxisSizingMode = 'FIXED'; R.counterAxisSizingMode = 'AUTO';
      const idx = n.children.indexOf(c); n.insertChild(idx, R); fillW(R);
      for (const k of sk2) { R.appendChild(k); if (k.width > M_.cardW) k.rescale(M_.cardW / k.width); }
      c.remove(); const a = await arrowsClone(); if (a) n.insertChild(idx + 1, a);
    } else if (c.width > inner) {
      if (c.type === 'RECTANGLE' || hasImgFill(c)) { c.resize(inner, Math.round(c.height * inner / c.width)); }
      else c.rescale(inner / c.width);
    }
  }
}

// separators follow the axis (Amiel, 22.10): a divider across the old axis becomes a full-width rule,
// a connector along the old axis becomes a short vertical connector
const isSep = c => vis(c) && (c.type === 'LINE' || ((c.type === 'VECTOR' || c.type === 'RECTANGLE') && !hasImgFill(c) && Math.min(c.width, c.height) <= 4 && Math.max(c.width, c.height) >= 12));
function sepPaint(c) { const st = 'strokes' in c && c.strokes && c.strokes.length ? c.strokes : null; return st || (c.fills && c.fills.length ? c.fills : [{ type: 'SOLID', color: { r: 0.83, g: 0.84, b: 0.9 } }]); }
function sepThick(c) { return c.type === 'LINE' || (c.strokes && c.strokes.length && Math.min(c.width, c.height) < 1) ? Math.max(1, c.strokeWeight || 1) : Math.max(1, Math.min(c.width, c.height)); }
function rotateSeps(n, wasHorizontal) {
  for (const c of [...n.children]) {
    if (!isSep(c) || c.layoutPositioning === 'ABSOLUTE') continue;
    const vertical = c.type === 'LINE' ? Math.abs(c.rotation % 180) === 90 : c.height > c.width;
    const across = wasHorizontal ? vertical : !vertical; // divider (across the old axis) vs connector (along it)
    const r = figma.createRectangle(); r.name = c.name + (across ? ' (rule)' : ' (connector)'); r.fills = sepPaint(c);
    const t = sepThick(c);
    n.insertChild(n.children.indexOf(c), r);
    if (n.layoutMode === 'VERTICAL') { if (across) { r.resize(10, t); fillW(r); } else { r.resize(t, 16); } }
    else { if (across) { r.resize(t, 10); try { r.layoutSizingVertical = 'FILL'; } catch (e) { } } else { r.resize(16, t); } }
    c.remove(); SEPS.push(r.name);
  }
}
const hasVisual = n => (solidFill(n)) || ('strokes' in n && n.strokes && n.strokes.some(p => p.visible !== false) && n.strokeWeight !== figma.mixed && n.strokeWeight > 0);
function padFloor(root) { // keep inner padding on every box that draws a ground or an outline
  for (const n of root.findAll(x => x.type === 'FRAME' && isAL(x) && vis(x) && hasVisual(x) && texts(x).length)) {
    const min = n.height > 100 ? M_.padFloorTall : M_.padFloor, minX = n.height <= 60 ? M_.padFloorRow : min;
    if (n.paddingLeft < minX) n.paddingLeft = minX; if (n.paddingRight < minX) n.paddingRight = minX;
    if (n.height > 60) { if (n.paddingTop < min) n.paddingTop = min; if (n.paddingBottom < min) n.paddingBottom = min; }
  }
}
function capRadius(root) { // a desktop radius that reads as a soft edge at 1440 reads as a pill at 390
  for (const n of root.findAll(x => x.type === 'FRAME' && isAL(x) && typeof x.cornerRadius === 'number' && x.cornerRadius > M_.radiusCapAbove && x.height > 100)) n.cornerRadius = M_.radiusCap;
}
function qa(root) { // text touching a box edge, missing / fallback fonts
  const touch = [], fonts = new Set(), missing = [];
  const clippedOut = n => { for (let p = n.parent; p && p !== root; p = p.parent) if (p.clipsContent) { const pb = BB(p), b = n.absoluteRenderBounds; if (b && (b.x + b.width < pb.x || b.x > pb.x + pb.width)) return true; } return false; };
  for (const t of root.findAll(x => x.type === 'TEXT' && x.visible && !isRot(x))) {
    if (t.hasMissingFont) missing.push(t.characters.slice(0, 20));
    for (const f of t.getRangeAllFontNames(0, t.characters.length)) fonts.add(f.family + ' ' + f.style);
    if (clippedOut(t)) continue;
    const r = t.absoluteRenderBounds; if (!r) continue;
    for (let p = t.parent; p && p !== root; p = p.parent) {
      if (p.type !== 'FRAME' && p.type !== 'INSTANCE') continue;
      if (!hasVisual(p)) continue;
      const b = BB(p); const d = Math.min(r.x - b.x, b.x + b.width - (r.x + r.width), r.y - b.y, b.y + b.height - (r.y + r.height));
      if (d < 4) touch.push(t.characters.slice(0, 18) + ' in ' + p.name + ' d' + Math.round(d));
      break;
    }
  }
  return { fonts: [...fonts], missing: missing.slice(0, 5), touch: touch.slice(0, 12) };
}
function oneSided(root) { // report boxes with a stroke on one side only, they need a look after a direction change
  const out = [];
  for (const n of root.findAll(x => x.type === 'FRAME' && vis(x) && x.strokes && x.strokes.length && x.strokeWeight === figma.mixed)) out.push(n.name + ' t' + n.strokeTopWeight + ' r' + n.strokeRightWeight + ' b' + n.strokeBottomWeight + ' l' + n.strokeLeftWeight);
  return out.slice(0, 10);
}
function overflow(f) { // anything drawn outside the frame that is not clipped on the way up
  const fb = BB(f), bad = [];
  for (const n of f.findAll(x => x.visible)) {
    let clipped = false; for (let p = n.parent; p && p !== f; p = p.parent) { if (p.clipsContent) { const pb = BB(p); if (pb.x >= fb.x - 1 && pb.x + pb.width <= fb.x + fb.width + 1) { clipped = true; break; } } }
    if (clipped) continue; const b = n.absoluteRenderBounds || BB(n); if (!b) continue;
    if (b.x < fb.x - 1 || b.x + b.width > fb.x + fb.width + 1) bad.push(n.name.slice(0, 30) + ' ' + Math.round(b.x - fb.x) + '..' + Math.round(b.x + b.width - fb.x));
  }
  return bad.slice(0, 15);
}
// headline breaks were set for desktop widths; when a part wraps at the mobile width, drop them
async function fixHeadings(f) {
  const BR = new RegExp('[\\n' + String.fromCharCode(0x2028) + ']');
  for (const t of f.findAll(n => n.type === 'TEXT' && n.visible && BR.test(n.characters))) {
    const fs = t.fontSize === figma.mixed ? Z_.h3 : t.fontSize; if (fs < Z_.big) continue;
    const parts = t.characters.split(BR).length;
    if (t.height > parts * fs * 1.3 + 4) { for (const s of t.getStyledTextSegments(['fontName'])) await lf(s.fontName); const ch = t.characters; for (let i = ch.length - 1; i >= 0; i--) if (BR.test(ch[i])) { t.insertCharacters(i + 1, ' ', 'BEFORE'); t.deleteCharacters(i, i + 1); } LOG.push('unbroke: ' + ch.slice(0, 24).replace(/\n/g, ' ')); }
  }
}

// photo composite: every graphic item cropped to the photo box and scaled to width tw
function composite(items, host, tw, maxH) {
  const hb = BB(host);
  const photos = items.filter(i => hasPhoto(i));
  const LOOSE = ['VECTOR', 'LINE', 'ELLIPSE', 'STAR', 'POLYGON', 'BOOLEAN_OPERATION', 'RECTANGLE'];
  let pool = photos.length ? photos : items.filter(i => BB(i).width < 1200 && !LOOSE.includes(i.type));
  if (!pool.length) return null;
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (const p of pool) { const b = BB(p); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.width); y1 = Math.max(y1, b.y + b.height); }
  let hoop = false;   // a vector that wraps the photo (a loop, a ring, a ribbon): it may bleed, never crop
  if (photos.length) {
    const pb = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
    for (const it of items) {
      if (photos.includes(it) || !['VECTOR', 'BOOLEAN_OPERATION', 'GROUP'].includes(it.type) || texts(it).length) continue;
      const rb = it.absoluteRenderBounds; if (!rb || !inter(rb, pb)) continue;
      if (rb.width > pb.width * 1.7 || rb.height > pb.height * 1.7) continue;
      x0 = Math.min(x0, rb.x); y0 = Math.min(y0, rb.y); x1 = Math.max(x1, rb.x + rb.width); y1 = Math.max(y1, rb.y + rb.height); hoop = true;
    }
  }
  if (hoop) { const m = (x1 - x0); x0 -= m * 0.12; x1 += m * 0.05; } // breathing room so the crossing of the loop ends reads in full
  if (!hoop) x0 = Math.max(x0, hb.x); y0 = Math.max(y0, hb.y); x1 = Math.min(x1, hb.x + hb.width); y1 = Math.min(y1, hb.y + hb.height);
  const box = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  if (box.width < 10 || box.height < 10) return null;
  if (!photos.length) tw = Math.min(tw, 240, box.width);
  let s = tw / box.width;
  if (hoop) { if (box.height * s > maxH + 40) s = (maxH + 40) / box.height; } // scale the loop down, never crop it
  else if (box.height * s > maxH) { const nh = maxH / s; box.y += (box.height - nh) / 2; box.height = nh; }
  const minH = Math.min(320, maxH);
  if (photos.length && !hoop && box.height * s < minH && box.width > box.height * 1.3) {
    const nw = box.height * tw / minH; let cx = box.x + box.width / 2;
    if (FREE && FREE.textLeft) cx = Math.max(box.x + nw / 2, Math.min((Math.max(box.x, hb.x) + FREE.textLeft) / 2, box.x + box.width - nw / 2));
    box.x = cx - nw / 2; box.width = nw; s = tw / box.width;
  }
  // the media box clips only if the desktop section it came from clipped; a brand mark that
  // sticks out (the loop) must stay whole, and a photo meant to bleed must keep bleeding.
  const C = figma.createFrame(); C.name = photos.length ? 'media' : 'graphic'; C.fills = []; C.clipsContent = host.clipsContent === true; C.resize(box.width, box.height);
  for (const it of items) {
    const b = BB(it); if (!inter(b, box)) continue;
    if (it.type === 'RECTANGLE' && !hasImgFill(it) && b.width * b.height > 0.3 * box.width * box.height) continue; // white overlay panels
    const c = it.clone(); C.appendChild(c); const m = it.absoluteTransform;
    c.relativeTransform = [[m[0][0], m[0][1], m[0][2] - box.x], [m[1][0], m[1][1], m[1][2] - box.y]];
  }
  C.rescale(s); if (hoop) { C.name = 'media'; C.setPluginData('hoop', '1'); }
  return { C, box, s, hoop };
}
function addBadge(cmp, b) {
  const bb = BB(b), k = Math.min(0.75, (cmp.C.width * 0.42) / bb.width);
  const c = b.clone(); cmp.C.appendChild(c); c.rescale(k);
  const cw = c.width, ch = c.height;
  c.x = Math.min(Math.max(12, (bb.x - cmp.box.x) * cmp.s), cmp.C.width - cw - 12);
  c.y = Math.min(Math.max(12, (bb.y - cmp.box.y) * cmp.s), cmp.C.height - ch - 12);
}

// carousel arrows cluster, cloned under every scroll row. null when MOB_CFG.arrows is not set.
async function arrowsClone() {
  const A = M_.arrows; if (!A || !A.id) return null;
  const src = await mnode(A.id); if (!src) return null;
  const head = A.child ? src.findOne(n => n.name === A.child) : src; if (!head) return null;
  const a = figma.createFrame(); a.name = 'arrows'; a.fills = []; a.layoutMode = 'HORIZONTAL'; a.itemSpacing = 12; a.primaryAxisSizingMode = 'AUTO'; a.counterAxisSizingMode = 'AUTO';
  for (const k of head.children.filter(c => c.type !== 'TEXT')) a.appendChild(k.clone());
  return a;
}
async function cardClone(c, cw) {
  const k = c.clone();
  if (c.type === 'INSTANCE' || !isAL(c)) { if (k.width > cw) k.rescale(cw / k.width); return k; }
  await mtextAll(k); await fitAL(k, cw);
  if (k.width > cw) { k.counterAxisSizingMode = k.layoutMode === 'VERTICAL' ? 'FIXED' : k.counterAxisSizingMode; if (k.layoutMode === 'VERTICAL') k.resize(cw, k.height); }
  for (const im of k.findAll(x => vis(x) && (x.type === 'RECTANGLE' || hasImgFill(x)) && x.width > cw - k.paddingLeft - k.paddingRight)) {
    const iw = cw - k.paddingLeft - k.paddingRight; im.resize(iw, Math.round(im.height * iw / im.width));
  }
  return k;
}
async function rowOf(cards, body) {
  const R = figma.createFrame(); R.name = 'row (scroll)'; R.fills = []; R.layoutMode = 'HORIZONTAL'; R.itemSpacing = 16; R.clipsContent = true;
  R.primaryAxisAlignItems = 'MAX'; R.counterAxisAlignItems = 'MIN'; R.primaryAxisSizingMode = 'FIXED'; R.counterAxisSizingMode = 'AUTO';
  body.appendChild(R); fillW(R);
  const cw = Math.min(M_.cardW, cards[0].width);
  for (const c of [...cards].sort((a, b) => BB(a).x - BB(b).x)) R.appendChild(await cardClone(c, cw));
  const a = await arrowsClone(); if (a) body.appendChild(a);
  return R;
}

// ---------- multi-step form card (stepper + option tiles + field pairs + nav) ----------
function scrollRow(n) { for (const c of n.children) if (isSep(c) && c.layoutSizingHorizontal === 'FILL') { c.layoutSizingHorizontal = 'FIXED'; c.resize(40, c.height); } n.layoutWrap = 'NO_WRAP'; n.layoutMode = 'HORIZONTAL'; n.clipsContent = true; n.primaryAxisAlignItems = 'MAX'; n.primaryAxisSizingMode = 'FIXED'; n.counterAxisSizingMode = 'AUTO'; fillW(n); }
async function flowCard(src, w) {
  const c = src.clone(); c.name = src.name;
  const POS = new Map(); const sAll = [src, ...src.findAll(() => true)], cAll = [c, ...c.findAll(() => true)];
  sAll.forEach((n, i) => { if (cAll[i]) POS.set(cAll[i].id, { x: n.x, y: n.y }); });
  await mtextAll(c);
  c.paddingLeft = c.paddingRight = F_.padX; c.paddingTop = c.paddingBottom = F_.padY; c.itemSpacing = F_.gap; c.counterAxisAlignItems = 'MAX';
  c.primaryAxisSizingMode = 'AUTO'; c.counterAxisSizingMode = 'FIXED'; c.resize(w, c.height);
  if (typeof c.cornerRadius === 'number' && c.cornerRadius > M_.radiusCap) c.cornerRadius = M_.radiusCap;
  const inner = w - 2 * F_.padX;
  const steps = F_.stepsName ? c.children.find(x => x.name === F_.stepsName) : null;
  if (steps) { c.appendChild(steps); c.insertChild(0, steps); scrollRow(steps); steps.itemSpacing = 12; }
  const inInst = n => { for (let p = n.parent; p && p !== c; p = p.parent) if (p.type === 'INSTANCE') return true; return n.type === 'INSTANCE'; };
  for (const v of [c, ...c.findAll(x => isAL(x) && x.layoutMode === 'VERTICAL' && !inInst(x))]) v.primaryAxisSizingMode = 'AUTO';
  for (const v of c.children.filter(x => isAL(x) && x.type !== 'INSTANCE')) if (v.layoutSizingVertical === 'FILL') v.layoutSizingVertical = 'HUG';
  for (const k of c.children.filter(x => vis(x) && isAL(x) && x !== steps)) {
    fillW(k);
    for (const g of [k, ...k.findAll(x => isAL(x) && !inInst(x))]) {
      if (g === steps || g.removed) continue;
      const kids = g.children.filter(vis);
      if (g.layoutWrap === 'WRAP' || (g.layoutMode === 'HORIZONTAL' && kids.length >= 4 && similarKids(g))) { // option tiles: 2-col grid, RTL reading order
        const P = n => POS.get(n.id) || n;
        const order = [...kids].sort((a, b) => (Math.round(P(a).y / 40) - Math.round(P(b).y / 40)) || (P(b).x - P(a).x));
        const seq = []; for (let i = 0; i < order.length; i += 2) { if (order[i + 1]) seq.push(order[i + 1]); seq.push(order[i]); }
        for (const t of seq) g.appendChild(t);
        g.layoutMode = 'HORIZONTAL'; g.layoutWrap = 'WRAP'; g.itemSpacing = 12; g.counterAxisSpacing = 12; g.primaryAxisAlignItems = 'MAX'; fillW(g); g.counterAxisSizingMode = 'AUTO';
        const tw = Math.floor((inner - 12) / 2);
        for (const t of seq) {
          t.layoutSizingHorizontal = 'FIXED'; t.resize(tw, t.height); t.paddingLeft = t.paddingRight = 12; if (t.paddingTop < 12) t.paddingTop = 12; if (t.paddingBottom < 12) t.paddingBottom = 12;
          if (isAL(t)) { if (t.layoutMode === 'VERTICAL') t.primaryAxisSizingMode = 'AUTO'; else t.counterAxisSizingMode = 'AUTO'; }
          for (const x of t.findAll(z => z.type === 'TEXT' && z.visible && z.characters.length > 8)) { x.textAutoResize = 'HEIGHT'; fillW(x); x.textAlignHorizontal = 'CENTER'; }
        }
        for (const t of seq) if (isAL(t) && t.layoutMode === 'HORIZONTAL') { const ks = t.children.filter(vis); const nd = ks.reduce((a, q) => a + q.width, 0) + t.itemSpacing * (ks.length - 1) + 24; if (nd > tw) { t.layoutMode = 'VERTICAL'; t.counterAxisSizingMode = 'FIXED'; t.resize(tw, t.height); t.counterAxisAlignItems = 'CENTER'; t.primaryAxisAlignItems = 'CENTER'; t.itemSpacing = 8; for (const q of ks) if (q.layoutGrow) q.layoutGrow = 0; } }
        const mh = Math.max(...seq.map(t => t.height)); for (const t of seq) { if (isAL(t) && t.layoutMode === 'VERTICAL') { t.primaryAxisSizingMode = 'FIXED'; t.primaryAxisAlignItems = 'CENTER'; } t.resize(t.width, mh); }
        continue;
      }
      if (g.layoutMode !== 'HORIZONTAL') continue;
      const need = kids.reduce((a, x) => a + x.width, 0) + g.itemSpacing * Math.max(0, kids.length - 1) + g.paddingLeft + g.paddingRight;
      if (isCTA(g) && kids.length === 2 && kids.every(x => isAL(x))) { // segmented toggle: two equal halves
        fillW(g); g.primaryAxisSizingMode = 'FIXED'; for (const x of kids) { fillW(x); x.primaryAxisAlignItems = 'CENTER'; x.paddingLeft = x.paddingRight = 8; for (const t of x.findAll(z => z.type === 'TEXT')) if (MTS[R_.text]) await setStyle(t, 0, t.characters.length, MTS[R_.text]); } continue;
      }
      const alKids = kids.filter(x => isAL(x) && !isCTA(x));
      if (alKids.length >= 2 && alKids.length === kids.filter(x => !isSep(x)).length && inner / alKids.length < 175 && g.layoutSizingHorizontal === 'FILL') { // field pairs -> one per line, right one first
        for (let i = kids.length - 1; i >= 0; i--) g.appendChild(kids[i]);
        g.layoutMode = 'VERTICAL'; g.counterAxisAlignItems = 'MAX'; g.primaryAxisSizingMode = 'AUTO'; if (g.itemSpacing < 16) g.itemSpacing = 16; rotateSeps(g, true); for (const q of g.children) if (q.layoutGrow) q.layoutGrow = 0;
        g.primaryAxisAlignItems = 'MIN';
        for (const x of alKids) { fillW(x); try { x.layoutSizingVertical = 'HUG'; } catch (e) { }
          if (isAL(x)) for (const r of x.children.filter(q => q.type === 'INSTANCE' && q.layoutMode === 'HORIZONTAL')) { const ts = r.children.filter(q => q.type === 'TEXT'); const wide = ts.sort((a, b) => b.width - a.width)[0]; if (wide) { try { for (const o of ts) if (o !== wide) o.textAutoResize = 'WIDTH_AND_HEIGHT'; wide.layoutSizingHorizontal = 'FILL'; wide.textAutoResize = 'HEIGHT'; } catch (e) { } } } if (isAL(x) && x.type !== 'INSTANCE') for (const y of x.children) if (vis(y) && y.width > inner - x.paddingLeft - x.paddingRight) fillW(y); }
        continue;
      }
      if (need <= inner + 1) continue;
      if (kids.some(x => x.type === 'TEXT')) { // title + control -> stacked, title first
        for (let i = kids.length - 1; i >= 0; i--) g.appendChild(kids[i]);
        g.layoutMode = 'VERTICAL'; g.counterAxisAlignItems = 'MAX'; g.primaryAxisSizingMode = 'AUTO'; g.itemSpacing = 16; fillW(g); rotateSeps(g, true); for (const q of g.children) if (q.layoutGrow) q.layoutGrow = 0;
        for (const x of kids) { if (x.type === 'TEXT') { x.textAutoResize = 'HEIGHT'; } fillW(x); }
        continue;
      }
      const mid = kids.find(x => !isCTA(x));
      if (mid && kids.length === 3) { // nav row: prev / next on one line, the reassurance underneath
        const wrap = figma.createFrame(); wrap.name = 'nav'; wrap.fills = []; wrap.layoutMode = 'VERTICAL'; wrap.counterAxisAlignItems = 'CENTER'; wrap.itemSpacing = 16; wrap.primaryAxisSizingMode = 'AUTO';
        const par = g.parent; par.insertChild(par.children.indexOf(g), wrap); fillW(wrap);
        wrap.appendChild(g); fillW(g); g.primaryAxisSizingMode = 'FIXED'; g.primaryAxisAlignItems = 'SPACE_BETWEEN'; g.itemSpacing = 8; wrap.appendChild(mid);
      } else { await fitAL(g, inner); }
    }
  }
  return c;
}

// ---------- section ----------
// one desktop section -> one mobile section frame (media on top, then a padded body in reading order)
async function reflow(node, w, opt = {}) {
  const bg = [];
  const items = flatten(node, [], bg);
  const fills = opt.fills || (solidFill(node) ? node.fills : bg.length ? bg : []);
  // the mobile section clips only if its desktop source did (opt.clip forces it either way)
  const S = vframe(opt.name || node.name, w, fills, opt.clip != null ? opt.clip : node.clipsContent === true);
  if (opt.radius) S.cornerRadius = opt.radius;
  const padX = opt.padX != null ? opt.padX : M_.padX;
  const inner = w - 2 * padX;
  const body = vframe('body', w, []); body.clipsContent = false;
  body.paddingLeft = body.paddingRight = padX; body.paddingTop = opt.padTop != null ? opt.padTop : M_.padTop; body.paddingBottom = opt.padBottom != null ? opt.padBottom : M_.padBottom; body.itemSpacing = M_.gap;
  const K = items.map(n => ({ n, k: kind(n, items) }));
  const graphics = K.filter(x => x.k === 'graphic').map(x => x.n);
  const badges = K.filter(x => x.k === 'badge').map(x => x.n);
  const byName = {}; for (const x of K) if (['col', 'card'].includes(x.k) && x.n.type !== 'TEXT') (byName[x.n.name] = byName[x.n.name] || []).push(x);
  for (const g of Object.values(byName)) {
    if (g.length < 3) continue; const w0 = g[0].n.width, h0 = g[0].n.height;
    if (!g.every(x => Math.abs(x.n.width - w0) / w0 < 0.2 && Math.abs(x.n.height - h0) / h0 < 0.25)) continue;
    g[0].k = 'row'; g[0].cards = g.map(x => x.n); for (const x of g.slice(1)) x.k = 'merged';
  }
  const flow = K.filter(x => !['graphic', 'badge', 'arrows', 'merged'].includes(x.k)).sort((a, b) => (BB(a.n).y + BB(a.n).height / 2) - (BB(b.n).y + BB(b.n).height / 2));
  const txl = flow.map(x => BB(x.n).x).filter(x => x > BB(node).x + BB(node).width * 0.35);
  FREE = { textLeft: txl.length ? Math.min(...txl) : null };
  let cmp = graphics.length ? composite(graphics, node, w, opt.maxH || M_.maxH) : null;
  const restBadges = [];
  for (const b of badges) { if (cmp && cmp.C.name === 'media' && inter(BB(b), cmp.box)) addBadge(cmp, b); else restBadges.push(b); }
  if (cmp && !opt.mediaLast) { S.appendChild(cmp.C); if (cmp.C.name === 'graphic') S.counterAxisAlignItems = 'CENTER'; }
  S.appendChild(body); fillW(body);
  for (const { n, k, cards } of flow) {
    if (k === 'text') { const t = n.clone(); body.appendChild(t); await mtext(t); t.textAutoResize = 'HEIGHT'; fillW(t); }
    else if (k === 'col' && F_.cardName && n.name === F_.cardName && F_.stepsName && n.findOne(x => x.name === F_.stepsName)) { const c = await flowCard(n, inner); body.appendChild(c); fillW(c); }
    else if (k === 'col') { const c = n.clone(); body.appendChild(c); if (c.layoutPositioning === 'ABSOLUTE') c.layoutPositioning = 'AUTO'; await mtextAll(c); fillW(c); await fitAL(c, inner); }
    else if (k === 'row') await rowOf(cards || similarKids(n), body);
    else if (k === 'chips') {
      const c = n.clone(); body.appendChild(c); await mtextAll(c); c.clipsContent = true; c.primaryAxisAlignItems = 'MAX'; c.primaryAxisSizingMode = 'FIXED'; fillW(c); c.itemSpacing = 8;
    }
    else if (k === 'posts') {
      const L = vframe('posts', inner, []); L.itemSpacing = 40; L.clipsContent = false; body.appendChild(L); fillW(L);
      const ps = n.findAll(x => POST_RE.test(x.name) && x.type === 'FRAME' && vis(x) && !POSTS_RE.test(x.name));
      for (const p of ps) { const k2 = await cardClone(p, inner); L.appendChild(k2); fillW(k2); }
    }
    else if (k === 'stack') {
      for (const c of n.children.filter(vis)) { const sub = await reflow(c, inner, { padX: 0, padTop: 16, padBottom: 8, maxH: 300 }); body.appendChild(sub); fillW(sub); }
      body.itemSpacing = 40;
    }
    else if (k === 'card') {
      const sub = await reflow(n, inner, { padX: M_.padX, padTop: 28, padBottom: 32, fills: solidFill(n) ? n.fills : [], radius: Math.min(M_.radiusCap, typeof n.cornerRadius === 'number' ? n.cornerRadius : M_.radiusCap), maxH: 300 });
      body.appendChild(sub); fillW(sub);
    }
  }
  for (const b of restBadges) { const c = b.clone(); body.appendChild(c); if (c.width > inner) c.rescale(inner / c.width); else if (c.width > inner * 0.7) c.rescale(0.7); }
  if (cmp && opt.mediaLast) S.appendChild(cmp.C);
  if (!body.children.length) body.remove();
  return S;
}
// the QA block every build reports: splices LOG and SEPS so the next build starts clean
function mobReport(f) { return { h: Math.round(f.height), overflow: overflow(f), seps: SEPS.splice(0), oneSided: oneSided(f), qa: qa(f), log: LOG.splice(0) }; }
