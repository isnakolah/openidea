/**
 * What was typed is no project of the list: the clone form of an address, or what would be done with it. A
 * sentence goes on in New Project, on "Say what you want built".
 */
import type { RefObject } from "react";
import { Button, Icon, T } from "@/ui";
import { useTx } from "@/platform/i18n";
import { TEAM_BUILDS, type Offer, type OfferId } from "./field";
import { executeAction } from "@/platform/actions";
import { requestedKind, useProjectKinds } from "@/workbench/contributions";
import { KindPane, type EmbeddedPane } from "@/workbench/newProject/holders";
import { runOffer } from "./offer";
import styles from "./panes.module.css";

const SAYS: Partial<Record<OfferId, string>> = {
  clone: "Copies it to this computer and opens it.",
  factory: TEAM_BUILDS,
};
const BUTTON: Record<OfferId, string> = {
  clone: "Continue",
  factory: "Continue",
  new: "Continue",
  remote: "Continue",
  folder: "Open",
  file: "Open",
};

/** The address the clone form is filled with. */
const addressOf = ({ id, arg }: Offer): string | null => (id === "clone" && typeof arg === "string" ? arg : null);
const showKind = (kind: string) => void executeAction("file.newProject", { kind });

/** `form` gets the form while one is shown: Enter in the field presses its button. `onDone`: it is done, or given up. */
export function OfferPane({
  offer,
  form,
  onDone,
}: {
  offer: Offer;
  form: RefObject<EmbeddedPane | null>;
  onDone: () => void;
}) {
  const tx = useTx();
  const kinds = useProjectKinds((s) => s.kinds);
  const text = addressOf(offer);
  const id = text === null ? null : requestedKind({ text }, kinds);
  const kind = id === null ? undefined : kinds.get(id);
  if (kind && text !== null)
    return (
      <KindPane
        key={kind.id}
        ref={form}
        kind={kind}
        text={text}
        title={offer.title}
        icon={offer.icon}
        onClose={onDone}
        onShow={showKind}
      />
    );
  const says = offer.arg === undefined ? undefined : SAYS[offer.id];
  return (
    <>
      <div className={styles.body}>
        <div className={styles.offerHead}>
          <Icon name={offer.icon} size={20} />
          <div>
            <h2 className={styles.title}>{offer.title}</h2>
            <p className={styles.sub}>{says ? tx(says) : offer.detail}</p>
          </div>
        </div>
        {says && <blockquote className={styles.typed}>{offer.detail}</blockquote>}
      </div>
      <footer className={styles.foot}>
        {offer.id === "factory" && offer.arg !== undefined && (
          <span className={styles.footNote}>
            <T>Next: a few questions, each already answered.</T>
          </span>
        )}
        <Button variant="primary" onClick={() => runOffer(offer)}>
          {tx(BUTTON[offer.id])}
        </Button>
      </footer>
    </>
  );
}
