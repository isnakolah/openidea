# The kind and the branch of a started factory

Drawn in `.openidea/design/next/team-kind-and-branch` (`frame / state` in each heading), from the built Team page with Edit open. The drawings were
checked as files and never seen rendered: where one differs from the product's own part, the product's part wins.
**[D]** marks a rule no drawing shows. Texts are word for word; each new one needs `en.json` and `zh.json`.

**Why.** The setup can read a project wrong, and a started factory keeps what it read. A kind decides every member's rules, the proofs, the landing and
the Game view. The branch could be chosen only at the start.

## Rules

1. **The kind can be changed after the start**, in Edit of the Team page.
2. **The branch the team works from can be changed after the start**, in the same place.

Both stand first under "What you delegated to the Lead", and in the page without Edit as two lines **[D]**.

## Kind: `edit / usual`, `edit / kind`, `edit / kind-changed`, `edit / kind-refused`

- The kinds are the product's, with their own names: Web app, Service, Library or command line tool, Game, and those of plugins **[D]**.
- Beside it what decided it: "read as Game from `fixtures/godot-csharp/project.godot`". It stays after another kind is chosen. Where a person chose it: "you chose it" **[D]**. The factory has to keep that file from the setup; a factory from before has none, and then nothing is said **[D]**.
- Another kind chosen: "When you save: members get the rules of a web app at their next turn. 2 play tests still open are asked for again. Finished work and its proofs stay." The middle sentence only where there are any.
- **Save always answers.** While a version is landing or a proof runs it can be pressed and says why, in the page's own error line: "The kind is not saved. #43 is being merged right now. Try again when it is done. Your changes are still here." For a proof: "A play test of #49 is running. Try again when it is done." **[D]** The rest of the page is saved as today, and the line says so.

## Works from: `edit / branch`, `from-now-on / usual`, `everything-moves / usual`

- A field with a list: the main branch, the one he is on, then the other local ones, each once. A name can be typed. One that does not exist is said under the field at Save **[D]**.
- Work starts there and lands there. With pull requests, "Into branch" wins where it is filled; empty, it is this branch, no longer the repository's default **[D]**.

## Open, for the owner

What happens to work in progress when the branch changes?

- **A, From now on**: tasks in progress keep the branch they started from and land there. Cheap, nothing can conflict. Two branches for a while.
- **B, Everything moves**: tasks in progress are moved onto the new branch before they land; one that does not fit waits for him. One branch at once. More to build, and a move can stop on a conflict.

The designer's pick is A: the change is rare, and it never touches work that is nearly done. A task that has to move can be started again.
