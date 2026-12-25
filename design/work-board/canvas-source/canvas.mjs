// Writes out/project/canvas.json from the sections, keeping what must be kept of the live index.
import fs from 'node:fs';
import path from 'node:path';
import { SECTIONS, KEEP_OLD } from './boards.mjs';
const here = path.dirname(new URL(import.meta.url).pathname);
const live = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const W = 1440, H = 900, GAP = 80, PER = 6;
const boards = {}, order = [], notes = {};
let y = 0;
const place = (name, list, id) => {
  const rows = Math.ceil(list.length / PER), cols = Math.min(list.length, PER);
  list.forEach((b, i) => {
    boards[b.file] = { x: (i % PER) * (W + GAP), y: y + Math.floor(i / PER) * (H + 120), w: W, h: H, title: b.title, expand: 'fill', is_interactive: true };
    order.push(b.file);
  });
  const h = rows * H + (rows - 1) * 120;
  notes[id] = { kind: 'section', x: -80, y: y - 80, w: cols * W + (cols - 1) * GAP + 160, h: h + 160, name };
  y += h + 160 + 200;
};
SECTIONS.forEach((s, i) => place(s.name, s.boards, 'sec' + (i + 1)));
const old = KEEP_OLD.filter((f) => live.boards[f] && !boards[f]).map((f) => ({ file: f, title: live.boards[f].title }));
if (old.length) place('Earlier version, not redone yet', old, 'secOld');
const out = { v: live.v, createdOnFiles: live.createdOnFiles, title: live.title, launch: live.launch, pages: live.pages || [], boards, order, notes, designSystems: live.designSystems || [] };
fs.writeFileSync(path.join(here, 'out/project/canvas.json'), JSON.stringify(out));
const gone = Object.keys(live.boards).filter((f) => !boards[f]);
fs.writeFileSync(path.join(here, 'out/remove.json'), JSON.stringify(gone.map((f) => 'project/' + f)));
console.log(order.length, 'boards;', old.length, 'old kept;', gone.length, 'to remove');
