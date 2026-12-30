/** The team's skills: who gets which, one choice where names collide, and updates read before they apply. */
import clsx from "clsx";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { t, tx, useTx } from "@/platform/i18n";
import type { FactoryAction, FactorySnapshot, Role, Skill } from "@/platform/ipc";
import {
  Button,
  Checkbox,
  CheckboxGroup,
  EmptyState,
  Icon,
  IconButton,
  mo,
  MotionGroup,
  Popup,
  SearchField,
  Select,
  Spinner,
  T,
  tooltipAttrs,
} from "@/ui";
import { RoleFace } from "@/ui/RoleFace";
import { factoryClient } from "../client";
import { now, when } from "../shared/format";
import { worded, wordedAs } from "../shared/hostWords";
import { titleBeside } from "../shared/names";
import { Tag, TaskRef, TaskRefs } from "../shared/ui";
import { useFactory } from "../store";
import { registerSection } from "./FactoryView";
import { useOnce } from "./once";
import { DiffText, Facts, GridTable, Problem, Section } from "./parts";
import { Cell, Entry, keepFocus, landOn, OfFactory, RecordHead, tell } from "./records";
import { change } from "./state";
import { ROLES } from "./team";
import styles from "./manage.module.css";
import own from "./records.module.css";

interface SkillsState {
  skills: Skill[] | null;
  error: string | null;
  /** The skill opened from the list. */
  open: string | null;
}

export const useSkills = create<SkillsState>(() => ({ skills: null, error: null, open: null }));

let turn = 0;
async function loadSkills(): Promise<void> {
  const mine = ++turn;
  try {
    const skills = await factoryClient().skills();
    if (mine === turn) useSkills.setState({ skills, error: null });
  } catch (e) {
    if (mine === turn) useSkills.setState({ error: e instanceof Error ? e.message : String(e) });
  }
}

const apply = async (action: FactoryAction): Promise<boolean> => {
  const done = await change(action);
  await loadSkills();
  return done;
};

/** Different skills with one name, each group once. No agent gets any of them until one is chosen. */
export function conflicts(skills: readonly Skill[]): Skill[][] {
  const seen = new Set<string>();
  return skills.flatMap((s) => {
    if (s.collidesWith.length === 0 || seen.has(s.id)) return [];
    const group = [s, ...skills.filter((o) => s.collidesWith.includes(o.id))];
    for (const g of group) seen.add(g.id);
    return group.length > 1 ? [group] : [];
  });
}

export function usedBy(skill: Skill): string {
  if (skill.collidesWith.length > 0) return tx("Nobody yet");
  if (!skill.enabled) return tx("Nobody");
  return skill.roles.length === 0 ? tx("Everyone") : skill.roles.map((r) => tx(ROLES[r])).join(t("factory.listComma"));
}

const ROLE_OPTIONS = (Object.keys(ROLES) as Role[]).map((value) => ({ value, label: ROLES[value] }));

const set = (skill: Skill, over: Partial<Pick<Skill, "enabled" | "byNameOnly" | "roles">>): Promise<boolean> => {
  const { enabled, byNameOnly, roles } = { ...skill, ...over };
  return apply({ type: "setSkill", skill: skill.id, enabled, byNameOnly, roles });
};

/** Why it can't be turned on now. */
const stuck = (skill: Skill) => skill.collidesWith.length > 0 || (skill.unsupported.length > 0 && !skill.enabled);

async function flip(skill: Skill, all: readonly Skill[]): Promise<void> {
  const { name, enabled } = skill;
  // Of one name only one is on: turning this one on turned the other off, and Undo would not bring it back.
  const other = all.some((s) => s.id !== skill.id && s.enabled && s.name.toLowerCase() === name.toLowerCase());
  if (!(await set(skill, { enabled: !enabled }))) return;
  const undo = other ? undefined : () => void set(skill, {});
  tell(enabled ? tx`${name} is off for new tasks.` : tx`${name} is on again.`, undo);
}

const WEEK = 7 * 86_400_000;
/** How many sessions the host remembers for each skill (`USES` in `ide-factory` `skills.rs`). */
const REMEMBERED = 40;

/** How often it was used in the last 7 days, and what the number leaves out. */
export function usedLately({ uses, byNameOnly }: Pick<Skill, "uses" | "byNameOnly">): { text: string; why?: string } {
  const since = now() - WEEK;
  const n = uses.filter((u) => u.atMs >= since).length;
  if (n >= REMEMBERED) return { text: tx`at least ${n}`, why: tx`Only the last ${REMEMBERED} uses are remembered.` };
  if (n > 0) return { text: t("factory.skills.times", { count: n }) };
  if (byNameOnly)
    return { text: tx("not counted"), why: tx("A use is not counted while the skill waits to be named.") };
  return { text: tx("never") };
}

/** Faces shown for a skill; more of them are a number. */
const FACES = 3;

function UsedBy({ skill }: { skill: Skill }) {
  const { roles } = skill;
  if (skill.collidesWith.length > 0 || roles.length === 0)
    return (
      <span className={clsx(own.muted, !skill.enabled && own.off)}>
        {skill.collidesWith.length > 0 ? tx("Nobody yet") : tx("Everyone")}
      </span>
    );
  const shown = roles.length > FACES ? roles.slice(0, FACES - 1) : roles;
  const more = roles.length - shown.length;
  return (
    <span className={own.faces} data-off={skill.enabled ? undefined : ""}>
      {shown.map((role) => (
        <RoleFace key={role} role={role} size={18} />
      ))}
      {more > 0 && (
        <span className={own.muted} {...tooltipAttrs(usedBy({ ...skill, enabled: true }), undefined, true)}>
          {`+${more}`}
        </span>
      )}
    </span>
  );
}

/** Taken up by itself, only when a message calls it, or not at all. */
function ModeSwitch({ skill }: { skill: Skill }) {
  const tx = useTx();
  return (
    <Select
      aria-label={tx`Mode of ${skill.name}`}
      value={!skill.enabled ? "off" : skill.byNameOnly ? "slash" : "auto"}
      disabled={stuck(skill)}
      options={[
        { value: "auto", label: "Auto" },
        { value: "slash", label: "Slash only" },
        { value: "off", label: "Off" },
      ]}
      onChange={(mode) =>
        void set(skill, mode === "off" ? { enabled: false } : { enabled: true, byNameOnly: mode === "slash" })
      }
    />
  );
}

/** Who gets the skill. No role at all means the whole team. */
function RoleSwitch({ skill }: { skill: Skill }) {
  const tx = useTx();
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLButtonElement>(null);
  const all = skill.roles.length === 0;
  return (
    <>
      <button
        ref={anchor}
        type="button"
        className={styles.dropdown}
        disabled={skill.collidesWith.length > 0 || !skill.enabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={tx`Who uses ${skill.name}: ${usedBy(skill)}`}
        onClick={() => setOpen(!open)}
      >
        <span>{usedBy(skill)}</span>
        <Icon name="chevron-down" size={12} />
      </button>
      <Popup
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        placement="bottom-end"
        role="dialog"
        aria-label={tx("Who uses this skill")}
        className={styles.roles}
      >
        <Checkbox
          checked={all}
          disabled={all}
          onChange={() => void set(skill, { roles: [] })}
          label="Everyone on the team"
        />
        <CheckboxGroup
          aria-label={tx("Only these roles")}
          values={skill.roles}
          options={ROLE_OPTIONS}
          onChange={(roles) => void set(skill, { roles })}
        />
      </Popup>
    </>
  );
}

function Conflict({ group }: { group: Skill[] }) {
  const tx = useTx();
  return (
    <div className={styles.box} data-warning="" {...mo(`conflict:${group[0]!.name}`, "row")}>
      <b className={styles.withIcon}>
        <Icon name="warning" size={14} />
        <span>{tx`${group.length} different skills are named “${group[0]!.name}”. Which one should the team use?`}</span>
      </b>
      {group.map((s) => (
        <div key={s.id} className={styles.conflict}>
          <code>{s.folder}</code>
          <span>{s.description}</span>
          <Button
            size="small"
            onClick={(e) =>
              void keepFocus(e.currentTarget, () => apply({ type: "chooseSkill", name: s.name, skill: s.id }))
            }
          >
            Use This One
          </Button>
        </div>
      ))}
      <span className={styles.muted}>
        <T>You choose once, for every worktree. Until then no agent gets any of them.</T>
      </span>
    </div>
  );
}

/** An update that waits: nobody gets it before it was read. */
function Waits({ skill, onRead }: { skill: Skill; onRead: () => void }) {
  const tx = useTx();
  const { name } = skill;
  return (
    <div className={clsx(styles.box, own.waits)} {...mo(`update:${skill.id}`, "row")}>
      <Icon name="info" size={14} />
      <span>{tx`A newer version of ${name} waits for you`}</span>
      <Button size="small" onClick={onRead}>
        Read What Changed
      </Button>
    </div>
  );
}

interface RowProps {
  skill: Skill;
  all: readonly Skill[];
  open: boolean;
  onToggle: () => void;
}

function Row({ skill, all, open, onToggle }: RowProps) {
  const tx = useTx();
  const { name, enabled } = skill;
  const [problem] = skill.unsupported;
  const lately = usedLately(skill);
  return (
    <Entry
      id={skill.id}
      name={name}
      open={open}
      onToggle={onToggle}
      tip={[usedBy({ ...skill, enabled: true }), lately.why].filter(Boolean).join("\n")}
      cells={
        <>
          <Cell col="skill" tone={enabled ? undefined : "off"}>
            <code>{name}</code>
          </Cell>
          <Cell col="about" tone={enabled || problem ? "secondary" : "off"}>
            {problem ? (
              <span className={own.line}>
                <Icon name="warning" size={14} className={own.warn} />
                <span className={own.words}>{tx`No agent can use this skill: ${tx(problem)}`}</span>
              </span>
            ) : (
              skill.description
            )}
          </Cell>
          <Cell col="users">
            <UsedBy skill={skill} />
          </Cell>
          <Cell col="lately" tone={skill.uses.length > 0 ? undefined : "secondary"} tooltip={lately.why}>
            {lately.text}
          </Cell>
          <Cell col="turn" act>
            <Button
              size="small"
              variant="ghost"
              className={clsx(own.small, own.quiet)}
              disabled={stuck(skill)}
              aria-label={enabled ? tx`Turn Off ${name}` : tx`Turn On ${name}`}
              onClick={() => void flip(skill, all)}
            >
              {enabled ? tx("Turn Off") : tx("Turn On")}
            </Button>
          </Cell>
        </>
      }
    >
      <Detail skill={skill} />
    </Entry>
  );
}

/** Every worktree gets the version in use; a task that began earlier keeps what it started with. */
function Where({ skill, version }: { skill: Skill; version: number }) {
  const tx = useTx();
  const factory = useFactory((s) => s.factory);
  const running = factory?.cards.filter((c) => skill.usedBy.includes(c.id) && c.state !== "done") ?? [];
  const only = skill.versions.length === 1;
  return (
    <Section title="Where it applies">
      <table className={styles.table}>
        <tbody>
          <tr>
            <td>{tx("New work, in every worktree")}</td>
            <td data-end="">
              <b>{tx`Version ${version}`}</b>
            </td>
          </tr>
          {running.map((c) => (
            <tr key={c.id}>
              <td>
                <TaskRef id={c.id} title={titleBeside(c)} />
              </td>
              <td data-end="" className={styles.muted}>
                {only ? tx`Version ${version}` : tx("The version it started with")}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Section>
  );
}

function Detail({ skill }: { skill: Skill }) {
  const tx = useTx();
  const versions = [...skill.versions].sort((a, b) => b.atMs - a.atMs);
  const active = versions.find((v) => v.active);
  const before = versions.find((v) => !v.active && active !== undefined && v.atMs < active.atMs);
  const { busy, once } = useOnce();
  const run = (action: FactoryAction) => (e: MouseEvent<HTMLButtonElement>) =>
    void keepFocus(e.currentTarget, () => once(() => apply(action)));
  const numberOf = (digest: string) => versions.length - versions.findIndex((v) => v.digest === digest);
  return (
    <>
      <p>{skill.description}</p>
      {skill.unsupported.map((u) => (
        <Problem key={u}>{tx(u)}</Problem>
      ))}
      <Facts
        rows={[
          [
            "Where",
            <span key="where">
              <code>{skill.folder}</code>
              {", "}
              {skill.source === "project"
                ? tx("shared by all worktrees of this project")
                : tx("yours, on every project")}
            </span>,
          ],
        ]}
      />
      <div className={styles.answers}>
        <span className={styles.muted}>{tx("Who uses it")}</span>
        <RoleSwitch skill={skill} />
        <span className={styles.muted}>{tx("Mode")}</span>
        <ModeSwitch skill={skill} />
      </div>
      {skill.update !== null && (
        <Section
          title="A newer version waits for you"
          action={
            <Button
              size="small"
              variant="primary"
              aria-disabled={busy}
              onClick={run({ type: "updateSkill", skill: skill.id })}
            >
              Use the New Version Everywhere
            </Button>
          }
        >
          <DiffText text={skill.update} label={tx("What changed")} />
          <p className={styles.muted}>
            <T>
              All worktrees switch together. A task that is already running finishes on the version it started with, and
              says so.
            </T>
          </p>
        </Section>
      )}
      <Section
        title="Versions"
        action={
          before && (
            <Button
              size="small"
              icon="undo"
              aria-disabled={busy}
              onClick={run({ type: "rollBackSkill", skill: skill.id, digest: before.digest })}
            >
              {tx`Roll Back to Version ${numberOf(before.digest)}`}
            </Button>
          )
        }
      >
        <table className={styles.table}>
          <thead>
            <tr>
              <th>{tx("Version")}</th>
              <th>{tx("Digest")}</th>
              <th>{tx("Seen")}</th>
              <th>{tx("Note")}</th>
            </tr>
          </thead>
          <tbody>
            {versions.map((v) => (
              <tr key={v.digest}>
                <td>
                  <b>{numberOf(v.digest)}</b> {v.active && <Tag tone="success">In use</Tag>}
                </td>
                <td>
                  <code>{v.digest.slice(0, 7)}</code>
                </td>
                <td>{when(v.atMs)}</td>
                <td className={styles.muted}>{tx(wordedAs("skillNote", v.note))}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Section>
      {active && <Where skill={skill} version={numberOf(active.digest)} />}
      <Section title="Used on">
        {skill.usedBy.length === 0 ? (
          <p className={styles.muted}>
            <T>No task has used it yet.</T>
          </p>
        ) : (
          <p>
            <TaskRefs ids={skill.usedBy} />
          </p>
        )}
        {skill.uses.length > 0 && (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{tx("When")}</th>
                <th>{tx("Task")}</th>
                <th>{tx("Version it used")}</th>
              </tr>
            </thead>
            <tbody>
              {[...skill.uses]
                .reverse()
                .slice(0, 8)
                .map((u) => (
                  <tr key={`${u.atMs} ${u.member}`}>
                    <td>{when(u.atMs)}</td>
                    <td>
                      <TaskRef id={u.task} />
                    </td>
                    <td>
                      {skill.versions.some((v) => v.digest === u.digest) && <b>{numberOf(u.digest)}</b>}{" "}
                      <code>{u.digest.slice(0, 7)}</code>
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        )}
        <p className={styles.muted}>
          <T>Each run keeps the version it used. An update does not change that record.</T>
        </p>
      </Section>
    </>
  );
}

/** Where the host looks, in its order (`ide-host` `factory/skills.rs`). */
const LOOKED = [
  ".agents/skills",
  ".openidea/skills",
  ".claude/skills",
  ".github/skills",
  ".codex/skills",
  ".cursor/skills",
  "~/.agents/skills",
  "~/.claude/skills",
  "~/.copilot/skills",
  "~/.codex/skills",
  "~/.cursor/skills",
];

export function SkillsView({ factory, page = false }: { factory: FactorySnapshot; page?: boolean }) {
  const tx = useTx();
  const { skills, error, open } = useSkills();
  const [find, setFind] = useState("");
  const table = useRef<HTMLDivElement>(null);
  /** The row that was opened here; one that was opened from elsewhere is brought into view. */
  const opened = useRef<string | null>(null);
  const read = useCallback(() => void loadSkills(), []);
  useEffect(read, [read, factory.revision]);
  const ready = skills !== null;
  useEffect(() => {
    if (!ready || opened.current === open) return;
    opened.current = open;
    if (open !== null) landOn(table.current, open);
  }, [ready, open]);

  const toggle = (id: string) => {
    const next = open === id ? null : id;
    opened.current = next;
    useSkills.setState({ open: next });
  };
  const readUpdate = (id: string) => {
    setFind("");
    opened.current = id;
    useSkills.setState({ open: id });
    requestAnimationFrame(() => landOn(table.current, id));
  };

  const words = find.trim().toLowerCase();
  // The project's own come first.
  const listed = ["project", "personal"].flatMap((source) =>
    (skills ?? []).filter(
      (s) => s.source === source && (!words || `${s.name} ${s.description}`.toLowerCase().includes(words)),
    ),
  );
  const groups = conflicts(skills ?? []);
  const updates = (skills ?? []).filter((s) => s.update !== null);
  const folders = LOOKED.join(", ");
  return (
    <MotionGroup
      when={[groups.map((g) => g[0]!.id).join(), updates.map((s) => s.id).join()]}
      off={!ready}
      className={own.records}
    >
      <RecordHead page={page} title="Skills" fact="What the team knows how to do, the same in every worktree">
        {ready && (
          <SearchField
            className={own.find}
            value={find}
            onChange={setFind}
            placeholder={tx("Find a skill")}
            aria-label={tx("Find a skill")}
          />
        )}
        <IconButton
          icon="settings"
          title="Install or Edit Skills…"
          data-tooltip-focus=""
          onClick={() => void executeAction("file.settings", "agents.skills")}
        />
      </RecordHead>
      {ready && error !== null && <Problem>{error}</Problem>}
      {groups.map((g) => (
        <Conflict key={g[0]!.id} group={g} />
      ))}
      {updates.map((s) => (
        <Waits key={s.id} skill={s} onRead={() => readUpdate(s.id)} />
      ))}
      {!ready ? (
        <EmptyState
          title={error === null ? "Reading the skills…" : worded(error)}
          actions={error !== null && <Button onClick={read}>Try Again</Button>}
        >
          {error === null && <Spinner size={14} />}
        </EmptyState>
      ) : listed.length > 0 ? (
        <div ref={table}>
          <GridTable
            label="Skills"
            className={own.skills}
            names={["skill", "about", "users", "lately", "turn", "open"]}
            columns="minmax(110px, 0.6fr) minmax(0, 1fr) 64px 80px 78px 20px"
            head={["Skill", "What for", "Used by", "Last 7 days", "", ""]}
          >
            {listed.map((s) => (
              <Row key={s.id} skill={s} all={skills} open={s.id === open} onToggle={() => toggle(s.id)} />
            ))}
          </GridTable>
        </div>
      ) : (
        <EmptyState title={words ? "No skill matches" : "No skills yet"}>
          {!words && <T>A skill is a folder with instructions the agents follow. Yours are found by themselves.</T>}
        </EmptyState>
      )}
      {ready && <p className={own.foot}>{tx`Looked in ${folders}`}</p>}
    </MotionGroup>
  );
}

export const registerSkills = () =>
  registerSection("skills", {
    render: () => <OfFactory>{(factory) => <SkillsView factory={factory} page />}</OfFactory>,
  });
