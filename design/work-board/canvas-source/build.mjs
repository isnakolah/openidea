import fs from 'node:fs';
import path from 'node:path';
import { css } from './src/css.mjs';
import { tabbar, notice, side, stripe, popups, statusbar } from './src/shell.mjs';
import { viewbar, board } from './src/board.mjs';
import { iff } from './src/ui.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8');
let extra = { main: '', bottom: '', logic: [], vals: '' };
if (fs.existsSync(path.join(here, 'src/pages.mjs'))) extra = (await import('./src/pages.mjs')).pages;

const logic = ['core', 'data', 'board', 'talk', ...extra.logic, 'render'].map((f) => read(`logic/${f}.js`)).join('\n').replace('/*MORE*/', extra.vals);

const template = `
<div id="wb" tabindex="-1" data-theme="{{ theme }}" onKeyDown="{{ onKey }}" style="outline: none; height: 100vh; min-height: 560px; box-sizing: border-box; display: flex; flex-direction: column; overflow: hidden; background: var(--frame); color: var(--fg); font-family: Inter, system-ui, -apple-system, sans-serif; font-size: 13px; line-height: 18px">
<div style="flex: 1; min-height: 0; box-sizing: border-box; padding: 6px 0 0 6px; display: flex; gap: 6px">
<div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px">
<main style="flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--island); border-radius: 10px; overflow: hidden">
${tabbar}
${notice}
${iff('isWork', `${viewbar}${iff('isBoard', board, 'true')}${extra.work || ''}`, 'true')}
${extra.main}
</main>
${extra.bottom}
</div>
${iff('showSide', side, 'true')}
${stripe}
</div>
${statusbar}
${popups}
</div>`;

const page = (title, init, theme) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;600&amp;family=JetBrains+Mono:wght@400;600&amp;display=swap">
<style>${css}</style>
</helmet>
${template}
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{"theme":{"editor":"enum","options":["Islands Dark","Islands Light"],"default":"${theme}"},"$preview":{"width":1440,"height":900}}'>
class Component extends DCLogic {
${logic.replace('/*INIT*/{}', JSON.stringify(init)).replace("this.props.theme || 'Islands Dark'", `this.props.theme || '${theme}'`)}
}
</script>
</body>
</html>
`;

const { BOARDS } = await import('./boards.mjs');
const out = path.join(here, 'out/project');
for (const f of fs.readdirSync(out)) if (f.endsWith('.dc.html')) fs.unlinkSync(path.join(out, f));
for (const b of BOARDS) fs.writeFileSync(path.join(out, b.file), page(b.title, b.init || {}, b.light ? 'Islands Light' : 'Islands Dark'));
console.log('built', BOARDS.length, 'boards,', Math.round(fs.statSync(path.join(out, BOARDS[0].file)).size / 1024), 'KB each');
