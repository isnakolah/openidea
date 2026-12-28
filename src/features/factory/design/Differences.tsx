/** What a proposal changes in the built screen it was copied from, and the styles it brings. */
import { useEffect, useMemo, useState } from "react";
import { previewColors } from "@/editor/lineTokens";
import { useTx } from "@/platform/i18n";
import type { DesignDifference, DesignDifferences } from "@/platform/ipc";
import { EmptyState, Icon, Spinner, tooltipAttrs, type IconName } from "@/ui";
import { tokenSpans } from "@/ui/tokenSpans";
import { factoryClient } from "../client";
import { useDesign } from "./state";
import styles from "./Differences.module.css";

const KINDS: Record<DesignDifference["kind"], { icon: IconName; word: string }> = {
  added: { icon: "plus", word: "Added" },
  removed: { icon: "minus", word: "Removed" },
  moved: { icon: "swap-panels", word: "Moved" },
  text: { icon: "text-lines", word: "Text" },
  class: { icon: "eyedropper", word: "Class" },
  style: { icon: "eyedropper", word: "Style" },
  attribute: { icon: "sliders", word: "Attribute" },
  icon: { icon: "image", word: "Icon" },
  rule: { icon: "file-css", word: "Style rule" },
  picture: { icon: "image", word: "Picture" },
};

type Colours = Awaited<ReturnType<typeof previewColors>>;

/** Code in the editor's colours. A long line is cut at the edge and scrolled to. */
export function Code({ path, text, label }: { path: string; text: string; label: string }) {
  const [colours, setColours] = useState<{ text: string; of: Colours } | null>(null);
  useEffect(() => {
    let live = true;
    void previewColors(text, path).then((of) => live && setColours({ text, of }));
    return () => void (live = false);
  }, [text, path]);
  const known = colours?.text === text ? colours.of : null;
  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- it scrolls, so the keyboard has to reach it
    <pre className={styles.code} role="group" aria-label={label} tabIndex={0}>
      <code>{tokenSpans(text, 0, text.length, known?.(0, text.length) ?? null)}</code>
    </pre>
  );
}

/** Only these are markup or CSS; words, names of classes and icons are read as they are. */
const languageOf = ({ kind }: DesignDifference, value: string) =>
  kind === "rule" || kind === "style" ? "a.css" : /^\s*</.test(value) ? "a.html" : null;

function Side({ difference, side, value }: { difference: DesignDifference; side: "was" | "now"; value: string }) {
  const tx = useTx();
  const path = languageOf(difference, value);
  const word = side === "was" ? tx("Before") : tx("After");
  return (
    <div className={styles.side} data-side={side}>
      <Icon name={side === "was" ? "minus" : "plus"} size={12} label={word} />
      {path ? <Code path={path} text={value} label={word} /> : <span>{value}</span>}
    </div>
  );
}

/** One line for each difference: what kind, where, and how it was and is. */
export function DifferenceList({ differences }: { differences: readonly DesignDifference[] }) {
  const tx = useTx();
  return (
    <ul className={styles.list}>
      {differences.map((d, i) => (
        // oxlint-disable-next-line react/no-array-index-key -- two may be alike, and the list is replaced whole
        <li key={i} data-kind={d.kind}>
          <span className={styles.at}>
            <span role="img" aria-label={tx(KINDS[d.kind].word)} {...tooltipAttrs(tx(KINDS[d.kind].word))}>
              <Icon name={KINDS[d.kind].icon} size={14} />
            </span>
            <code {...tooltipAttrs(d.at, undefined, true)}>{d.at}</code>
          </span>
          {d.was !== null && <Side difference={d} side="was" value={d.was} />}
          {d.now !== null && <Side difference={d} side="now" value={d.now} />}
        </li>
      ))}
    </ul>
  );
}

type Loaded = { spot: string; found: DesignDifferences | null; error: string | null };

/** What the state `spot` changes in the built one, read again whenever the drawing changes. */
export function Differences({ spot }: { spot: string }) {
  const tx = useTx();
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  // A new book may come with another page's styles, which are part of the answer.
  const stamp = useDesign((s) => s.stamp);
  useEffect(() => {
    let live = true;
    factoryClient()
      .designDifference(spot)
      .then(
        (found) => live && setLoaded({ spot, found, error: null }),
        (e: unknown) => live && setLoaded({ spot, found: null, error: e instanceof Error ? e.message : String(e) }),
      );
    return () => void (live = false);
  }, [spot, stamp]);
  const css = useMemo(() => loaded?.found?.css.trim() ?? "", [loaded]);
  if (loaded?.spot !== spot)
    return (
      <span className={styles.loading}>
        <Spinner />
      </span>
    );
  if (!loaded.found) return <EmptyState title={tx("The differences could not be read")}>{loaded.error}</EmptyState>;
  const { differences, movedOn } = loaded.found;
  return (
    <div className={styles.differences}>
      {movedOn && (
        <p className={styles.moved}>
          <Icon name="warning" size={14} />
          {tx("The product changed since")}
        </p>
      )}
      <section aria-label={tx("Changed from the built screen")}>
        <h3>{tx("Changed from the built screen")}</h3>
        {differences.length ? (
          <DifferenceList differences={differences} />
        ) : (
          <p className={styles.none}>{tx("Nothing differs from the built screen.")}</p>
        )}
      </section>
      {css && (
        <section aria-label={tx("Styles of this page")}>
          <h3>{tx("Styles of this page")}</h3>
          <Code path="page.css" text={css} label={tx("Styles of this page")} />
        </section>
      )}
    </div>
  );
}
