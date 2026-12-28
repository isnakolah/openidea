# Report: `pagecode`

Nothing was compiled, formatted, tested or started. Written against section 14, the two rulings, and `mayStart`.

## Files

| File | Holds |
| --- | --- |
| `capture/rules.ts` (new) | the half of `sheets.ts` without Node; names of a product's sheets and classes; rules for plain elements apart; the scheme settled |
| `capture/sheets.ts` | what needs Node; re-exports the rest |
| `capture/inpage.ts` | `window` in `cutOut`, `settle({unseen})`, `sheetsOf({ofPage})`, `holdStill`, `sizeOf`, `partOf`, `fontsOf`, `linksOf`, `unread`, `step` |
| `capture/seed.ts`, `inpage-script.ts`, `write-script.ts` (new), `package.json` | `plantClock`; `pnpm gen:capture` |
| `crates/ide-browser/src/capture.rs` (new), `lib.rs` | `CaptureCall`, the function body, the start script |
| `src-tauri/src/{browser,browser_macos,commands/browser}.rs` | the unseen view, `browser_capture_open`, `browser_capture_run` |
| `src/features/browser/capture/{job,drop,find}.ts` (new), `native.ts`, `index.ts` | claiming, starting, drawing, sending, stopping |
| `src/features/run/{webApp,index}.ts`, `workbench/contributions/{shellServices,designCapture}.ts`, `contributions.ts` | `webAppAt`, `webAppRun`, `useDesignCapture` |

Tests: `capture/{rules,write-script}.test.ts` (new), `inpage.test.ts`, `seed.test.ts`, `browser/capture/{job,drop,find}.test.ts` with `samples.testing.ts` (new), `run/webApp.test.ts`, and in `capture.rs`.

**Left out, generated:** `crates/ide-browser/src/js/capture.js` and `capture-start.js`. Until `pnpm gen:capture` has run, `ide-browser` does not compile and `write-script.test.ts` fails. Also generated: `src/bindings.ts`, `src-tauri/tests/commands.snap`.

`knip.ts` and `scripts.rs` needed no change.

## The rulings

- **Scheme.** `DesignCaptureJob.themed` (from `filling`) says that `open.json` names none. Then `job.ts` uses the IDE's theme kind. It is sent as the last argument, `scheme`, of `factory_design_capture_end`, always, as `"light"` or `"dark"`.
- **The unseen view.** `place_unseen` in `browser_macos.rs` is the one place. Its comment says what to try, in order.
- **`mayStart`.** `false` and the product not running: the job ends with "The product does not run here, and this capture may not start it. Start it first." and nothing is started. A product that is running but does not answer yet is waited for. Tests: "is started when the job may", "is never started when the job may not", "is used when it runs and the job may not start it".

## Between the packages

- **`.oxfmtrc.json`** ignores the two generated files.
- **No scheme.** The window does not read `open.json`; it gets `opening` in the job. `job.ts` uses the IDE's theme when `opening.scheme` is `null` or `themed` is `true`, and reports it at the end either way. It is right before and after `book`'s change. If `filling` drops `themed`, take `job.themed ? null :` out of `capture()` in `job.ts` and `themed` out of its test. If it stays, it has to be `true` whenever the scheme is `None`, because the host writes the scheme down only then.
- **`useDesignCapture`** is as `everywhere` uses it: exported from `@/workbench/contributions`, with `job`, `done`, `of`, `screen` (`page/frame`) and `last`. Those are five fields; its report says six, but its code reads only these. `last` is a new object after each capture, also a failed one. `of` stays 0 until the product answers.
- **A product that did not start** is `failed: [{ screen: "", why }]`, `why` being the reason, then a line for each of its last 10 lines of output. The window sends it as `problem`, and `filling` makes that entry. When the host has ended the job already, the window makes the same entry itself. Nothing has to change in the page. Every reason that ends a whole job has this shape, so Open Run is also there when `/` shows no page or sending the files failed.

## Departures

1. **Two generated files.** The seed and the clock run in the page's world before its scripts, the rest in the isolated world.
2. **`moduleNames` is in `rules.ts`**, applied to sheets and drawings in `drop.ts`, not in the page. Two screens can have the same name for two things; only all of them together show it. This repository's capture does not use it.
3. **`base` in a product** holds the rules for plain elements of all sheets, before all classes, because `Sheets::cut` keeps classless rules only from `tokens`, `base` and `fonts`. A classless rule that should beat a class of an earlier sheet at equal weight can lose.
4. **`<body>` is `<div data-page="body">`**, and `<html>` goes around it the same way when a rule asks for its class or attribute. Rules for `body` and `html.dark` are rewritten to match. `data-window` is on whole pages too.
5. **`prefers-color-scheme` is settled** to conditions that are always or never true, so a drawing does not follow whoever looks at it.
6. **`webAppRun` besides `webAppAt`**: whether it runs, its last 10 lines, and `stop`.
7. **A screen fails whole** when one of its states fails; the reason names the state.
8. **"Sign in once in the built-in browser."** only when the page looks like a sign-in or is on another host. Else: "Give the screen that address if it is the right one."
9. **Find Screens** calls one of many "Orders Detail", since the link's text may be a customer's name. It lists the address a link ends at, and it draws only what it found.
10. A product that takes over 5 minutes to serve counts as not started. The section names no limit.

## Needed from others

- **`book`**: `DesignOpening.scheme` as an `Option`. When I last looked, `model.rs`, `saved.rs` and `screens.rs` still had it as a plain `DesignScheme`. A test in `job.test.ts` gives `scheme: null` and does not typecheck before that.
- **`everywhere`**: `CaptureBar.tsx` marks its button with `data-capture`. The cut leaves out every element with that attribute, so Capture is missing in this repository's own drawings. Another name, such as `data-capture-button`, solves it.
- **`everywhere`**: my sentences are plain English, not in `hostSentences.ts`: those in `job.ts`, the notes in `drop.ts`, and the errors of `step` in `inpage.ts`.
- **`filling`**: nothing. `failed: [{ screen, why }]`, `notes` and the order of arguments match what is on disk.

## Not confirmed by reading

1. **WebKit draws a view that lies below the IDE's.** Everything else depends on it.
2. `setAppearance` on the view changes `prefers-color-scheme`.
3. In the isolated world: synchronous requests for pictures and fonts, the `<style>` of `holdStill`, and `performance` entries for fonts, all under a strict page policy.
4. That this repository's capture changes no byte. The split and the options were written for that; only `pnpm design:capture --check` shows it. One difference on purpose: a picture that can't be loaded is now left out instead of ending the cut.
5. jsdom: `media` on a `<style>`, `sheet.disabled`, and fonts in `inpage.test.ts`.

## Known limits

- Time zone and language are the computer's: WebKit has no setting for them. `Intl.DateTimeFormat().format()` without a date has the real time.
- The page is read as `browser_read` does, at most 600 elements, so a step can't name something after those.
- A step's click is a made event: a page that wants a real one (file choice, clipboard) does not react.
- A setup's `home` screen at `/` fails where `/` leads to another path, with a sentence that says what to write.

## For the one who builds

1. `pnpm gen:capture`, then `cargo`, then the bindings.
2. `pnpm design:capture --check` in this repository.
3. `fixtures/shop-web`: **Capture**. If screens fail with "it does not stand still" or lack content, go to `place_unseen`.
4. The same with the window minimised, and once in each scheme.
