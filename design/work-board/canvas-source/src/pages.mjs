import fs from 'node:fs';
import { iff } from './ui.mjs';
import { taskHead } from './task.mjs';
import { one } from './one.mjs';
import { ticketHead } from './ticket.mjs';
import { changes } from './changes.mjs';
import { usage } from './usage.mjs';

const here = new URL('.', import.meta.url).pathname;
const mods = {};
for (const f of ['checks', 'flows', 'tools', 'ticket', 'review', 'design', 'browser', 'health', 'standup', 'run', 'setup', 'commit', 'follow', 'repos']) if (fs.existsSync(here + f + '.mjs')) Object.assign(mods, await import(`./${f}.mjs`));
const opt = (flag, name, ph = 'false') => (mods[name] ? iff(flag, mods[name], ph) : '');
const has = (f) => fs.existsSync(here + '../logic/' + f + '.js');
const V = { checks: 'vChecks', flows: 'vFlows', tools: 'vTools', ticket: 'vTicket', review: 'vReview', health: 'vHealth', standup: 'vStandup', design: 'vDesign', browser: 'vBrowser', run: 'vRun', motion: 'vMotion', setup: 'vSetup', commit: 'vCommit', follow: 'vFollow', repos: 'vRepos' };
const extra = Object.keys(V).filter(has);

// One page serves a task and a ticket, so it is written once. What only some boards can reach (the repositories, the setup) goes only into those.
export const pagesFor = ({ rp, su }) => {
  const pages = {
    work: `${opt('views.onDesign', 'design')}${opt('views.onBrowser', 'browser')}${opt('views.onHealth', 'health')}${opt('views.onStandup', 'standup')}`,
    main: `
${iff('isTask', taskHead)}${iff('isTicket', ticketHead)}
${iff('isWorkItem', `<div data-mo="tool" data-mo-page="{{ moTool }}" style="flex: 1; min-height: 0; display: flex; flex-direction: column">${iff('isOne', one, 'true')}${iff('isTask', `${iff('tv.changes', changes)}${iff('usageOn', usage)}${opt('tv.checks', 'checks')}${opt('tv.flows', 'flows')}`)}</div>`)}
${opt('isReview', 'review')}${opt('isFile', 'editor')}${opt('isConsole', 'dbconsole')}${su ? mods.setup : ''}`,
    bottom: opt('hasBottom', 'bottom') + (mods.runWindow || ''),
    logic: ['task', 'one', 'changes', 'comments', 'usage', 'factory', ...extra],
    vals: ', this.vTask(), this.vOne(), this.vDiff(), this.vUsage(), this.vLimits()' + extra.map((f) => `, this.${V[f]}()`).join(''),
  };
  mods.cmHook(pages); mods.flHook(pages); if (rp) mods.rpHook(pages);
  return pages;
};
