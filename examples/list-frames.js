// Lists top-level frames on the current page (cheap: no deep search).
return figma.currentPage.children.map(n => ({ id: n.id, name: n.name, type: n.type, x: n.x, y: n.y, w: n.width, h: n.height }));
