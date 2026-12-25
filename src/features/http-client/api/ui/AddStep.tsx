/** One field that adds a request: an address, one of the project's endpoints, or words for Claude. */
import { useId, useMemo, useState, type KeyboardEvent } from "react";
import clsx from "clsx";
import { isImeKey } from "@/platform/ime";
import { tx } from "@/platform/i18n";
import { Button, Icon, IconButton, Input, T } from "@/ui";
import { maybeAgentsService, type EndpointEntry } from "@/workbench/contributions";
import { askHere, flowContext, useAsked } from "../claude";
import { routeName } from "../cover";
import type { FlowStep } from "../flowFile";
import { shortUrl } from "../form";
import type { ApiFile } from "../project";
import { entries } from "../project";
import { stepAnswered, stepTyped, typedRequest } from "../typed";
import { Answers, Method, parts } from "./Parts";
import { matching } from "./PickEndpoint";
import styles from "./Editor.module.css";

const MOST = 6;

type Choice = { key: string; entry: EndpointEntry } | { key: "typed"; step: FlowStep } | { key: "claude" };

const HOW =
  "Write the one request that does this, for the end of this file, in its own `.http` syntax: a `### Title`, the request line " +
  "with {{host}} or the variable the file uses, headers and body when it needs them, `# @needs` or values passed on by the " +
  "requests above where they fit, and one check of the status. Reply with that request alone in a code block, and change no files. The request: ";

export function AddStep({
  file,
  place,
  label,
  onEndpoint,
  onStep,
}: {
  file: ApiFile;
  place: string;
  label: string;
  onEndpoint: (entry: EndpointEntry) => void;
  /** False when it can't be written. */
  onStep: (step: FlowStep) => boolean;
}) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const [proposed, setProposed] = useState<FlowStep | null>(null);
  const asking = useAsked((s) => s.byPlace[place]?.some((a) => a.state === "asking") ?? false);
  const id = useId();
  const claude = !!maybeAgentsService();
  const typed = typedRequest(text);
  const choices = useMemo<Choice[]>(() => {
    if (!text.trim()) return [];
    const found = matching(entries(), text.replace(/[?#].*$/, "")).slice(0, MOST);
    const list: Choice[] = found.map((entry) => ({ key: `${routeName(entry)}${entry.path}:${entry.line}`, entry }));
    if (!typed) return claude ? [...list, { key: "claude" }] : list;
    const own: Choice = { key: "typed", step: stepTyped(typed) };
    // An address of the project in full is that endpoint; anything else is taken as typed.
    const exact = found.some((e) => e.url === typed.url.replace(/[?#].*$/, "") && e.method === typed.method);
    return exact ? [...list, own] : [own, ...list];
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- `typed` is made of `text`
  }, [text, claude]);
  const on = Math.min(at, choices.length - 1);
  const clear = () => {
    setText("");
    setAt(0);
  };
  const ask = (words: string) => {
    setProposed(null);
    void askHere(place, flowContext(file), HOW + words, {
      shown: words,
      take: (answer) => {
        const step = stepAnswered(answer);
        if (!step) return null;
        setProposed(step);
        return tx("Look it over, then add it.");
      },
    });
  };
  const take = (c: Choice | undefined) => {
    if (!c) return;
    if ("entry" in c) onEndpoint(c.entry);
    else if ("step" in c) {
      if (!onStep(c.step)) return;
    } else ask(text.trim());
    clear();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (isImeKey(e.nativeEvent)) return;
    const by = e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0;
    if (by && choices.length) {
      e.preventDefault();
      e.stopPropagation();
      setAt((on + by + choices.length) % choices.length);
    } else if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      take(choices[on]);
    } else if (e.key === "Escape" && text) {
      e.preventDefault();
      e.stopPropagation();
      clear();
    }
  };
  return (
    <div className={styles.add}>
      <div className={styles.addField}>
        <Icon name="plus" size={16} className={parts.muted} />
        <Input
          variant="bare"
          className={styles.addInput}
          value={text}
          placeholder={label}
          aria-label={label}
          role="combobox"
          aria-expanded={choices.length > 0}
          aria-controls={`${id}-list`}
          aria-activedescendant={choices.length ? `${id}-${on}` : undefined}
          onChange={(e) => {
            setText(e.target.value);
            setAt(0);
          }}
          onKeyDown={onKeyDown}
        />
      </div>
      {choices.length > 0 && (
        <div id={`${id}-list`} role="listbox" aria-label={tx("Requests to add")} className={styles.addList}>
          {choices.map((c, i) => (
            <button
              key={c.key}
              id={`${id}-${i}`}
              type="button"
              role="option"
              tabIndex={-1}
              aria-selected={i === on}
              className={clsx(styles.addRow, i === on && styles.addOn)}
              onMouseEnter={() => setAt(i)}
              onClick={() => take(c)}
            >
              {"entry" in c ? (
                <>
                  <Method method={c.entry.method} className={styles.verb} />
                  <span className={parts.ellipsis}>{c.entry.url}</span>
                  <span className={clsx(parts.ellipsis, parts.muted)}>{c.entry.methodName}</span>
                </>
              ) : "step" in c ? (
                <>
                  <Method method={c.step.method} className={styles.verb} />
                  <span className={parts.ellipsis}>{shortUrl(c.step.url)}</span>
                  <span className={parts.muted}>{tx("as typed")}</span>
                </>
              ) : (
                <>
                  <Icon name="agent-claude" size={16} />
                  <span className={parts.ellipsis}>{tx`Ask Claude to write “${text.trim()}”`}</span>
                </>
              )}
            </button>
          ))}
        </div>
      )}
      {!choices.length && text.trim() && !claude && (
        <div className={clsx(styles.addNote, parts.muted)}>
          <T>No endpoint matches. Type a path to add it as a request.</T>
        </div>
      )}
      <Answers place={place} />
      {proposed && !asking && (
        <div className={styles.proposed} role="group" aria-label={tx("Proposed request")}>
          <Method method={proposed.method} />
          <span className={styles.proposedText}>
            <b className={parts.ellipsis}>{proposed.title}</b>
            <span className={clsx(parts.mono, parts.muted, parts.ellipsis)} title={proposed.url}>
              {shortUrl(proposed.url)}
            </span>
          </span>
          <Button size="small" variant="primary" onClick={() => onStep(proposed) && setProposed(null)}>
            Add
          </Button>
          <IconButton icon="close" size="small" title="Discard" onClick={() => setProposed(null)} />
        </div>
      )}
    </div>
  );
}
