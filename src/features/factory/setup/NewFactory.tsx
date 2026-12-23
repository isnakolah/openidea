/** "New Factory Project": one sentence, then the Lead's few questions, each already answered. */
import { useEffect, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { choosePath } from "@/platform/choosePath";
import { useTx } from "@/platform/i18n";
import type { FactoryHost, FactoryKind, Setup } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { Button, Dialog, Icon, Input, SegmentedControl, Select, Spinner, T, type DialogButton } from "@/ui";
import { factoryClient } from "../client";
import { day, dollars } from "../shared/format";
import { worded } from "../shared/hostWords";
import { Avatar } from "../shared/ui";
import {
  closeNewProject,
  connectServer,
  continueWish,
  locationError,
  nameError,
  openProject,
  suggestName,
  useNewProject,
} from "./newProject";
import { roleLine } from "./Review";
import { editSetup, startSetup, useSetup } from "./store";
import styles from "./setup.module.css";

export function NewFactoryOverlay() {
  const open = useNewProject((s) => s.open);
  return open ? <NewFactory /> : null;
}

const LEAD_DECIDES = "";

function NewFactory() {
  const form = useNewProject();
  const { setup, busy, error } = useSetup();
  const review = setup && setup.idea !== null ? setup : null;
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
  // The folder is open, but the Lead could not be asked yet.
  const waiting = !review && error !== null;
  const name = form.name || suggestName(idea);
  const here = form.server === null && !review && !waiting;
  // Said only once there is a sentence: an empty form is not a mistake.
  const wrong = here && idea ? (nameError(name) ?? locationError(form.location)) : null;

  const main: DialogButton = review
    ? {
        label: "Review and start",
        role: "default",
        disabled: busy || review.reading || again,
        onClick: () => {
          useSetup.setState({ step: "review" });
          closeNewProject();
          void executeAction("factory.setup.open");
        },
      }
    : waiting
      ? { label: "Try Again", role: "default", disabled: busy, onClick: () => void continueWish() }
      : form.server !== null
        ? { label: "Connect…", role: "default", disabled: !idea, onClick: () => void connectServer() }
        : {
            label: "Continue",
            role: "default",
            disabled: !idea || form.busy || wrong !== null,
            onClick: () => void openProject(),
          };
  const problem = form.error ?? wrong ?? (review || waiting ? error : null);
  return (
    <Dialog
      open
      title="New Factory Project"
      width={review ? 920 : 680}
      onClose={closeNewProject}
      primaryEnter
      buttons={[{ label: "Cancel", role: "cancel" }, main]}
      footerStart={
        problem ? (
          <span className={styles.error} role="alert">
            {problem}
          </span>
        ) : (
          <span className={styles.muted}>
            {review ? (
              <T>Next is one review of the whole plan. Nothing is written until you accept it.</T>
            ) : form.server !== null ? (
              <T>Open an empty folder there. Your sentence is kept until then.</T>
            ) : (
              <T>An empty folder is made now. Nothing is written into it until you accept the review.</T>
            )}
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
              onChange={(e) => useNewProject.setState({ idea: e.target.value })}
            />
            {again && (
              <div className={styles.answers}>
                <Button
                  size="small"
                  disabled={busy || !idea}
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
          {review ? <Questions setup={review} /> : <Where hosts={hosts} kinds={kinds} name={name} />}
        </div>
        {review && <Assumes setup={review} kinds={kinds} />}
      </div>
    </Dialog>
  );
}

function Where({ hosts, kinds, name }: { hosts: FactoryHost[]; kinds: FactoryKind[]; name: string }) {
  const tx = useTx();
  const form = useNewProject();
  const servers = hosts.filter((h) => h.kind === "server");
  const browse = async () => {
    const location = await choosePath({
      directory: true,
      title: tx("Project Location"),
      defaultPath: form.location || undefined,
    });
    if (location) useNewProject.setState({ location });
  };
  return (
    <>
      <div className={styles.field}>
        <b>
          <T>What kind of software is it?</T>
        </b>
        <div>
          <Select
            aria-label="What kind of software is it?"
            value={form.kind ?? LEAD_DECIDES}
            options={[
              { value: LEAD_DECIDES, label: "Let the Lead decide" },
              ...kinds.map((k) => ({ value: k.id, label: k.title })),
            ]}
            onChange={(kind) => useNewProject.setState({ kind: kind || null })}
          />
        </div>
      </div>
      {servers.length > 0 && (
        <div className={styles.field}>
          <b>
            <T>Where should it run?</T>
          </b>
          <div className={styles.answers}>
            <SegmentedControl
              aria-label="Where should it run?"
              value={form.server ?? ""}
              options={[
                { value: "", label: "This computer" },
                ...servers.map((h) => ({ value: h.name, label: h.name })),
              ]}
              onChange={(server) => useNewProject.setState({ server: server || null })}
            />
            <span className={styles.muted}>
              {form.server === null ? (
                <T>Works only while this computer is awake.</T>
              ) : (
                <T>Work goes on while this computer sleeps.</T>
              )}
            </span>
          </div>
        </div>
      )}
      {form.server === null && (
        <div className={styles.field}>
          <b>
            <T>Folder</T>
          </b>
          <div className={styles.folder}>
            <Input
              aria-label="Name"
              value={form.name || name}
              onChange={(e) => useNewProject.setState({ name: e.target.value })}
            />
            <Input
              aria-label="Location"
              mono
              value={form.location}
              placeholder={tx("Choose where the folder goes")}
              onChange={(e) => useNewProject.setState({ location: e.target.value })}
            />
            <Button onClick={() => void browse()}>Browse…</Button>
          </div>
        </div>
      )}
    </>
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
    useSetup.setState({ step: "review" });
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
