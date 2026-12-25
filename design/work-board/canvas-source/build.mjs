import fs from 'node:fs';
import path from 'node:path';
import { css } from './src/css.mjs';
import { titlebar, tabbar, notice, side, stripe, popups, statusbar } from './src/shell.mjs';
import { viewbar, board } from './src/board.mjs';
import { iff } from './src/ui.mjs';
import { motionSheet } from './src/motion.mjs';
import { followSheet } from './src/follow.mjs';
import { reposSheet } from './src/repos.mjs';

const here = path.dirname(new URL(import.meta.url).pathname);
const read = (f) => fs.readFileSync(path.join(here, f), 'utf8');
import { pagesFor } from './src/pages.mjs';
const full = pagesFor({ rp: true, su: true });

const logic = ['core', 'data', 'board', 'talk', ...full.logic, 'render'].map((f) => read(`logic/${f}.js`)).join('\n').replace('/*MORE*/', full.vals);

const templateOf = (extra) => `
<div id="wb" tabindex="-1" data-theme="{{ theme }}" onKeyDown="{{ onKey }}" style="outline: none; height: 100vh; min-height: 560px; box-sizing: border-box; display: flex; flex-direction: column; overflow: hidden; background: var(--frame); color: var(--fg); font-family: Inter, system-ui, -apple-system, sans-serif; font-size: 13px; line-height: 18px">
${titlebar}
<div style="flex: 1; min-height: 0; box-sizing: border-box; padding: 6px 0 0 6px; display: flex; gap: 6px">
${extra.left || ''}
<div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 6px">
<main style="flex: 1; min-height: 0; display: flex; flex-direction: column; background: var(--island); border-radius: 10px; overflow: hidden">
${tabbar}
${notice}
<div data-mo="page" data-mo-page="{{ moPage }}" style="flex: 1; min-height: 0; display: flex; flex-direction: column">
${iff('isWork', `${viewbar}<div data-mo="view" data-mo-page="{{ moView }}" style="flex: 1; min-height: 0; display: flex; flex-direction: column">${iff('isBoard', board, 'true')}${extra.work || ''}</div>`, 'true')}
${extra.main}
</div>
</main>
${extra.bottom}
</div>
${iff('showSide', side, 'true')}
${stripe}
</div>
${statusbar}
${popups}
</div>`;

// The motion sheet is a page of its own, on the same logic.
const sheetPage = `<div id="wb" tabindex="-1" class="{{ moCls }}" data-theme="{{ theme }}" style="outline: none; height: 100vh; min-height: 560px; box-sizing: border-box; display: flex; flex-direction: column; overflow: hidden; background: var(--frame); color: var(--fg); font-family: Inter, system-ui, -apple-system, sans-serif; font-size: 13px; line-height: 18px">${motionSheet}</div>`;
const flSheet = sheetPage.replace(motionSheet, () => followSheet).replace('class="{{ moCls }}" ', '');

const rpSheet = flSheet.replace(followSheet, () => reposSheet);

const templates = {};
const templateFor = (init) => { const o = { rp: !!init.rp, su: !!init.suAt }, k = JSON.stringify(o); return (templates[k] = templates[k] || templateOf(pagesFor(o))); };
// Every line icon is drawn the same way: said once in the page's style, not on each of a thousand paths.
const LINE = 'fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"';
const lean = (html) => { if (/<(path|circle|rect)[^>]*class=/.test(html)) throw new Error('an icon has a class already'); return html.replaceAll(LINE, 'class="ln"'); };
const page = (title, init, theme, body) => `<!doctype html>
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
<style>${css}
.ln{fill:none;stroke:currentColor;stroke-linecap:round;stroke-linejoin:round}</style>
</helmet>
${lean(body)}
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
// The boards are built, never committed: project/ holds only the layout (canvas.json).
const out = path.join(here, '../project');
fs.mkdirSync(out, { recursive: true });
for (const f of fs.readdirSync(out)) if (f.endsWith('.dc.html')) fs.unlinkSync(path.join(out, f));
for (const b of BOARDS) fs.writeFileSync(path.join(out, b.file), page(b.title, b.init || {}, b.light ? 'Islands Light' : 'Islands Dark', b.page === 'motion' ? sheetPage : b.page === 'follow' ? flSheet : b.page === 'repos' ? rpSheet : templateFor(b.init || {})));
console.log('built', BOARDS.length, 'boards,', Math.round(fs.statSync(path.join(out, BOARDS[0].file)).size / 1024), 'KB each');
