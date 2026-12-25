# fix1-docs

20 files under `docs/`: `en` and `zh` of `guide/{run,vcs,agents}.mdx` and `guide/software-factory/{start,board,index,decisions,limits,recovery,known-limits}.mdx`. `docs.json` is unchanged. No build, `mint` or formatter was run. A small read-only script compared the links and anchors of these pages with the headings and found none missing; it guesses Mintlify's anchor rule.

## What was written (same in en and zh)

| Page, passage | Fact | Source |
| --- | --- | --- |
| start, The start page | Set up on the machine that has the project | 07 |
| start, While it reads | Go On may wait for the stopped reading | 07, fix1-setup |
| start, Whose a card is | A commit made a moment ago is handed over too | 08 |
| start, More Actions | Read Again reads what was not there before; what was left out stays out | 07 |
| start, Start | No start without a repository or first commit; the head of the plan offers both | 07, fix1-setup |
| start, A new project | **Open the Review** in Find Action | fix1-setup |
| board, top | Views come back as left; way to the view itself; machine name in the status bar | fix1-browser, fix1-board |
| board, Cards | Key alone, also in session titles; notice after an answer; Show Comments; Set Aside for own cards | fix1-board, 08 |
| board, What changed in Jira… | A card of own work follows its branch and pull request, and closes on merge | 02, 08 |
| board, Activity and History | Show All / Show Less; commits, conversations, pull requests from before the factory; counted runs of changes | fix1-text, fix1-activity |
| board, Details | One line for each kind of found work; newest five of the history | fix1-activity |
| board, Write to the team | Key that sends; taking the task out in Standup | fix1-text |
| board, What it leaves out | Your saves in a worktree are yours at once | 08 |
| board, Decide about a file | No Discard for own edits, secrets, over 32 MB; no move over 32 MB | 09, 10 |
| board, Pause | 20 seconds, then stopped; the task says so. recovery, Turn off, links here | 08, section 13 |
| index, Changes you have not saved (new) | Drafts, dot, Discard with Undo, conflict, question at closing | fix1-factory-view |
| index, Health | Look-back proposals wait for your answer | fix1-backend-small, fix1-factory-view |
| decisions, What holds an agent back | Sandbox is told under **Left alone** / **Runs on**; the removed command is gone | fix1-setup |
| limits | **Edit** / **编辑**; notice at opening | E7, fix1-board |
| recovery, Landing | Name of a merge commit | fix1-backend-small |
| known-limits, Commits and secrets | Discard after a crash or before a first turn; edits in another editor | 08 |
| known-limits, The task page | Pull requests only from Azure DevOps, at most 10 | fix1-activity |
| known-limits, Drafts and web pages (new) | Drafts lost by a crash; page ended by macOS; history needs macOS 12 | fix1-factory-view, fix1-browser |
| known-limits, Run and build | Coverage, profiler, plugins; CMake cache options | fix1-run, fix1-backend-small |
| vcs, Sort and commit | Line about Git hooks; what runs when they are off | fix1-vcs, 10 |
| run, Run in several places | A clicked run is the one shown; number stopped; executors refused | fix1-run |
| run, The built-in browser | 12 pages, sleep, **Loaded again** | fix1-browser |
| agents, Work from a ticket | Keychain item `openidea-jira-pat`; where ticket keys link | fix1-vcs |

## Different from the reports

- **The key that sends** is in Settings › Agents › **General**, not "Chat" (`tools.tsx`, page `agents.chat`, title "General").
- **Discard after a restart:** 08's last wording is used, not 10's older one.
- **"New Factory Project…"** left as it was, as ordered.

## Read in the code

Pause sentence, 32 MB limit, no Discard for secrets, limit of 12 pages, hooks line and its button, names in More Pages, card menu, drafts' buttons, Left alone and Runs on, keychain name, ticket site, runs of more than five changes.

## Not checked in the code, from reports only

- Following and closing of own cards, "a few minutes" for edits from another editor, Discard after a crash, the edit in another editor that Discard takes along.
- What Read Again reads; mapping and refusal of CMake and javac folders. That a cache option can write into the project's folder is my reading of "not covered".
- The merge commit's name, the limit of 10 pull requests, what macOS 11 does with a slept page.
- Nothing was compared with the running app.

## For the integrator

1. These names are not in the catalogs until `text2/` is merged: **Waiting for the stopped reading to end**, **Take the New Values**, **Save your changes in Factory?**, **Loaded again**, the two Git hooks lines, "{about}: {answer}. The Lead has it.", "{count} changes".
2. Run the formatter on the 20 files.
3. Anchors to click in the built site, en and zh: `run#the-built-in-browser` / `#内置浏览器`, `board#pause` / `#暂停`, `known-limits#commits-and-secrets` / `#提交和机密信息`.

## New host sentences

None.
