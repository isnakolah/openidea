import { describe, expect, it } from "vitest";
import { folderName, numbered } from "./folderName";

const LONG =
  "An internationalization-friendly, extraordinarily comprehensive restaurant-reservation management dashboard ".repeat(
    20,
  );

describe("the name of a new project's folder", () => {
  it.each([
    ["A simple platformer in the style of the old arcade ones", "game", "platformer-game"],
    ["a simple platformer", null, "platformer"],
    ["A booking site for a small restaurant: tables, menu, and a deposit by card.", "web", "booking-site-restaurant"],
    ["I want an app like Trello for teachers", "web", "trello-teachers"],
    ["Hello! Please make a game about cats", "game", "cats-game"],
    ["Build me a 2048 game", "game", "2048-game"],
    ["Tetris", "game", "tetris-game"],
    ["A 2D space shooter with 3 levels", "game", "2d-space-shooter"],
    ["做一个简单的平台跳跃游戏", "game", "platformer-game"],
    ["我想要一个餐厅预订网站，带菜单", "web", "restaurant-booking-site"],
    ["做一个 Pac-Man 风格的小玩意", "game", "pac-man"],
    ["帮我随便写点东西", "game", "game"],
    ["帮我随便写点东西", null, "factory-project"],
    ["🎮🚀✨", "game", "game"],
    ["🎮 Chess ♟️ trainer 🚀", "game", "chess-trainer"],
    ["a new simple app for me, with style", "web", "web-app"],
    ["Make something new", null, "factory-project"],
    ["", null, "factory-project"],
    ["Ein Café-Menü für Zoë's Bäckerei", "web", "ein-cafe-menu"],
    ["Приложение для заметок", "web", "web-app"],
    ["con", null, "con-project"],
    ["Weather dashboard for Reykjavík", "web", "weather-dashboard-reykjavik"],
  ])("%s (%s) → %s", (idea, kind, name) => expect(folderName(idea, kind)).toBe(name));

  it("is short and plain whatever is typed", () => {
    for (const idea of [LONG, "x".repeat(500), "../../etc/passwd", "a/b\\c:d*e", "-- --", "\u0000\n\t", "𝒻𝒶𝓃𝒸𝓎 notes"])
      expect(folderName(idea, "Some Kind!")).toMatch(/^(?=.{1,40}$)[a-z0-9]+(?:-[a-z0-9]+)*$/);
  });

  it("numbers a name that is taken and stays short", () => {
    expect(numbered("platformer-game", 1)).toBe("platformer-game");
    expect(numbered("platformer-game", 2)).toBe("platformer-game-2");
    const long = numbered("a".repeat(40), 12);
    expect([long.length, long.endsWith("a-12")]).toEqual([40, true]);
  });
});
