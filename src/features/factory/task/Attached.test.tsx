import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import { AttachedRow } from "./Attached";

const line = (source: "jira" | "pullRequest") => {
  const what = { place: "comment", of: "c1", who: "Ida Holm", text: "Use \\<details\\> here", source } as const;
  const { unmount } = render(<AttachedRow what={what} onDrop={() => {}} />);
  const text = screen.getByText(/here$/).textContent;
  unmount();
  return text;
};

it("shows a comment of a pull request as it reads, and Jira's words as they are", () => {
  expect(line("pullRequest")).toBe("Use <details> here");
  expect(line("jira")).toContain("details");
});
