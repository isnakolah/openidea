// The one canvas: every page of the Work board, grouped by page. Every artboard is the whole prototype, opened at one place.
import { ONE } from './boards-one.mjs';
import { FACTORY } from './boards-factory.mjs';
import { RUN } from './boards-run.mjs';
import { NOTICE } from './boards-notice.mjs';
import { MOTION } from './boards-motion.mjs';
import { SETUP } from './boards-setup.mjs';
import { COMMIT } from './boards-commit.mjs';
import { FOLLOW } from './boards-follow.mjs';
import { REPOS } from './boards-repos.mjs';
import { OLD } from './boards-old.mjs';
const all = {};
for (const s of [...ONE, ...FACTORY, ...RUN, ...NOTICE, ...SETUP, ...COMMIT, ...MOTION, ...FOLLOW, ...REPOS]) for (const b of s.boards) all[b.file.replace('.dc.html', '')] = b;
for (const k in OLD) { if (all[k]) throw new Error(k + ' twice'); all[k] = OLD[k]; }
const used = new Set();
const get = (k) => { if (!all[k]) throw new Error('no board ' + k); if (used.has(k)) throw new Error(k + ' placed twice'); used.add(k); return Object.assign({}, all[k], { title: all[k].title.replace(/^\d+[a-z]?\. /, '') }); };
const sec = (name, ...keys) => ({ name, boards: keys.flatMap((k) => (typeof k === 'string' ? k.split(' ').map(get) : k.boards.map((b) => get(b.file.replace('.dc.html', ''))))) });
const same = (s, name) => sec(name || s.name, s);
export const SECTIONS = [
  sec('Board', 'Main BoardDone BoardUpdates LightBoard Limits LimitsFull'),
  sec('Board: one Lead for all of it, on every page', 'Lead LeadWorktree LeadHandover'),
  same(RUN[0]), same(RUN[1]), same(RUN[2]), same(NOTICE[0]),
  sec('Standup: what was done, where it is and what to ask, in plain words. Ask it for more', 'Standup StandupAsk'),
  same(ONE[0]),
  sec('Task: the same page at every point of the work', 'TaskPlanned TaskBuilding TaskFailed TaskDone Permission'),
  sec('Task: what it used', 'Usage UsageLight'),
  sec('Jira ticket: the same page, before it is a task', 'TicketNew TicketFollowed'),
  same(REPOS[1], 'Brief and sub-tasks: which repositories a ticket needs, and why'),
  same(REPOS[0], 'Repositories: how several work together, and how the agents learn them'),
  same(REPOS[2], 'Repositories: one window for all of them'),
  same(REPOS[3], 'Repositories: when it is not so simple'),
  ...FOLLOW.map((s, i) => same(s, i ? 'Follow: ' + s.name.charAt(0).toLowerCase() + s.name.slice(1) : s.name)),
  sec('Changes: the IDE\u2019s diff viewer', 'Changes ChangesUnified'),
  same(COMMIT[0], 'Changes: only what the task needs goes into its commits, and what stays out says why'),
  same(COMMIT[1], 'Changes: when only you can say, one question, where all questions are'),
  same(COMMIT[3], 'Changes: your own, with the same help in the Commit window'),
  sec('Changes: reviewing someone else\u2019s pull request', 'Review ReviewSent'),
  sec('Checks and flows: the IDE\u2019s own tools', 'Checks Coverage Flow FlowLight Debug Database'),
  sec('Design and Browser', 'Design DesignChosen DesignBuilt Browser BrowserEmpty'),
  same(FACTORY[0], 'Health and team: Factory and Health are one page'),
  same(FACTORY[1], 'Health and team: rules that read well, and the Lead at hand'),
  same(FACTORY[2], 'Health and team: limits, team and access'),
  same(COMMIT[2], 'Health and team: the Committer'),
  same(SETUP[0], 'New project: make it a factory with one command, one button, and the Work tab fills in'),
  same(SETUP[1], 'New project: when something is missing, it is said where it belongs, with the one thing to do'),
  sec('Empty and loading', 'Empty Loading NoMatch'),
  sec('When something is wrong', 'LeadDown Paused Stuck Merge TicketOffline'),
  same(MOTION[0]), same(MOTION[1]),
];
const left = Object.keys(all).filter((k) => !used.has(k)); if (left.length) throw new Error('not placed: ' + left);
export const BOARDS = SECTIONS.flatMap((s) => s.boards);
