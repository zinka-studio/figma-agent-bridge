// node bridge/run.js examples/hello.js
return { file: figma.root.name, page: figma.currentPage.name, selection: figma.currentPage.selection.map(n => ({ id: n.id, name: n.name, type: n.type })) };
