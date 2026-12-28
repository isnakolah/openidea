# Report of `web`: the browser and the terminal

All boards are 1440 × 900, dark, with the IDE's title bar and tool window buttons around the place.

| Board | Holds | Flags and tweaks |
| --- | --- | --- |
| `FollowBrowser` | The Tester in the page, step 4 of 16 on try B: "Issuer not set" lit in all 8 rows, its pointer, "Tester 2/6" in the address field. Afterwards: 6 checks, each unfolding into its steps | tweak `position` (no offer); `pos`, `sel` 0, 2 to 4, 8 to 13, `view` `mine`/`theirs`, `held`, `open` 0 to 5 or -1, `asked` |
| `FollowBrowserTake` | He has the page, the Tester waits, and what it will be told stands under the page. Then the same, given back | tweak `moment`; `who` `works`, `mine`, `back`; `held` |
| `FollowTerminal` | `dotnet test`: 40 of 1,212 lines lit, scrolled sideways to `CertificateExpiryMapper.cs:line 41`. Step 4 is `curl`, not run, in the tab where it was typed | tweak `position` (no offer); `pos`, `sel` 0, 1, 2, 4, 7, `view`, `held`, `asked` |
| `FollowTerminalWork` | Split in two groups: his (Local and a run) and the agents' (ORD-821, ORD-812). `psql` not run; `smoke.sh` stopped after 1 request. His own `az` and `curl` run | tweak `tab`; `left` `local`/`run`, `right` `t821`/`t812` |
| `FollowWebIdea` | The Tester's nine pictures as a film of 0:42, the lit thing in each, the same step of try A beside it | tweak `beside`; `sel` 1 to 9, `duo`, `playing` |

## The product's, and new

- The product's: the browser's one row (address field as the selected tab, the step chip, "Yours", the status), the agent's pointer, Take Over the Page, the picture with its time, the terminal's tabs, tab groups and exit badge, the step line, the steps, the trail.
- Changed: the chip and the wash of the row take the role's colour in place of Claude's.
- New: a line over the output with its command and what was read; a mark on the scrollbar; the line "The Tester will be told"; checks as folds in the trail; the film.

## Ideas beyond the plan

- The scrollbar shows where in the 1,212 lines the agent read.
- The command stays on top of its output, with "40 of 1,212 lines" and the exit badge.
- Before he gives the page back he sees what the Tester will be told, and can add a word, which goes to the Lead.
- "Nobody looked at" for a command: the other 1,172 lines.
- Beside Try A: the same step in the try that was sent back.
- A word about a picture goes to the Lead with that picture.

## Where the kit or the design did not fit

- **Follow has no home here.** The kit puts it on the Lead's line, which a browser and a terminal do not have. It is an icon in the toolbar of the agent's own tab, only while he looks at that tab.
- **No offer on these boards.** Only the Lead offers, and only a finding; a check that passes is none.
- **The kit's `see()` scrolls to 48 px before the lit part**, which hides the start of every other line. `FollowTerminal` scrolls only as far as it must.
- **The stopped row leaves the command out**: it is on the line above, where it was typed. What the agent was told is the row's tooltip.
- The terminal wraps at the window's width today. Cut and scroll needs wrapping turned off there.
- The product's native page lies over the IDE's own parts, so nothing floats over the page: what the Tester is told is a line under it. The light and the pointer must be drawn in the page itself.
- "Hand It Back" (Team Follow) and "Give It Back" (Follow) are one act. These boards say Give It Back.

## Facts added

- The Tester on try B, 11:38 to 11:41: 16 steps, of which 14 reads (browser 9, API requests 5, as in `FollowRecord`) and 2 runs. The six checks carry the names of the six proofs on `PrProof`.
- The Builder on ORD-812, 11:28 to 11:34: 7 steps; the failing test at 11:29 (exit 1, 1,212 lines, 40 read), `curl` at 11:31, all 64 pass at 11:34 (1,187 lines, 8 read).
- 14:12, ORD-821: `smoke.sh` stopped after 1 request. It is after 14:05, so "Stopped: 3" by then still holds; `FollowRecord` does not show it.

## Open questions

- May the IDE keep nine pictures of each walk, and for how long? The film needs them; the product keeps the Tester's pictures only.
- When he has the page for long, does the Tester go on with checks that need no page? The boards let it wait.

## Not seen

No render. Most at risk: the sideways scroll on `FollowTerminal`, the light on a table's cells in the web page, and the small pictures of the film, which are shapes and not real pictures.
