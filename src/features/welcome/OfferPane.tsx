/** What was typed is no project of the list: what would be done with it, before it is done. */
import { Button, Icon, T } from "@/ui";
import { useTx } from "@/platform/i18n";
import { TEAM_BUILDS, type Offer, type OfferId } from "./field";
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

export function OfferPane({ offer }: { offer: Offer }) {
  const tx = useTx();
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
