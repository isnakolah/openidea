/** Every limit in one table: who takes how much of it, and the limit itself, which is a field while it is edited. */
import { useId } from "react";
import clsx from "clsx";
import { useTx } from "@/platform/i18n";
import type { FactorySnapshot } from "@/platform/ipc";
import { CountText, Input, Select, tooltipAttrs } from "@/ui";
import { useNow } from "../shared/format";
import { limitRows, type LimitField, type LimitRow } from "./limitRows";
import type { LimitsDraft, ReadLimits } from "./limits";
import { GridTable } from "./parts";
import { keyTip, useRowKeys } from "./rowKeys";
import { UseBar } from "./UseBar";
import styles from "./LimitsTable.module.css";

export interface LimitsEdit {
  draft: LimitsDraft;
  errors: ReadLimits["errors"];
  /** What the new limits do at once, or why they were not saved. */
  effects: readonly string[];
  type: (field: LimitField, value: string) => void;
}

const COLUMNS = "minmax(120px, 200px) minmax(56px, 1fr) 68px 32px 64px 60px 72px 112px";

const FIELDS: Record<LimitField, { label: string; unit: string }> = {
  cpuCores: { label: "Limit of the processor, in cores", unit: "cores" },
  memoryGb: { label: "Limit of memory, in GB", unit: "GB" },
  diskGb: { label: "Limit of the disk, in GB", unit: "GB" },
  spendUsd: { label: "Limit of the spend, in dollars", unit: "$ in all" },
  builders: { label: "Builders at once", unit: "" },
  testers: { label: "Testers at once", unit: "" },
  quickTokens: { label: "Tokens for a quick task, in thousands", unit: "k tokens" },
};

/** The menu ends at five; a team that is larger already keeps its number. */
const counts = (now: string) => [...new Set(["1", "2", "3", "4", "5", now])].sort((a, b) => Number(a) - Number(b));

interface LimitInputProps {
  row: LimitRow;
  field: LimitField;
  edit: LimitsEdit;
  errorId: string;
}

function LimitInput({ row, field, edit, errorId }: LimitInputProps) {
  const tx = useTx();
  const { label, unit } = FIELDS[field];
  const value = edit.draft[field];
  const error = edit.errors[field];
  const quick = field === "quickTokens";
  return (
    <span className={styles.edit}>
      {field === "builders" || field === "testers" ? (
        <Select
          className={styles.pick}
          value={value}
          options={counts(value).map((n) => ({ value: n, label: n, verbatim: true }))}
          aria-label={`${tx(label)}: ${value}`}
          onChange={(n) => edit.type(field, n)}
        />
      ) : (
        <Input
          className={styles.input}
          inputMode={quick ? "numeric" : "decimal"}
          placeholder={quick ? undefined : "None"}
          aria-label={label}
          aria-describedby={error === undefined ? undefined : errorId}
          invalid={error !== undefined}
          value={value}
          onChange={(e) => edit.type(field, e.target.value)}
          {...keyTip(
            error ??
              (quick ? tx("A quick task that needs more asks you.") : tx`${row.used} in use. Empty means no limit`),
          )}
        />
      )}
      <span className={styles.unit}>{tx(unit)}</span>
    </span>
  );
}

const Num = ({ col, children, strong }: { col: string; children: string; strong?: boolean }) => (
  <span role="cell" data-col={col} data-end="" className={strong ? styles.strong : styles.number}>
    {children && <CountText value={children} />}
  </span>
);

/** All a row says, also what a narrow table has no column for. */
const wholeOf = ({ tip, note, sub, field, limit }: LimitRow): string =>
  // When a plan starts again stands in the column of the limits, and its tooltip leaves it out.
  [tip, note, sub, field === null && limit].filter(Boolean).join("\n");

interface RowProps {
  row: LimitRow;
  edit: LimitsEdit | null;
  errorId: string;
  wholeId: string;
  keys: ReturnType<ReturnType<typeof useRowKeys>>;
}

function Row({ row, edit, errorId, wholeId, keys }: RowProps) {
  const { bar, field } = row;
  return (
    <div
      role="row"
      data-limit={row.id}
      data-first={row.first ? "" : undefined}
      data-tone={row.tone}
      aria-describedby={wholeId}
      {...keys}
      {...tooltipAttrs(row.tip, undefined, true)}
    >
      <span role="cell" data-col="name" className={styles.name}>
        <span>{row.name}</span>
        {row.note && (
          <span className={styles.note} data-note="">
            {row.note}
          </span>
        )}
        {row.sub && <span className={styles.sub}>{row.sub}</span>}
      </span>
      <span role="cell" data-col="use" className={styles.use}>
        {bar && <UseBar {...bar} pace={field === null} tone={row.tone} />}
      </span>
      <Num col="used" strong>
        {row.used}
      </Num>
      <Num col="ide">{row.ide}</Num>
      <Num col="project">{row.project}</Num>
      <Num col="reserved">{row.reserved}</Num>
      <Num col="peak">{row.peak}</Num>
      <span role="cell" data-col="limit" data-end="" className={clsx(styles.limit, row.quiet && styles.quiet)}>
        {edit && field ? (
          <LimitInput row={row} field={field} edit={edit} errorId={errorId} />
        ) : (
          row.limit && <CountText value={row.limit} />
        )}
      </span>
    </div>
  );
}

const LEGEND = [
  { of: styles.ofIde, name: "IDE", tip: "The IDE itself: editor, language servers and agents" },
  { of: styles.ofProject, name: null, tip: "The project being built: its builds, tests and what runs" },
  { of: styles.ofHeld, name: "reserved", tip: "Held for work that has started" },
  { of: styles.ofPeak, name: "peak", tip: "The peak today, or the even pace of a plan" },
];

function Legend({ project }: { project: string }) {
  const tx = useTx();
  const keys = useRowKeys(
    LEGEND.map((l) => l.tip),
    true,
  );
  return (
    <div role="list" data-rows="" aria-label={tx("What the bars show")} className={styles.legend}>
      {LEGEND.map(({ of, name, tip }) => (
        <span key={tip} role="listitem" {...keys(tip)} {...keyTip(tx(tip))}>
          <i className={of} aria-hidden="true" />
          <span>{name === null ? project : tx(name)}</span>
        </span>
      ))}
    </div>
  );
}

/** Its own width decides which columns it has: the page and the settings differ. */
export function LimitsTable({ factory, edit = null }: { factory: FactorySnapshot; edit?: LimitsEdit | null }) {
  const tx = useTx();
  const errorId = useId();
  const wholeId = useId();
  const { title } = factory;
  const rows = limitRows(factory, useNow());
  const keys = useRowKeys(rows.map((row) => row.id));
  const end = (text: string) => (
    <span key={text} data-end="">
      {tx(text)}
    </span>
  );
  const problems = edit ? [...new Set(Object.values(edit.errors))] : [];
  return (
    <div className={styles.limits}>
      <GridTable
        label="What is in use"
        className={styles.table}
        columns={COLUMNS}
        names={["name", "use", "used", "ide", "project", "reserved", "peak", "limit"]}
        head={[
          "In use now",
          "",
          end("In use"),
          <span key="ide" data-end="">
            IDE
          </span>,
          <span key="project" data-end="" {...tooltipAttrs(title, undefined, true)}>
            {title}
          </span>,
          end("Reserved"),
          end("Peak today"),
          end("Limit"),
        ]}
      >
        {rows.map((row) => (
          <Row
            key={row.id}
            row={row}
            edit={edit}
            errorId={errorId}
            wholeId={`${wholeId}-${row.id}`}
            keys={keys(row.id)}
          />
        ))}
      </GridTable>
      <div hidden>
        {rows.map((row) => (
          <span key={row.id} id={`${wholeId}-${row.id}`}>
            {wholeOf(row)}
          </span>
        ))}
      </div>
      {problems.length > 0 && (
        <p id={errorId} role="alert" className={styles.problem}>
          {problems.join(" · ")}
        </p>
      )}
      {edit?.effects.map((line) => (
        <p key={line} role="status" className={styles.effect}>
          {line}
        </p>
      ))}
      <Legend project={title} />
    </div>
  );
}
