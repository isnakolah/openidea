# Popups: the brief

A second piece of work on the same canvas, on its own page ("Popups"). It is about the whole IDE,
not the Azure view. Its screens are `../../project/Pop*.dc.html`; its documents are in this folder.

## The owner, in his words

"rework all the popups, context menus and all, when I hover over code and all, basically find
all popups and rework them, we standardize them and clean them up and structure them really
well. I mean all popups"

And, of design work in general: "explore, be creative and play around with things"; "align things
well, not just here everywhere"; "not too much wording"; "icons with tooltips are preferred".

## What "popup" covers

Everything that floats over the workbench and goes away: context menus and dropdown menus, the
hover on code and every other hover card, tooltips, completion and parameter info, intentions and
quick fixes, Search Everywhere, Find Action, Recent Files and the switchers, the pickers behind
toolbar and status bar widgets, list popups (usages, implementations, structure, bookmarks),
popovers with a few controls (filters, options), balloons and notifications, inline confirms.
Full dialogs and docked tool windows are not popups; a confirm that floats is.

`INVENTORY.md` lists every one that exists in the code, with its file. All of them are in scope.

## Aims

1. **One family.** Every popup is made of the same few parts in the same order: an optional head,
   an optional search or filter field, the body (rows in groups, or one rich block), an optional
   foot with key hints or actions. One frame (corner, hairline, shadow, fill), one row (height,
   padding, icon column, label, detail, shortcut, submenu arrow), one selection, one separator,
   one way to show disabled, one type scale. A person who has seen one has seen them all.
2. **A small set of kinds, each with a rule for when it is used.** Menu, list picker, search
   popup, hover card, tooltip, popover, completion list, balloon, floating confirm. Each kind: what
   it is for, its parts, its sizes (min, max, when it scrolls), where it opens, how it closes,
   what the keyboard does, where focus goes when it closes. No one-off popup: a new need picks a kind.
3. **Structured contents.** Inside a popup, order carries meaning: in a menu, groups run from
   what opens the thing, through going elsewhere, editing, copying, to what changes or deletes,
   the same on every surface; in a hover, what the thing is, then what is wrong with it, then
   what is known about it, then what can be done. Long menus get submenus by rule, not by taste.
   Labels are Title Case; an action that opens a dialog ends in "…"; the same action has the same
   name, place and shortcut everywhere.
4. **Clean.** Fewer words, no box inside a box, no decoration, one accent. Icons only where they
   help scanning (a column that is either full or absent, never ragged). Shortcuts right-aligned
   in the key glyph font. Details in secondary ink, never in a second line unless the kind allows it.
5. **Familiar.** Behaviour follows IntelliJ IDEA wherever IDEA has the popup: the same keys, the
   same speed search, the same order of the well-known menus. The look is standardised; habits are not broken.
6. **Keyboard first and accessible.** Everything reachable and operable from the keyboard, the
   focus visible, the right roles, focus returns to where it came from.
7. **Both themes and compact density, by tokens.** Islands Light is the default theme. No hex.
8. **Explore.** Bring ideas that make popups better than IDEA's, not just tidier: for example a
   hover that can be pinned and stacked, actions inside the hover, a foot that teaches the next
   key, "Ask Claude about this" in the same place on every popup, previews beside list rows.
   Bold variants go in `Pop<Name>Idea.dc.html`.

## What is delivered

- `INVENTORY.md`: every popup in the code, its kind today, its file, what is inconsistent about it.
- `STANDARD.md`: the popup standard: the parts, the kinds, the metrics and tokens, the rules for
  contents, and for each popup in the inventory which kind it becomes and what changes.
- On the canvas page "Popups": a board for the system itself (the parts and kinds, both themes),
  then every popup of the inventory redrawn to the standard, grouped by where it shows (in code,
  navigation and search, the window's chrome, tool windows, features).

The format, the checker and the working rules are those of the Azure round (`../BRIEF.md` "Hard
rules", `../DESIGNER.md` "Checking" and "Rules"). The shared tokens and base styles are `../KIT.md`
section 1a; its floating parts (menu, popover, tooltip, confirm) are the starting point for the
standard, and the Azure screens will be brought to the standard once it is set.
