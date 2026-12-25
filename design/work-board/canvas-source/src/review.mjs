import { ic, btn, pri, ghost, ib, grow, iff, each, rich, ftype, MONO, ELL } from './ui.mjs';
import { face, commentList } from './comments.mjs';
import { taskStream, taskComposer } from './shell.mjs';

const prop = (label, body) => `<div style="display: flex; align-items: center; gap: 8px; min-height: 28px"><span style="flex: none; width: 84px; font-size: 12px; color: var(--muted)">${label}</span>${body}</div>`;
const mark = (name, c) => `<span style="flex: none; display: flex; color: var(--${c})">${ic(name, 14)}</span>`;
const rule = `<div style="height: 1px; margin: 8px 0; background: var(--line)"></div>`;

// Someone else's pull request: what the Reviewer found, as comments the person picks and sends.
export const review = `
<header style="flex: none; display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 8px 0 6px; border-bottom: 1px solid var(--line)">
  ${ib('left', 'Back to the Board', 'toWork', { s: 28, title: 'Back to the Board  \u2318[' })}
  <span title="Your review of someone else\u2019s pull request" style="flex: none; display: flex; align-items: center; gap: 6px; height: 22px; padding: 0 8px; border-radius: 6px; background: var(--elev); font-size: 12px; color: var(--fg)"><span style="display: flex; color: {{ rv.stepC }}">${ic('pr', 14)}</span>{{ rv.step }}</span>
  <span style="flex: none; ${MONO}; font-size: 12px; color: var(--muted)">{{ rv.pr }}</span>
  <h1 style="margin: 0; min-width: 0; font-size: 13px; font-weight: 600; color: var(--strong); ${ELL}">{{ rv.title }}</h1>
  ${grow}
  <span title="{{ rv.treeTip }}" style="flex: none; display: flex; align-items: center; gap: 4px; height: 24px; padding: 0 8px; border-left: 1px solid var(--line); ${MONO}; font-size: 12px; color: var(--sec)">${ic('branch', 14)}{{ rv.tree }}</span>
  <button type="button" class="ib" aria-label="More about this pull request" aria-haspopup="menu" title="More About This Pull Request" onClick="{{ rv.menu }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 6px; background: none; color: var(--muted)">${ic('more')}</button>
</header>
<div class="issue" style="flex: 1; min-height: 0; display: flex; overflow: hidden">
  <div style="flex: 1; min-width: 0; display: flex; flex-direction: column">
    <div id="issue" class="scol" style="flex: 1; min-height: 0; overflow-y: auto">
      <div style="box-sizing: border-box; max-width: 760px; margin: 0 auto; padding: 14px 24px 12px">
        <p style="margin: 0; max-width: 72ch; color: var(--fg); text-wrap: pretty">{{ rv.goal }}</p>
        <div style="display: flex; align-items: center; gap: 8px; min-height: 30px; margin-top: 10px; padding: 0 10px; border: 1px solid var(--line); border-radius: 8px">
          ${mark('ticket', 'info')}
          <button type="button" class="lnk" onClick="{{ rv.openTicket }}" style="flex: none; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ rv.ticket }}</button>
          <span style="min-width: 0; color: var(--fg); ${ELL}">{{ rv.ticketTitle }}</span>
          <span style="flex: none; font-size: 12px; color: var(--muted)">{{ rv.ticketMeta }}</span>
        </div>
        <section aria-label="Comments to send" style="display: flex; flex-direction: column; margin-top: 10px">
          <div style="display: flex; align-items: center; gap: 8px; height: 28px">
            <h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Comments from the pre-review</h2>
            <span style="font-size: 12px; color: var(--muted)">{{ rv.count }}</span>
          </div>
          <div style="display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 8px">
            <ul style="margin: 0; padding: 0; list-style: none">
              ${each('rv.findings', 'f', `<li style="display: flex; gap: 8px; padding: 6px 10px 8px; border-top: {{ f.top }}">
                ${iff('f.canPick', `<button type="button" role="checkbox" aria-checked="{{ f.on }}" aria-label="{{ f.tip }}" title="{{ f.tip }}" onClick="{{ f.toggle }}" style="flex: none; display: flex; align-items: center; justify-content: center; width: 16px; height: 16px; margin-top: 2px; padding: 0; border: 1px solid var(--edge-pop); border-radius: 4px; background: none; color: var(--accent)">${iff('f.isOn', ic('check', 12))}</button>`, 'true')}
                ${iff('f.wasSent', `<span title="Sent" style="flex: none; display: flex; width: 16px; height: 20px; align-items: center; justify-content: center; color: var(--ok)">${ic('check', 14)}</span>`)}
                ${iff('f.skipped', `<span title="Not sent" style="flex: none; display: flex; width: 16px; height: 20px; align-items: center; justify-content: center; color: var(--faint)">${ic('minus', 14)}</span>`)}
                <div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 2px; opacity: {{ f.dim }}">
                  <div style="display: flex; align-items: center; gap: 8px; min-height: 20px; font-size: 12px">
                    <span style="flex: none; display: flex; align-items: center; gap: 6px; color: {{ f.c }}"><span style="width: 6px; height: 6px; border-radius: 50%; background: {{ f.c }}"></span>{{ f.kind }}</span>
                    <button type="button" class="lnk" onClick="{{ f.openAt }}" title="Open the line in the diff viewer" style="min-width: 0; display: flex; align-items: baseline; gap: 4px; padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">${ftype('f.type')}<span style="min-width: 0; ${ELL}">{{ f.at }}</span></button>
                    ${grow}
                    ${iff('f.canPick', `<button type="button" class="gh" onClick="{{ f.change }}" style="flex: none; height: 20px; padding: 0 6px; border: 0; border-radius: 4px; background: none; font-size: 12px; color: var(--sec)">Change</button>`, 'true')}
                  </div>
                  <div style="max-width: 72ch; line-height: 18px; color: var(--fg); text-wrap: pretty">${rich('f.parts')}</div>
                </div>
              </li>`, 3)}
            </ul>
            ${iff('rv.canSend', `<div style="display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 40px; padding: 6px 8px 6px 10px; border-top: 1px solid var(--line); border-radius: 0 0 8px 8px; background: var(--elev)">
              <span style="flex: 1; min-width: 120px; font-size: 12px; color: var(--muted); text-wrap: pretty">{{ rv.hint }}</span>
              <button type="button" class="gh" aria-haspopup="menu" onClick="{{ rv.voteMenu }}" title="Your vote on the pull request" style="flex: none; display: flex; align-items: center; gap: 4px; height: 26px; padding: 0 6px 0 8px; border: 1px solid var(--edge-pop); border-radius: 4px; background: none; color: {{ rv.voteC }}">{{ rv.vote }}${ic('down', 12)}</button>
              ${pri('{{ rv.sendLabel }}', 'rv.send')}
            </div>`, 'true')}
            ${iff('rv.sent', `<div style="display: flex; align-items: center; gap: 6px; min-height: 32px; padding: 0 10px; border-top: 1px solid var(--line); font-size: 12px; color: var(--sec)"><span style="display: flex; color: var(--ok)">${ic('check', 14)}</span>{{ rv.sentNote }}</div>`)}
          </div>
        </section>
        <section aria-label="On the pull request" style="display: flex; flex-direction: column; margin-top: 10px">
          <div style="display: flex; align-items: center; gap: 8px; height: 24px">
            <h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">On the pull request</h2>
            <span style="font-size: 12px; color: var(--muted)">{{ rv.threadCount }}</span>
          </div>
          ${commentList('rv.threads')}
        </section>
        <section aria-label="Activity" style="display: flex; flex-direction: column; margin-top: 10px">
          <div style="display: flex; align-items: center; height: 28px"><h2 style="margin: 0; font-size: 13px; font-weight: 600; color: var(--strong)">Activity</h2></div>
          <div style="display: flex; flex-direction: column; gap: 12px; padding-top: 4px">${taskStream}</div>
        </section>
      </div>
    </div>
    <div style="flex: none; box-sizing: border-box; width: 100%; max-width: 760px; margin: 0 auto; padding: 0 16px">${taskComposer}</div>
  </div>
  <aside aria-label="Properties" class="scol props" style="flex: none; width: 248px; overflow-y: auto; display: flex; flex-direction: column; padding: 14px 12px 12px 16px; border-left: 1px solid var(--line)">
    ${prop('Status', `${mark('pr', 'pr')}<span style="min-width: 0; color: var(--fg); ${ELL}">{{ rv.step }}</span>`)}
    ${prop('Author', `${face('rv.props.author', 16)}<span style="min-width: 0; color: var(--fg); ${ELL}">{{ rv.props.authorName }}</span>`)}
    ${rule}
    <div style="display: flex; align-items: center; gap: 6px; height: 24px"><span style="font-size: 12px; color: var(--muted)">Reviewers</span>${grow}<span aria-hidden="true" style="display: flex; gap: 2px">${each('rv.props.pips', 'p', `<span style="width: 14px; height: 4px; border-radius: 2px; background: {{ p.c }}"></span>`, 2)}</span><span style="font-size: 12px; color: var(--sec); font-variant-numeric: tabular-nums">{{ rv.props.approvals }}</span></div>
    ${each('rv.props.reviewers', 'r', `<div title="{{ r.tip }}" style="display: flex; align-items: center; gap: 8px; min-height: 36px">
      ${face('r.face', 18)}
      <div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 1px; line-height: 16px"><span style="color: var(--fg); ${ELL}">{{ r.name }}</span><span style="display: flex; align-items: center; gap: 4px; font-size: 11px; color: var(--sec)"><span style="flex: none; display: flex; color: {{ r.c }}">${iff('r.vOk', ic('check', 12))}${iff('r.vWait', ic('hourglass', 12))}${iff('r.vBad', ic('close', 12))}${iff('r.vNone', ic('minus', 12))}</span><span style="min-width: 0; ${ELL}">{{ r.vote }}</span></span></div>
      <span style="flex: none; font-size: 11px; color: var(--muted)">{{ r.req }}</span>
    </div>`, 3)}
    ${rule}
    <div style="display: flex; align-items: center; gap: 6px; height: 24px"><span style="font-size: 12px; color: var(--muted)">To merge</span>${grow}<span style="display: flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; color: {{ rv.props.mergeC }}">${iff('rv.props.ready', ic('check', 12))}${iff('rv.props.notReady', ic('warn', 12), 'true')}{{ rv.props.merge }}</span></div>
    ${each('rv.props.policies', 'p', `<div style="display: flex; align-items: center; gap: 8px; min-height: 24px; font-size: 12px"><span style="flex: none; display: flex; color: {{ p.c }}">${iff('p.ok', ic('check', 14), 'true')}${iff('p.open', ic('ring', 14))}</span><span style="flex: none; color: var(--fg)">{{ p.name }}</span>${grow}<span style="min-width: 0; color: var(--sec); ${ELL}">{{ p.note }}</span></div>`, 4)}
    ${rule}
    ${prop('Jira', `${mark('ticket', 'info')}<button type="button" class="lnk" onClick="{{ rv.openTicket }}" style="padding: 0; border: 0; background: none; ${MONO}; font-size: 12px; color: var(--link)">{{ rv.ticket }}</button><span style="font-size: 12px; color: var(--muted)">Review</span>`)}
    ${prop('Branch', `${mark('branch', 'muted')}<span title="{{ rv.props.branch }}" style="min-width: 0; ${MONO}; font-size: 12px; color: var(--sec); ${ELL}">{{ rv.props.branch }}</span>`)}
    ${prop('Into', `${mark('merge', 'muted')}<span style="${MONO}; font-size: 12px; color: var(--sec)">main</span>`)}
    ${prop('Worktree', `${mark('folder', 'muted')}<span title="{{ rv.treeTip }}" style="${MONO}; font-size: 12px; color: var(--sec)">{{ rv.tree }}</span>`)}
    ${rule}
    ${prop('Changes', `<button type="button" class="lnk" onClick="{{ rv.props.openFiles }}" style="min-width: 0; padding: 0; border: 0; background: none; color: var(--link); ${ELL}">{{ rv.props.files }}</button>`)}
  </aside>
</div>`;
