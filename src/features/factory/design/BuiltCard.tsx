/** What the card beside a frame says. */
import { useTx } from "@/platform/i18n";
import { useFactory } from "../store";
import { endWriting, sendBack, useWriting } from "./besideFrame";
import { usePlacement } from "./canvasApi";
import { Composer } from "./Composer";
import { DifferenceList, Differences } from "./Differences";
import { useDesign } from "./state";
import { backDraft, builtFacts } from "./asBuilt";
import styles from "./FrameSteps.module.css";

/** What a proposal changes in the built screen. */
export function Changes({ spot }: { spot: string }) {
  return (
    <div className={styles.card}>
      <Differences spot={spot} />
    </div>
  );
}

/** What differs from the design in one state that was built, and the note that sends it back. */
export function BuiltCard({ frame }: { frame: string }) {
  const tx = useTx();
  const book = useDesign((s) => s.book);
  const factory = useFactory((s) => s.factory);
  const placed = usePlacement()?.frameByKey.get(frame);
  const writing = useWriting(frame);
  const facts = book && placed ? builtFacts(book, placed, factory) : null;
  if (!facts) return null;
  const { page, said, elements, compared } = facts;
  return (
    <div className={styles.card}>
      {writing && (
        <Composer
          autoFocus
          compact
          place={backDraft(page.id)}
          label={tx("What is not right")}
          placeholder={tx("What should be different?")}
          onCancel={endWriting}
          onSend={(text) => sendBack(frame, text)}
        />
      )}
      {said.length > 0 && (
        <ul className={styles.said} aria-label={tx("Differences from the design")}>
          {said.map((d) => (
            <li key={d}>{d}</li>
          ))}
        </ul>
      )}
      {elements.length > 0 && (
        <div role="group" aria-label={tx("Differences in this state")}>
          <DifferenceList differences={elements} />
        </div>
      )}
      {compared?.checked && <p className={styles.checked}>{compared.checked}</p>}
    </div>
  );
}
