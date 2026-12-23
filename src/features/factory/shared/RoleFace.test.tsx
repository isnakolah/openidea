import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import type { Role } from "@/platform/ipc";
import { hasIcon } from "@/ui";
import * as shared from "@/ui/RoleFace";
import { PersonFace, RoleFace } from "./RoleFace";
import { Avatar } from "./ui";

it.each<[Role | "person", string]>([
  ["lead", "Lead"],
  ["builder", "Builder"],
  ["committer", "Committer"],
  ["tester", "Tester"],
  ["reviewer", "Reviewer"],
  ["designer", "Designer"],
  ["architect", "Architect"],
  ["specialist", "Specialist"],
  ["person", "You"],
])("draws %s with a picture of its own and says who it is", (role, name) => {
  render(<RoleFace role={role} />);
  const face = screen.getByRole("img", { name });
  expect(face.dataset.tooltip).toBe(name);
  expect(face).toHaveStyle({ width: "18px", height: "18px" });
  expect(hasIcon(`role-${role}`)).toBe(true);
});

it("is the face the rest of the window draws", () => {
  expect([RoleFace, PersonFace]).toEqual([shared.RoleFace, shared.PersonFace]);
});

it("takes another name and size", () => {
  render(<RoleFace role="builder" title="Builder 2" size={16} />);
  expect(screen.getByRole("img", { name: "Builder 2" })).toHaveStyle({ width: "16px" });
});

it.each([
  ["Ida Holm", "IH"],
  ["noor van den Berg", "NV"],
  ["ida.holm@example.com", "IH"],
  ["Ida", "I"],
  ["", "?"],
])("shows %j by the initials %s", (name, initials) => {
  const { container } = render(<PersonFace name={name} />);
  expect(container).toHaveTextContent(initials);
});

it("finds the face of a member by name", () => {
  render(
    <>
      <Avatar name="Tester-1" active />
      <Avatar name="Committer" active />
      <Avatar name="Pen-tester" />
      <Avatar name="You" />
      <Avatar name="Factory" />
    </>,
  );
  expect(screen.getByRole("img", { name: "Tester 1, at work" }).dataset.role).toBe("tester");
  expect(screen.getByRole("img", { name: "Committer, at work" }).dataset.role).toBe("committer");
  expect(screen.getByRole("img", { name: "Pen tester" }).dataset.role).toBe("specialist");
  expect(screen.getByRole("img", { name: "You" }).dataset.role).toBe("person");
  expect(screen.getByRole("img", { name: "Factory" }).dataset.role).toBeUndefined();
});
