import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { WorkflowCard } from "@/bindings";
import { registerActions } from "@/platform/actions";
import {
  chatCardActionId,
  provideAgentsService,
  provideEditorService,
  type ChatCardActionArgs,
  type ChatCardChoice,
  type ChatCardProps,
  type EditorInput,
  type SessionCards,
} from "@/workbench/contributions";

const api = vi.hoisted(() => ({
  prCreate: vi.fn(async (..._a: unknown[]) => ({ id: 9001, title: "t", webUrl: "https://dev.azure.com/pr/9001" })),
}));

vi.mock("@tauri-apps/api/core", async (original) => ({
  ...(await original<typeof import("@tauri-apps/api/core")>()),
  Channel: class {},
}));

vi.mock("@/platform/ipc", async (original) => {
  const real = await original<typeof import("@/platform/ipc")>();
  return {
    ...real,
    isTauri: () => true,
    call: (p: unknown) => p,
    onIdeEvent: () => () => {},
    commands: {
      ...real.commands,
      vcsMergeBase: async () => "base123",
      vcsDiffWithWorktree: async () => [
        { path: "src/Application/ScopeFactoryService.cs", kind: "modified", oldPath: null },
        { path: "src/Domain/CertificationRound.cs", kind: "added", oldPath: null },
      ],
      vcsStatus: async () => [],
      adoPrCreate: (...a: unknown[]) => api.prCreate(...a),
    },
  };
});

import { useAdoConnection } from "../data/connection";
import { cardActions } from "./actions";
import { PrDraftCard } from "./PrDraftCard";
import { PrDraftTab } from "./PrDraftTab";
import { CREATE_ACTION, createChoice, linkIssueKeys, prDraftInput, prDraftTabTitle } from "./prDraftModel";
import { useCardEdits } from "./state";

const DATA = {
  title: "[CRT-719] Store the certification round in its own table",
  target: "main",
  sections: [
    { heading: "Why", text: "CRT-719 gives each certification round its own row." },
    { heading: "What changed", text: "| Table | Key |\n| --- | --- |\n| rounds | NOT NULL |" },
    { heading: "How to verify", text: "Run the API tests against Postgres." },
  ],
};

function draft(data: unknown = DATA, patch: Partial<WorkflowCard> = {}): WorkflowCard {
  return {
    id: "pr-draft",
    kind: "prDraft",
    title: null,
    state: "active",
    data,
    actions: [],
    updatedMs: Date.now(),
    ...patch,
  };
}

const COMMITS: WorkflowCard = {
  id: "commits",
  kind: "commits",
  state: "active",
  data: {
    commits: [
      { subject: "Store the certification round in its own table", files: ["a.cs", "b.cs"] },
      { sha: "0123456789abcdef", subject: "Check the round in the scope tests", files: 3 },
    ],
  },
};

let session: SessionCards;
const listeners = new Set<() => void>();
const runCardAction = vi.fn(async (..._a: unknown[]) => {});
const opened: { input: EditorInput; focus?: boolean }[] = [];
const shown: unknown[] = [];

function setSession(cards: WorkflowCard[]) {
  session = { cards, cwd: "/repo", ticketKey: "CRT-719" };
  listeners.forEach((l) => l());
}

let offActions: () => void = () => {};

beforeEach(() => {
  localStorage.clear();
  opened.length = 0;
  shown.length = 0;
  runCardAction.mockClear();
  api.prCreate.mockClear();
  setSession([COMMITS, draft()]);
  provideAgentsService({
    openTaskWithPrompt: () => {},
    sendToTask: async () => {},
    sessionCards: () => session,
    subscribeSessionCards: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    loadSession: async () => {},
    runCardAction,
  });
  provideEditorService({
    openFile: async () => {},
    openInput: async (input, o) => void opened.push({ input, focus: o?.focus }),
    activePath: () => null,
    activeCursor: () => null,
    saveAll: async () => {},
  });
  useAdoConnection.setState({
    remotes: [
      {
        root: "/repo",
        remote: "origin",
        url: "https://dev.azure.com/RALandingZone/IntegrationCertmngr/_git/IntegrationCertmngr",
        repo: { org: "RALandingZone", project: "IntegrationCertmngr", repo: "IntegrationCertmngr" },
      },
    ],
    detected: true,
  });
  offActions = registerActions([
    { id: "vcs.changesToPush.show", title: "Show Changes to Push", run: ({ arg }) => void shown.push(arg) },
    ...cardActions(),
  ]);
});

afterEach(() => {
  cleanup();
  offActions();
  provideAgentsService(undefined);
  provideEditorService(undefined);
  useCardEdits.setState({ drafts: new Map(), reviews: new Map(), busy: new Set() });
});

function showCard(c = draft(), surface: ChatCardProps["surface"] = "dock") {
  const runAction = vi.fn((_id: string, _choice?: ChatCardChoice) => {});
  const view = render(
    <PrDraftCard
      task="t1"
      cwd="/repo"
      card={c}
      ticketKey="CRT-719"
      surface={surface}
      runAction={runAction}
      fallback={<div>plain</div>}
    />,
  );
  return { runAction, ...view };
}

const tab = () => render(<PrDraftTab input={prDraftInput("t1", "pr-draft", DATA.title)} />);

describe("linkIssueKeys", () => {
  it("links bare keys, not those in code or links", () => {
    expect(linkIssueKeys("CRT-1 and `CRT-2` and [CRT-3](x)", "https://jira.example.org/")).toBe(
      "[CRT-1](https://jira.example.org/browse/CRT-1) and `CRT-2` and [CRT-3](x)",
    );
    expect(linkIssueKeys("CRT-1", null)).toBe("CRT-1");
  });
});

describe("PrDraftCard", () => {
  it("asks with the title field, the first section, the checkbox, Edit in editor and Create", async () => {
    showCard();
    expect(screen.getByLabelText("Title")).toHaveValue(DATA.title);
    expect(screen.getByText("into main")).toBeInTheDocument();
    expect(await screen.findByText(/gives each certification round its own row/)).toBeInTheDocument();
    expect(document.querySelector("textarea")).toBeNull();
    expect(screen.getByRole("checkbox", { name: "Move CRT-719 to Review once the PR exists" })).toBeChecked();
    expect(screen.getByRole("button", { name: "Edit in editor" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Commit, push, create PR" })).toBeEnabled();
  });

  it("opens the draft tab from Edit in editor", () => {
    showCard();
    fireEvent.click(screen.getByRole("button", { name: "Edit in editor" }));
    expect(opened.at(-1)).toEqual({ input: prDraftInput("t1", "pr-draft", DATA.title), focus: true });
  });

  it("presses Create with the ticket key", () => {
    const { runAction } = showCard();
    fireEvent.click(screen.getByRole("button", { name: "Commit, push, create PR" }));
    expect(runAction).toHaveBeenCalledWith(CREATE_ACTION, createChoice("CRT-719"));
  });

  it("opens Changes to push without the focus the first time only", () => {
    showCard();
    expect(shown).toEqual([{ root: "/repo", base: "origin/main", task: "t1", focus: false }]);
    cleanup();
    showCard();
    expect(shown).toHaveLength(1);
  });
});

describe("PrDraftTab", () => {
  it("shows the header, the sections rendered with a Preview / Edit toggle, and what will be pushed", async () => {
    tab();
    expect(screen.getByText("into main")).toBeInTheDocument();
    expect(screen.getByText("CRT-719")).toBeInTheDocument();
    expect(await screen.findByRole("table")).toBeInTheDocument();
    expect(document.querySelector("textarea")).toBeNull();
    const why = screen.getByRole("region", { name: "Why" });
    fireEvent.click(within(why).getByRole("radio", { name: "Edit" }));
    expect(within(why).getByRole("textbox")).toHaveValue(DATA.sections[0]!.text);
    fireEvent.click(within(why).getByRole("radio", { name: "Preview" }));
    expect(within(why).queryByRole("textbox")).toBeNull();

    expect(screen.getByText("Store the certification round in its own table")).toBeInTheDocument();
    expect(screen.getByText("planned")).toBeInTheDocument();
    expect(screen.getByText("01234567")).toBeInTheDocument();
    fireEvent.click(await screen.findByRole("button", { name: /2 changed files/ }));
    fireEvent.click(screen.getByRole("button", { name: /ScopeFactoryService\.cs/ }));
    expect(shown.at(-1)).toEqual({
      root: "/repo",
      base: "origin/main",
      task: "t1",
      focus: true,
      reveal: "/repo/src/Application/ScopeFactoryService.cs",
    });
    expect(prDraftTabTitle(prDraftInput("t1", "pr-draft"))).toBe(`PR draft · ${DATA.title}`);
  });

  it("shares the draft with the card both ways", () => {
    tab();
    showCard();
    const [tabTitle, cardTitle] = screen.getAllByLabelText("Title");
    fireEvent.change(tabTitle!, { target: { value: "Edited in the tab" } });
    expect(cardTitle).toHaveValue("Edited in the tab");
    fireEvent.change(cardTitle!, { target: { value: "Edited in the card" } });
    expect(tabTitle).toHaveValue("Edited in the card");
  });

  it("follows the agent's update until the user edits, then keeps the edits", () => {
    tab();
    const title = () => screen.getByLabelText("Title");
    act(() => setSession([COMMITS, draft({ ...DATA, title: "Agent's second title" })]));
    expect(title()).toHaveValue("Agent's second title");
    fireEvent.change(title(), { target: { value: "Mine" } });
    act(() => setSession([COMMITS, draft({ ...DATA, title: "Agent's third title" })]));
    expect(title()).toHaveValue("Mine");
  });

  it("presses the card's Create through the agents service, which runs createFromDraft", async () => {
    tab();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "From the tab" } });
    fireEvent.click(screen.getByRole("button", { name: "Commit, push, create PR" }));
    expect(runCardAction).toHaveBeenCalledWith("t1", session.cards[1], CREATE_ACTION, createChoice("CRT-719"));

    const args: ChatCardActionArgs = {
      task: "t1",
      card: session.cards[1]!,
      action: CREATE_ACTION,
      value: { ticketKey: null },
    };
    const create = cardActions().find((a) => a.id === chatCardActionId("prDraft", CREATE_ACTION))!;
    await create.run({ arg: args } as never);
    await waitFor(() => expect(api.prCreate).toHaveBeenCalled());
    expect(api.prCreate.mock.calls[0]![2]).toMatchObject({ title: "From the tab", targetBranch: "main", push: true });
  });

  it("says so when the draft is gone from its session", async () => {
    setSession([COMMITS]);
    tab();
    expect(await screen.findByText("This pull request draft is no longer in its session.")).toBeInTheDocument();
  });
});
