/** "In effect": what every agent reads, a line for each rule, which opens to be read whole and reworded in place. */
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { formatBinding, registerKeyClaim, shortcutLabel, strokeOf } from "@/platform/keymap";
import { useI18n, useTx } from "@/platform/i18n";
import type { HealthRule } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, copyText, IconButton, Menu, SearchField, tooltipAttrs, type MenuItem } from "@/ui";
import { CountText, Fold, mo, MotionGroup } from "@/ui/motion";
import { maybeEditorService } from "@/workbench/contributions";
import { useNow } from "../../shared/format";
import { worded } from "../../shared/hostWords";
import { act, useFactory } from "../../store";
import { Changed, toProblem } from "../Changed";
import { keepWording, leaveDraft, useDrafts, wordingChanged, type WordingForm } from "../drafts";
import { compared, measured, readOnly } from "../healthNumbers";
import { metricOf, removedOf } from "../healthWords";
import { keyTip } from "../rowKeys";
import { discardWording, leaveWording, saveWording } from "../saving";
import { Part } from "./Part";
import { asksLead, leaving, startWording, takeFresh } from "./ruleRows";
import {
  changedAt,
  comparable,
  dated,
  groupOf,
  GROUPS,
  historyOf,
  isSetting,
  MOST_CHARACTERS,
  namesOf,
  removing,
  textOf,
} from "./ruleWords";
import { RuleText } from "./RuleText";
import { askAbout } from "./ask";
import { rowName, say } from "./state";
import styles from "./rules.module.css";

/** Up to this many rules are one list, and up to that many are found by looking. */
const ONE_LIST = 4;
const BY_LOOKING = 8;
/** From here on it is said how long the text is. */
const COUNTED_FROM = 1000;
/** Pixels the text field grows to by itself. */
const HIGHEST = 136;

const LIST = "hrules";

function KeptIn({ path, kept }: { path: string; kept: boolean }) {
  const tx = useTx();
  const root = useProject((s) => s.project?.root);
  const name = path.slice(path.lastIndexOf("/") + 1);
  const where = tx`Kept with the project, in ${path}. Every agent reads it when it starts a task.`;
  const tip = keyTip(where);
  if (!kept || !root)
    return (
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- the tooltip says where it is kept
      <code className={styles.file} tabIndex={0} {...tip}>
        {name}
      </code>
    );
  return (
    <button
      type="button"
      className={styles.file}
      onClick={() => void maybeEditorService()?.openFile(`${root}/${path}`, { focus: true })}
      {...tip}
    >
      {name}
    </button>
  );
}

function Compared({ rule }: { rule: HealthRule }) {
  const tx = useTx();
  const [before, since] = compared(rule.before, rule.since);
  const bar = (name: string, percent: number, value: string, tone?: "better" | "worse") => (
    <span className={styles.bar} data-tone={tone}>
      {name}
      <i aria-hidden="true">
        <i style={{ width: `${percent}%` }} />
      </i>
      <b>{value}</b>
    </span>
  );
  return (
    <span className={styles.compared}>
      <span>{metricOf(rule)}</span>
      {bar(tx("before"), before, measured(rule.before))}
      {bar(tx("since"), since, measured(rule.since), since > before ? "worse" : "better")}
    </span>
  );
}

function Whole({ rule, onLess }: { rule: HealthRule; onLess: () => void }) {
  const tx = useTx();
  const history = historyOf(rule);
  return (
    <div className={styles.whole}>
      <p>
        <RuleText>{worded(textOf(rule))}</RuleText>
      </p>
      <div className={styles.meta}>
        <button type="button" className={styles.link} onClick={onLess}>
          {tx("Show Less")}
        </button>
        {history && <span>{history}</span>}
        {comparable(rule) && <Compared rule={rule} />}
        {isSetting(rule) && <span>{tx("It comes from a setting, which its words do not change.")}</span>}
      </div>
    </div>
  );
}

function Wording({ rule, form, onSaved }: { rule: HealthRule; form: WordingForm; onSaved: () => void }) {
  const tx = useTx();
  const locale = useI18n((s) => s.locale);
  const { id } = rule;
  const known = textOf(rule);
  // Words nobody touched follow the rule.
  const text = wordingChanged(form) ? form.text : known;
  const both = known !== form.base && text.trim() !== known.trim();
  const rewording = worded(known);
  const box = useRef<HTMLDivElement>(null);
  const [saving, setSaving] = useState(false);
  const field = useRef<HTMLTextAreaElement>(null);
  const words = text.trim();
  const ready = words !== "" && words !== known.trim() && !saving && !both;

  useEffect(() => {
    if (!takeFresh(id)) return;
    const el = field.current!;
    el.focus({ preventScroll: true });
    el.setSelectionRange(el.value.length, el.value.length);
    el.scrollIntoView?.({ block: "nearest" });
  }, [id]);
  // It only grows: a height the person gave it stays.
  useLayoutEffect(() => {
    const el = field.current!;
    if (el.scrollHeight > el.clientHeight && el.offsetHeight < HIGHEST)
      el.style.height = `${Math.min(el.scrollHeight + 2, HIGHEST)}px`;
  }, [text]);

  const save = async () => {
    if (both) toProblem(box.current);
    if (!ready) return;
    setSaving(true);
    keepWording(id, { ...form, base: known });
    const saved = await saveWording(rule, rule);
    setSaving(false);
    if (saved) onSaved();
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") void leaveWording(id);
    else if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void save();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  const said = isSetting(rule)
    ? tx("Applies from the next task. The Lead is told. The setting itself stays as it is.")
    : tx("Applies from the next task. The Lead is told.");
  return (
    <div ref={box} className={styles.wording} data-fields="">
      {both && (
        <Changed
          said={[tx`The rule now says: “${rewording}”`]}
          onMine={() => keepWording(id, { ...form, base: known })}
          onTheirs={() => keepWording(id, { ...form, base: known, text: known })}
        />
      )}
      <textarea
        ref={field}
        aria-label={tx("Wording of the rule")}
        value={text}
        maxLength={MOST_CHARACTERS}
        onChange={(e) => keepWording(id, { ...form, base: both ? form.base : known, text: e.target.value })}
        onKeyDown={onKeyDown}
      />
      <div className={styles.answers}>
        <Button
          size="small"
          variant="primary"
          data-save=""
          aria-disabled={!ready}
          onClick={() => void save()}
          {...tooltipAttrs("Save", formatBinding("Mod+Enter"))}
        >
          Save
        </Button>
        <Button
          size="small"
          onClick={() => discardWording(id)}
          {...tooltipAttrs(form.left ? "Discard" : "Cancel", formatBinding("Escape"))}
        >
          {form.left ? "Discard" : "Cancel"}
        </Button>
        <span className={styles.hint}>{said}</span>
        {text.length >= COUNTED_FROM && (
          <span className={styles.hint} role="status">
            {tx`${text.length.toLocaleString(locale)} of ${MOST_CHARACTERS.toLocaleString(locale)} characters`}
          </span>
        )}
      </div>
    </div>
  );
}

interface RowProps {
  rule: HealthRule;
  open: boolean;
  /** Nothing can be changed from here. */
  fixed: boolean;
  onOpen: (open: boolean) => void;
}

function Row({ rule, open, fixed, onOpen }: RowProps) {
  const tx = useTx();
  const { id } = rule;
  const { name, line } = namesOf(rule);
  const form = useDrafts((drafts) => drafts.wording[id]);
  const editing = form !== undefined && !fixed;
  const [menu, setMenu] = useState(false);
  const row = useRef<HTMLLIElement>(null);
  const flip = useRef<HTMLButtonElement>(null);
  const more = useRef<HTMLButtonElement>(null);
  const at = changedAt(rule);

  const wasEditing = useRef(editing);
  useEffect(() => {
    const active = document.activeElement;
    if (wasEditing.current && !editing && (!active || active === document.body || row.current?.contains(active)))
      more.current?.focus({ preventScroll: true });
    wasEditing.current = editing;
  }, [editing]);

  const ask = () => askAbout(id, name);
  const remove = async () => {
    const leave = leaving(row.current);
    if (!(await act(removing(rule)))) return;
    leave();
    say(tx`Removed. ${removedOf(rule)}`, () => void act({ type: "putBack", rule: id }));
  };
  const items = (): MenuItem[] => [
    { label: "Ask the Lead About It", shortcut: shortcutLabel("factory.message"), disabled: fixed, run: ask },
    {
      label: "Change the Wording…",
      disabled: fixed,
      run: () => startWording(id, textOf(rule)),
    },
    { label: "Copy Text", run: () => void copyText(textOf(rule)).then(() => say(tx("Copied."))) },
    { kind: "separator" },
    { label: "Remove This Rule", disabled: fixed, run: () => void remove() },
  ];
  return (
    <li
      ref={row}
      className={styles.rule}
      data-rule={id}
      data-open={open || editing || undefined}
      onKeyDown={(e) => {
        if (fixed || !asksLead(strokeOf(e.nativeEvent))) return;
        e.preventDefault();
        e.stopPropagation();
        ask();
      }}
      {...mo(rowName(id), "row", { list: LIST, trace: true })}
    >
      <div className={styles.line}>
        <h4>
          {editing ? (
            name
          ) : (
            <button ref={flip} type="button" aria-expanded={open} onClick={() => onOpen(!open)}>
              {name}
            </button>
          )}
        </h4>
        <span className={styles.start}>{!open && !editing && <RuleText plain>{line}</RuleText>}</span>
        {!editing && (
          <>
            {!open && at !== null && <span className={styles.date}>{dated(at)}</span>}
            <span className={styles.actions} data-kept={menu || undefined}>
              {!fixed && (
                <IconButton
                  icon="toolwindow-comments"
                  title="Ask the Lead About It"
                  data-tooltip-focus=""
                  aria-label={tx`Ask the Lead About It: ${name}`}
                  shortcut={shortcutLabel("factory.message")}
                  onClick={ask}
                />
              )}
              <IconButton
                ref={more}
                icon="more"
                title="More"
                data-tooltip-focus=""
                aria-label={tx`More: ${name}`}
                aria-haspopup="menu"
                aria-expanded={menu}
                onClick={() => setMenu(!menu)}
              />
            </span>
          </>
        )}
      </div>
      <Fold open={open || editing}>
        {editing ? (
          <Wording rule={rule} form={form} onSaved={() => onOpen(true)} />
        ) : (
          <Whole
            rule={rule}
            onLess={() => {
              flip.current?.focus({ preventScroll: true });
              onOpen(false);
            }}
          />
        )}
      </Fold>
      <Menu
        open={menu}
        onClose={() => setMenu(false)}
        anchor={more}
        items={menu ? items() : []}
        placement="bottom-end"
        aria-label={name}
      />
    </li>
  );
}

/** New words for a rule that is not there any more: they can be copied before they go. */
function Lost({ rule, text }: { rule: string; text: string }) {
  const tx = useTx();
  return (
    <div className={styles.lost} role="group" aria-label={tx("Wording of a removed rule")}>
      <span>{tx("This rule was removed while you changed its wording:")}</span>
      <p>{text}</p>
      <span className={styles.answers}>
        <Button size="small" onClick={() => void copyText(text).then(() => say(tx("Copied.")))}>
          Copy Text
        </Button>
        <Button size="small" onClick={() => discardWording(rule)}>
          Discard
        </Button>
      </span>
    </div>
  );
}

/** Leaves the key that writes to the Lead to the row it is pressed on. */
function useRowKeys(list: RefObject<HTMLElement | null>, on: boolean) {
  useEffect(() => {
    if (!on) return;
    return registerKeyClaim(
      (e, stroke) =>
        e.target instanceof Element &&
        !!list.current?.contains(e.target) &&
        !!e.target.closest("[data-rule]") &&
        asksLead(stroke),
    );
  }, [list, on]);
}

export function Rules({ rules, keptIn, kept }: { rules: readonly HealthRule[]; keptIn: string; kept: boolean }) {
  const tx = useTx();
  useNow();
  const fixed = useFactory((s) => !s.factory || readOnly(s.factory));
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const [query, setQuery] = useState("");
  const list = useRef<HTMLElement>(null);
  useRowKeys(list, !fixed);
  const wording = useDrafts((drafts) => drafts.wording);
  useEffect(() => () => leaveDraft("wording"), []);
  const lost = Object.entries(wording).filter(([id, form]) => wordingChanged(form) && !rules.some((r) => r.id === id));
  if (rules.length + lost.length === 0) return null;

  const many = rules.length > BY_LOOKING;
  const sought = many ? query.trim().toLowerCase() : "";
  const shown = sought ? rules.filter((r) => `${namesOf(r).name} ${textOf(r)}`.toLowerCase().includes(sought)) : rules;
  const groups =
    rules.length > ONE_LIST
      ? GROUPS.map(([id, name]) => ({ id, name, rules: shown.filter((r) => groupOf(r) === id) }))
      : [{ id: "all", name: null, rules: shown }];
  const turn = (id: string, open: boolean) =>
    setOpened((before) => {
      const next = new Set(before);
      if (open) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <Part
      ref={list}
      title="In effect"
      fact={tx("What every agent reads when it starts a task")}
      actions={
        <>
          {many && (
            <SearchField
              className={styles.find}
              value={query}
              onChange={setQuery}
              aria-label="Find a rule"
              placeholder="Find a rule"
              onKeyDown={(e) => {
                if (e.key !== "Escape" || !query) return;
                e.preventDefault();
                e.stopPropagation();
                setQuery("");
              }}
            />
          )}
          <KeptIn path={keptIn} kept={kept} />
        </>
      }
    >
      {lost.map(([id, { text }]) => (
        <Lost key={id} rule={id} text={text} />
      ))}
      <MotionGroup when={shown.map((r) => `${r.id} ${r.rewordedMs ?? ""}`).join()} className={styles.groups}>
        {groups.map(
          (g) =>
            g.rules.length > 0 && (
              <div key={g.id}>
                {g.name && (
                  <h3>
                    {tx(g.name)}
                    <span>
                      <CountText value={g.rules.length} />
                    </span>
                  </h3>
                )}
                <ul className={styles.list} aria-label={tx(g.name ?? "In effect")}>
                  {g.rules.map((r) => (
                    <Row
                      key={r.id}
                      rule={r}
                      open={opened.has(r.id)}
                      fixed={fixed}
                      onOpen={(open) => turn(r.id, open)}
                    />
                  ))}
                </ul>
              </div>
            ),
        )}
      </MotionGroup>
      {many && (
        <p className={styles.none} role="status">
          {shown.length === 0 && tx("No rule says that. Ask the Lead below, it can make one.")}
        </p>
      )}
    </Part>
  );
}
