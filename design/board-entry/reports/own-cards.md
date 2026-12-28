# Own cards: what an older read left on the board

IPC does not change, so `src/bindings.ts` stays as it is. The first version was only written; it was then built, tested
and changed as the next section says. Where a later section differs, this one counts.

## Changed before it went in

- **What stays when an older setup is opened.** A card of the original also stays when the Lead proposes it, when the
  person changed it or wrote about it, or when they began work on it (a commit, a conversation, uncommitted files, a
  branch named for it). A commit of somebody else on it is not enough: that work keeps a card of its own.
- **A copy first.** Before cards go, the setup is copied to `setup-before-cards-left.json` beside `setup.json`, once. No
  copy, no change. To go back: quit OpenIDEA, copy that file over `setup.json`, open the project. While the copy is
  there, opening takes nothing off again; the next complete read of the tickets still does.
- **It is said.** The Lead writes one line in the talk: how many tickets left, why, and how to get them back.
- **Whose a commit is.** The name in Git is the person's with any address. Under neither name nor address it is somebody
  else's only when it has another GitHub login's address, or came from a remote on GitHub that is not the person's own.
  Otherwise nobody can tell, and the card stays.
  Both need the person to be signed in to GitHub. Known and accepted: a commit of their own that came in through the
  original, under another name and another address, counts as somebody else's.
- **An incomplete answer with no tickets** takes nothing away.
- Branches are counted again after GitHub said who the person is.

## What was found

1. **Why the old cards were still there.** The board is saved with the setup. Opening a setup of an older version only
   marked the trackers to be read again and said "stopped"; the cards were not worked out again. They stayed until the
   first change or the end of a source. A complete new read does drop them: a tracker's tickets are replaced as a whole, also when
   another repository is read now, and only related tickets become cards.
2. **"Your branch" cards.** Three faults. A commit that names a ticket was put on its card whoever wrote it. Every branch
   with unmerged commits became a card, and it was the person's as soon as one commit was theirs, so one merge was enough.
   The number was everything the main branch lacks. On a branch that only syncs the original project the number should be
   **0, and there should be no card**. With own commits on it, it is the number of those, without merges.
3. **Fact and board.** The fact left out finished tickets and pull requests, which do have cards.
4. **A factory that already runs.** Open cards of other people never became tasks. Tickets that nobody had may be there as
   planned tasks, finished ones as Done, and sync branches as own work. Nothing removes them now.
5. **What is fetched when nothing is related.** On GitHub: who is signed in and three searches, each one page of at most
   100. No lookup per ticket and no list of everybody's. Azure DevOps: four lists of at most 50 by the person, then nothing
   more. Jira: two searches and one count. In a running factory a GitHub project makes the same three searches about every
   15 minutes. Only Azure DevOps repositories also list everybody's pull requests, two lists of at most 100 every
   3 minutes; that is as it was. This round adds no request.

   So the trackers do not explain a slow setup. It also reads up to 3,000 commits of the main branch and 3,000 of the
   others, one Git log for each unmerged branch (at most 200), and it builds and tests the project. None of that was
   measured.

## The five guarantees when an older setup is opened

Each has a test. One more says that what the Lead or the person chose stays:
`opening_an_older_setup_keeps_every_card_the_lead_or_the_person_chose`.

| Guarantee | Test |
| --- | --- |
| The Lead's proposals stay, in their order | `opening_an_older_setup_keeps_what_the_lead_proposes` |
| A card with work begun stays | `opening_an_older_setup_keeps_every_card_with_work_begun`, `work_on_a_ticket_that_goes_stays_however_old_it_is` |
| A tracker card of the person stays | `opening_an_older_setup_keeps_the_persons_tracker_cards` |
| Only tracker cards that are not theirs go; every other card is equal, apart from its number | `opening_an_older_setup_takes_off_only_tracker_cards_that_are_not_the_persons` |
| A started factory's files are byte for byte the same | `a_started_factory_is_byte_for_byte_the_same_after_its_setup_is_opened` |

The last one compares every file of the data folder and the project before and after the setup is opened. Starting the
factory's own process writes that it is alive, as before; this change has no part in that.

## What goes on opening, and what stays

An older version did not save who opened a ticket or is mentioned in it. So a card goes only when both are true: nothing
saved ties the person to it, and it is in the repository of **another remote** of the project than `origin`. For a fork
that is the original. When `origin` is not on GitHub, or the original is not a remote here, nothing goes and the file is
not written.

Work that stood on such a card gets a card of its own, named for the branch or the conversation. If the Lead proposed a
ticket of the original, that is a tracker card and goes too.

## What stays on missing or partial data

| Case | What happens |
| --- | --- |
| Saved by an older version: who committed is not known | Every commit counts as before, with the old number |
| No Git address, or a GitHub address without a login | The same. The number is that of all commits on the branch |
| Reading stopped after the branches | The old commits still count as before |
| Tracker failed, not signed in, or not used | Its cards stay |
| Tracker answer cut off at its limit | Cards of the same repository that are not in it stay |
| More commits than are read, and Git counted own ones | The branch keeps its card |
| Saving failed on opening | Everything stays as it was |

Tests: `a_branch_stays_while_it_is_not_known_who_made_its_commits`,
`an_older_setup_stays_whole_when_nothing_is_known_of_other_repositories`,
`a_tracker_that_could_not_be_read_takes_no_card_away`, `only_commits_of_the_person_are_their_work`.

## What changed

- `crates/ide-factory/src/setup.rs`: edition 3; `settle` takes the cards off and keeps the plan. Tickets an older version
  put on the board are marked `unsure` and stay until their tracker is read.
- `setup/evidence.rs`: a commit's `own` is yes, no or not known, and so is a branch's own count.
- `setup/cards.rs`, `setup/board.rs`: own commits decide where it is known; the old rule holds where it is not.
- `setup/facts.rs`: without a total, "for you" counts every related ticket and pull request that can have a card.
- `crates/ide-host/src/factory/discovery.rs`: settles on opening, and saves only when a card went. A cut answer replaces
  only what it names.
- `discovery/look.rs`: the project's other repositories on GitHub, from the Git settings, without a request.
- `discovery/history.rs`: who the person is: Git address, GitHub's hidden address with login or Git name, or an agent's
  commit that they committed.
- `discovery/trackers.rs`: also returns the login it already asked for.
- `docs/en` and `docs/zh`, `guide/software-factory/start.mdx`.
- `worked.rs`, in the engine and in the host, is as it was. Started factories are not touched.

## To know

- Until the next read, a sync branch keeps one card with the old number, and Done cards made of others' commits stay. Merged
  commits that stood on a ticket that went can show up in Done as cards of their own. A complete read clears this up.
- While `unsure` cards are there, the fact can say "0 for you" beside them.
- A complete read takes others' finished commits out of Done.
- Not signed in to GitHub, a sync branch keeps its card also after a read.
- A tracker that is always cut keeps older cards until it is left out.
- After a complete read, the rule for branches older than 60 days applies to work that stood on a ticket which only that
  read took away.
- With a total, Jira can say "0 of 31 for you" while a finished ticket of the person is in Done.

## Proposals, not built

1. **Tickets nobody had in a running factory.** After a complete tracker read, set aside planned cards that are no longer
   related and where `is_begun` says no. Begun and finished cards stay. Until then, leaving the tracker out sets them
   aside, but reading it again brings them all back.
2. **The number on own work in a running factory** (`crates/ide-host/src/factory/worked.rs`). It counts every commit the
   main branch lacks. Counting only the person's own, the owner would see "2 commits" instead of "3,626 commits" on a card
   of a sync branch with two commits of theirs, and 0 on one with none. The card, its column and its files stay. Until it
   is decided, a setup that says 2 turns into 3,626 once the factory runs.

## Check first

1. `cargo fmt --all`, then `cargo nextest run -p ide-factory -p ide-host`.
2. `pnpm gen:bindings` has to leave the file as this change found it.
3. Copy the saved setup before the first start with the owner's data.

## Try by hand

1. Open the fork whose setup was stopped, and press nothing. The original's tickets are gone, the Lead's proposals and the
   branches are there.
2. **Go On**, signed in to GitHub, and let it end. The sync branch's card is gone too, unless it has own commits.
3. Commit something on the sync branch: after another read it has one card, with 1 commit.
