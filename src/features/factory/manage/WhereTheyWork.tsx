/** On Team and delegation: how many of the team work in each repository, with which commands, and on what now. */
import { t, useTx } from "@/platform/i18n";
import type { FactorySnapshot, Role, RoleSetup } from "@/platform/ipc";
import { Icon, Select, tooltipAttrs } from "@/ui";
import type { RepositorySummary, WithRepositories } from "../shared/repositoryTypes";
import { joined } from "../setup/page/names";
import { atWorkIn } from "./limits";
import { GridTable, Problem } from "./parts";
import { keyTip, useRowKeys } from "./rowKeys";
import { ROLES, workedIn } from "./team";
import { draftFrom, mostAtOnce, type PlaceField, type Terms } from "./teamDraft";
import { Tasks, type Editing } from "./teamFields";
import styles from "./TeamPage.module.css";

const COLUMNS = "140px 66px 60px minmax(0, 1fr) minmax(0, 1fr) minmax(0, 1fr)";

/** Who does the same work in every repository, where there is one of them. */
const FOR_ALL: readonly Role[] = ["lead", "architect", "reviewer", "committer"];
const oneForAll = (team: readonly RoleSetup[]) =>
  FOR_ALL.filter((role) => team.some((r) => r.role === role && r.count === 1));

interface CountProps {
  field: PlaceField;
  repository: RepositorySummary;
  terms: Terms;
  /** How many this machine takes. */
  most: number;
  edit: Editing | null;
}

function Count({ field, repository: r, terms, most, edit }: CountProps) {
  const tx = useTx();
  const chosen = edit?.draft.places[r.id];
  // Home may take every place there is: its number is the one of its role, and is changed there.
  if (r.home || !edit || !chosen) {
    const count = r.home ? most : (terms.repositories.find(({ id }) => id === r.id)?.[field] ?? r.terms[field]);
    const tip =
      r.home && edit
        ? tx("As many as this machine takes. Change it in the table above.")
        : tx("At most, when there is room on this machine");
    return (
      <span role="cell" data-col={field} {...tooltipAttrs(tip, undefined, true)}>
        {count}
      </span>
    );
  }
  const counts = [...new Set([...Array.from({ length: most }, (_, i) => String(i + 1)), chosen[field]])];
  const label = field === "builders" ? tx`Builders at most in ${r.name}` : tx`Testers at most in ${r.name}`;
  return (
    <span role="cell" data-col={field} data-wrong={edit.read.places[r.id]?.[field] ? "" : undefined}>
      <Select
        aria-label={label}
        aria-description={edit.read.places[r.id]?.[field]}
        value={chosen[field]}
        options={counts.map((n) => ({ value: n, label: n, verbatim: true }))}
        onChange={(to) => edit.set({ places: { ...edit.draft.places, [r.id]: { ...chosen, [field]: to } } })}
      />
    </span>
  );
}

function Command({ col, name, command }: { col: string; name: string; command: string | null }) {
  const tx = useTx();
  return (
    <span role="cell" data-col={col}>
      <span className={styles.lead} aria-hidden="true">
        {tx(name)}
      </span>
      {command ? <code>{command}</code> : <span className={styles.muted}>{t("factory.team.noCommand")}</span>}
    </span>
  );
}

interface WhereProps {
  factory: FactorySnapshot & WithRepositories;
  terms: Terms;
  edit: Editing | null;
}

/** Nothing while home is the only repository the team works in. */
export function WhereTheyWork({ factory, terms, edit }: WhereProps) {
  const tx = useTx();
  const elsewhere = workedIn(factory);
  const home = (factory.repositories ?? []).filter((r) => r.home);
  const rows = [...home, ...elsewhere];
  const keys = useRowKeys(rows.map((r) => r.id));
  if (elsewhere.length === 0) return null;
  const roles = edit?.draft.roles ?? draftFrom(terms).roles;
  const most = { builders: mostAtOnce("builders", roles, terms), testers: mostAtOnce("testers", roles, terms) };
  const forAll = oneForAll(terms.team).map((role) => tx(ROLES[role]));
  const wrong = rows.flatMap((r) => Object.values(edit?.read.places[r.id] ?? {}));
  return (
    <section className={styles.where} aria-label={tx("Where they work")}>
      <header>
        <h2>{tx("Where they work")}</h2>
        <span className={styles.aside}>
          {forAll.length > 0 && `${tx`One ${joined(forAll)} for all.`} `}
          {tx("The counts above are for this machine, over all repositories.")}
        </span>
      </header>
      <GridTable
        label="Builders and Testers of each repository"
        columns={COLUMNS}
        names={["name", "builders", "testers", "build", "tests", "now"]}
        className={styles.places}
        head={["Repository", "Builders", "Testers", "Build", "Tests", "Now"]}
      >
        {rows.map((r) => {
          const { build, tests } = r.terms;
          const tasks = atWorkIn(factory, r.id);
          const tip = [r.name, build && `${tx("Build")}: ${build}`, tests && `${tx("Tests")}: ${tests}`];
          const count = { repository: r, terms, edit };
          return (
            <div key={r.id} role="row" {...keys(r.id)} {...keyTip(tip.filter(Boolean).join("\n"))}>
              <span role="cell" data-col="name" className={styles.role}>
                <span aria-hidden="true" data-home={r.home ? "" : undefined}>
                  <Icon name="repository" size={16} />
                </span>
                <b>{r.name}</b>
              </span>
              <Count field="builders" most={most.builders} {...count} />
              <Count field="testers" most={most.testers} {...count} />
              <Command col="build" name="Build" command={build} />
              <Command col="tests" name="Tests" command={tests} />
              <span role="cell" data-col="now">
                {tasks.length > 0 ? <Tasks ids={tasks} /> : t("factory.team.nothingNow")}
              </span>
            </div>
          );
        })}
      </GridTable>
      {wrong.map((text) => text && <Problem key={text}>{text}</Problem>)}
    </section>
  );
}
