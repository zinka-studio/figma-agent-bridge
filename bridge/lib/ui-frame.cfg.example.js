// Config for bridge/lib/ui-frame.js and ui-frame-export.js. Copy next to the project's build scripts as ui-frame.cfg.js.
// Run (dry):   node bridge/run.js <project>/ui-frame.cfg.js bridge/lib/ui-frame.js
// Run (build): set dry: false, run again. Export: node bridge/run.js <project>/ui-frame.cfg.js bridge/lib/ui-frame-export.js
const UI_CFG = {
  slug: 'ogen-katan',            // registry slug → frame "UI / ogen-katan", variable collection "ogen-katan"
  homepageId: '21196:107',       // the approved homepage frame (registry: homepage)
  dry: true,                     // true = print the proposed inventory only, create nothing
  rowWidth: 3400,                // width of each category row (cells wrap inside it)
  maxPerCategory: 24,
  labelFont: { family: 'Inter', style: 'Regular' },
  // optional overrides for the classification heuristics (name regexes)
  rules: { /* header: /header|nav/i, faq: /faq|שאלות/i, form: /form|טופס/i, button: /button|btn/i, icon: /icon/i, graphic: /plus|ribbon/i */ },
};
