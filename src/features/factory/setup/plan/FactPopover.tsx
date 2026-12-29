/** Where a fact about the project came from, and how it is put right. */
import { useState } from "react";
import { executeAction } from "@/platform/actions";
import { choosePath } from "@/platform/choosePath";
import { t, tx, useTx } from "@/platform/i18n";
import type { FollowedFile, Setup, SetupCommand, SetupFacts, TriedCommand } from "@/platform/ipc";
import { notifications } from "@/workbench/contributions";
import { worded } from "../../shared/hostWords";
import { isLeftOut, TRACKERS } from "../../shared/trackers";
import { branchesSaid, finishOf, leftFolders } from "../page/factList";
import { WorkflowDialog } from "../page/WorkflowDialog";
import { either, listed, seconds, useProjectName } from "../page/names";
import { addsSite, isUnaccepted, startSetup, teamCards, type FactId } from "../store";
import { askFirst, change, sentence, takeOff, tell, tryOut } from "./corrections";
import { PlanPopover, type PlanAct, type PlanRow } from "./PlanPopover";

interface FactProps {
  setup: Setup;
  anchor: HTMLElement;
  onClose: () => void;
}

/** The card for tests that fail before anybody changed anything. */
const REPAIR = "repair:tests";

const NOT_TRIED: TriedCommand = {
  command: null,
  from: null,
  state: "notTried",
  ms: null,
  passed: null,
  total: null,
  failing: [],
  missing: null,
  note: null,
};

const TITLES: Record<SetupCommand, string> = { build: "Build", tests: "Tests" };
const FIELDS: Record<SetupCommand, string> = { build: "Build command", tests: "Test command" };

/** How many tests fail; 0 when only that some do is known. */
const failingOf = ({ passed, total, failing }: TriedCommand): number =>
  Math.max(failing.length, passed !== null && total !== null ? total - passed : 0);

function failTitle(which: SetupCommand, tried: TriedCommand, branch: string): string {
  if (which === "build") return tx`${branch} does not build`;
  const count = failingOf(tried);
  if (!count) return tx`Tests fail on ${branch}`;
  return tried.total === null
    ? t("factory.found.testsFail", { count, branch })
    : t("factory.found.testsFailOf", { count, total: tried.total, branch });
}

function resultRow(which: SetupCommand, { state, passed, ms }: TriedCommand, branch: string): PlanRow | null {
  if (state === "trying") return { id: "trying", icon: "hourglass", text: tx`Trying it in a copy of ${branch}` };
  if (state !== "passed") return null;
  const text =
    which === "build"
      ? tx`Built in a copy of ${branch}`
      : passed === null
        ? tx`The tests pass in a copy of ${branch}`
        : t("factory.found.testsPass", { count: passed, branch });
  return { id: "result", icon: "check", tone: "ok", text, meta: ms === null ? null : seconds(ms) };
}

/** A command the project is built or tested with, and what came of it in a copy. */
function Command({ setup, which, anchor, onClose }: FactProps & { which: SetupCommand }) {
  const tx = useTx();
  const tried = setup.facts?.[which] ?? NOT_TRIED;
  const { command, from, state, failing, note } = tried;
  const [line, setLine] = useState(command ?? "");
  const { branch } = setup.delegation;
  const fixed = !isUnaccepted(setup);
  const trying = state === "trying";
  const failed = state === "failed";
  const repair = which === "tests" && failed && !fixed ? teamCards(setup).findIndex((f) => f.id === REPAIR) : -1;

  const tryIt = async () => {
    const wanted = line.trim();
    if (!wanted || trying) return;
    onClose();
    if (wanted === command || (await change({ type: "command", which, line: wanted }))) await tryOut([which]);
  };

  const result = resultRow(which, tried, branch);
  const rows: PlanRow[] = [
    ...(fixed && command ? [{ id: "command", icon: "terminal", text: command, code: true } as const] : []),
    ...(from ? [{ id: "from", icon: "file", text: tx`From ${from}` } as const] : []),
    ...failing.map(({ name, why }, i): PlanRow => ({
      id: `${name}:${i}`,
      icon: "test-failed",
      text: name,
      code: true,
      meta: why,
      tone: "bad",
    })),
    ...(result ? [result] : []),
  ];

  let say: string | null = null;
  if (failed && which === "build") say = tx("Nothing counts as checked until it builds.");
  else if (failed) {
    const before = tx("They failed before anybody changed anything, so no task is blamed for them.");
    const plan =
      repair === 0
        ? tx("Repairing them is first in the plan.")
        : repair > 0
          ? tx("Repairing them is in the plan.")
          : null;
    say = plan ? `${before} ${plan}` : before;
  } else if (!command)
    say =
      which === "tests"
        ? tx(
            "No test project and no test command were found. The team tries its work out by hand and adds tests on the way.",
          )
        : tx("No command to build it was found. Write the one you use.");
  // One sentence of the host; more lines are the end of what the command printed.
  const isLog = failed || !!note?.includes("\n");
  if (state === "canNotRun" && note && !isLog) say = sentence(worded(note));

  const acts: PlanAct[] = fixed
    ? []
    : [
        {
          label: failed ? "Try Again" : "Try It",
          plain: failed,
          disabled: trying || !line.trim(),
          run: () => void tryIt(),
        },
      ];
  if (repair >= 0)
    acts.push({
      label: "Leave Them",
      plain: true,
      run: () => {
        const card = setup.found.find((f) => f.id === REPAIR)!;
        onClose();
        void takeOff(card);
      },
    });
  return (
    <PlanPopover
      title={failed ? failTitle(which, tried, branch) : tx(TITLES[which])}
      anchor={anchor}
      say={say}
      field={fixed ? null : { label: tx(FIELDS[which]), value: line, onChange: setLine, onEnter: () => void tryIt() }}
      rows={rows}
      log={isLog ? note : null}
      acts={acts}
      onClose={onClose}
    />
  );
}

/** A tool the build or the tests need is not on this computer. */
function Missing({ facts, tool, anchor, onClose }: Omit<FactProps, "setup"> & { facts: SetupFacts; tool: MissingOne }) {
  const tx = useTx();
  const [line, setLine] = useState(tool.install ?? "");
  const both = (["build", "tests"] as const).filter((which) => facts[which].command !== null);
  const install = () => {
    const command = line.trim();
    if (!command) return;
    onClose();
    void executeAction("terminal.runLines", { lines: [command], name: tx`Install ${tool.name}` });
    // Only the person sees when it is done.
    askToTry(both);
  };
  return (
    <PlanPopover
      title={tx`${tool.name} is missing`}
      anchor={anchor}
      say={`${sentence(worded(tool.said))} ${tx(
        "The team can plan and write, but nothing counts as checked until this runs.",
      )}`}
      field={{ label: tx("Command that installs it"), value: line, onChange: setLine, onEnter: install }}
      rows={[{ id: "terminal", icon: "run", text: tx("Runs once, in a terminal you can watch") }]}
      acts={[
        { label: "Install", disabled: !line.trim(), run: install },
        { label: "Not Now", plain: true, run: onClose },
      ]}
      onClose={onClose}
    />
  );
}

type MissingOne = NonNullable<TriedCommand["missing"]>;

function askToTry(which: SetupCommand[]) {
  notifications().notify({
    level: "info",
    title: tx("It is being installed in the terminal. Try again when it is done."),
    userInitiated: true,
    system: false,
    key: "factory.setup.install",
    sticky: true,
    actions: [{ label: tx("Try Again"), run: () => void tryOut(which) }],
  });
}

function Runs({ setup, anchor, onClose }: FactProps) {
  const tx = useTx();
  const runs = setup.facts?.runs ?? [];
  return (
    <PlanPopover
      title={tx("Run")}
      anchor={anchor}
      say={
        runs.length
          ? tx("Your run configurations. The team starts them on ports of its own.")
          : tx("There is no run configuration yet. With one, the team can start what it builds.")
      }
      rows={runs.map((name) => ({ id: name, icon: "run", text: name }))}
      acts={[
        {
          label: "Edit Configurations…",
          plain: true,
          run: () => {
            onClose();
            void executeAction("run.editConfigs");
          },
        },
      ]}
      onClose={onClose}
    />
  );
}

function OnlyYou({ setup, anchor, onClose }: FactProps) {
  const tx = useTx();
  const [path, setPath] = useState("");
  const { delegation } = setup;
  const paths = delegation.protected;
  const fixed = !isUnaccepted(setup);
  const add = async () => {
    const wanted = path.trim();
    if (!wanted) return;
    if (paths.includes(wanted) || (await askFirst(wanted, true))) setPath("");
  };
  const leave = async (gone: string) => {
    if (await askFirst(gone, false)) tell(tx`The team may change ${gone}.`, () => void askFirst(gone, true));
  };
  const always = delegation.alwaysAsk.map((what) => worded(what));
  return (
    <PlanPopover
      title={tx("Only you")}
      anchor={anchor}
      say={tx("The team asks you before it changes anything here.")}
      field={
        fixed ? null : { label: tx("Add a folder or file"), value: path, onChange: setPath, onEnter: () => void add() }
      }
      rows={[
        ...paths.map((p): PlanRow => ({
          id: p,
          icon: "lock",
          text: p,
          code: true,
          ...(!fixed && { off: { tip: tx`The team may change ${p}`, run: () => void leave(p) } }),
        })),
        ...(always.length ? [{ id: "always", icon: "lock", text: listed(always), meta: tx("always") } as const] : []),
      ]}
      acts={fixed ? [] : [{ label: "Add", plain: true, disabled: !path.trim(), run: () => void add() }]}
      onClose={onClose}
    />
  );
}

function followMeta({ skill, lines, items }: FollowedFile): string | null {
  if (skill) return tx("skill");
  if (items !== null) return t("factory.found.documents", { count: items });
  return lines === null ? null : t("factory.found.lines", { count: lines });
}

function Follows({ setup, anchor, onClose }: FactProps) {
  const tx = useTx();
  const files = setup.facts?.follows ?? [];
  const fixed = !isUnaccepted(setup);
  const add = async () => {
    onClose();
    const path = await choosePath({ directory: false, allowDirectory: true, title: tx("Follow a File") });
    if (path) await change({ type: "follow", path, on: true });
  };
  const leave = async ({ path }: FollowedFile) => {
    if (await change({ type: "follow", path, on: false }))
      tell(tx`The team no longer follows ${path}.`, () => void change({ type: "follow", path, on: true }));
  };
  return (
    <PlanPopover
      title={tx("Follows")}
      anchor={anchor}
      say={tx("Read by everyone on the team before they work.")}
      rows={files.map((file) => ({
        id: file.path,
        icon: file.skill ? "skills" : "file",
        text: file.path,
        code: true,
        meta: followMeta(file),
        ...(!fixed && { off: { tip: tx`Do not follow ${file.path}`, run: () => void leave(file) } }),
      }))}
      acts={fixed ? [] : [{ label: "Add a File…", plain: true, run: () => void add() }]}
      onClose={onClose}
    />
  );
}

/** Settings pages where a tracker is connected. */
const CONNECT: readonly [label: string, page: string][] = [
  ["Connect Jira…", "vcs.jira"],
  ["GitHub…", "vcs.github"],
  ["Azure DevOps…", "vcs.azureDevOps"],
];

function Tickets({ setup, anchor, onClose }: FactProps) {
  const tx = useTx();
  const counts = setup.facts?.tickets ?? [];
  const fixed = !isUnaccepted(setup);
  const trackers = setup.sources.filter((s) => TRACKERS[s.id]);
  const out = trackers.filter(isLeftOut);
  if (!counts.length && !setup.reading && !out.length)
    return (
      <PlanPopover
        title={tx("Tickets")}
        anchor={anchor}
        say={tx("Connect a tracker, and its tickets come onto the board.")}
        acts={CONNECT.map(([label, page]) => ({
          label,
          run: () => {
            onClose();
            void executeAction("file.settings", page);
          },
        }))}
        onClose={onClose}
      />
    );
  const add = async () => {
    onClose();
    const path = await choosePath({ directory: false, allowDirectory: true, title: tx("Read as Well") });
    if (path && (await change({ type: "addSource", path }))) await readAgain(setup);
  };
  const leaveOut = (source: string | undefined): Pick<PlanRow, "off"> => {
    const name = source && TRACKERS[source];
    if (fixed || !name) return {};
    const run = () => void executeAction("factory.setup.source.leaveOut", { source });
    return { off: { tip: tx`Leave Out ${name}`, icon: "hide", run } };
  };
  const read = counts.flatMap(({ tracker, mine, others, pullRequests }): PlanRow[] => [
    {
      id: `${tracker}:mine`,
      icon: "ticket",
      text: tx`${tracker}, yours or related to you`,
      meta: String(mine),
      ...leaveOut(trackers.find((s) => TRACKERS[s.id] === tracker)?.id),
    },
    ...(others
      ? [
          {
            id: `${tracker}:others`,
            icon: "ticket",
            text: tx`${tracker}, of other people`,
            meta: String(others),
          } as const,
        ]
      : []),
    ...(pullRequests
      ? [
          {
            id: `${tracker}:requests`,
            icon: "toolwindow-pull-requests",
            text: tx`${tracker}, open pull requests`,
            meta: String(pullRequests),
          } as const,
        ]
      : []),
  ]);
  const isCounted = (id: string) => counts.some((c) => c.tracker === TRACKERS[id]);
  // Left out before it is read, nothing of it is fetched.
  const coming = trackers.filter((s) => setup.reading && !isCounted(s.id) && /^(waiting|reading)$/.test(s.state));
  const rows: PlanRow[] = [
    ...read,
    ...coming.map((s): PlanRow => {
      const meta = s.state === "reading" ? tx("reading it") : null;
      return { id: s.id, icon: "ticket", text: TRACKERS[s.id]!, meta, ...leaveOut(s.id) };
    }),
    ...out.map((s): PlanRow => {
      const name = TRACKERS[s.id]!;
      const run = () => void executeAction("factory.setup.source.bringBack", { source: s.id });
      return {
        id: s.id,
        icon: "ticket",
        text: name,
        meta: worded(s.detail),
        off: fixed ? undefined : { tip: tx`Read ${name} Again`, icon: "eye", run },
      };
    }),
  ];
  const names = either(counts.map((c) => c.tracker));
  const notShown = tx("Tickets of other people are not shown, and the team never takes one.");
  return (
    <PlanPopover
      title={tx("Tickets")}
      anchor={anchor}
      say={
        counts.length ? `${notShown} ${tx`Nothing is written to ${names} before you hand a ticket over.`}` : notShown
      }
      rows={rows}
      acts={
        fixed
          ? []
          : [
              {
                label: "Read Again",
                plain: true,
                disabled: setup.reading,
                run: () => {
                  onClose();
                  void readAgain(setup);
                },
              },
              { label: "Add a Folder or File…", plain: true, run: () => void add() },
            ]
      }
      onClose={onClose}
    />
  );
}

/** Also what was connected since; what the person corrected stays. One reading at a time. */
const readAgain = async ({ idea, kind, reading }: Setup) => {
  if (!reading) await startSetup({ idea, kind: kind.id, sources: null, host: null });
};

function LeftAlone({ setup, anchor, onClose }: FactProps) {
  const tx = useTx();
  const project = useProjectName();
  const { oldBranches = 0 } = setup.facts ?? {};
  const { uncontained } = setup.host;
  const { delegation } = setup;
  const rows: PlanRow[] = leftFolders(setup, project).map(({ path, uncommitted, here }) => ({
    id: path,
    icon: "folder",
    text: path,
    code: true,
    meta: uncommitted ? t("factory.found.uncommitted", { count: uncommitted }) : here ? tx("this folder") : null,
  }));
  if (oldBranches)
    rows.push({
      id: "branches",
      icon: "branch",
      text: t("factory.found.oldBranches", { count: oldBranches }),
      meta: tx("not on the board"),
    });
  rows.push(
    uncontained
      ? { id: "sandbox", icon: "warning", tone: "warn", text: worded(uncontained) }
      : { id: "sandbox", icon: "lock", text: tx("A sandbox of the system holds the team to this") },
  );
  return (
    <PlanPopover
      title={tx("Left alone")}
      anchor={anchor}
      say={[
        // Merging moves the files of a folder that is on the branch.
        finishOf(delegation) === "pullRequest"
          ? tx("The team works in copies of its own and never writes in these folders.")
          : tx`The team works in copies of its own. A folder on ${delegation.branch} gets finished work, and nothing else.`,
        branchesSaid(delegation),
        addsSite(setup)
          ? tx("Starting adds .openidea/factory to the project, and your Jira site in .openidea/workflow.toml.")
          : tx("Starting adds one folder to the project, .openidea/factory."),
      ].join(" ")}
      rows={rows}
      onClose={onClose}
    />
  );
}

/** The branch, the limits and the designs are menus, so they have nothing to show here. */
export function FactPopover({ fact, ...props }: FactProps & { fact: FactId }) {
  const { facts } = props.setup;
  switch (fact) {
    case "build":
    case "tests": {
      const tool = facts?.[fact].missing ?? (facts?.[fact].state === "canNotRun" ? facts.build.missing : null);
      if (facts && tool && isUnaccepted(props.setup))
        return <Missing facts={facts} tool={tool} anchor={props.anchor} onClose={props.onClose} />;
      return <Command {...props} which={fact} />;
    }
    case "run":
      return <Runs {...props} />;
    case "workflow":
      return <WorkflowDialog {...props} />;
    case "only":
      return <OnlyYou {...props} />;
    case "follow":
      return <Follows {...props} />;
    case "tickets":
      return <Tickets {...props} />;
    case "left":
      return <LeftAlone {...props} />;
    default:
      return null;
  }
}
