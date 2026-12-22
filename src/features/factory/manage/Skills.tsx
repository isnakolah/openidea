/** The team's skills: who gets which, one choice where names collide, and updates read before they apply. */
import { useCallback, useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { executeAction } from "@/platform/actions";
import { tx, useTx } from "@/platform/i18n";
import type { FactoryAction, FactorySnapshot, Role, Skill } from "@/platform/ipc";
import { Button, Checkbox, CheckboxGroup, EmptyState, Icon, Popup, SearchField, Select, Spinner, T } from "@/ui";
import { factoryClient } from "../client";
import { when } from "../shared/format";
import { personLabel, Tag, TaskRef } from "../shared/ui";
import { useFactory } from "../store";
import { DiffText, LinkButton, Problem, Section } from "./parts";
import { change } from "./state";
import { ROLES } from "./team";
import styles from "./manage.module.css";

interface SkillsState {
  skills: Skill[] | null;
  error: string | null;
  /** The skill opened from the list. */
  open: string | null;
}

export const useSkills = create<SkillsState>(() => ({ skills: null, error: null, open: null }));

let turn = 0;
export async function loadSkills(): Promise<void> {
  const mine = ++turn;
  try {
    const skills = await factoryClient().skills();
    if (mine === turn) useSkills.setState({ skills, error: null });
  } catch (e) {
    if (mine === turn) useSkills.setState({ error: e instanceof Error ? e.message : String(e) });
  }
}

const apply = async (action: FactoryAction) => {
  await change(action);
  await loadSkills();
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
  return skill.roles.length === 0 ? tx("Everyone") : skill.roles.map((r) => tx(ROLES[r])).join(", ");
}

const ROLE_OPTIONS = (Object.keys(ROLES) as Role[]).map((value) => ({ value, label: ROLES[value] }));

const set = (skill: Skill, over: Partial<Pick<Skill, "enabled" | "byNameOnly" | "roles">>) => {
  const { enabled, byNameOnly, roles } = { ...skill, ...over };
  void apply({ type: "setSkill", skill: skill.id, enabled, byNameOnly, roles });
};

/** Taken up by itself, only when a message calls it, or not at all. */
function ModeSwitch({ skill }: { skill: Skill }) {
  const tx = useTx();
  const unusable = skill.unsupported.length > 0 && !skill.enabled;
  return (
    <Select
      aria-label={tx`Mode of ${skill.name}`}
      value={!skill.enabled ? "off" : skill.byNameOnly ? "slash" : "auto"}
      disabled={skill.collidesWith.length > 0 || unusable}
      options={[
        { value: "auto", label: "Auto" },
        { value: "slash", label: "Slash only" },
        { value: "off", label: "Off" },
      ]}
      onChange={(mode) =>
        set(skill, mode === "off" ? { enabled: false } : { enabled: true, byNameOnly: mode === "slash" })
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
          onChange={() => set(skill, { roles: [] })}
          label="Everyone on the team"
        />
        <CheckboxGroup
          aria-label={tx("Only these roles")}
          values={skill.roles}
          options={ROLE_OPTIONS}
          onChange={(roles) => set(skill, { roles })}
        />
      </Popup>
    </>
  );
}

function Conflict({ group }: { group: Skill[] }) {
  const tx = useTx();
  return (
    <div className={styles.box} data-warning="">
      <b className={styles.withIcon}>
        <Icon name="warning" size={14} />
        <span>{tx`${group.length} different skills are named “${group[0]!.name}”. Which one should the team use?`}</span>
      </b>
      {group.map((s) => (
        <div key={s.id} className={styles.conflict}>
          <code>{s.folder}</code>
          <span>{s.description}</span>
          <Button size="small" onClick={() => void apply({ type: "chooseSkill", name: s.name, skill: s.id })}>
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

function Row({ skill }: { skill: Skill }) {
  const tx = useTx();
  return (
    <li className={styles.skill}>
      <span className={styles.stack}>
        <span>
          <LinkButton onClick={() => useSkills.setState({ open: skill.id })}>{skill.name}</LinkButton>{" "}
          {skill.update !== null && <Tag tone="accent">Update to read</Tag>}
        </span>
        <span className={styles.muted}>{skill.description}</span>
        {skill.unsupported.map((u) => (
          <span key={u} className={`${styles.warning} ${styles.withIcon}`}>
            <Icon name="warning" size={12} />
            <span>{tx`No agent can use this skill: ${tx(u)}`}</span>
          </span>
        ))}
      </span>
      <code className={styles.muted}>{skill.folder}</code>
      <RoleSwitch skill={skill} />
      <ModeSwitch skill={skill} />
    </li>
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
                <TaskRef id={c.id} title={c.title} />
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
  const [busy, setBusy] = useState(false);
  const run = (action: FactoryAction) => {
    setBusy(true);
    void apply(action).finally(() => setBusy(false));
  };
  const numberOf = (digest: string) => versions.length - versions.findIndex((v) => v.digest === digest);
  return (
    <div className={styles.stackWide}>
      <div className={styles.answers}>
        <Button size="small" variant="ghost" icon="arrow-left" onClick={() => useSkills.setState({ open: null })}>
          All Skills
        </Button>
        <h3>{skill.name}</h3>
        <span className={styles.muted}>
          <code>{skill.folder}</code> · {tx`used by: ${usedBy(skill)}`}
        </span>
        <span className={styles.grow} />
        <RoleSwitch skill={skill} />
        <ModeSwitch skill={skill} />
      </div>
      <p>{skill.description}</p>
      {skill.unsupported.map((u) => (
        <Problem key={u}>{tx(u)}</Problem>
      ))}
      {skill.update !== null && (
        <Section
          title="A newer version waits for you"
          action={
            <Button
              size="small"
              variant="primary"
              disabled={busy}
              onClick={() => run({ type: "updateSkill", skill: skill.id })}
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
              disabled={busy}
              onClick={() => run({ type: "rollBackSkill", skill: skill.id, digest: before.digest })}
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
                <td className={styles.muted}>{tx(v.note)}</td>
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
            {skill.usedBy.map((id, i) => (
              <span key={id}>
                {i > 0 && ", "}
                <TaskRef id={id} />
              </span>
            ))}
          </p>
        )}
        {skill.uses.length > 0 && (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{tx("When")}</th>
                <th>{tx("Who")}</th>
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
                    <td>{personLabel(u.member)}</td>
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
    </div>
  );
}

/** Where the host looks, in its order (`ide-host` `factory/skills.rs`). */
const LOOKED = {
  project: [
    ".agents/skills",
    ".openidea/skills",
    ".claude/skills",
    ".github/skills",
    ".codex/skills",
    ".cursor/skills",
  ],
  personal: ["~/.agents/skills", "~/.claude/skills", "~/.copilot/skills", "~/.codex/skills", "~/.cursor/skills"],
} as const;

export function SkillsView({ factory }: { factory: FactorySnapshot }) {
  const tx = useTx();
  const { skills, error, open } = useSkills();
  const [find, setFind] = useState("");
  const read = useCallback(() => void loadSkills(), []);
  useEffect(read, [read, factory.revision]);
  if (!skills)
    return <EmptyState title={error ?? "Reading the skills…"}>{error === null && <Spinner size={14} />}</EmptyState>;
  const opened = skills.find((s) => s.id === open);
  if (opened) return <Detail skill={opened} />;
  const words = find.trim().toLowerCase();
  const match = (s: Skill) => !words || `${s.name} ${s.description}`.toLowerCase().includes(words);
  const list = (source: Skill["source"]) => skills.filter((s) => s.source === source && match(s));
  const group = (title: string, note: string, source: Skill["source"]) => {
    const items = list(source);
    return (
      <Section title={title} note={note}>
        {items.length > 0 ? (
          <ul className={styles.rows}>
            {items.map((s) => (
              <Row key={s.id} skill={s} />
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>{words ? tx("No skill matches") : tx("None")}</p>
        )}
        <p className={styles.muted}>{tx`Looked in ${LOOKED[source].join(", ")}`}</p>
      </Section>
    );
  };
  return (
    <div className={styles.stackWide}>
      <div className={styles.answers}>
        <SearchField value={find} onChange={setFind} placeholder={tx("Find a skill")} aria-label={tx("Find a skill")} />
        <span className={styles.grow} />
        <Button size="small" onClick={() => void executeAction("file.settings", "agents.skills")}>
          Install or Edit Skills…
        </Button>
      </div>
      {error && <Problem>{error}</Problem>}
      {conflicts(skills).map((g) => (
        <Conflict key={g[0]!.id} group={g} />
      ))}
      {group(factory.title, tx("shared by all worktrees of this project"), "project")}
      {group("Your library", tx("yours, on every project"), "personal")}
    </div>
  );
}
