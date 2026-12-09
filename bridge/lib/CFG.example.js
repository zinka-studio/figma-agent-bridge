// Template for a project's picasso-pages/_lib.js — only configuration and project-only helpers.
// Copy to <project>/picasso-pages/_lib.js, fill in, then run.sh concatenates: _lib.js → bridge/lib/_core.js → section.
// Every key is optional; see the defaults at the top of _core.js.
const CFG = {
  paintPrefix: 'XX/',                                  // paint styles 'XX/Ink' → PS['Ink']
  textPrefix: 'XX/',                                   // text styles 'XX/D/H2' → TS['D/H2']
  font: { family: 'Rubik', styles: ['Regular', 'Medium'] },
  icons: { color: 'Ink', map: { arrowLeft: '0:0', phone: '0:0' } },   // node ids of icons in this file
  frame: { name: 'XX / עמוד הבית', width: { D: 1440, M: 390 }, x: { default: { D: 0, M: 0 }, v2: { D: 2000, M: 3700 } }, bg: 'White' },
  graphicsFrame: null,                                 // e.g. 'XX / גרפיקה'
  colors: { ink: 'Ink', white: 'White', line: 'Line', soft: 'Ink soft' },
  placeholder: { fill: 'Soft', stroke: 'Accent', text: 'Accent text', radius: 16 },
  button: { variants: { accent: { bg: 'Accent', fg: 'Ink' }, ghost: { stroke: 'Ink', fg: 'Ink', strokeOnDark: 'White', fgOnDark: 'White' } } },
  link: { color: 'Accent text', arrow: 'arrowLeft', size: 18 },
};
// project-only helpers go below (they may use PS/TS/T/AL… — those exist by the time a section calls them)
