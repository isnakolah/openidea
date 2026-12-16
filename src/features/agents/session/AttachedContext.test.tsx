import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { enqueueMessage, readMessage } from "../askBox/model";
import { AttachedContext } from "./AttachedContext";

afterEach(cleanup);

it("is one line per context, read by opening it", () => {
  const body = `POST /api/todos\n${"a field of the request\n".repeat(60)}`;
  const { text, attached } = readMessage(
    enqueueMessage("Build a flow", [{ label: "Todos, 4 endpoints", body }], () => null),
  );
  expect(text).toBe("Build a flow");
  const { container } = render(<AttachedContext id="m1" list={attached} cwd="/p" />);
  const fold = container.querySelector("details")!;
  expect(fold.open).toBe(false);
  fireEvent.click(screen.getByText("Todos, 4 endpoints"));
  expect(container.textContent).toContain("POST /api/todos");
});
