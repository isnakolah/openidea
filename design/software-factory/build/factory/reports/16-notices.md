# 16 notices

Nothing was run: no type check, tests, formatter, lint or browser.

## Files
- Changed: `src/workbench/{StatusNews.tsx,StatusNews.module.css,StatusNews.test.tsx,newsModel.ts,notificationStore.ts,notificationStore.test.ts,StatusBar.tsx,StatusBar.module.css,StatusBar.test.tsx,Workbench.test.tsx}`, `src/features/factory/board/{notify.ts,notify.test.ts}`, `e2e/{statusNews,notificationBalloonLayout}.spec.ts`.
- Text: `16.en.json`, `16.zh.json` (14 keys each), `16.rename.json` (empty), `16.remove.json` (5 keys, used only by my files).

## Different from the brief, or decided here
- A click on the words of a **problem** still opens its file (as before, and as its place does). All other words open Notifications.
- The place and the action keep their size until the words and the head are at their minimum. Only then are they cut (about 500 px and less, or a very long action label), so ✕ always stays inside the bar.
- The counter that stayed after "hide all" is gone. After `workbench.news.hide` nothing is in the bar until something new arrives or Next Notification is used.
- The path stays while the keyboard is on it, and leaves when the keyboard does.
- The limit notice also covers the processor, the disk, the spend, limits due for review, and a use that could not be measured. While it is shown its number is updated quietly; once closed it does not come back until the queue was empty.
- A start with the state `"looking"` does not count as waiting, and one with `"unmeasured"` shows the host's sentence as the head instead of saying a limit is reached.
- An error sent with `sticky: false` still leaves, now after 8 s.

## For the integrator
- `notify.ts` and its test read `state` on `WaitingStart` (package 04): regenerate `src/bindings.ts` before the type check.
- `src/workbench/activate.ts:111-112`: the comment is out of date. Replace with `// A notice: first at the left, where the path is without it (StatusBar.tsx). Untitled, so it can't be hidden.`
- **Behaviour change in the whole IDE:** every warning now stays until it is handled (was 10 s), errors no longer leave after 5 minutes, info stays 8 s (was 10 s). See "Follow-ups" for the senders that became `info`.
- The first action now stands in the bar as well as in Notifications. In e2e, a page-wide `getByRole("button", { name: "Undo" })` can find two; specs that read notices: `factory-task`, `factory-board`, `factory-ticket`, `updates`, `pluginNotifications`.
- Tests changed because behaviour changed: the 5-minute test in `Workbench.test.tsx` (now "stays until handled"), "Hide until something new" in `StatusNews.test.tsx` (now Dismiss and the hide action), the move titles in `notify.test.ts`.

## For package 24
- "Open Limits" runs `factory.manage.open` with `{ section: "limits" }`. Keep that section id.

## For package 30 and the owner of `task/ticket.ts`
- "… is set aside" (`board/menu.ts`) and "Moved {key} to {status}" (`task/ticket.ts`) need a full stop. For the second, the key `Moved {key} to {status}.` is in my fragment.

## For package 42
- `e2e/statusNews.spec.ts` needs the scenes `Notice` (contains "is set aside.", Undo), `NoticeWarn` ("Memory is at its limit", Open Limits), `NoticeError` ("Build failed", problem at `WaitingList.cs:31`) and `NoticeNarrow` ("Build failed", problem at `WaitingListController.cs:18`, words long enough to be cut at 1000). They were not on disk when I finished; those 12 tests fail until they are.
- Send them through `notifications().notify`. Errors are counted first, then warnings: to show a warning as "1 of 3", send no error with it.
- An open decision is now a warning notice when the Lead's window is closed, so it can join a scene's count.

## Host sentences
None new.

## Not checked
Types, tests, formatting and lint. On screen: both themes, the widths 1440, 1000 and 900, the arrival and leaving motion, the fade of the path, and that right items keep their place where the bar is full (there they can still go into the overflow popup).

# Follow-ups (assigned by the orchestrator)

1. `src/workbench/contributions/shellServices.ts`: `tone?: "ok"` added to `notify`; its `sticky` comment now names warnings too. Every package can send the tone.
2. `src/editor/lsp/formatErrors.test.tsx:107` expects 8000.
3. `board/notify.ts` compares no host sentence any more; it uses `state`. A missing `state` (older host) counts as held. Tests: looking then held, and unmeasured.
4. Warnings that only inform. I read every sender with `level: "warning"` in `src/`, also conditional levels.

## Changed to `info` (no package owns these files)
| File | Notice |
|---|---|
| `src/editor/core/controller.ts`, `features/app/windows.ts` | `app.window.desktopOnly` |
| `features/app/{projectActions,settingsSync}.ts`, `features/coverage/{executor.ts,reports.tsx}`, `features/debugger/{actions,attachPopup,state}.ts`, `features/profiler/executor.ts`, `features/vcs/clone.tsx`, `features/welcome/recent.ts`, `workbench/shellActions.ts` | "… needs / requires the desktop app" |
| `features/app/projectActions.ts` | "No JetBrains IDE settings were found on this computer", "No new recent projects to import" |
| `features/app/jetbrainsSettings.tsx` | "No settings OpenIDEA can import were found" |
| `features/debugger/actions.ts` | JavaScript Debug and Flutter DevTools not available in a remote project |
| `features/debugger/memory/jumpToClass.ts` | "Could not find the source of …" |
| `features/project-tree/operations.ts` | "No editor available", "Remote project files cannot be shown in …" |
| `features/search/common/open.ts` | "No editor available" |
| `features/agents/terminalAgent.ts` | "… is no longer running in this terminal" |
| `features/agents/deepLinks.ts` | "Cannot open link", "This agent session is not in this project" |
| `features/analysis/structural.ts` | "Stopped after … matches" |
| `features/http-client/spring/feignNavigation.ts` | "The results may be incomplete" |
| `features/run/{contextRun,unity}.ts` | "Debugger is not available" |
| `features/run/services.tsx` | "Cannot save service order" (kept for the session) |
| `features/run/navigate.ts` (2), `features/terminal/session.ts` | "File not found" after a click on a link |
| `features/github/gist/createGist.tsx` | "Nothing to put in a gist" |
| `features/vcs/ops.ts` (3) | "Another remote / Git operation is in progress" |
| `features/vcs/{historyActions.tsx,logPaneActions.ts,log/CommitMessage.tsx}` | "… was not found in the log", "No web URL for remote …" |
| `features/vcs/openOnRemote.ts`, `features/vcs/svnUpdateInfo.tsx` | "This file has no page on a Git remote", "… no longer exists" |

Tests changed with them (level only): `app/__tests__/{importFromJetBrainsIde,jetbrainsTemplatesImport}.test.tsx`, `agents/terminalAgent.test.ts`, `terminal/session.test.ts`, `vcs/__tests__/commitMessageDialogLinks.test.tsx`, `project-tree/selectIn.test.ts` (one title reworded too).

## Left as warnings
Failures, conflicts, missing tools, refused input that must be corrected ("Commit message is empty", "File too large"), edits that were lost or kept back, and everything with a button that fixes it. Borderline, left on purpose: "Imported coverage …" with files outside the project (`coverage/reports.tsx`), "Macro playback stopped", "Plugin navigation indexing incomplete / truncated".

## For package 37
- `src/features/run/index.ts`, "Debugger is not available" with "Running '…' without the debugger.": `level: "warning"` becomes `level: "info"`. The run goes on.
- `src/workbench/flutterDevices.ts`, "{name} did not connect" (key `flutter.emulator`): `level: "warning"` becomes `level: "info"`. It may still be starting. "Flutter device … is not connected" stays a warning.

## For package 39
- `src/features/build/store.ts`, the notice at the end of a build: `level: result.success ? (result.warnings ? "warning" : "info") : "error"` becomes `level: result.success ? "info" : "error"`. Otherwise every successful build with compiler warnings leaves a notice that stays. "Show Build" is still offered. The brief does not list this file, but the orchestrator assigned it to 39's coder (report 13), so I did not touch it.

## For package 40
- `src/features/factory/design/addFiles.ts:16`, "The design book takes pages (HTML) and pictures": `level: "warning"` becomes `level: "info"`, and the sentence gets a full stop. The error at `:31` stays.

Nothing was run for the follow-ups either.

# Follow-up: the words of the host's notices (from package 22)

- No seam for worded host text existed. `src/workbench/contributions.ts` now has `provideNoticeWords(say)`, which returns its disposer, and `noticeWords(text)`.
- `installNotifyEvents` in `src/workbench/notificationStore.ts` asks it first, for the title and the body, and falls back to `txTemplate` when the text comes back unchanged. The title goes the same way because sentences under `factory.host.*` keys are unknown to `txTemplate`.
- Different from report 22: the fallback is in the store, so the feature hands over `worded` as it is.
- Tests: `notificationStore.test.ts` (two sentences in Chinese, with and without a provider; the catalog when no feature knows the text) and `board/notify.test.ts` (08's "Your changes were saved" with two folder sentences, through the real `worded`). The second needs `22.zh.json` merged.

## For package 22
**Until this is in, the bodies stay in English.** In `src/features/factory/index.ts`:
- imports: `import { provideNoticeWords } from "@/workbench/contributions";` and `import { worded } from "./shared/hostWords";`
- first entry of `disposers` in `activate()`: `provideNoticeWords(worded),`

If 22 is finished, the integrator adds these three lines; `index.ts` is not my file.

Nothing was run.
