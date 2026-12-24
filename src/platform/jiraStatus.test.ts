import { expect, it } from "vitest";
import { jiraStage } from "./jiraStatus";

it.each([
  ["Selected for Work", "new", "todo"],
  ["Kitchen", "indeterminate", "progress"],
  ["Code Review", "indeterminate", "review"],
  ["In QA", "indeterminate", "testing"],
  ["Reviewed", "done", "done"],
  ["待评审", "indeterminate", "review"],
  ["Done Soon", "indeterminate", "progress"],
])("goes by the category of %s, and knows a review and a test", (name, category, stage) => {
  expect(jiraStage({ name, category })).toBe(stage);
});

it.each([
  ["To Do", "todo"],
  ["ToDo", "todo"],
  ["Reopened", "todo"],
  ["In Progress", "progress"],
  ["In Review", "review"],
  ["Testing", "testing"],
  ["Won't Do", "done"],
  ["待办", "todo"],
  ["进行中", "progress"],
  ["测试中", "testing"],
  ["已完成", "done"],
  ["未完成", "neutral"],
  ["Triage", "neutral"],
])("knows %s by its name alone", (name, stage) => {
  expect(jiraStage({ name })).toBe(stage);
  expect(jiraStage({ name, category: null })).toBe(stage);
});
