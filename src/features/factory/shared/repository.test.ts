import { expect, it } from "vitest";
import { orders } from "../sample/board";
import { reposOrders } from "../sample/repos";
import {
  canBePlaced,
  isElsewhere,
  isUnplaced,
  repositoriesOf,
  repositoryId,
  repositoryName,
  repositoryOf,
} from "./repository";

const several = reposOrders();
const cardOf = (id: number) => several.cards.find((c) => c.id === id)!;

it("knows no repositories while home is alone", () => {
  const alone = orders();
  expect(repositoriesOf(alone)).toEqual([]);
  expect(repositoriesOf({ ...alone, ...{ repositories: repositoriesOf(several).filter((r) => r.home) } })).toEqual([]);
  expect(repositoryOf(alone.cards[0]!, alone)).toBeNull();
});

it("says where a card is, by its id while the list does not have it", () => {
  expect(repositoryOf(cardOf(58), several)?.name).toBe("payments");
  expect([repositoryId(cardOf(53)), isElsewhere(cardOf(53)), repositoryName(cardOf(53), several)]).toEqual([
    "home",
    false,
    null,
  ]);
  const lost = { ...cardOf(58), repository: "gone" };
  expect(repositoryOf(lost, several)).toBeNull();
  expect(repositoryName(lost, several)).toBe("gone");
});

it("lets a task be placed only while nobody has begun it", () => {
  const placeable = several.cards.filter(canBePlaced).map((c) => c.id);
  expect(placeable.sort((a, b) => a - b)).toEqual([47, 53, 57, 66]);
});

it("is without a repository only once that was ruled out, not while it waits in one", () => {
  const held = (id: number, text: string) => ({
    ...cardOf(id),
    hold: { reason: "repository" as const, text, sinceMs: 0 },
  });
  expect(isUnplaced(held(53, "Choose the repository of #53."))).toBe(true);
  for (const text of [
    "Waits for your answer about payments.",
    "payments is being prepared.",
    "Work in payments is stopped.",
  ])
    expect(isUnplaced(held(58, text)), text).toBe(false);
  expect(isUnplaced(cardOf(53))).toBe(false);
});
