// Config for bridge/lib/mobile.js. Copy next to the project's build scripts as mobile.cfg.js and fill in.
// It must be concatenated BEFORE the library (mobile.js reads MOB_CFG at its top):
//   node bridge/run.js <project>/mobile.cfg.js bridge/lib/mobile.js <project>/mobile-design.js --timeout=300000
// Worked example below: Ogen Katan (file hwo0T85mJouIqV3tsXR44W, page "DESIGN + mobile").
// Every key is optional except what the project actually uses; see the defaults at the top of mobile.js.
const MOB_CFG = {
  fileKey: 'hwo0T85mJouIqV3tsXR44W', // refuse to run in any other file (node ids below are file-local)
  pageId: '21495:844',               // page the mobile frames are built on → MPAGE

  // ---- numbers ----
  W: 390,                 // mobile frame width
  padX: 20,               // side padding of a section body
  padTop: 48,             // top padding of a section body (the hero overrides it per call)
  padBottom: 64,          // bottom padding of a section body
  gap: 32,                // itemSpacing between the items of a section body
  padCap: 24,             // inner padding is never left above this after the reflow
  gapCap: 24,             // itemSpacing cap on a row that became a column
  gapFloor: 12,           // ... and its floor
  padFloor: 12,           // inner padding floor on a box that draws a ground / an outline
  padFloorTall: 16,       // ... on a box taller than 100
  padFloorRow: 8,         // ... side padding on a row up to 60 high
  btnH: 44,               // pill CTA height — read by project scripts, the library does not enforce it
  maxH: 440,              // tallest photo composite
  cardW: 280,             // card width inside a scroll row
  radiusCap: 30,          // corner radius cap on tall auto-layout boxes
  radiusCapAbove: 40,     // ... applied only to a radius above this

  // ---- text styles: desktop name → mobile name (keys are Figma style names, keep them byte-identical) ----
  mobilePrefix: 'mobile/',          // a style already starting with this is left alone
  styleMap: {
    'H1': 'mobile/H1', 'H2': 'mobile/H2', 'H3': 'mobile/H3',
    'כותרות משנה ופיסקה הירו': 'mobile/big text', 'טקסט רץ': 'mobile/text',
    'טקסט תיאור': 'mobile/small text', 'טקסט קטן ותגיות': 'mobile/small text', 'כפתור': 'mobile/button',
    'נתון ענק': 'mobile/נתון ענק', 'תווית נתון': 'mobile/תווית נתון',
    'כותרת כרטיס': 'mobile/H3', 'תווית גרף': 'mobile/תווית גרף',
  },
  // fallback ladder for text with no mapped style: role → mobile style name
  roles: { h1: 'mobile/H1', h2: 'mobile/H2', h3: 'mobile/H3', big: 'mobile/big text',
    button: 'mobile/button', text: 'mobile/text', small: 'mobile/small text' },
  // ... and the smallest desktop font size that takes each role. skip = left alone, only scaled to 45%
  sizes: { skip: 150, h1: 80, h2: 56, h3: 36, big: 24, button: 19.5, text: 17, small: 15 },

  // ---- layer-name conventions of this file (regex sources for the prefixes, exact names otherwise) ----
  names: {
    cta: '^CTA',          // CTA / button wrapper
    arrowsChild: 'CTA',   // a single arrow button inside a carousel arrows cluster
    rotate: 'ROTATE',     // text on a path: never restyled, never counted as copy
    bg: 'BG',             // background-only wrapper: flattened away, its fill kept on the section
    chips: 'categories',  // a chip row that scrolls sideways instead of wrapping
    post: '^post',        // post card
    postGroup: '^posts',  // the list that holds them (excluded from the cards)
  },

  // ---- reference nodes on this file ----
  arrows: { id: '21495:1258', child: 'Frame 566' },   // carousel arrows, cloned under every scroll row
  // the multi-step form card: the section child to hand to flowCard, and its stepper row
  flow: { cardName: 'form card', stepsName: 'Frame 713', padX: 20, padY: 24, gap: 24 },

  // ---- read by the project script only (mobile.js never touches these) ----
  ref: { nav: '21495:1195', badge: '21495:1308', carousel: '21495:1258' }, // floating nav pill, donate badge
  x: { page: 2223, card: 303 },        // x offset of a built frame from its desktop source
};
