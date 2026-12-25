const V = { view: 'health' };
// One exchange: the person asked for shorter summaries on one rule, the Lead answered, and its proposal waits.
const SAID = { hsaid: [{ n: 1, text: 'Too long, I only read the first two lines. Keep it short.', about: { id: 'guest', name: 'Start with what the guest notices' }, at: '15:12', say: 'Two sentences now, skipped checks first. It waits at the top.', made: 'say1' }],
  hprops: [{ id: 'say1', isNew: false, rule: 'guest', name: 'Start with what the guest notices', from: 'Too long, I only read the first two lines. Keep it short.', at: '15:12',
    text: 'Start every finished task with what changes for the guest or the kitchen, in one sentence. If a check was skipped or is still red, that comes first, with the reason. Leave everything else to the task page.' }] };
const EDIT = { id: 'pay', text: 'Never change how a deposit, a tip, a discount or a refund is calculated without asking me first, even when a failing test seems to need it. Show the old and the new amount for one example order, such as a table of four with a deposit of 20%.' };
export const FACTORY = [
  { name: 'Factory and Health are one page', boards: [
    { file: 'Factory.dc.html', title: '1. Factory opens on Health: the last 7 days, what the Lead suggests in a line or two each, the rules one line each, and a box to talk to it', init: V },
    { file: 'FactoryOpen.dc.html', title: '1b. One suggestion opened: the words a yes puts in place, and the evidence from the record', init: { ...V, hopen: 'edge' } },
    { file: 'FactoryLight.dc.html', title: '2. The same in Islands Light', init: V, light: true },
    { file: 'FactoryApplied.dc.html', title: '3. After Add the Check: it moves to In effect, every count follows, and Undo takes it back', init: { ...V, learned: { edge: true }, toast: { text: 'The check is in every new task.', undo: null, learned: 'edge' } } },
    { file: 'FactoryBoard.dc.html', title: '4. From the Board: the Factory tab says how many suggestions wait', init: { view: 'board' } },
  ] },
  { name: 'Health: rules that read well, and the Lead at hand', boards: [
    { file: 'FactoryRules.dc.html', title: '1. Rules, one line each: the name, then how the sentence starts. Grouped by what they are about', init: { ...V, hjump: 'rules' } },
    { file: 'FactoryRulesLight.dc.html', title: '2. The same in Islands Light, one rule opened in place to be read whole', init: { ...V, hjump: 'rules', hall: { guest: true } }, light: true },
    { file: 'FactoryManyRules.dc.html', title: '3. Many rules: the same list, with a field to find one by name or word', init: { ...V, hjump: 'rules', manyRules: true, hall: { m3: true } } },
    { file: 'FactoryAsk.dc.html', title: '4. Ask the Lead About It: the rule is quoted in the box', init: { ...V, hjump: 'rules', habout: { id: 'guest', name: 'Start with what the guest notices' }, hdraft: 'Too long, I only read the first two lines. Keep it short.' } },
    { file: 'FactoryProposal.dc.html', title: '5. The Lead answered: the new wording beside the old, first in the list, and nothing changes before a yes', init: { ...V, ...SAID, hopen: 'say1' } },
    { file: 'FactoryProposalLight.dc.html', title: '6. The same in Islands Light with the Lead window hidden: the last answer stays above the box', init: { ...V, ...SAID, hopen: 'say1', leadShut: true }, light: true },
    { file: 'FactoryReword.dc.html', title: '7. Change the Wording: the rule opens in place', init: { ...V, hjump: 'edit', hedit: EDIT } },
  ] },
  { name: 'The other sections of Factory', boards: [
    { file: 'FactoryLimits.dc.html', title: 'Limits and use: one table that tells what the IDE takes from what the project being built takes, and the record grouped', init: { ...V, fsec: 'limits' } },
    { file: 'FactoryLimitsNarrow.dc.html', title: 'Limits in a window of 900 px: sections become icons, the table gives up columns, nothing is cut', w: 900, init: { ...V, fsec: 'limits' } },
    { file: 'FactoryLimitsEdit.dc.html', title: 'Edit: the Limit column becomes fields, in the same table', init: { ...V, fsec: 'limits', fedit: { kind: 'limits', draft: { cpu: '4', mem: '6', disk: '40', builders: '3', testers: '2', spend: '' } } } },
    { file: 'FactoryLimitsLight.dc.html', title: 'The same in Islands Light', init: { ...V, fsec: 'limits' }, light: true },
    { file: 'FactoryFull.dc.html', title: 'Memory is at its limit: Limits and Use carries an amber count in every section, and the table says what waits', init: { ...V, fsec: 'limits', limitsFull: true } },
    { file: 'FactoryTeam.dc.html', title: 'Team and delegation: who works, on what model, and what the Lead may decide. One Edit button', init: { ...V, fsec: 'team' } },
    { file: 'FactoryTeamEdit.dc.html', title: 'Edit: the same page, the values become dropdowns and fields, Save or Cancel on top', init: { ...V, fsec: 'team', fedit: { draft: { cpu: '4', mem: '4', disk: '40', builders: '3', testers: '3', spend: '', mL: 'Opus 5.6', mB: 'Opus 5.6', mT: 'Sonnet 5.6', mR: 'Sonnet 5.6', eL: 'High', eB: 'High', eT: 'High', eR: 'High', aL: 'Waits', aB: 'Sonnet 5.6', aT: 'Haiku 5.5', aR: 'Opus 5.6', goal: 'Usable checkout and menu', areas: 'src/orders/**, src/menu/**, tests/**', closed: 'src/payments/rules/**', review: '8 January' } } } },
    { file: 'FactoryAccess.dc.html', title: 'Access given: what is open now first, each with Revoke', init: { ...V, fsec: 'access' } },
  ] },
];
