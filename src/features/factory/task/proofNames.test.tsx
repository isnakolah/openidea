import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/platform/i18n";
import { card } from "../sample/table";
import { checksOf, detailOf, proof } from "../sample/task-parts";
import { ProofPicture } from "./parts";
import { ProofPage } from "./ProofPage";
import { RowPane } from "./RowPane";

vi.mock("../client", () => ({
  factoryClient: () => ({ proof: async () => ({ mime: "image/png", base64: "AAAA", text: null, path: "/proof" }) }),
}));

beforeEach(async () => void (await setLocale("zh")));
afterEach(async () => {
  cleanup();
  await setLocale("en");
});

const NAME = "对合并结果的试玩测试";
const played = (digest: string) => proof(digest, "screenshot", "Play tests on the merged result");

it("names evidence on its own page in the person's language", async () => {
  render(<ProofPage proof={played("p-page")} task={60} />);
  expect(screen.getByRole("heading", { level: 1, name: NAME })).toBeVisible();
  expect(await screen.findByRole("img", { name: NAME })).toBeVisible();
});

it("names evidence beside the row of its check", async () => {
  const [check] = checksOf(["The menu opens"], ["passed"], "A", { 0: { proof: [played("p-row")] } });
  render(
    <RowPane
      detail={detailOf(card(60), { checks: [check!] })}
      row={{ kind: "check", key: check!.id, name: check!.text, check: check!, state: "passed", children: [] }}
      runs={new Map()}
      files={{ root: "/dev/orders", top: "/dev/orders", others: [] }}
    />,
  );
  expect(screen.getByRole("region", { name: NAME })).toBeVisible();
  expect(screen.getByRole("heading", { level: 3, name: NAME })).toBeVisible();
  expect(await screen.findByRole("img", { name: NAME })).toBeVisible();
});

it("names a picture and the button that opens it", async () => {
  render(<ProofPicture proof={played("p-picture")} />);
  expect(await screen.findByRole("button", { name: new RegExp(`^打开 ?${NAME}$`) })).toBeVisible();
  expect(screen.getByAltText(NAME)).toBeVisible();
});
