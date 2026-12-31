/**
 * The mark at a member that tests reach, flows too: how they did last, and a list to go to one or
 * run them. There once the Tests window has listed the tests.
 */
import { RangeSet, StateEffect, StateField, type Extension } from "@codemirror/state";
import { GutterMarker, ViewPlugin, type EditorView, type ViewUpdate } from "@codemirror/view";
import { iconAreaSource, type EditorDocContext } from "@/editor/api";
import { tx } from "@/platform/i18n";
import { isSameOrInside } from "@/platform/paths";
import { basename } from "@/platform/project";
import { gutterIconMarkup, showContextMenu, type MenuItem } from "@/ui";
import { maybeFlowTests } from "@/workbench/contributions";
import { openTarget } from "./navigate";
import { runIconsShown } from "./runGutter";
import { nodeStatus, type TestStatus } from "./testing";
import { membersIn, testsOf, useTestSources } from "./testLinks";
import { flowId, methodNode, runUnitTests, useUnitTests } from "./unitTests";
import styles from "./Run.module.css";

interface Reaching {
  id: string;
  name: string;
  where: string;
  status: TestStatus | null;
  open: () => void;
}
interface Mark {
  pos: number;
  tests: Reaching[];
}

const STATUS_ICON: Record<string, string> = { passed: "test-passed", failed: "test-failed", skipped: "test-ignored" };
const iconOf = (status: TestStatus | null) => STATUS_ICON[status ?? ""] ?? "test-pending";
const overall = (tests: readonly Reaching[]): TestStatus | null =>
  tests.some((t) => t.status === "failed") ? "failed" : tests.every((t) => t.status === "passed") ? "passed" : null;

const title = ({ tests }: Mark) =>
  tests.length === 1 ? tx("1 test reaches this") : tx`${tests.length} tests reach this`;

/** The tests of each line of `text` that has some, by 0-based line. */
export function reaching(path: string, text: string): Map<number, Reaching[]> {
  const out = new Map<number, Reaching[]>();
  const add = (line: number, test: Reaching) => out.set(line, [...(out.get(line) ?? []), test]);
  const { tests, dirs } = useTestSources.getState();
  if (tests.length && /\.cs$/i.test(path) && !dirs.some((d) => isSameOrInside(path, d)))
    for (const member of membersIn(text))
      for (const t of testsOf(tests, member)) {
        const node = methodNode(t.className, t.method);
        if (!node) continue;
        add(member.line, {
          id: node.id,
          name: t.method,
          where: `${basename(t.path)}:${t.line + 1}`,
          status: nodeStatus(node),
          open: () => void openTarget({ path: t.path, line: t.line + 1, resolve: "path" }, "", true),
        });
      }
  for (const flow of maybeFlowTests()?.list() ?? []) {
    const lines = new Set(flow.steps.flatMap((s) => (s.endpoint?.path === path ? [s.endpoint.line] : [])));
    for (const line of lines) {
      const steps = flow.steps.filter((s) => s.endpoint?.path === path && s.endpoint.line === line);
      add(line, {
        id: flowId(flow.path),
        name: flow.title,
        where: basename(flow.path),
        status: steps.some((s) => s.status === "failed")
          ? "failed"
          : steps.every((s) => s.status === "passed")
            ? "passed"
            : null,
        open: () => maybeFlowTests()?.open(flow.path, flow.steps.indexOf(steps[0]!)),
      });
    }
  }
  return out;
}

const setMarks = StateEffect.define<Mark[]>();
const marksField = StateField.define<{ marks: Mark[]; set: RangeSet<GutterMarker> }>({
  create: () => ({ marks: [], set: RangeSet.empty }),
  update(value, tr) {
    for (const e of tr.effects)
      if (e.is(setMarks))
        return {
          marks: e.value,
          set: RangeSet.of(
            e.value.map((m) => new TestedMarker(m).range(m.pos)),
            true,
          ),
        };
    if (!tr.docChanged || !value.marks.length) return value;
    return {
      marks: value.marks.map((m) => ({ ...m, pos: tr.newDoc.lineAt(tr.changes.mapPos(m.pos, 1)).from })),
      set: value.set.map(tr.changes),
    };
  },
});

class TestedMarker extends GutterMarker {
  constructor(readonly mark: Mark) {
    super();
  }
  override eq(other: GutterMarker): boolean {
    return (
      other instanceof TestedMarker &&
      other.mark.tests.length === this.mark.tests.length &&
      overall(other.mark.tests) === overall(this.mark.tests)
    );
  }
  override toDOM(): Node {
    const el = document.createElement("div");
    el.className = `${styles.runMarker} ${styles.testedMarker}`;
    el.title = title(this.mark);
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", el.title);
    el.innerHTML = gutterIconMarkup(iconOf(overall(this.mark.tests))) ?? "";
    return el;
  }
}

function showTests({ tests }: Mark, at: { x: number; y: number }) {
  const items: MenuItem[] = tests.map((t) => ({
    id: t.id,
    label: t.name,
    verbatim: true,
    icon: iconOf(t.status),
    shortcut: t.where,
    run: t.open,
  }));
  items.push(
    { kind: "separator" },
    {
      label: tests.length === 1 ? tx("Run This Test") : tx`Run These ${tests.length} Tests`,
      verbatim: true,
      icon: "run",
      run: () =>
        void runUnitTests(
          tests.map((t) => t.id),
          "run",
        ),
    },
  );
  showContextMenu(at, items);
}

const DEBOUNCE = 400;

export function testedGutter({ path }: EditorDocContext): Extension {
  const watcher = ViewPlugin.fromClass(
    class {
      timer: ReturnType<typeof setTimeout> | undefined;
      readonly offs: (() => void)[];
      constructor(readonly view: EditorView) {
        const again = () => this.schedule();
        this.offs = [
          useTestSources.subscribe(again),
          useUnitTests.subscribe((s, prev) => void (s.version !== prev.version && again())),
          maybeFlowTests()?.onChange(again) ?? (() => {}),
        ];
        this.schedule();
      }
      update(u: ViewUpdate) {
        if (u.docChanged) this.schedule();
      }
      schedule() {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => {
          const { state } = this.view;
          const found = reaching(path, state.doc.toString());
          if (!found.size && !state.field(marksField).marks.length) return;
          const marks = [...found]
            .filter(([line]) => line < state.doc.lines)
            .sort(([a], [b]) => a - b)
            .map(([line, tests]) => ({ pos: state.doc.line(line + 1).from, tests }));
          this.view.dispatch({ effects: setMarks.of(marks) });
        }, DEBOUNCE);
      }
      destroy() {
        clearTimeout(this.timer);
        this.offs.forEach((off) => off());
      }
    },
  );
  return [
    marksField,
    watcher,
    iconAreaSource.of({
      order: 12,
      markers: (view) => (runIconsShown(view.state) ? view.state.field(marksField).set : RangeSet.empty),
      mousedown: (view, block, event) => {
        if (event.button !== 0) return false;
        const el = (event.target as HTMLElement).closest?.(`.${styles.testedMarker}`);
        const mark = el && view.state.field(marksField).marks.find((m) => m.pos === block.from);
        if (!el || !mark) return false;
        event.preventDefault();
        const rect = el.getBoundingClientRect();
        showTests(mark, { x: rect.left, y: rect.bottom + 2 });
        return true;
      },
    }),
  ];
}
