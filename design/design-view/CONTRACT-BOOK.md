# The book's foundations: what the bindings will show

`src/bindings.ts` is generated; until then this is what the page is written against.

## A new command

Reads the colours, type and spacing of the project's code into the design book. Needs a trusted project,
and no factory. It writes `entries/colours.json`, `entries/type.json`, `entries/spacing.json` and, the
first time, `book.json`. The answer comes when the files are written and the record has taken them in.

```ts
factoryDesignFoundations: () => typedError<DesignFoundations, IdeError>(__TAURI_INVOKE("factory_design_foundations")),

export type DesignFoundations = {
  /**  Those the book has from the project's code now. */
  found: number,
  new: number,
  changed: number,
  gone: number,
  /**  The book has them from somebody, so they were left alone. */
  own: number,
  /**  Over the limit of their kind. */
  left: number,
  /**  The privacy scan stopped them. */
  withheld: number,
};
```

## Three new fields of `DesignBook` (both `_Serialize` and `_Deserialize`)

```ts
  /**  The project's colours, type and spacing were read into the entries, also when it has none. */
  foundationsRead?: boolean,
  /**  The kinds of which the project has more than the book took. */
  foundationsLeft?: DesignFoundationsLeft[],
  /**  The lines of the tokens in their files, by entry. Only worked out to be shown. */
  tokenLines?: { [key in string]: number },
```

```ts
/**  What the reading of the project's code left out of one kind. */
export type DesignFoundationsLeft = {
  kind: DesignKind,
  /**  Over the limit: those the code uses least. */
  left: number,
  /**  The privacy scan stopped them. */
  withheld: number,
};
```

- Not `foundationsRead` and a section is empty: "Not read from the project yet." With it: there are none.
- `tokenLines` counts from 1. It has style sheets only: a token of a JSON file has no line.
- A token's entry has `captured: true`, `path` (its file) and `value` with every reference followed. What a
  type entry is (family, size, weight, line height, style) follows from its value and its name:
  `typeOf` in `src/features/factory/design/model.ts`.

## In the files

`book.json` gets `"foundations": "read"` and, when something was left out,
`"foundationsLeft": [{ "kind": "colour", "left": 230, "withheld": 0 }]`. The entries have `"made": "capture"`.

## The command line

`openidea design foundations [--from <folder>]`, here `pnpm design foundations`.
