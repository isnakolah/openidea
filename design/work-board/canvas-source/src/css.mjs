import { motionCss } from './motion.mjs';
import { followCss } from './follow.mjs';
// Theme values are copied from src/styles/tokens.css (Islands Dark is :root, Islands Light is [data-theme="light"]),
// except `line`: the owner asked for borders between cards and rows to show more, so it takes the next step up
// (dark: --border-popup #33353b in place of --border #26282c; light: #dddfe4 in place of #e9eaee).
const dark = {
  frame:'#26282c', island:'#191a1c', elev:'#212326', popup:'#26282c', hover:'#2e2f30', line:'#33353b', edge:'#40434a', 'edge-pop':'#33353b',
  fg:'#d1d3d9', strong:'#dfe1e5', sec:'#9fa2a8', muted:'#8c8f95', faint:'#5f6269',
  accent:'#3871e1', 'on-accent':'#ffffff', link:'#71a1fe', 'accent-soft':'#3871e129',
  ok:'#6db083', bad:'#f57e84', warn:'#d59637', info:'#548af7',
  'ok-bg':'#203b2a', 'ok-edge':'#29583c', 'bad-bg':'#56272b', 'bad-edge':'#80383e', 'warn-bg':'#44321d', 'warn-edge':'#694820', 'info-bg':'#233558', 'info-edge':'#2e4d89',
  sel:'#2a4371', 'sel-off':'#33353b', 'row-hover':'#ffffff10', 'tb-hover':'#ffffff17', 'tb-press':'#ffffff29', 'tb-sel':'#2e4d89',
  tab:'#233558', 'tab-edge':'#2e4d89', track:'#40434a', counter:'#73767c', 'on-counter':'#000000',
  'd-mod':'#385570', 'd-ins':'#294436', 'd-del':'#484a4a', 'd-conf':'#45302b', 'd-mod-w':'#38557047', 'd-ins-w':'#29443647',
  'v-mod':'#70aeff', 'v-add':'#73bd79', 'v-del':'#6f737a', 'v-conf':'#de6a66', 'g-add':'#549159',
  kw:'#cf8e6d', st:'#6aab73', nu:'#2aacb8', cm:'#7a7e85', fn:'#56a8f5', pr:'#c77dbb', tg:'#d5b778', an:'#b3ae60', ed:'#bcbec4',
  ln:'#4b5059', 'ln-cur':'#a1a3ab', cur:'#1f2024', dbg:'#2a5091', bp:'#40252b', inlay:'#868a91', 'ed-sel':'#214283',
  't-code':'#3871e1', 't-sql':'#2aa395', 't-sign':'#6f737a',
  btn:'transparent', field:'#191a1c', tip:'#33353b', 'tip-fg':'#d1d3d9', 'tip-edge':'#33353b',
  'sh-pop':'0 6px 20px rgba(0,0,0,.45)', 'sh-tip':'0 4px 12px rgba(0,0,0,.4)', sb:'#ffffff33', 'cm-style':'normal',
  'stripe-hover':'#ffffff17', 'bar-group':'#ffffff0f', 'code-bg':'#ffffff12',
};
const light = {
  frame:'#e9eaee', island:'#ffffff', elev:'#f7f8f9', popup:'#ffffff', hover:'#ededed', line:'#dddfe4', edge:'#d1d3d9', 'edge-pop':'#d1d3d9',
  fg:'#000000', strong:'#000000', sec:'#5f6269', muted:'#6c707e', faint:'#9fa2a8',
  accent:'#3871e1', 'on-accent':'#ffffff', link:'#2f5eb9', 'accent-soft':'#3871e129',
  ok:'#338555', bad:'#c54e58', warn:'#a56906', info:'#3871e1',
  'ok-bg':'#f5faf3', 'ok-edge':'#bbdbc2', 'bad-bg':'#fff6f5', 'bad-edge':'#ffc4c5', 'warn-bg':'#fff6e9', 'warn-edge':'#f4cd9a', 'info-bg':'#f7f8ff', 'info-edge':'#bdd3ff',
  sel:'#d0dffe', 'sel-off':'#e9eaee', 'row-hover':'#00000008', 'tb-hover':'#00000012', 'tb-press':'#00000020', 'tb-sel':'#d0dffe',
  tab:'#e3ebfe', 'tab-edge':'#a7c5ff', track:'#dddfe4', counter:'#8b8e94', 'on-counter':'#ffffff',
  'd-mod':'#c2d8f2', 'd-ins':'#bee6be', 'd-del':'#d6d6d6', 'd-conf':'#ffd5cc', 'd-mod-w':'#c2d8f266', 'd-ins-w':'#bee6be66',
  'v-mod':'#0033b3', 'v-add':'#067d17', 'v-del':'#6c707e', 'v-conf':'#de1b2e', 'g-add':'#7fc784',
  kw:'#0033b3', st:'#067d17', nu:'#1750eb', cm:'#8c8c8c', fn:'#00627a', pr:'#871094', tg:'#0033b3', an:'#9e880d', ed:'#080808',
  ln:'#aeb3c2', 'ln-cur':'#767a8a', cur:'#f5f8fe', dbg:'#d4e2ff', bp:'#faeae6', inlay:'#73767c', 'ed-sel':'#a6d2ff',
  't-code':'#3871e1', 't-sql':'#1f9483', 't-sign':'#a8adbd',
  btn:'#ffffff', field:'#ffffff', tip:'#ffffff', 'tip-fg':'#000000', 'tip-edge':'#d1d3d9',
  'sh-pop':'0 6px 20px rgba(0,0,0,.12)', 'sh-tip':'0 4px 12px rgba(0,0,0,.12)', sb:'#00000033', 'cm-style':'italic',
  'stripe-hover':'#00000012', 'bar-group':'#ffffff80', 'code-bg':'#0000000d',
};
const vars = (o) => Object.entries(o).map(([k, v]) => `--${k}:${v}`).join(';');
export const css = `
[data-theme="dark"]{${vars(dark)}}
[data-theme="light"]{${vars(light)}}
body{margin:0}
button,input,textarea{font:inherit;color:inherit}
button{cursor:default}
a{color:var(--link);text-decoration:none}a:hover{text-decoration:underline}
*{scrollbar-width:thin;scrollbar-color:var(--sb) transparent}
.t{border-collapse:separate;border-spacing:0}
button:focus-visible,a:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid var(--accent);outline-offset:-2px}
.btn:hover{background:var(--tb-hover)!important}
.pri:hover{filter:brightness(1.08)}
.drop:hover{border-color:var(--muted)!important}
.ib:hover,.gh:hover{background:var(--tb-hover)!important;color:var(--strong)!important}
.ib:active,.gh:active{background:var(--tb-press)!important}
.scol>*{flex-shrink:0}
.row:hover{background:var(--row-hover)}
.mi:hover,.mi:focus-visible{background:var(--sel)!important;outline:none}
.lnk{cursor:pointer}.lnk:hover{text-decoration:underline}
.card:hover{border-color:var(--edge)!important}
.card:has(.open:focus-visible){outline:2px solid var(--accent);outline-offset:-1px}
.card .more{opacity:0}.card:hover .more,.card:focus-within .more,.more[aria-expanded="true"]{opacity:1}
.open{cursor:default}.open::after{content:"";position:absolute;inset:0;border-radius:6px}
.open:focus-visible{outline:none}
.up{position:relative;z-index:1}
.sdi .sda{opacity:0}.sdi:hover .sda,.sda:focus-visible{opacity:1}
.tabq:hover{background:var(--tb-hover)}
.codeln:hover .ask{opacity:1}.ask{opacity:0}.ask:focus-visible{opacity:1}
.shim{background:linear-gradient(90deg,var(--track) 25%,var(--hover) 50%,var(--track) 75%);background-size:200% 100%;animation:shim 1.6s linear infinite}
@keyframes shim{from{background-position:200% 0}to{background-position:-200% 0}}
@keyframes pulse{50%{opacity:.35}}
.live{animation:pulse 1.6s ease-in-out infinite}
@media (prefers-reduced-motion:reduce){.shim,.live{animation:none}}
@keyframes newsIn{from{opacity:0;clip-path:inset(0 100% 0 0 round 6px)}to{opacity:1;clip-path:inset(0 0 0 0 round 6px)}}
@keyframes crumbsIn{from{opacity:0}}
.news{animation:newsIn 220ms cubic-bezier(.2,0,0,1)}.crumbs{animation:crumbsIn 140ms cubic-bezier(.2,0,0,1)}
@media (prefers-reduced-motion:reduce){.news,.crumbs{animation:none}}
.msg .acts{opacity:0}.msg:hover .acts,.msg:focus-within .acts{opacity:1}
.grip:hover,.grip:focus-visible{background:var(--accent);outline:none}
.tbl th:hover .grip{background:var(--edge)}.tbl th:hover .grip:hover{background:var(--accent)}
.trow:hover td{background:var(--elev)!important}
@media (max-width:860px){.side{display:none!important}}
/* The task page in a narrow tab: the header gives up the worktree chip and then its last tools (they stay in the More menu), and Details becomes a panel that the header button opens over the page. */
.thead{container:thead/inline-size}.issue{container:issue/inline-size}
@container thead (max-width:760px){.th-tree{display:none!important}}
@container thead (max-width:640px){.th-side{display:flex!important}.th-vs>:nth-child(n+4){display:none!important}}
@container thead (max-width:540px){.th-vs>:nth-child(n+3){display:none!important}}
@container thead (max-width:440px){.th-vs{display:none!important}}
@container issue (max-width:640px){.props{display:none!important}.props.props-open{display:flex!important;position:absolute;top:0;right:0;bottom:0;z-index:6;width:min(300px,100%)!important;box-sizing:border-box;background:var(--island);box-shadow:-12px 0 28px #0000003d}.issue-pad{padding:12px 14px 20px!important}.src-l{display:none}}
/* The row of the Work tab's views: the board's counters shorten to their numbers, then the time of the last read goes. */
.vbar{container:vbar/inline-size}
@container vbar (max-width:760px){.vb-s{display:none}}
@container vbar (max-width:660px){.vb-l{display:none}.vb-n{display:inline!important}}
${motionCss}${followCss}`;
