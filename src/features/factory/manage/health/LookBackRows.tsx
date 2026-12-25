/** What the newest look-back proposes: nothing changes before a yes, and a no can be taken back. */
import { t, useTx } from "@/platform/i18n";
import type { RetroProposal } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { Button, Icon, IconButton, type MenuItem } from "@/ui";
import { wordedAs } from "../../shared/hostWords";
import { withNames } from "../../shared/names";
import { LinkedText } from "../../shared/ui";
import { useOnce } from "../once";
import { answerProposal, reopenProposal } from "./retros";
import { askAbout } from "./ask";
import { say } from "./state";
import { FoldRow, RowMeta } from "./SuggestionRow";
import styles from "./row.module.css";

function LookBackRow({ proposal: p, fixed }: { proposal: RetroProposal; fixed: boolean }) {
  const tx = useTx();
  const { busy, once } = useOnce();
  const title = withNames(wordedAs("proposal", p.title));
  const answer = (approve: boolean) =>
    void once(async () => {
      if (!(await answerProposal(p.id, approve))) return;
      if (!approve) return say(tx("Declined. The Lead is told."), () => void reopenProposal(p.id));
      say(tx("Approved. The Lead is told."), () => void answerProposal(p.id, false));
    });
  const ask = () => askAbout(p.id, title);
  const menu = (): MenuItem[] => [
    { label: "Ask the Lead About It", shortcut: shortcutLabel("factory.message"), run: ask },
    { kind: "separator" },
    { label: "Decline", run: () => answer(false) },
  ];
  return (
    <FoldRow
      id={p.id}
      icon={<Icon name="undo" size={14} />}
      tone="info"
      title={title}
      meta={<RowMeta count={t("factory.lookBack.from")} tasks={p.from} />}
      line={<LinkedText names>{p.why}</LinkedText>}
      action={
        !fixed && (
          <Button size="small" aria-disabled={busy} onClick={() => answer(true)}>
            Approve
          </Button>
        )
      }
      menu={fixed ? undefined : menu}
      onAsk={fixed ? undefined : ask}
    >
      <div className={styles.body}>
        <p className={styles.read}>
          <LinkedText names>{p.why}</LinkedText>
        </p>
        {!fixed && (
          <div className={styles.answers}>
            <Button size="small" variant="primary" aria-disabled={busy} onClick={() => answer(true)}>
              Approve
            </Button>
            <Button size="small" aria-disabled={busy} onClick={() => answer(false)}>
              Decline
            </Button>
          </div>
        )}
      </div>
    </FoldRow>
  );
}

/** One that was declined stays at the end of the list for as long as its look-back is the newest. */
function DeclinedRow({ proposal: p, fixed }: { proposal: RetroProposal; fixed: boolean }) {
  const tx = useTx();
  const { busy, once } = useOnce();
  const title = withNames(wordedAs("proposal", p.title));
  return (
    <FoldRow
      id={`declined:${p.id}`}
      moves={p.id}
      icon={<Icon name="close" size={14} />}
      tone="muted"
      muted
      title={title}
      meta={<RowMeta count={t("factory.lookBack.from")} tasks={p.from} />}
      line={
        <>
          {tx("Declined.")} <LinkedText names>{p.why}</LinkedText>
        </>
      }
      action={
        !fixed && (
          <IconButton
            icon="undo"
            iconSize={14}
            title="Undo"
            aria-label={tx`Undo: ${title}`}
            aria-disabled={busy}
            onClick={() => void once(() => reopenProposal(p.id))}
          />
        )
      }
    >
      <div className={styles.body}>
        <p className={styles.read}>
          <LinkedText names>{p.why}</LinkedText>
        </p>
      </div>
    </FoldRow>
  );
}

export const DeclinedRows = ({ proposals, fixed }: { proposals: readonly RetroProposal[]; fixed: boolean }) =>
  proposals.map((p) => <DeclinedRow key={p.id} proposal={p} fixed={fixed} />);

export const LookBackRows = ({ proposals, fixed }: { proposals: readonly RetroProposal[]; fixed: boolean }) =>
  proposals.map((p) => <LookBackRow key={p.id} proposal={p} fixed={fixed} />);
