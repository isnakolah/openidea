# Lead: the standard, the kit, three anchor boards

| Board | Height | Flags |
| --- | --- | --- |
| `PopSystem` | 1857 | `sub`: `menu:Go To`, `st:Submenu` |
| `PopMenu` | 1261 | `sub`: any `ed:`, `tab:`, `prj:`, `vcs:`, `ter:`, `mul:` and a submenu's name |
| `PopHover` | 1273 | tweak `pinned`; state `deep:false`, `p1`/`p2`: `shut`, `off`; `cur:{"fix":1}` |

All pass `check.mjs --strict` in dark with those flags. `POPKIT.md` was proved by a scratch board built by a script from its code blocks and `KIT.md` 1a alone.
Nobody has seen a render. Text widths were worked out by hand, not measured.

## Decisions

- **Nine kinds** and two marks. Four rows of the inventory are not popups (docked).
- **One corner for frames, 10.** With the inset of 6, rows at 4 run parallel to it. 8, 3 and 12 go.
- **Text starts at 14 in every part of every popup**, and a card's text stands under the word it is about.
- **The menu order** runs from looking to losing. Closing is not removing, so Close Tab stays first.
- **Popovers have no OK and no ×.** They apply as you go.
- **A greyed row says why** where its shortcut would stand.
- **Ask is the foot's left part.** Same place, same key.
- **Data goes to a Picker.** 37 menus whose rows come from data become pickers, so they can be searched.

## Against today's product

- The ask box moves from the top of context menus to the foot: at the top it pushes the first action away from the pointer, and only the foot exists in cards and lists too.
- In the hover card the signature comes before the problem: what it is, then what is wrong.
- Pin is F1 pressed again, not ⌘↓ (that key is typed in, and scrolls or jumps elsewhere).
- Keys typed into menus and feet are read from the keymap instead.
- The × leaves popovers, OK and Cancel leave Go to Line and Paste from History.
- F2 for Rename in lists goes: ⇧F6 everywhere.

## Against IntelliJ

- Compare, history and Git form one group; in IDEA they are apart.
- Run stands after editing, not near the end of the menu.
- Seven ways to close a tab become three and a submenu.
- Delete… in the project tree is last. IDEA has it in the middle.
- Right-click menus have no icons at all; IDEA has a few.

## Ideas beyond tidying

| Idea | Drawn |
| --- | --- |
| Type in any menu and its submenus answer too, with their name as detail; Find Action is the last row | `PopMenu`, second band |
| The Ask line in the foot of every menu and card, one key | all three |
| A greyed row gives its reason in place of the key | `PopMenu`, `PopSystem` |
| A fix shows its change inside the card as you move to it, before you take it | `PopHover`, An error |
| A card you can walk through: links open inside it, Back returns, ⇧↩ opens beside | `PopHover`, Inside a card |
| Pinned cards stack at the edge, fold, and follow your edits ("just now, DaysLeft added") | `PopHover`, Pinned |
| A card says which tests cover the thing and whether they pass | `PopHover`, A symbol |

## Checked by reading only

- The runtime's handling of `onMouseEnter` and `onFocus` on the rows: the checker accepts them, nothing has run them.
- A few keys come from the keymap file; keys of actions not found there are left out on the boards.
- Inventory section 5.4 gives some names without their files. Part 4 of the standard names the winner; the build has to find every place.

## Closing pass

- **Anchors.** Close Session… is not red and Split ▸ is in Go; the terminal menu is the same as in `PopTerminal`. Safe Delete… has a group of its own. Refactor ▸ is in groups of five or fewer. Show Context Actions has no "…". Checkout is one word. The Ask line fits its menu.
- **Standard.** 3.2 is rewritten, 3.9 adds 27 numbered rules, part 4 has the Lead's names, Checkout and Comment….
- **Kit.** 6b: row actions, badge, dot, state row, meter, the confirm with a typed name, the switch, the words of the Ask line. A scratch board made of these blocks passes the checker.
- **Boards changed to follow it:** Ask lines that would have been cut now use the short form; ⌘⌫ on Drop… and Remove Data Source…; ⌃⌘M on Comment…; two menus with one check became switches; Copy File Name left the session's file menu; Remove Changelist stands before the red row.
- **Not seen:** the width of the Ask lines is worked out from a table of letter widths, not measured. In `PopTitle` the text comes from the script and was not measured at all.

The five questions asked here before are answered in `DESIGNER.md`. What is left for the owner is in `DECISIONS.md`.
