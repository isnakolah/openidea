/**
 * The factory among the kinds of New Project: one sentence, then the Lead's few questions, each already answered.
 * The sentence is asked for in New Project or on Welcome; once the project is open the questions have a dialog here.
 */
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { executeAction } from "@/platform/actions";
import { choosePath } from "@/platform/choosePath";
import { useTx } from "@/platform/i18n";
import type { FactoryHost, FactoryKind, Setup } from "@/platform/ipc";
import { useProject } from "@/platform/project";
import { useRemote } from "@/platform/remote";
import { Icon, IconButton, SegmentedControl, Select, Spinner, T, type DialogButton } from "@/ui";
import { PaneDialog } from "@/workbench/newProject/holders";
import {
  PaneForm,
  PaneHead,
  PaneProblem,
  PaneRow,
  PlaceFields,
  usePaneFrame,
  usePaneHost,
  useSettled,
  type PaneFrame,
} from "@/workbench/newProject/Pane";
import { pathIn, setPlace, usePlace } from "@/workbench/newProject/place";
import { factoryClient } from "../client";
import { day, dollars } from "../shared/format";
import { worded } from "../shared/hostWords";
import {
  beginNewProject,
  changeForm,
  checkName,
  chooseLocation,
  closeNewProject,
  connectServer,
  createProject,
  keptWish,
  leaveForm,
  locationError,
  nameError,
  shownName,
  useNewProject,
} from "./newProject";
import { roleLine } from "./Review";
import { editSetup, isUnaccepted, startSetup, useSetup } from "./store";
import styles from "./setup.module.css";

const showKind = (kind: string) => void executeAction("file.newProject", { kind });

/** Goes on in the window of the project: the Lead starts, then asks. */
export function NewFactoryOverlay() {
  const open = useNewProject((s) => s.open && !s.hosted);
  return open ? (
    <PaneDialog onClose={closeNewProject} onShow={showKind}>
      <AfterOpening />
    </PaneDialog>
  ) : null;
}

/** The form in New Project and on Welcome. */
export function FactoryPane() {
  const host = usePaneHost();
  const { text } = host;
  const shown = useNewProject((s) => s.hosted);
  const place = usePlace();
  const began = useRef<string | null>(null);

  useEffect(() => {
    beginNewProject(text);
    began.current = text;
    const { location, name } = usePlace.getState();
    if (!useNewProject.getState().hosted) host.close();
    else if (!useNewProject.getState().made)
      changeForm({ ...(location !== null && { location }), ...(name !== null && { name }) });
    return leaveForm;
    // oxlint-disable-next-line react-hooks/exhaustive-deps -- it begins once; later text is taken over below
  }, []);
  // What is typed on Welcome, or sent to the open window.
  useEffect(() => {
    if (began.current === null || began.current === text) return;
    began.current = text;
    if (text && !useNewProject.getState().busy) changeForm({ idea: text });
  }, [text]);
  // The project went to another window, or the questions have a dialog of their own.
  const was = useRef(false);
  useEffect(() => {
    if (was.current && !shown) host.close();
    was.current = shown;
  }, [shown, host]);
  // What was entered for another kind.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) return void (first.current = false);
    const { busy, made } = useNewProject.getState();
    if (!busy && !made) changeForm({ name: place.name, ...(place.location !== null && { location: place.location }) });
  }, [place]);
  return <SentenceForm />;
}

const LEAD_DECIDES = "";
/** The typing stops for so long before the host is asked whether the folder is there. */
const LOOK_AFTER_MS = 250;

/** The kinds and the servers of this factory; without them the Lead picks the kind, and this computer is the place. */
function useOffered() {
  const [kinds, setKinds] = useState<FactoryKind[]>([]);
  const [hosts, setHosts] = useState<FactoryHost[]>([]);
  useEffect(() => {
    let live = true;
    void factoryClient()
      .kinds()
      .then((all) => live && setKinds(all), () => {});
    void factoryClient()
      .hosts()
      .then((all) => live && setHosts(all), () => {});
    return () => {
      live = false;
    };
  }, []);
  return { kinds, hosts };
}

function Sentence({ value, readOnly, onChange }: { value: string; readOnly: boolean; onChange: (to: string) => void }) {
  const id = useId();
  return (
    <div className={styles.field}>
      <label htmlFor={id}>
        <T>What do you want built?</T>
      </label>
      <textarea
        id={id}
        data-autofocus
        className={styles.sentence}
        value={value}
        readOnly={readOnly}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

const FACTORY = { title: "Factory Project", about: "A team of agents plans, builds and tests it." };

/** One sentence, and where the project goes. */
function SentenceForm() {
  const tx = useTx();
  const { show } = usePaneHost();
  const form = useNewProject();
  const { kinds, hosts } = useOffered();
  const idea = form.idea.trim();
  const working = form.busy !== null;
  const noFolder = locationError(form.location) !== null || (form.name !== null && nameError(form.name) !== null);
  // A window on a server makes the project there.
  const remote = useRemote((s) => s.session !== null);
  const servers = remote ? [] : hosts.filter((h) => h.kind === "server");
  /** Its folder is open, or on its way there: there is nothing left to choose about it. */
  const placed = form.server !== null || form.failed === "start" || form.busy === "start";

  const main: DialogButton =
    form.server !== null
      ? { id: "create", label: "Connect…", role: "default", disabled: !idea, onClick: () => connectServer(show) }
      : {
          id: "create",
          label: working ? "Creating…" : form.failed ? "Try Again" : "Continue",
          role: "default",
          busy: working,
          // A project that is open already needs no folder any more.
          disabled: !idea || (!working && form.failed !== "start" && noFolder),
          onClick: () => void createProject(),
        };
  usePaneFrame({
    buttons: [{ label: "Cancel", role: "cancel" }, main],
    note: form.busy ? tx(DOING[form.busy]) : tx("Next: a few questions, each already answered."),
    busy: working,
    // A sentence that is kept is there the next time.
    unsaved: !working && idea !== "" && idea !== keptWish()?.idea,
  });
  return (
    <PaneForm {...FACTORY}>
      <Sentence value={form.idea} readOnly={working} onChange={(to) => changeForm({ idea: to })} />
      <PaneRow label="Kind:">
        <Select
          aria-label="Kind"
          disabled={working}
          value={form.kind ?? LEAD_DECIDES}
          options={[
            { value: LEAD_DECIDES, label: "Let the Lead decide" },
            ...kinds.map((k) => ({ value: k.id, label: k.title })),
          ]}
          onChange={(kind) => changeForm({ kind: kind || null })}
        />
      </PaneRow>
      {!placed && <Folder />}
      {servers.length > 0 && !form.made && (
        <PaneRow label="Runs on:">
          <SegmentedControl
            aria-label="Runs on"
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
        </PaneRow>
      )}
      {form.problem && !form.problem.field && <PaneProblem>{form.problem.text}</PaneProblem>}
    </PaneForm>
  );
}

const DOING: Record<NonNullable<ReturnType<typeof useNewProject.getState>["busy"]>, string> = {
  folder: "Making the folder…",
  repository: "Making the Git repository…",
  open: "Opening the project…",
  start: "The Lead starts…",
};

/** The name follows the sentence until the person writes another; the parent folder is kept for the next project. */
function Folder() {
  const tx = useTx();
  const form = useNewProject();
  const { busy, problem } = form;
  /** Once it is ready to be opened, it stays where it is. */
  const settled = busy !== null || form.failed === "open";
  const location = form.location.trim();
  const name = shownName(form);
  // `name` is what the sentence, the kind or the person makes of it.
  useSettled(() => void checkName(), LOOK_AFTER_MS, [name, location]);

  const field = useRef<HTMLInputElement>(null);
  // Only when making the folder was refused: a look while typing takes no focus.
  const wasBusy = useRef(busy);
  useEffect(() => {
    if (wasBusy.current && !busy && problem?.field === "name") field.current?.focus();
    wasBusy.current = busy;
  }, [busy, problem]);

  const wrongName = form.name === null ? null : nameError(form.name);
  const error = wrongName
    ? { text: wrongName, field: "name" as const }
    : problem?.field
      ? { text: problem.text, field: problem.field }
      : null;
  const move = (to: string) => {
    changeForm({ location: to });
    setPlace({ location: to });
  };
  const browse = async () => {
    const chosen = await choosePath({
      directory: true,
      title: tx("Project Location"),
      defaultPath: location || undefined,
    });
    if (!chosen) return;
    move(chosen);
    chooseLocation(chosen);
  };
  const server = useRemote((s) => (s.session ? `${s.session.host}:` : ""));
  const path = `${server}${pathIn(location, name)}`;
  return (
    <PlaceFields
      nameRef={field}
      name={form.name ?? name}
      typed={form.name !== null}
      onName={(to) => {
        changeForm({ name: to });
        setPlace({ name: to });
      }}
      location={form.location}
      onLocation={move}
      onBrowse={() => void browse()}
      disabled={settled}
      error={error}
      hint={locationError(location) ?? (form.made ? tx`The folder is ${path}` : tx`An empty folder is made in ${path}`)}
    />
  );
}

/** Once the project is open: the start, the questions, and the sentence when it is to be another. */
function AfterOpening() {
  const { setup, busy: asking } = useSetup();
  const form = useNewProject();
  const [editing, setEditing] = useState(false);
  // While a project is being made, the window may still show the one before it.
  const review = isUnaccepted(setup) && setup.idea !== null && !form.busy && !form.failed && !form.made ? setup : null;
  if (!review) return <SentenceForm />;
  return editing ? (
    <OtherSentence review={review} asking={asking} onBack={() => setEditing(false)} />
  ) : (
    <Asked review={review} asking={asking} onEdit={() => setEditing(true)} />
  );
}

/** Another sentence for the project that is open: the Lead thinks again, and the questions are new ones. */
function OtherSentence({ review, asking, onBack }: { review: Setup; asking: boolean; onBack: () => void }) {
  const [idea, setIdea] = useState(review.idea ?? "");
  const said = idea.trim();
  const error = useSetup((s) => s.error);
  const area = useRef<HTMLDivElement>(null);
  useEffect(() => area.current?.querySelector("textarea")?.focus(), []);
  const changed = said !== review.idea;
  const ask = async () => {
    const started = await startSetup({ idea: said, kind: review.kind.id, sources: null, host: null });
    if (started) onBack();
  };
  usePaneFrame({
    buttons: [
      { label: "Back", role: "extra", onClick: onBack },
      { label: "Cancel", role: "cancel" },
      {
        id: "next",
        label: "Ask the Lead Again",
        role: "default",
        busy: asking,
        disabled: !said || !changed,
        onClick: () => void ask(),
      },
    ],
    unsaved: changed,
  });
  return (
    <PaneForm {...FACTORY}>
      <div ref={area}>
        <Sentence value={idea} readOnly={asking} onChange={setIdea} />
      </div>
      <span className={styles.muted}>
        <T>The Lead thinks it through again. The answers you gave belong to the earlier sentence.</T>
      </span>
      {error && <PaneProblem>{error}</PaneProblem>}
    </PaneForm>
  );
}

/** The questions, each already answered, beside what the factory assumed. */
function Asked({ review, asking, onEdit }: { review: Setup; asking: boolean; onEdit: () => void }) {
  const tx = useTx();
  const { kinds } = useOffered();
  const error = useSetup((s) => s.error);
  const n = review.questions.length;
  const frame: PaneFrame = {
    note: tx("Next is one review of the whole plan. Nothing is written until you accept it."),
    buttons: [
      { label: "Back", role: "extra", disabled: asking, onClick: onEdit },
      { label: "Cancel", role: "cancel" },
      {
        id: "next",
        label: "Review and start",
        role: "default",
        autoFocus: true,
        disabled: asking || review.reading,
        onClick: () => {
          closeNewProject();
          void executeAction("factory.setup.open");
        },
      },
    ],
  };
  usePaneFrame(frame);
  return (
    <div className={styles.asked}>
      <div>
        <PaneHead
          title={
            review.reading
              ? "The Lead is thinking it through"
              : n === 0
                ? "The Lead has no questions"
                : n === 1
                  ? "One question from the Lead"
                  : tx`${n} questions from the Lead`
          }
          about={
            review.reading
              ? tx("The questions appear here.")
              : n === 0
                ? tx("Look over what it assumed.")
                : tx("Each already has an answer. Change only what is wrong.")
          }
        />
        <div className={styles.said}>
          <span>{review.idea}</span>
          <IconButton icon="edit" title="Edit the Sentence" size="small" disabled={asking} onClick={onEdit} />
        </div>
        {review.reading ? <Spinner size={14} /> : <Questions setup={review} />}
        {error && <PaneProblem>{error}</PaneProblem>}
      </div>
      <Assumes setup={review} kinds={kinds} />
    </div>
  );
}

function Questions({ setup }: { setup: Setup }) {
  const busy = useSetup((s) => s.busy);
  return setup.questions.map((q, i) => (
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
  ));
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
      <Assume name="Runs on" value={host.kind === "server" ? host.name : tx("This computer")} />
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
              {root}
            </span>
          }
        />
      )}
    </section>
  );
}
