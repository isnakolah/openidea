# 23 chat

Nothing was run: no tests, type check, formatter, build or app. Names, imports and text keys were compared by script.

## Files (under )
Changed: `src/features/factory/task/{ActivityBox.tsx, ActivityBox.module.css}`, `src/features/factory/shared/{WriteBox.tsx, WriteBox.module.css}`.
New: `src/features/factory/task/{exchange.ts, exchange.test.ts, Attached.tsx, ActivityBox.test.tsx, OpenExchange.tsx, OpenExchange.module.css, leadDraft.ts}`, `e2e/factory-chat.spec.ts`.
Deleted: `src/features/factory/task/{TicketBox.tsx, TicketBox.module.css}` (nothing imported them any more; what they did with the Lead's draft is in `leadDraft.ts`).
Unchanged, nothing needed: `askLine.ts`, `askLine.test.ts`, `improve.ts`, `improve.test.ts`.
Text: `text/23.{en,zh,rename,remove}.json` (44 new, 16 removed, none renamed). Four new keys are also in 19 or 22, with the same Chinese.

## Differs from the brief
- `OpenExchange.tsx`/`.module.css` instead of `Exchange.*`: `Exchange.tsx` beside `exchange.ts` is one file on a disk that ignores case.
- `leadDraft.ts` is one file more than the brief names.
- Chips come from the record (evidence, a change, passed on, other tasks). The canvas chip "OrderService.cs planned" has no field in the record and is not shown.
- One text for all pills of a page. The Lead's draft for Jira has a place of its own.
- `@Lead` in the Jira pill still asks the Lead for a draft and posts nothing. A Lead's draft nobody changed needs Cmd+Enter.

All other checklist lines are written. None of them was seen on screen.

## The way from chat to activity
- While open, the parts are `say:<message id>` and leave to `row:message:<message id>`. Package 21's rows have that name and come from `say:<message id>`. The marks are the same; a test compares them on both sides.
- On the canvas both have one name inside one group. Here chat and activity are two groups side by side, so the chat's part plays the way up and 21's `from` finds nothing. It should look like one movement. Look at it in `MotionChat`, also with the row out of view.
- `useShownInChat(page, detail)` in `exchange.ts` is what 21 imports; `holdInChat` is gone on both sides.

## Tests that left package 21
In `ActivityBox.test.tsx`: who gets it, @ from the keyboard, caret after a name, improve and undo, focus on request, words of a discarded comment come back, a message while a question waits, `mentionAt`.
In `e2e/factory-chat.spec.ts`: @ from the keyboard, improve and undo, a long text, the chat covers nothing at 1440/1100/900.
Changed on purpose: words for Jira no longer wait to be confirmed. They are posted at once and Undo takes them back.
Not in my files: the tests of comment cards (reply, resolve, discard, send to the team). They belong to package 22.

## Posting from the box
- A post that worked closes the open question and answer: both go up into Activity, as with Close. The draft's own button "Post in CRT-733" keeps it open and says "Posted in CRT-733 as you", as on the canvas.
- A post that failed changes nothing: words, attachment and pill come back, the notice says why, the question stays open. The chat no longer discards the Lead's draft.

## For package 02 (needed)
Today `post_now` refuses a reply while the Lead's draft waits ("A reply waits here. Post it or discard it first."). Until this is in, a person cannot reply from the box over a Lead's draft: nothing is lost and the notice says so, but it does not go out. This also stops "Edit First" from being sent.

`crates/ide-factory/src/model.rs`, last field of `TaskComment`:
```rust
        /// The team's draft while the person's own words are posted in its place. It comes back when they can't be.
        #[serde(default)]
        kept: Option<TaskCommentDraft>,
```
`crates/ide-factory/src/engine/comments.rs`:
- `blank`: add `kept: None,`.
- `post_now`, instead of `let k = named_by(..)?.0;` to `k.id.clone()` keep the two checks and replace the one with `again`:
```rust
            // The person's own words that did not go out are tried again. Others of theirs are not written over.
            let other = |d: &TaskCommentDraft| d.by == "You" && d.failed.is_none() && d.text != text;
            if k.draft.as_ref().is_some_and(other) {
                return Err(IdeError::invalid("A reply waits here. Post it or discard it first."));
            }
            k.id.clone()
```
- `post_now`, instead of `find_mut(c.state, task, &id)?.draft = Some(TaskCommentDraft {`:
```rust
    let k = find_mut(c.state, task, &id)?;
    if let Some(theirs) = k.draft.take_if(|d| d.by != "You") {
        k.kept = Some(theirs);
    }
    k.draft = Some(TaskCommentDraft {
```
- `posted`, the `Err(why)` arm (the reason reaches the person with the refused request):
```rust
        Err(why) => {
            draft.failed = Some(why);
            if let Some(theirs) = k.kept.take() {
                k.draft = Some(theirs);
            }
            return Ok(());
        }
```
- `posted`, beside `k.draft = None;`: `k.kept = None;`
- `discard`, after `let Some(draft) = k.draft.take() else { .. };`: `k.draft = k.kept.take();` (words whose post never ended give the draft back).
- `engine/comments/tests.rs`, end of `what_could_not_be_posted_stays_as_a_draft_with_its_reason`, instead of the last two assertions:
```rust
    w.you(post_now(PULL_REQUEST, "Added.", Some(id))).unwrap();
    w.posted(id, Err("Azure DevOps did not respond in time".into()));
    let d = w.one(id).draft.as_ref().unwrap();
    assert_eq!((d.by.as_str(), d.text.as_str(), d.failed.as_deref()), ("Lead", "Done.", None));
    w.you(post_now(PULL_REQUEST, "Added.", Some(id))).unwrap();
    w.posted(id, sent("pr:7:3:2", false));
    assert_eq!((w.one(id).draft.is_none(), w.one(id).kept.is_none()), (true, true));
```
Then generate the bindings. None of this was compiled.

## For package 15
`src/features/factory/sample/client.ts`, `onPost`: the reply takes the place of a waiting draft, so its first branch is `{ ...c, draft: null, state: .., replies: [...c.replies, reply] }`.

## For package 21
`showEnd` and `sent` in `activityState.ts` have no caller now; the chat stands over the box, so nothing has to scroll. Remove them, or `pnpm knip` reports `showEnd`.

## For package 42 (scenes not on disk yet)
- `TaskChat`, `MotionChat`: `attach(52, <Ida Holm's comment>)`, then `setActivity(52, { to: "team" })` and `setDraft(boxPlace(52), "Can we do it without changing the API?")`.
- `MotionChat` needs `scene.replies`, or the answer never comes.
- `TaskChatWriting`: the question by "You" with a delivery to the Lead in state `pickedUp` and `about.quote` of Ida Holm. It shows by itself.
- `TaskChatAnswer`: the same with state `answered` and `answer` set, a Lead's draft on Ida's comment newer than the question, and `showExchange(52, "<question id>")` from `task/exchange`.
- `TaskChatJira` (light): Ida's comment with the own reply "Good idea. It is being added, more today." and no open question.
- `MotionAttach`: Ida's comment in view, nothing attached. The 900 px tests expect the Lead's window open.
- The e2e finds Ida's comment by "when the shop opens again" in a `[data-type=comment]` row.

## For the integrator
- Generate the bindings first: `askInTask`, `commentPostNow`, `place`/`of` of what a message is about, role `committer`.
- `e2e/factory-changes.spec.ts:156` looks for "Leave a comment, or @ someone on the team". That box is now "Write to the team about CRT-733, or @ someone" (the name follows the task).
- Expected first failures: every e2e test of a `TaskChat*` or `Motion*` scene until 42 lands.
- Formatting was done by hand: run `oxfmt`.

## Host sentences
None new.
