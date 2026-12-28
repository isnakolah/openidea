# OpenIDEA designs

The record of past design rounds. **New designs are drawn in the design book**, `.openidea/design/`:
what is built and what is coming next, in one place. Open it in the **Design** tab of the factory, or
start with `pnpm design list`. Don't add a folder here for a new round.

Every design canvas made before the book, one folder per topic. In each folder,
`project/` holds the screens (`*.dc.html`) and `canvas.json`, which places them on
the canvas. `other-screens/` holds screens that were drawn but are not on the canvas.

The screens need the Design canvas runtime to be interactive. Opened directly in a
browser they show their layout, with placeholders such as `{{name}}` left in.

| Folder | What it shows |
| --- | --- |
| [agent-workbench](agent-workbench) | The first agent design: spec, follow mode, launcher, work items, review and commit |
| [api-testing](api-testing) | Sending requests, flows and tests in the Endpoints window |
| [azure-view](azure-view) | The Azure view in the factory board, round 2: the system live and in the past, pipelines, alerts, logs, incidents, a page per resource, access, cost, Azure in the editor and tool windows, every state. Also the rework of the IDE's popups |
| [browser-and-reading](browser-and-reading) | Built-in browser, reading mode, comments to Claude, context menu |
| [browser-tabs](browser-tabs) | Browser tabs per workspace, and Claude driving one of them |
| [chat-request-dock](chat-request-dock) | Questions, approvals and reports docked above the message box |
| [claude-live-session](claude-live-session) | Claude working inside the IDE's own windows |
| [follow-and-handover](follow-and-handover) | Following an agent through each window, and handing work over |
| [game-factory-first-idea](game-factory-first-idea) | The first game factory idea, from idea to after launch, and a [critique of the game development workflow](game-factory-first-idea/critique.md) |
| [game-studio](game-studio) | A whole game studio inside the IDE: Game, Work, Plan, Design, World and Assets for a game project. You play, pause, point at a thing and say what you want; the agents work the open-source tools, and "Take the Controls" opens the tool itself; `canvas-source/` generates the screens; start with [HANDOVER.md](game-studio/HANDOVER.md) |
| [recent-sessions](recent-sessions) | Quick switch, Sessions window, notifications, usage, run control |
| [renew-driven-by-claude](renew-driven-by-claude) | Fixing a game jump with Claude beside the running game |
| [run-toolbar](run-toolbar) | The run toolbar and all its states |
| [session-switcher](session-switcher) | One switcher for sessions and worktrees |
| [software-factory](software-factory) | The software factory: current screens, decisions and plan; `first-round/` has the earlier screens |
| [symbol-hover-card](symbol-hover-card) | Options for a richer symbol hover card |
| [symbol-hover-card-scenarios](symbol-hover-card-scenarios) | The chosen hover card in every case: errors, docs, debugger, blame |
| [top-and-bottom-bars](top-and-bottom-bars) | Title bar and status bar, standard and compact |
| [work-board](work-board) | The Work board, opened tasks and Jira tickets (copied 22 December 2026, still changing) |

Names, tickets and projects in the screens are sample data.
