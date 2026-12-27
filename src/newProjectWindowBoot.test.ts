import { describe, expect, it, vi } from "vitest";
import { bootNewProjectWindow } from "./newProjectWindowBoot";
import { embeddedTerminal, projectKindList, useContributions, useProjectKinds } from "./workbench/contributions";

vi.mock("./features/app/locale", () => ({ installLocaleSync: () => () => {} }));
vi.mock("./features/settings/runtime", () => ({ trackRuntimeSettings: () => () => {} }));
vi.mock("./workbench/dialogWindow", () => ({ activateDialogWindow: () => () => {} }));
vi.mock("./features/github/clone/source", () => ({
  githubCloneSource: { id: "github", label: "GitHub", icon: "github" },
}));
vi.mock("./features/app/newProjectWindow", () => ({ NewProjectWindow: () => null }));
vi.mock("./features/app/newProjectRequest", () => ({ followRequests: () => () => {} }));

describe("bootNewProjectWindow", () => {
  it("provides the embedded terminal the GitHub Sign In dialog needs", () => {
    expect(embeddedTerminal()).toBeUndefined();
    bootNewProjectWindow("main");
    expect(embeddedTerminal()).toBeTypeOf("function");
  });

  it("shows a clone's credential prompts in this window", () => {
    bootNewProjectWindow("main");
    expect(useContributions.getState().overlays.has("ssh.askpass")).toBe(true);
  });

  it("offers what a project can start from, in the order of the list", () => {
    bootNewProjectWindow("main");
    expect(projectKindList(useProjectKinds.getState().kinds).map((k) => `${k.group}: ${k.label}`)).toEqual([
      "Software Factory: Say what you want built",
      "Repository: Repository URL",
      "Repository: GitHub",
      "Repository: Subversion",
      "Remote: SSH",
      "Remote: P2P (iroh)",
      "Remote: WSL",
      "Remote: Dev Container",
    ]);
  });
});
