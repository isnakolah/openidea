/** The menu of a frame of the canvas: its right click, and More over the chosen one. */
import type { DesignBook } from "@/platform/ipc";
import type { MenuItem } from "@/ui";
import { atSpot, isEditable, isHeldByOther, WHOLE_BOOK } from "./model";
import type { PlacedFrame } from "./place";
import { change, draw, openEntry, removeFrame, removeState, writeAt } from "./state";

export function menuOfFrame(book: DesignBook, placed: PlacedFrame): MenuItem[] {
  const id = placed.frame;
  const entry = book.entries.find((e) => e.id === placed.entry) ?? book.entries.find((e) => id && e.frame === id);
  const inBook: MenuItem[] = entry
    ? [{ label: "Show in the Book", run: () => openEntry(entry.id, entry.kind) } satisfies MenuItem]
    : [];
  const action = (name: string, over: { disabled?: boolean } = {}): MenuItem => ({
    kind: "action",
    action: `factory.design.${name}`,
    arg: { frame: id, key: placed.key },
    icon: null,
    ...over,
  });
  const comment = (page: string, frame: string): MenuItem => ({
    label: "Comment",
    shortcut: "C",
    run: () => writeAt(page, { frame, state: placed.state, x: 0.5, y: 0.5 }, undefined, placed.key),
  });
  if (placed.role === "entry") return [comment(WHOLE_BOOK, placed.entry!), action("earlier"), ...inBook];

  const page = book.pages.find((p) => p.id === (id ?? placed.spot).split("/")[0]);
  const found = id === null ? null : atSpot(book, placed.spot);
  if (!page || !found) return [];
  const { frame } = found;
  const state = frame.states.find((s) => s.id === placed.state);
  const taken = isHeldByOther(frame);
  const isDesign = placed.role !== "asBuilt";
  return [
    comment(page.id, frame.id),
    ...(isDesign && state?.from ? [action("changes")] : []),
    ...(isDesign ? [action("earlier")] : []),
    ...(isDesign && !entry ? [action("makeEntry")] : inBook),
    { kind: "separator" },
    ...(page.shelf === "built" ? [action("copyToNext")] : []),
    ...(page.shelf === "built" && book.builtBy === "browser" && book.screens?.some((s) => s.id === id)
      ? [action("captureFrame")]
      : []),
    action("copyName"),
    ...(isDesign && isEditable(page)
      ? ([
          ...(state?.movedOn && state.from !== null
            ? [
                {
                  label: "Copy Again from Built",
                  run: () =>
                    void draw({ type: "copy", from: state.from!, allStates: false, page: page.id, title: state.title }),
                },
              ]
            : []),
          { kind: "separator" },
          action("caption", { disabled: taken }),
          action("rowTitle", { disabled: taken }),
          { kind: "separator" },
          frame.holder === "You"
            ? {
                label: "Let Go of the Frame",
                run: () => void change({ type: "designHold", frame: frame.id, hold: false }),
              }
            : {
                label: "Hold the Frame",
                disabled: taken,
                run: () => void change({ type: "designHold", frame: frame.id, hold: true }),
              },
          ...(frame.states.length > 1 && state
            ? [{ label: "Remove State", danger: true, disabled: taken, run: () => void removeState(frame, state) }]
            : []),
          { label: "Remove Frame", danger: true, disabled: taken, run: () => void removeFrame(frame) },
        ] satisfies MenuItem[])
      : []),
  ];
}
