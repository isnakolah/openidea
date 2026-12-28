# The design book

How this project looks, as small files. OpenIDEA's Software Factory shows it under Design. An editor and git do as well.

- `built/` is what the product looks like now. `pnpm design:capture --only {frames}` writes it. Never edit it, nor `styles/`, `icons.html`, `fonts/`, `pictures/`.
- `next/` is what is proposed. Draw here.
- `entries/` has colours, type, spacing and components.

A drawing is one state of one screen: `<page>/<frame>.<state>.html`. It holds markup only; its classes are rules in `styles/`.
A proposal is a changed copy of a built drawing, so its difference says what to build.

    openidea design list orders
    openidea design copy orders/list --page "Refund an order"
    openidea design read refund-an-order/list
    openidea design read refund-an-order/list --part ".toolbar"
    openidea design change refund-an-order/list --edits edits.json
    openidea design read refund-an-order/list --diff
    openidea design check

`openidea design --help` has the rest. The command is there in OpenIDEA's terminal; elsewhere use
"Install 'openidea' Command" in OpenIDEA once.

Read the outline and the part you need, not whole drawings. Use the classes and tokens that are there; new rules go
in the page's `page.css` as `.new__name`. Show the empty, long and error state where they matter. Use made-up names.
Run `check` before you commit.
