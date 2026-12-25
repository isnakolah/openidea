import { render } from "@testing-library/react";
import { expect, it } from "vitest";
import { RepositoryName } from "./RepositoryName";

const shown = (name: string, title?: string) => {
  const { container } = render(<RepositoryName name={name} title={title} />);
  return container.firstElementChild!;
};

it("says the whole name, and again under the pointer", () => {
  const payments = shown("payments");
  expect(payments).toHaveTextContent(/^payments$/);
  expect(payments).toHaveAttribute("data-tooltip", "payments");
  expect(payments.querySelector("svg")).toHaveAttribute("width", "12");
  expect(shown("payments", "In payments")).toHaveAttribute("data-tooltip", "In payments");
});

it("keeps the end of a long name apart, so that only its middle is cut", () => {
  const long = shown("restaurant-kitchen-screen");
  expect(long.textContent).toBe("restaurant-kitchen-screen");
  expect(long.lastElementChild!.lastElementChild).toHaveTextContent(/^screen$/);
});
