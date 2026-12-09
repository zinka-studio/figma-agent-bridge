// Figma Agent Bridge — reads an existing "UI / <slug>" frame back into the "## חומר (UI frame)" table of projects/<slug>.md.
// Run:  node bridge/run.js <cfg.js> bridge/lib/ui-frame-export.js      with  const UI_CFG = { slug: 'ogen-katan' };
// Returns { rows: [...], markdown } — paste `markdown` into the spec. The columns "מותר לשנות" and "קבוע" are
// the designer's to fill (they are design decisions, not file facts); the export keeps them as "–" so a diff shows what is missing.
const U = typeof UI_CFG !== 'undefined' ? UI_CFG : {};
if (!U.slug) throw new Error('UI_CFG.slug is required');
const name = 'UI / ' + U.slug;
const ui = figma.currentPage.findChild(n => n.name === name) || figma.root.findOne(n => n.type === 'FRAME' && n.name === name);
if (!ui) throw new Error('frame "' + name + '" not found');
const rows = [];
for (const row of ui.children.filter(n => n.type === 'FRAME')) {
  const grid = row.children.find(n => n.name === 'cells'); if (!grid) continue;
  for (const cell of grid.children) {
    const label = cell.children.find(n => n.type === 'TEXT' && n.name === 'label'); const comp = cell.children.find(n => n !== label);
    if (!comp) continue;
    const m = (label ? label.characters : '').match(/^(.*?)\s·\sמופיע ב:\s(.*?)\s·\sמקור:\s(\S+)$/);
    let compId = comp.id, kind = comp.type;
    if (comp.type === 'INSTANCE') { let mc = null; try { mc = await comp.getMainComponentAsync(); } catch (_) { try { mc = comp.mainComponent; } catch (__) {} } compId = mc ? mc.id : comp.id; }
    rows.push({ category: row.name, name: m ? m[1] : comp.name, componentId: compId, kind, sourceId: m ? m[3] : '', appearsIn: m ? m[2] : '', w: Math.round(comp.width), h: Math.round(comp.height) });
  }
}
const md = ['| קטגוריה | שם | component id | מקור | מופיע ב | מידות | מותר לשנות (L1/L2) | קבוע |', '|---|---|---|---|---|---|---|---|',
  ...rows.map(r => `| ${r.category} | ${r.name} | \`${r.componentId}\` | \`${r.sourceId}\` | ${r.appearsIn} | ${r.w}×${r.h} | – | – |`)].join('\n');
return { frame: ui.id, count: rows.length, rows, markdown: md };
