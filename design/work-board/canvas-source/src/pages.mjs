import fs from 'node:fs';
import { iff } from './ui.mjs';
import { taskHead, ticketView } from './task.mjs';
import { changes } from './changes.mjs';
import { usage } from './usage.mjs';

const here = new URL('.', import.meta.url).pathname;
const mods = {};
for (const f of ['checks', 'flows', 'tools', 'ticket', 'review', 'design', 'browser', 'health', 'standup']) if (fs.existsSync(here + f + '.mjs')) Object.assign(mods, await import(`./${f}.mjs`));
const opt = (flag, name, ph = 'false') => (mods[name] ? iff(flag, mods[name], ph) : '');
const has = (f) => fs.existsSync(here + '../logic/' + f + '.js');
const V = { checks: 'vChecks', flows: 'vFlows', tools: 'vTools', ticket: 'vTicket', review: 'vReview', health: 'vHealth', standup: 'vStandup', design: 'vDesign', browser: 'vBrowser' };
const extra = Object.keys(V).filter(has);

export const pages = {
  work: `${opt('views.onDesign', 'design')}${opt('views.onBrowser', 'browser')}${opt('views.onHealth', 'health')}${opt('views.onStandup', 'standup')}`,
  main: `
${iff('isTask', `${taskHead}${iff('tv.overview', ticketView, 'true')}${iff('tv.changes', changes)}${iff('usageOn', usage)}${opt('tv.checks', 'checks')}${opt('tv.flows', 'flows')}`)}
${opt('isTicket', 'ticket')}${opt('isReview', 'review')}${opt('isFile', 'editor')}${opt('isConsole', 'dbconsole')}`,
  bottom: opt('hasBottom', 'bottom'),
  logic: ['task', 'changes', 'comments', 'usage', ...extra],
  vals: ', this.vTask(), this.vDiff(), this.vUsage(), this.vLimits()' + extra.map((f) => `, this.${V[f]}()`).join(''),
};
