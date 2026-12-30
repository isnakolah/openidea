# Every design of a feature together, with its state

Drawn in `.openidea/design/next/design-view-groups` (`frame / state` in each heading), from the built canvas (`factory-canvas`). The drawings were checked
as files and never seen rendered: where one differs from the product's own part, the product's part wins.
**[D]** marks a rule no drawing shows. Texts are word for word; each new one needs `en.json` and `zh.json`.

**Why.** The owner: "group them together, even if some of them are not done, or will be replaced, show it, so that when starting work we can know". Today a
feature can stand twice in the list, once for what comes and once for what is built. A design built outside a factory stays a proposal for ever. Nothing can
say that a drawing is unfinished, or that a newer one took its place.

## Rules

1. **The feature is the unit.** A group holds its built screens and all its designs, in one band and under one name.
2. **Nothing is hidden** because it is unfinished or over.
3. **Every design has one state.** It is worked out wherever a fact can tell it. Two things are written, by the one who draws: that it is a draft, and what it replaces.
4. **The state says whether to build from it.**

## The states

| Words | Mark | Worked out from | Build from it? |
| --- | --- | --- | --- |
| Built | done | it is on the Built shelf, or its task is done | it stands |
| Built, will be replaced | done | a design that becomes this screen is approved or being built | no, from what replaces it |
| Being built by #47 | progress | its task | someone does |
| Approved: #52 | waiting | its task | **yes** |
| Drawn | neutral | nothing else is true | after an approval |
| Waits for your choice, B is chosen | needsYou, todo | its options | after the choice and an approval |
| Draft | the pencil | **written**, or a frame has no drawing | no |
| Will be replaced by X | setAside | X names it, and X is a draft or waits for a choice | no |
| Replaced by X | setAside | X names it, and X is drawn or further | no |

- All words but the last three and "Built, will be replaced" are the product's. "Draft" takes the place of "Not drawn yet".
- Not taken: "Proposal", because the product says "Drawn" for the same.
- The first that is true wins, in this order: replaced, being built or built by a task, approved, draft, choice, drawn. **[D]**
- When X is thrown away, the design it replaced is simply Drawn again. There is nothing to clean up. **[D]**
- When X is built and leaves, the design it replaced leaves with it, into What Changed. **[D]**

## The band: `one-feature / usual`

- The built screens stand on top, each design under the screen it becomes, as today. A built screen for which nothing comes stands there too.
- A built screen is in the band of a feature when a design of it becomes that screen, or when a design that left became it. A screen of two features stands in both. One that is in no feature keeps its band under Built. **[D]**
- The count is built designs of all designs, as today. Replaced ones and built screens are not counted.
- A **draft** has a dashed line around it, and under it "Draft · The refusal is not drawn".
- A **replaced** one is faded as an option that was not chosen, and under it "Replaced by Tip at checkout". Its icon goes there: "Go to Tip at checkout".
- These two say so in words at any width; for the others the mark and its tooltip are enough where there is no room.
- Approve on the feature leaves both out and says so in the box: "Is a draft", "Replaced by Tip at checkout". **[D]**

## One pressed: `one-feature / replaced`, `one-feature / draft`

- Replaced: Go to Tip at checkout, Comment, More. The tooltip: "It replaces this design. Nothing is built from here."
- Draft: Try It, Comment, More. More has "Not a Draft Any More". **[D]**
- Neither has Approve. From the keyboard it answers with the reason, as every approval does. **[D]**

## The list: `one-feature / usual`

- One row for each feature, never two. Its designs and built screens in the order of the canvas, each with its mark; the tooltip has the words.
- The row of a replaced design has the arrow, when chosen.
- The kinds to show only are the product's. Draft and replaced get none: "Can be approved" leaves them out already.

## Narrow, and in a chat: `one-feature / narrow`, `starting / usual`

The same marks and the same words. The small window in a chat shows the band at the designs the Lead speaks of.

## Starting work: `starting / read`

`design list "For guests"`, and `design_read` with the feature's name as `query`, answer the same text, one line for each design, sorted by what may be done with it:

```text
For guests (page "title": where it stands)
Build from
  tip-at-checkout "Tip at checkout": approved, #52
Under way
  email-confirmation "Email confirmation": being built by #47
Not yet
  choose-a-table "Choose a table": waits for a choice, A or B
  thank-you "Thank you page": drawn, not approved
  booking-for-twenty "Booking for twenty or more": draft: the refusal is not drawn
Not any more
  where-pay-goes "Where Pay goes": replaced by tip-at-checkout
Built (page/frame)
  guests/checkout, guests/booking-form, guests/opening-hours
```

- A heading without lines is left out. The limit of the list stays; built screens are cut first. **[D]**
- The CLI knows no factory. It says "approved" without the number, also for what is being built. **[D]**
- `design_read` at a page that is over starts with "replaced by tip-at-checkout. Do not build from it.", at a draft with "draft: the refusal is not drawn. Do not build from it." **[D]**
- `design_read` with `brief`, where the task's design was replaced: "Your design was replaced by tip-at-checkout. Ask the Lead before you go on." **[D]**
- The description of `design_read` gains three words, "with their state", and no parameter.

## The format

| File | Field | Written by |
| --- | --- | --- |
| `page.json` | `draft`: what is missing, in a few words | who draws |
| `page.json` | `replaces`: ids of pages, on the **newer** page | who draws |
| `book.json`, what left | `group`: the feature it was in | the program |

No state is written: not Built, not Approved, not Replaced. The older page is never touched when a newer one takes its place.

- `design page <id> --draft "the refusal is not drawn"`, and `--draft ""` to end it. `design page <id> --replaces <page>[,<page>]`.
- `design_page` gains the same two, `draft` and `replaces`.
- **`design built <page>`**, for what was built outside a factory: it does what a finished task does. The page leaves Coming Next, and What Changed keeps what it became. It is refused when a screen is not there: "guests/checkout is not on the Built shelf. Capture it first." `--as <page/frame>` names the screen where the design names none. **[D]**
- An app from before keeps fields it does not know, as it does today.

## What `design check` says

| When | To mend? | Text |
| --- | --- | --- |
| Two replace each other, or one itself | yes | "tip-at-checkout and where-pay-goes replace each other" |
| `replaces` names a page that is not in the book and did not leave it | no | "it replaces old-tip, which is not in the book" |
| A replaced design has a task | no | "it has a task, and tip-at-checkout replaces it" |
| A draft has a task | no | "it is a draft and has a task" |
| It has no task, and every screen it becomes changed since it was drawn | no | "every screen of it changed since. Was it built? design built tip-at-checkout" |
| What left became a screen that is gone | no | "tip-at-checkout was built as guests/checkout, which is not on the Built shelf" |

The fifth finds what was built outside a factory. It only asks: a screen can change for another reason.

## Open, for the owner

Where does a design stand that nobody builds from?

- **A, Beside what replaces it** (`one-feature`): nobody can miss it. The band is wider, and he scrolls past what is over.
- **B, At the end of the feature** (`at-the-end`): folded under "Not to build from", with a count. The rest is clean. What replaces what stands far apart, and folded it is hidden again.

The designer's pick is A: the owner asked to see it when work starts, and B hides it at that moment.

## Invented here

The pencil as a mark and the dashed line, because the product has nothing for an unfinished drawing. The fold of B. Everything else is the product's.
