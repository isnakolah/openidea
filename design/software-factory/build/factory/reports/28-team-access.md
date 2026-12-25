# Package 28: team-access

## For the integrator

### 1. Host change: the setting "The factory's own files" must take effect at once

The page saves it with `factory_act` → `FactoryAction::SetDelegation`. That only stores it
(`crates/ide-factory/src/engine.rs`, `A::SetDelegation { delegation } => { c.state.delegation = delegation; Ok(()) }`).
`landing::keep_own_files` runs only at the start (`crates/ide-host/src/factory/mod.rs`, `activate`), at a landing
(`landing.rs`) and when the start is undone (`undo_start.rs`). Until the next landing Git would go on showing, or hiding,
the files as before. It is idempotent, so it can be called after every `SetDelegation`, an undo included.

`landing` is private to `factory`, so the call goes beside `design_changed`.

`crates/ide-host/src/factory/mod.rs`, a new function next to `design_changed`:

```rust
/// Git shows or hides the factory's own files as the person has just chosen. A failure only leaves them shown as before.
pub(crate) async fn own_files_changed(paths: &FactoryPaths, own: OwnFiles) {
    let root = paths.root.clone();
    if let Err(e) = blocking(move || landing::keep_own_files(&root, own)).await {
        tracing::warn!("factory: the factory's own files: {}", e.message);
    }
}
```

`crates/ide-host/src/ops/factory.rs`, `factory_act`: before `let receipt = factory.act(Actor::Person, request).await?;`

```rust
    let own_files = match &request.action {
        FactoryAction::SetDelegation { delegation } => Some(delegation.own_files),
        _ => None,
    };
```

and directly after that line:

```rust
    if let Some(own) = own_files {
        crate::factory::own_files_changed(&host.factory.paths(host, window)?, own).await;
    }
```

Checked on disk: an undo of the page is another `SetDelegation`, so it goes through the same place. No test of this exists;
one in `ops` or `landing` (save `keptOut`, read `.git/info/exclude`; save `inHistory`, read it again) would hold it.

### 2. Order and expected test changes

- `src/bindings.ts` first: `committer` in `Role`, `Delegation.commit` / `ownFiles`, `giveBackAccess`.
- `manage.test.tsx` uses `drafts[1]` and `drafts[2]` as Builder and Tester (`readTeam`). If 42 or 43 put a Committer into the
  team of `tableForTwo()`, that test has to find the roles by name.
- `src/features/factory/manage/manage.module.css`: `.target` and `.person` have no user any more in my files.
- Texts: `28.en/zh/remove/rename.json`. `28.remove.json` holds six texts of the dialogs that are gone; nobody in `src/` or
  `crates/` uses them now. "Used" and "Until" are short: search once more after all packages are in.

### 3. For packages 42 and 43 (scenes)

- `FactoryTeam`, `FactoryTeamEdit`, `CommitTeam`, `CommitRules`: `team` with a Committer, `delegation.commit` and `ownFiles` set,
  a Builder and a change that can be undone; the two edit scenes set `useSection.setState({ editing: "team" })`.
- `CommitTeam` must take `setTeam`, `setDelegation` and `setLimits` in `sample/client.ts` (the spec edits the goal, saves, undoes).
- `FactoryAccess`: the first grant is active; at least one is closed.

## Files

Changed: `src/features/factory/manage/team.ts`, `Delegation.tsx`, `EditDialog.tsx`.
New as briefed: `TeamPage.tsx`, `TeamPage.module.css`, `TeamPage.test.tsx`, `CommitRules.tsx`, `AccessPage.tsx`,
`AccessPage.test.tsx` (same folder), `e2e/factory-team.spec.ts`.
New besides: `teamDraft.ts` (reading, patch, sending), `teamFields.tsx` (rows of facts and their fields), `standing.ts` (permissions
from Health), `onwards.ts` (where the focus goes when a button is gone).
Gone from `Delegation.tsx`: `TeamView`, `AccessView`, `DelegationDialog`, `AccessDialog` (drawn nowhere). Kept: `DelegationView`,
`PauseButton`, `inLedgerOrder`.
I use `useHealth` and `say` from `health/state.ts` and `removing` from `health/ruleWords.ts` (25): one reading of Health for all pages.

## Checklist

All lines are written. Different from the pictures, on purpose:

- Two more rows, "By request" and "Finished work", an icon button "Show Who Is at Work", and one line under the two lists
  ("Passing its checks is not permission to merge."): today's page has them and nothing may be lost.
- What the Lead may be given (linked tasks, specialists, landing by itself) are boxes to tick in "The Lead decides alone" while
  editing. One that is off is a line only while editing, so that list can grow by a line; the rest stays in place at two columns.
- "Always ask" is shown, one line each, and cannot be edited, as today.
- 560 px of page or less (900 px with the Lead's window): the fallback goes on a second line of its row, "Works on" is not shown.
  The picture cuts these columns in half. Access: "Used for", then "Given", go under "What".
- "When" in "What it decided lately" is 68 px, not 40: "yesterday" did not fit.
- Any model can still be typed in the menus. "Extra high" is offered only to a role that has it.
- Builders and Testers: the page shows the higher of the two numbers the engine has and writes both (`setTeam` and `setLimits`).

## New host sentences

None.

## Not checked

Nothing was run: no type check, test, lint, formatter or browser. To look at first: whether nothing moves on Edit (there is a
browser test), both themes at 900 px, and the date field after "Other Day…" (focus) in WebKit.
