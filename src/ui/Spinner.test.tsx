import { act, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { setLocale } from "@/platform/i18n";
import { Spinner } from "./Spinner";

afterEach(() => act(() => setLocale("en")));

it("says that it is loading in the person's language, and follows a change of it", async () => {
  render(<Spinner />);
  expect(screen.getByRole("status")).toHaveAccessibleName("Loading");
  await act(() => setLocale("zh"));
  expect(screen.getByRole("status")).toHaveAccessibleName("加载中");
});
