/** "New Factory Project": one sentence, then the Lead's few questions, each already answered. */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { choosePath } from "@/platform/choosePath";
import { useTx } from "@/platform/i18n";
import type { FactoryHost, FactoryKind, Setup } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import {
  Button,
  Dialog,
  Icon,
  IconButton,
  Input,
  SegmentedControl,
  Select,
  Spinner,
  T,
  tooltipAttrs,
  type DialogButton,
} from "@/ui";
import { factoryClient } from "../client";
import { day, dollars } from "../shared/format";
import { worded } from "../shared/hostWords";
import { Avatar } from "../shared/ui";
import {
  changeForm,
  checkName,
  chooseLocation,
  closeNewProject,
  connectServer,
  createProject,
  locationError,
  nameError,
  shownName,
  useNewProject,
} from "./newProject";
import { roleLine } from "./Review";
import { editSetup, isUnaccepted, startSetup, useSetup } from "./store";
import styles from "./setup.module.css";

export function NewFactoryOverlay() {
  const open = useNewProject((s) => s.open);
  return open ? <NewFactory /> : null;
}

const LEAD_DECIDES = "";
/** The typing stops for so long before the host is asked whether the folder is there. */
const LOOK_AFTER_MS = 250;

function NewFactory() {
  const form = useNewProject();
  const { setup, busy: asking, error } = useSetup();
  // While a project is being made, the window may still show the one before it.
  const review = isUnaccepted(setup) && setup.idea !== null && !form.busy && !form.failed && !form.made ? setup : null;
  const [kinds, setKinds] = useState<FactoryKind[]>([]);
  const [hosts, setHosts] = useState<FactoryHost[]>([]);
  useEffect(() => {
    // Without them the Lead picks the kind, and this computer is the only place offered.
    void factoryClient()
      .kinds()
      .then(setKinds, () => {});
    void factoryClient()
      .hosts()
      .then(setHosts, () => {});
  }, []);

  const idea = form.idea.trim();
  const again = review !== null && idea !== review.idea;
  const working = form.busy !== null;
  const noFolder = locationError(form.location) !== null || (form.name !== null && nameError(form.name) !== null);

  const main: DialogButton = review
    ? {
        label: "Review and start",
        role: "default",
        disabled: asking || review.reading || again,
        onClick: () => {
          closeNewProject();
          void executeAction("factory.setup.open");
        },
      }
    : form.server !== null
      ? { label: "Connect…", role: "default", disabled: !idea, onClick: () => void connectServer() }
      : {
          id: "create",
          label: working ? "Creating…" : form.failed ? "Try Again" : "Create",
          role: "default",
          busy: working,
          // A project that is open already needs no folder any more.
          disabled: !idea || (!working && form.failed !== "start" && noFolder),
          onClick: () => void createProject(),
        };
  const problem = review ? error : form.problem?.field ? null : form.problem?.text;
  return (
    <Dialog
      open
      title="New Factory Project"
      width={review ? 920 : 520}
      className={styles.newProject}
      onClose={closeNewProject}
      primaryEnter
      buttons={[{ label: "Cancel", role: "cancel" }, main]}
      footerStart={
        review && (
          <span className={styles.muted}>
            <T>Next is one review of the whole plan. Nothing is written until you accept it.</T>
          </span>
        )
      }
    >
      <div className={styles.dialog}>
        <div>
          <div className={styles.field}>
            <label htmlFor="factory-idea">
              <T>What do you want built?</T>
            </label>
            <textarea
              id="factory-idea"
              data-autofocus
              className={styles.idea}
              rows={3}
              value={form.idea}
              readOnly={working}
              onChange={(e) => changeForm({ idea: e.target.value })}
            />
            {again && (
              <div className={styles.answers}>
                <Button
                  size="small"
                  disabled={asking || !idea}
                  onClick={() => void startSetup({ idea, kind: review.kind.id, sources: null, host: null })}
                >
                  Ask the Lead Again
                </Button>
                <span className={styles.tiny}>
                  <T>The questions below belong to the earlier sentence.</T>
                </span>
              </div>
            )}
          </div>
          {review ? <Questions setup={review} /> : <Where hosts={hosts} kinds={kinds} />}
          {problem && (
            <div className={styles.problem} role="alert">
              <Icon name="error" size={16} />
              <span>{problem}</span>
            </div>
          )}
        </div>
        {review && <Assumes setup={review} kinds={kinds} />}
      </div>
    </Dialog>
  );
}

function Where({ hosts, kinds }: { hosts: FactoryHost[]; kinds: FactoryKind[] }) {
  const form = useNewProject();
  const working = form.busy !== null;
  // A window on a server makes the project there.
  const remote = useRemote((s) => s.session !== null);
  const servers = remote ? [] : hosts.filter((h) => h.kind === "server");
  return (
    <>
      <div className={styles.field}>
        <b>
          <T>What kind of software is it?</T>
        </b>
        <div>
          <Select
            aria-label="What kind of software is it?"
            disabled={working}
            value={form.kind ?? LEAD_DECIDES}
            options={[
              { value: LEAD_DECIDES, label: "Let the Lead decide" },
              ...kinds.map((k) => ({ value: k.id, label: k.title })),
            ]}
            onChange={(kind) => changeForm({ kind: kind || null })}
          />
        </div>
      </div>
      {servers.length > 0 && !form.made && (
        <div className={styles.field}>
          <b>
            <T>Where should it run?</T>
          </b>
          <div className={styles.answers}>
            <SegmentedControl
              aria-label="Where should it run?"
              disabled={working}
              value={form.server ?? ""}
              options={[
                { value: "", label: "This computer" },
                ...servers.map((h) => ({ value: h.name, label: h.name })),
              ]}
              onChange={(server) => changeForm({ server: server || null })}
            />
            <span className={styles.muted}>
              {form.server === null ? (
                <T>Works only while this computer is awake.</T>
              ) : (
                <T>Open an empty folder there. Your sentence is kept until then.</T>
              )}
            </span>
          </div>
        </div>
      )}
      {form.server === null && form.failed !== "start" && form.busy !== "start" && <Folder />}
    </>
  );
}

/** Where the folder goes, in one line; the name follows the sentence until the person writes another. */
function Folder() {
  const tx = useTx();
  const form = useNewProject();
  const { busy, problem } = form;
  /** Once it is ready to be opened, it stays where it is. */
  const settled = busy !== null || form.failed === "open";
  const location = form.location.trim();
  const name = shownName(form);
  const [renaming, setRenaming] = useState(false);
  /** The name when the field was opened, for Escape. */
  const before = useRef<string | null>(null);
  const field = useRef<HTMLInputElement>(null);
  const pencil = useRef<HTMLButtonElement>(null);
  const toPencil = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => void checkName(), LOOK_AFTER_MS);
    return () => clearTimeout(timer);
    // `name` is what the sentence, the kind or the person makes of it.
  }, [name, location]);

  const wrongName = form.name === null ? null : nameError(form.name);
  const said = wrongName ?? (problem?.field ? problem.text : null);
  const inField = renaming || wrongName !== null || problem?.field === "name";
  // Only when making the folder was refused: a look while typing takes no focus.
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy && problem?.field === "name") field.current?.focus();
    wasBusy.current = busy;
  }, [busy, problem]);
  useEffect(() => {
    if (renaming) field.current?.select();
    else if (toPencil.current) pencil.current?.focus();
    toPencil.current = false;
  }, [renaming]);

  const browse = async () => {
    const chosen = await choosePath({
      directory: true,
      title: tx("Project Location"),
      defaultPath: location || undefined,
    });
    if (chosen) chooseLocation(chosen);
  };
  const separator = location.includes("\\") && !location.includes("/") ? "\\" : "/";
  const parent = location.replace(/[/\\]+$/, "");
  const at = Math.max(parent.lastIndexOf("/"), parent.lastIndexOf("\\"));
  const server = useRemote((s) => (s.session ? `${s.session.host}:` : ""));
  const path = `${server}${parent}${separator}${name}`;
  return (
    <div className={styles.field}>
      <b>
        <T>Folder</T>
      </b>
      <div className={styles.place}>
        {!location ? (
          <span className={styles.path}>
            <T>Choose where the folder goes</T>
          </span>
        ) : (
          <span className={styles.path} {...tooltipAttrs(path, undefined, true)}>
            <span>
              {server}
              {parent.slice(0, at)}
            </span>
            <span>
              {parent.slice(at)}
              {separator}
              {!inField && name}
            </span>
          </span>
        )}
        {inField ? (
          <Input
            ref={field}
            autoFocus={renaming}
            aria-label="Folder name"
            className={styles.name}
            maxLength={100}
            invalid={said !== null}
            readOnly={settled}
            value={form.name ?? name}
            onChange={(e) => changeForm({ name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key !== "Escape" || !renaming) return;
              e.preventDefault();
              e.stopPropagation();
              changeForm({ name: before.current });
              toPencil.current = true;
              setRenaming(false);
            }}
            onBlur={() => {
              // Left empty, the name follows the sentence again.
              if (form.name !== null && !form.name.trim()) changeForm({ name: null });
              setRenaming(false);
            }}
          />
        ) : (
          location && (
            <IconButton
              ref={pencil}
              icon="edit"
              title="Rename"
              size="small"
              disabled={settled}
              onClick={() => {
                before.current = form.name;
                setRenaming(true);
              }}
            />
          )
        )}
        <IconButton
          icon="folder-open"
          title="Choose Folder…"
          size="small"
          disabled={settled}
          onClick={() => void browse()}
        />
      </div>
      {said && (
        <span className={styles.wrong} role="alert">
          {said}
        </span>
      )}
    </div>
  );
}

function Questions({ setup }: { setup: Setup }) {
  const tx = useTx();
  const busy = useSetup((s) => s.busy);
  if (setup.reading)
    return (
      <div className={styles.who}>
        <Spinner size={14} />
        <span className={styles.muted}>
          <T>The Lead is thinking it through. The questions appear here.</T>
        </span>
      </div>
    );
  const n = setup.questions.length;
  return (
    <>
      <div className={styles.who}>
        <Avatar name="Lead" />
        <span className={styles.muted}>
          {n === 0 ? (
            <T>The Lead has no questions. What it assumed is on the right.</T>
          ) : (
            <>
              <b className={styles.strong}>
                {n === 1 ? tx("One question from the Lead.") : tx`${n} questions from the Lead.`}
              </b>{" "}
              <T>Each already has an answer. Change only what is wrong.</T>
            </>
          )}
        </span>
      </div>
      {setup.questions.map((q, i) => (
        <div key={q.id} className={styles.new}>
          <div>
            <i>{i + 1}</i>
            <b>{worded(q.question)}</b>
          </div>
          <div>
            <SegmentedControl
              aria-label={worded(q.question)}
              value={String(q.answer)}
              options={q.options.map((label, at) => ({ value: String(at), label: worded(label) }))}
              disabled={busy}
              onChange={(v) => void editSetup({ type: "answer", question: q.id, option: Number(v) })}
            />
            {q.note && <span className={styles.muted}>{worded(q.note)}</span>}
          </div>
        </div>
      ))}
    </>
  );
}

function Assume({
  name,
  value,
  sub,
  onChange,
}: {
  name: string;
  value: ReactNode;
  sub?: string;
  onChange?: () => void;
}) {
  const tx = useTx();
  const text = (
    <>
      <span>{tx(name)}</span>
      <span>
        {value}
        {sub && <small>{sub}</small>}
      </span>
    </>
  );
  return onChange ? (
    <button type="button" className={styles.assume} onClick={onChange}>
      {text}
      <Icon name="chevron-down" size={12} />
    </button>
  ) : (
    <div className={styles.assume}>{text}</div>
  );
}

function Assumes({ setup, kinds }: { setup: Setup; kinds: FactoryKind[] }) {
  const tx = useTx();
  const root = useProject((s) => s.project?.root);
  const busy = useSetup((s) => s.busy);
  const { limits, team, host, plan } = setup;
  /** The review page has the editor of each; this box shows what they start from. */
  const change = () => {
    closeNewProject();
    void executeAction("factory.setup.open");
  };
  const always = team.filter((r) => ["lead", "builder", "tester"].includes(r.role));
  const others = team.filter((r) => !always.includes(r));
  const amount = (n: number | null, text: (n: number) => string) => (n === null ? tx("No limit") : text(n));
  return (
    <section className={styles.assumes} aria-label={tx("What the factory will assume")}>
      <h3>
        <T>What the factory will assume</T>
      </h3>
      <Assume
        name="Kind"
        value={
          kinds.length > 1 ? (
            <Select
              variant="ghost"
              aria-label="Kind"
              disabled={busy}
              value={setup.kind.id}
              options={kinds.map((k) => ({ value: k.id, label: k.title }))}
              onChange={(kind) => void editSetup({ type: "setKind", kind })}
            />
          ) : (
            tx(setup.kind.title)
          )
        }
      />
      <Assume name="First outcome" value={plan.firstWorking || plan.outcome} onChange={change} />
      <Assume
        name="Team"
        value={always.map(roleLine).join(", ")}
        sub={others.length ? tx`${others.map(roleLine).join(", ")} join when needed` : undefined}
        onChange={change}
      />
      <Assume name="Spend" value={amount(limits.spendUsd, (n) => tx`Up to ${dollars(n)}`)} onChange={change} />
      <Assume
        name="Memory, disk"
        value={
          limits.memoryGb !== null && limits.diskGb !== null
            ? tx`Up to ${limits.memoryGb} GB, ${limits.diskGb} GB`
            : [limits.memoryGb, limits.diskGb].map((n) => amount(n, (g) => tx`Up to ${g} GB`)).join(", ")
        }
        onChange={change}
      />
      <Assume
        name="Review date"
        value={limits.reviewMs === null ? tx("None") : day(limits.reviewMs)}
        sub={limits.reviewMs === null ? undefined : tx("The work stops there until you renew it")}
        onChange={change}
      />
      {root && (
        <Assume
          name="Folder"
          value={
            <span className={styles.mono}>
              {host.kind === "server" ? `${host.name}:` : ""}
              {root}
            </span>
          }
        />
      )}
    </section>
  );
}
