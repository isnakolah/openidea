// Writes ../project/canvas.json. usage: node canvas.mjs <the live canvas.json>
import fs from 'node:fs'; import path from 'node:path'; import { SECTIONS } from './boards.mjs';
const here = path.dirname(new URL(import.meta.url).pathname), live = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const W = 1440, H = 900, GAP = 80, PER = 6, boards = {}, order = [], notes = {}; let y = 0;
for (const k in live.notes) if (live.notes[k].kind !== 'section') notes[k] = live.notes[k];
SECTIONS.forEach((s, n) => {
  const rows = Math.ceil(s.boards.length / PER), cols = Math.min(s.boards.length, PER), h = rows * H + (rows - 1) * 120;
  s.boards.forEach((b, i) => { boards[b.file] = { x: (i % PER) * (W + GAP), y: y + Math.floor(i / PER) * (H + 120), w: b.w || W, h: H, title: b.title, expand: 'fill', is_interactive: true }; order.push(b.file); });
  notes['sec' + (n + 1)] = { kind: 'section', x: -80, y: y - 80, w: cols * W + (cols - 1) * GAP + 160, h: h + 160, name: s.name }; y += h + 360;
});
fs.writeFileSync(path.join(here, '../project/canvas.json'), JSON.stringify({ ...live, boards, order, notes }));
const gone = Object.keys(live.boards).filter((f) => !boards[f]);
console.log(order.length, 'boards in', SECTIONS.length, 'sections; to remove:', gone.join(' '));
SECTIONS.forEach((s) => console.log(s.boards.length, s.name));
