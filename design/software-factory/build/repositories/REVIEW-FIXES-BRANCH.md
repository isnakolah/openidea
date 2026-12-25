# Branch `review-fixes` (another session's five review fixes)

Checkout `../openidea-review`, from dogfood `f5e078906`, committed, not pushed, nothing compiled or tested.
MERGE ONLY IF the orchestrator's brief says the user approved it. H = crates/ide-host/src/factory/.

What each must still do after the merge (the diff will conflict with the multi-repository work in `runner.rs`, `store.ts` and others; keep the behaviour, not the hunk):

- `1e034a227` turned-off factory (ide-factory `factory.rs` + `factory/tests.rs`, `H/runner.rs`): `writer()` and `open_at` look at the `off` marker AFTER they have the writer lock; if off: lock released, nothing written, `writer()` says "This project has no factory", `open_at` gives None. The runner's loop ends (shut, forget, return) when `Factory::was_turned_off()`, in the same condition as `undo_start::is_undone`.
- `721c9ddb3` run records (`H/checks.rs`): `record` starts a new line when the file does not end in one, under a lock in this process; `runs` reads bytes and parses each line by itself, so half a letter hides no other run.
- `5b75d402f` landing (`H/landing.rs`, `advance`): after a refusal or a failed merge the index is as before; files that already match are staged only after the conflict refusal and after the factory's own newer files were read; only NotFound and NotADirectory mean an own file is absent, any other read error stops the landing before anything is staged.
- `9486a3205` damaged list of the person's edits (`H/by_hand.rs`, `undo_start.rs`, `committer/moves.rs`, `committer/tests.rs`, `hostSentences.ts`, `hostWords.test.ts`, `en.json`, `zh.json`): an unreadable list is renamed to `by-hand.unreadable-<ms>.json`, never overwritten; `put_away` refuses a Discard (not a Move, not one resumed from its copy) while `by_hand::unsure` holds for the paths, before any copy is made; `data` there must be the folder that holds `by-hand.json`, ALSO for a task in another repository; `forget` and `clear_data` remove the set-aside lists; one new sentence in both catalogs.
- `e9ba14777` receipts (`src/features/factory/store.ts`, `act`): only a failure of the client's `act` is a refusal; once there is a receipt it is returned, whatever becomes of reading the task again.

Known limits (write the tests if cheap): the new condition in the runner's loop, a failed rename of the damaged list, `clear_data` with set-aside lists have no test. After a damaged list, discarding a deletion or a rename stays refused until the lists are removed.
