# Words

Texts, skill, guide, rules and CI of the round. Nothing was built, tested or formatted.

## Files

- `src/platform/locales/text/en.json`, `text/zh.json`, `en.json`, `zh.json`
- `src/features/factory/shared/hostSentences.ts`, `hostWords.test.ts`; `src/features/factory/manage/CommitRules.tsx`
- `.agents/skills/design/SKILL.md` with its link `.claude/skills/design`; `.agents/skills/pr/SKILL.md`
- `docs/{en,zh}/guide/software-factory/`: `design`, `known-limits`, `board`, `command-line`, `start`; `docs/{en,zh}/contribute/guidelines/ui.mdx`
- `CLAUDE.md`, `design/README.md`, `.gitignore`, `.gitattributes` (new), `.github/workflows/ci.yml`

`start.mdx` was not in the plan. It said that the design book follows the setting for the factory's own files, which is no longer so.

`hostWords.ts` and `hostErrors.test.ts` needed no change.

## Texts

| | English | Chinese |
| --- | ---: | ---: |
| Added | 155 | 146 |
| Removed | 13 | 13 |
| Changed | 0 | 1 |

- 92 are texts of the window and 54 are sentences of the backend. The nine more in English were in the Chinese catalog only.
- Two more in each of `en.json` and `zh.json`: `factory.host.bookFileSays` and `factory.host.designOnDisk`.
- Changed: the line about the Designer said 设计册; it says 设计手册 like the rest.
- Removed: `Empty Frame`, `New frame`, `Removed {title}.`, `Earlier versions`, `Earlier Versions`, `Compare with version {number}`, `Add a Frame, a Picture or a File`,
  `Chosen before`, `To choose`, `A frame that is being drawn cannot be moved. You can always comment on it.`, `{letter} was chosen`, `{name}, version {number}`,
  `The drawing is over 2 MB. Make its pictures smaller.` (with its rule and test case).
- The plan's `Built by #{0}. The capture shows no change.` and `Built and coming next` were not added: no code uses them.
- **To remove after `host`**: `That is not a version of a design`, with its rule and test case. Only the old `crates/ide-host/src/factory/design.rs` says it.

## Terms

| English | Chinese |
| --- | --- |
| design book, book | 设计手册, 手册 |
| Built, Coming Next | 已构建, 即将推出 |
| page, frame, state, row, group | 页面, 画框, 状态, 行, 分组 |
| drawing (noun), to draw | 绘图, 绘制 |
| capture | 截取 |
| option, choose | 方案, 选择 |
| caption, screen, task | 说明, 界面, 任务 |
| set aside | 搁置 |

The plan has 绘制 for the noun too. The catalog already had 绘图, which reads as a noun. The guide said 设计册; it now says 设计手册, as the window does.

## No text given, or guessed

- `aria-label="Shelf"` in `DesignEditor.tsx` finds the version control text "Shelf", which is 搁置 in Chinese. It needs another English text, such as "Shelf of the design book".
- `Reads the design`, `Edits the design` and `Reviews the design` (`steps/words.rs`) have no Chinese. They belong in `follow/hostDoing.ts`, whose test expects each fixed text to be said by the window as well.
- `{title} has no state {state}` has no Chinese. A rule for it would also match the longer sentence that lists the states.
- `MakeTask.tsx` says "It is a new screen", the engine "It is X, a new screen". One of the two should follow the other.
- Meanings guessed: `What is it?` (kind of an entry), `View` and `Value`, `Left Coming Next` (a heading).

## The guide says, and the code did not show it yet

`host` was still writing when this was finished. These come from the plan:

- changes on disk are read at once, and nothing of yours is put back
- both sides changed: both are kept, one named "(from the app)"
- a window on a linked worktree shows and changes the main checkout's book
- designs that are not committed go in with the next work that lands
- the Tester's comparison of the new capture with the design
- up to 30 earlier drawings for each state

If one of them is left for later, it moves to known limits.

## CI

- **Design book**: runs `openidea-design check` when `.openidea/design/` or `crates/ide-design/` changed. It can fail a pull request.
- **Design capture (report only)**: runs `pnpm design:capture --check` when `src/` or `capture/` changed. `continue-on-error` keeps it from blocking. Its drop is kept for 7 days when it fails.
- Both skip their step while there is no `.openidea/design/book.json`.
- A change only to `.openidea/design/` or `design/` starts no other job. `capture/` counts as frontend.

## For the one who tests

- One script that compares the texts of the factory's files with the catalogs was run once, against the instruction to compare by reading. It only read. The rest was done with `grep`.
- Run first: `textCatalog.test.ts`, `hostWords.test.ts`, `hostDoing.test.ts`, `TeamPage.test.tsx`, then `pnpm format:check` for the tables in the guide.
