/** One repository, the evidence of a connection, what a task taught the team, and the sheet of how it all works. */
import { executeAction } from "@/platform/actions";
import { AGENTS_WINDOW, toolWindowService } from "@/workbench/contributions";
import { setNow } from "../../shared/format";
import type { ConnectionEvidence, Network, RepositoryLink } from "../../shared/networkTypes";
import { HOME } from "../../shared/repositoryTypes";
import type { Scene, Scenes } from "../current";
import { factoryAnswers, ordersFactory } from "../factory";
import { sevenDays } from "../health";
import { evidenceOf, link, place, REFUNDS, storyNetwork, withNetwork, type WithKnowledge } from "../network";
import { at } from "../people";
import { REFUND, reposOrders, reposTasks, reposTickets, repositories } from "../repos";
import { say } from "../task-parts";

const NOW = "15:12";
const PAYMENTS = "payments";

/** What `payments` itself is connected with, besides home. */
const around = (): RepositoryLink[] => [
  link("loyalty", PAYMENTS, "event", "PaymentSettled", { mark: "half" }),
  link(PAYMENTS, "infra-config", "queue", "payments-events", {
    uses: place("src/Payments.Api/appsettings.json", 18),
    gives: place("queues/payments-events.yaml", 3),
  }),
  link(PAYMENTS, "infra-config", "pipeline", "service-pipeline.yml", {
    uses: place("azure-pipelines.yml", 3),
    gives: place("pipelines/service-pipeline.yml", 1),
  }),
  link(PAYMENTS, "shared-contracts", "package", "Trattoria.Contracts 4.2", {
    uses: place("Directory.Packages.props", 7),
    gives: place("src/Contracts/Contracts.csproj", 5),
  }),
];

/** The story's network with all there is to say about `payments`; `learned` is what its task found out. */
function network(learned = false): Network {
  const all = storyNetwork();
  return {
    ...all,
    connections: [...all.connections.filter((c) => c.from !== PAYMENTS), ...around()],
    repositories: all.repositories.map((r) => {
      if (r.id !== PAYMENTS) return r;
      const told = { id: "no-receipt", text: "A deposit given back has no receipt", by: "Builder-5", task: REFUND };
      const said = { id: "ask-noor", text: "Ask Noor Bakr before a change to the card rules", by: "You", task: null };
      return {
        ...r,
        places: [
          { text: "Refunds", at: "src/Payments.Api/RefundsController.cs" },
          { text: "Receipts", at: "src/Payments/Receipts/RefundReceipt.cs" },
          { text: "Card rules", at: "src/Payments/Rules/" },
          { text: "Deposits", at: "src/Payments/Deposits/" },
        ],
        good: [
          ...r.good,
          { ...said, atMs: at("10:30", -3) },
          ...(learned ? [{ ...told, atMs: at("14:41") }] : []),
        ],
      };
    }),
  };
}

type Look = Pick<Scene, "dark" | "light" | "width">;
const DARK: Look = { dark: true };
const LIGHT: Look = { light: true };
type Evidence = (id: string) => Promise<ConnectionEvidence>;

/** Work › Factory › Repositories at `part`: a repository, or `connection:` and one of its connections. */
function page(part: string, look: Look, connectionEvidence?: Evidence): Scene {
  setNow(at(NOW));
  const known = network();
  const made: Scene & WithKnowledge = {
    factory: withNetwork({ ...ordersFactory(sevenDays()), ...{ repositories: repositories() } }, known),
    health: sevenDays(),
    answers: { ...factoryAnswers, ...(connectionEvidence && { connectionEvidence }) },
    network: known,
    ...look,
    open: async () => {
      setNow(at(NOW));
      await executeAction("factory.board.open");
      toolWindowService().hide(AGENTS_WINDOW);
      const { openSection } = await import("../../manage/state");
      await openSection("repos", part);
    },
  };
  return made;
}

/** Since the reading, one end went four lines down and the other went away. */
const changed: Evidence = async (id) => {
  const { uses, gives, steps } = evidenceOf(network(), id);
  return {
    uses: uses && {
      ...uses,
      place: { ...uses.place, line: uses.place.line + 4 },
      firstLine: uses.firstLine + 4,
      moved: true,
    },
    gives: gives && { ...gives, firstLine: gives.place.line, lines: [], moved: true },
    steps,
  };
};

/** The task in `payments` whose Builder asked the Architect, and found out something worth keeping. */
function learned(look: Look): Scene {
  setNow(at(NOW));
  const known = network(true);
  const tasks = reposTasks();
  const talk = [
    say(
      "asked",
      "Builder-5",
      "14:22",
      "@Architect the receipt takes the currency of the shop. Does anybody else read `RefundReceipt.Currency`?",
    ),
    say(
      "answered",
      "Architect",
      "14:23",
      "Yes, `loyalty` does, to give points back. Only its name was known, so I read it. It stays right with the change.",
    ),
    say(
      "fixed",
      "Builder-5",
      "14:41",
      "Fixed. A receipt has the currency of the card now. A deposit given back has no receipt at all, which is easy to miss.",
    ),
  ];
  const made: Scene & WithKnowledge = {
    factory: withNetwork(reposOrders(), known),
    tasks: {
      ...tasks,
      [REFUND]: { ...tasks[REFUND]!, messages: talk.map((m) => ({ ...m, task: REFUND })) },
    },
    tickets: reposTickets(),
    network: known,
    ...look,
    open: async () => {
      setNow(at(NOW));
      await executeAction("factory.board.open");
      toolWindowService().hide(AGENTS_WINDOW);
      await executeAction("factory.task.open", { task: REFUND });
    },
  };
  return made;
}

const model = (look: Look): Scene => ({
  ...page(PAYMENTS, look),
  open: async () => {
    toolWindowService().hide(AGENTS_WINDOW);
    await (await import("../ReposSheet")).openReposSheet();
  },
});

const both = (name: string, make: (look: Look) => Scene): Scenes => ({
  [name]: () => make(DARK),
  [`${name}Light`]: () => make(LIGHT),
});

export const reposOneScenes: Scenes = {
  ...both("ReposModel", model),
  ...both("ReposOne", (look) => page(PAYMENTS, look)),
  ...both("ReposEvidence", (look) => page(`connection:${REFUNDS}`, look)),
  ...both("ReposLearned", learned),
  ReposOneHome: () => page(HOME, DARK),
  ReposOneFar: () => page("loyalty", DARK),
  ReposEvidenceHalf: () => page("connection:notify>home:event:orderrefused", DARK),
  ReposEvidenceNoAccess: () => page("connection:home>customer-data:endpoint:get-customers-id", LIGHT),
  ReposEvidenceMoved: () => page(`connection:${REFUNDS}`, DARK, changed),
  ReposModelNarrow: () => model({ ...DARK, width: 900 }),
  ReposOneNarrow: () => page(PAYMENTS, { ...DARK, width: 900 }),
  ReposEvidenceNarrow: () => page(`connection:${REFUNDS}`, { ...LIGHT, width: 900 }),
};
