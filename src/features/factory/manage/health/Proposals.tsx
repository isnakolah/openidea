/** What the Lead made of the person's words: a new rule, or other words for one. Nothing changes before a yes. */
import { useEffect, useRef, useState } from "react";
import { useTx } from "@/platform/i18n";
import type { HealthRule, RuleProposal } from "@/platform/ipc";
import { shortcutLabel } from "@/platform/keymap";
import { Button, Icon, type MenuItem } from "@/ui";
import { trace } from "@/ui/motion";
import { clockOrDay } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import { act, useFactory } from "../../store";
import { readOnly } from "../healthNumbers";
import { textOf } from "./ruleWords";
import { RuleText } from "./RuleText";
import { askAbout } from "./ask";
import { HEALTH_BOX, say, useHealthPage } from "./state";
import { FoldRow } from "./SuggestionRow";
import { WordDiff } from "./WordDiff";
import styles from "./rules.module.css";

const elementOf = (attribute: "data-row" | "data-rule", id: string) =>
  [...document.querySelectorAll<HTMLElement>(`[${attribute}]`)].find((el) => el.getAttribute(attribute) === id) ?? null;

function Proposal({ proposal: p, rule, fixed }: { proposal: RuleProposal; rule?: HealthRule; fixed: boolean }) {
  const tx = useTx();
  const [busy, setBusy] = useState(false);
  /** Said yes to: the row leaves to the rule it changed. */
  const [taken, setTaken] = useState(false);
  const isNew = p.kind === "newRule";
  const name = worded(p.name);
  const yes = isNew ? "Add the Rule" : "Use the New Wording";
  const answer = async (accept: boolean) => {
    if (busy) return;
    setBusy(true);
    setTaken(accept);
    const done = await act({ type: "answerRule", proposal: p.id, accept });
    setBusy(false);
    if (!done) return setTaken(false);
    if (accept && p.rule) trace(elementOf("data-rule", p.rule));
    const said = accept
      ? isNew
        ? tx("Added. It applies from the next task.")
        : tx("The new wording applies from the next task.")
      : isNew
        ? tx("Not added. The Lead is told.")
        : tx("The old wording stays. The Lead is told.");
    say(said, () => void act({ type: "reopenRule", proposal: p.id }));
  };
  const ask = () => askAbout(p.rule ?? p.id, name);
  const menu = (): MenuItem[] => [
    { label: "Ask the Lead About It", shortcut: shortcutLabel("factory.message"), run: ask },
    { kind: "separator" },
    { label: isNew ? "Not Now" : "Keep the Old Wording", run: () => void answer(false) },
  ];
  return (
    <FoldRow
      id={p.id}
      icon={<Icon name="toolwindow-comments" size={14} />}
      tone="info"
      title={isNew ? tx`New rule: ${name}` : tx`New wording: ${name}`}
      meta={p.message !== null && <span className={styles.from}>{tx`From your message, ${clockOrDay(p.atMs)}`}</span>}
      line={<RuleText plain>{p.text}</RuleText>}
      action={
        !fixed && (
          <Button size="small" aria-disabled={busy} onClick={() => void answer(true)}>
            {yes}
          </Button>
        )
      }
      menu={fixed ? undefined : menu}
      onAsk={fixed ? undefined : ask}
      becomes={taken ? p.rule : null}
    >
      <div className={styles.proposal}>
        {p.said && <p className={styles.said}>{tx`You wrote: “${p.said}”`}</p>}
        {isNew ? (
          <div className={styles.words} data-new="">
            <span>{tx("Adds a rule for every task")}</span>
            <p>
              <RuleText>{p.text}</RuleText>
            </p>
          </div>
        ) : (
          <WordDiff before={p.before ?? (rule ? textOf(rule) : "")} after={p.text} />
        )}
        {!fixed && (
          <div className={styles.answers}>
            <Button size="small" variant="primary" aria-disabled={busy} onClick={() => void answer(true)}>
              {yes}
            </Button>
            <Button size="small" aria-disabled={busy} onClick={() => void answer(false)}>
              {isNew ? "Not Now" : "Keep the Old"}
            </Button>
          </div>
        )}
      </div>
    </FoldRow>
  );
}

/** Whoever is at the box is shown what became of their words; nobody else is scrolled away from what they read. */
function useArrivals(proposals: readonly RuleProposal[]) {
  const known = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const before = known.current;
    known.current = new Set(proposals.map((p) => p.id));
    const fresh = before && proposals.find((p) => !before.has(p.id));
    if (!fresh || document.activeElement?.id !== HEALTH_BOX) return;
    useHealthPage.setState({ open: fresh.id });
    elementOf("data-row", fresh.id)?.scrollIntoView?.({ block: "nearest" });
  }, [proposals]);
}

export function Proposals({ proposals, rules }: { proposals: readonly RuleProposal[]; rules: readonly HealthRule[] }) {
  const fixed = useFactory((s) => !s.factory || readOnly(s.factory));
  useArrivals(proposals);
  return proposals.map((p) => (
    <Proposal key={p.id} proposal={p} rule={rules.find((r) => r.id === p.rule)} fixed={fixed} />
  ));
}
