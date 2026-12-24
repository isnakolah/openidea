import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import { footerHits, later, skills } from "../sample/manage";
import { useFactory } from "../store";
import { LookBackRows } from "./health/LookBackRows";
import { MemoryPopup } from "./Memory";
import { Problem } from "./parts";
import { useSearch } from "./search";
import { SkillsView, useSkills } from "./Skills";
import { useManage } from "./state";

const client = vi.hoisted(() => ({ search: vi.fn(), skills: vi.fn(), snapshot: vi.fn(), task: vi.fn() }));
vi.mock("../client", () => ({ factoryClient: () => client }));

beforeEach(() => {
  client.snapshot.mockResolvedValue(later());
  useFactory.setState({ factory: later(), details: new Map() });
  useManage.setState(useManage.getInitialState(), true);
  useSearch.setState(useSearch.getInitialState(), true);
  useSkills.setState(useSkills.getInitialState(), true);
});
afterEach(async () => {
  cleanup();
  await setLocale("en");
});

it("says a refusal of the factory in the person's language, and leaves other words", async () => {
  await setLocale("zh");
  render(<Problem>The agent could not answer</Problem>);
  expect(screen.getByRole("alert")).toHaveTextContent("智能体无法回答");
  cleanup();
  render(<Problem>atlas is out of reach today</Problem>);
  expect(screen.getByRole("alert")).toHaveTextContent("atlas is out of reach today");
});

it("says why the history found something in the person's language", async () => {
  await setLocale("zh");
  client.search.mockResolvedValue(footerHits());
  useManage.setState({ popup: "memory", query: "footer" });
  await act(async () => void render(<MemoryPopup factory={later()} />));
  expect(screen.getAllByRole("option")[3]).toHaveTextContent("在文本中 · 后来由其他人接手");
});

it("says where a version of a skill comes from in the person's language", async () => {
  const noted = skills().map((s) => ({ ...s, versions: s.versions.map((v) => ({ ...v, note: "Approved by You" })) }));
  client.skills.mockResolvedValue(noted);
  await act(async () => void render(<SkillsView factory={later()} />));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Details of mobile-layout-check" })));
  await act(async () => void (await setLocale("zh")));
  expect(screen.getAllByText("由你批准").length).toBeGreaterThan(0);
});

it("says what a look back proposes in the person's language", async () => {
  await setLocale("zh");
  const proposal = {
    id: "effort",
    title: "Build with high effort",
    why: "3 of 4 finished tasks were sent back. More effort costs more for each task.",
    from: [],
    approved: null,
    effect: null,
  };
  render(<LookBackRows proposals={[proposal]} fixed={false} />);
  expect(screen.getByText("以高思考强度构建")).toBeInTheDocument();
  expect(screen.getAllByText(/4 项已完成的任务中有 3 项被退回/).length).toBeGreaterThan(0);
});
