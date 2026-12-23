import { Component, type ReactNode, type Ref } from "react";
import { change, measure, type Picture } from "./engine";
import { handBusy, watchHand } from "./quiet";

interface MotionGroupProps {
  /** Compared with the last one: only a change of it is played. An array is compared item by item. */
  when: unknown;
  /** The page it shows: another one fades in as a whole, and nothing in it moves by itself. */
  page?: string;
  off?: boolean;
  className?: string;
  as?: "div" | "section" | "ul";
  children: ReactNode;
}

const same = (a: unknown, b: unknown) =>
  Object.is(a, b) ||
  (Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((item, i) => Object.is(item, b[i])));

/** Groups that changed in this commit. The outermost one plays for all in it, so nothing moves twice. */
const changing = new Set<HTMLElement>();

/**
 * Watches its named descendants (`mo`). When `when` changes, what moved moves, what came arrives, what went leaves.
 * Nothing on the first render, and nothing while the person types, drags, scrolls or resizes.
 */
export class MotionGroup extends Component<MotionGroupProps> {
  private root: HTMLElement | null = null;
  private readonly hold = (el: HTMLElement | null) => {
    this.root = el;
  };

  componentDidMount() {
    watchHand(this.root?.ownerDocument.defaultView ?? null);
  }

  getSnapshotBeforeUpdate(prev: MotionGroupProps): Picture | null {
    const { when, page, off } = this.props;
    const { root } = this;
    if (!root || off || prev.off || (same(prev.when, when) && prev.page === page)) return null;
    if (typeof root.animate !== "function" || root.ownerDocument.hidden || handBusy()) return null;
    const before = measure(root);
    changing.add(root);
    return before;
  }

  componentDidUpdate(_props: MotionGroupProps, _state: unknown, before: Picture | null) {
    if (!before) return;
    changing.delete(before.root);
    if (![...changing].some((outer) => outer.contains(before.root))) change(before);
  }

  render() {
    const { as, page, off, className, children } = this.props;
    const Tag = (as ?? "div") as "div";
    return (
      <Tag
        ref={this.hold as Ref<HTMLDivElement>}
        className={className}
        data-mo-group=""
        data-mo-page={page}
        data-mo-off={off ? "" : undefined}
      >
        {children}
      </Tag>
    );
  }
}
