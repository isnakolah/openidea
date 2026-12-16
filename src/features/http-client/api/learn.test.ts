import { expect, it } from "vitest";
import { lesson } from "./learn";
import { flowText } from "./good";
import { emptyStep, type Check } from "./flowFile";

const flow = (checks: Check[], method = "PUT") =>
  flowText("Edit a todo", null, [
    emptyStep({
      id: "create",
      title: "Create it",
      method: "POST",
      url: "{{host}}/todos",
      passes: [{ from: "createdAt", name: "createdAt" }],
    }),
    emptyStep({
      id: "edit",
      title: "Edit it",
      method,
      url: "{{host}}/todos/{{id}}",
      checks: [{ subject: "status", op: "is", value: "200" }, ...checks],
    }),
  ]);
const later: Check = { subject: "updatedAt", op: "greater", value: "{{createdAt}}" };

it("turns a check someone added to Claude's flow into a rule for every flow", () => {
  const found = lesson(flow([]), flow([later]), null);
  expect(found?.rule).toMatch(/^After every edit, check that updatedAt .*createdAt$/);
  expect(found?.step).toBe(1);
});

it("learns nothing from a value only this flow has, or from a status", () => {
  expect(lesson(flow([]), flow([{ subject: "title", op: "is", value: '"Buy milk"' }]), null)).toBeNull();
  expect(lesson(flow([]), flow([]), null)).toBeNull();
});

it("doesn't ask for a rule the project already has", () => {
  const { rule } = lesson(flow([]), flow([later]), null)!;
  expect(lesson(flow([]), flow([later]), `# Rules\n- ${rule}\n`)).toBeNull();
});
