//! What was found out about the project itself: how it is built and tested, what the team keeps to
//! and which folders it leaves alone. The host fills [`SetupFacts`] while it reads; the person's own
//! commands and choices are put over it with every conclusion.

use super::evidence::*;
use crate::model::*;

/// Names of failing tests that are kept.
const MOST_FAILING: usize = 50;

impl TriedCommand {
    /// Nothing found and nothing tried.
    pub fn unknown() -> Self {
        Self {
            command: None,
            from: None,
            state: TryState::NotTried,
            ms: None,
            passed: None,
            total: None,
            failing: Vec::new(),
            missing: None,
            note: None,
        }
    }

    /// Another command: what an earlier one gave says nothing about it.
    fn replace(&mut self, command: Option<String>, from: Option<String>) {
        if self.command == command {
            if from.is_some() {
                self.from = from;
            }
            return;
        }
        *self = Self { command, from, ..Self::unknown() };
    }

    /// How many tests fail: `Some(0)` when only that some do is known, `None` when none does. A run
    /// that is tried again counts until its new result is there.
    pub fn fails(&self) -> Option<u32> {
        let counted = self.total.zip(self.passed).map_or(0, |(total, passed)| total.saturating_sub(passed));
        let known = counted.max(self.failing.len() as u32);
        match self.state {
            TryState::Failed => Some(known),
            TryState::Trying if known > 0 => Some(known),
            _ => None,
        }
    }
}

impl SetupFacts {
    /// Before anything was read.
    pub fn unknown() -> Self {
        Self {
            build: TriedCommand::unknown(),
            tests: TriedCommand::unknown(),
            runs: Vec::new(),
            follows: Vec::new(),
            tickets: Vec::new(),
            left: Vec::new(),
            old_branches: 0,
            git: GitState::Ready,
            commits_read: 0,
            branch: None,
        }
    }

    /// The factory works from another branch: what the commands gave says nothing about that one.
    pub(super) fn moved(&mut self) {
        for tried in [&mut self.build, &mut self.tests] {
            *tried = TriedCommand { command: tried.command.take(), from: tried.from.take(), ..TriedCommand::unknown() };
        }
        if let Some(branch) = &mut self.branch {
            branch.ahead = 0;
        }
    }

    pub fn command(&self, which: SetupCommand) -> &TriedCommand {
        match which {
            SetupCommand::Build => &self.build,
            SetupCommand::Tests => &self.tests,
        }
    }

    pub fn command_mut(&mut self, which: SetupCommand) -> &mut TriedCommand {
        match which {
            SetupCommand::Build => &mut self.build,
            SetupCommand::Tests => &mut self.tests,
        }
    }

    /// The command the project's own files name, and the file. The result of the same one stays.
    pub fn found_command(&mut self, which: SetupCommand, command: Option<String>, from: Option<String>) {
        self.command_mut(which).replace(command, from);
    }

    /// The command runs now. The last result stays until the new one is there.
    pub fn trying(&mut self, which: SetupCommand) {
        self.command_mut(which).state = TryState::Trying;
    }

    /// `counts`: tests that passed, and all of them.
    pub fn passed(&mut self, which: SetupCommand, ms: f64, counts: Option<(u32, u32)>) {
        self.ended(which, TryState::Passed, Some(ms), counts);
    }

    /// `note`: the end of what it printed, when the names of the failing tests are not known.
    pub fn failed(
        &mut self,
        which: SetupCommand,
        ms: f64,
        counts: Option<(u32, u32)>,
        failing: Vec<FailingTest>,
        note: Option<String>,
    ) {
        let tried = self.ended(which, TryState::Failed, Some(ms), counts);
        tried.failing = failing
            .into_iter()
            .take(MOST_FAILING)
            .map(|f| FailingTest { name: short(&f.name, 200), why: f.why.map(|w| short(&w, 200)) })
            .collect();
        tried.note = note.map(|n| scrub(&n));
    }

    /// The command could not start: a tool is missing, or `note` says why.
    pub fn can_not_run(&mut self, which: SetupCommand, missing: Option<MissingTool>, note: Option<String>) {
        let tried = self.ended(which, TryState::CanNotRun, None, None);
        tried.missing = missing;
        tried.note = note.map(|n| scrub(&n));
    }

    fn ended(
        &mut self,
        which: SetupCommand,
        state: TryState,
        ms: Option<f64>,
        counts: Option<(u32, u32)>,
    ) -> &mut TriedCommand {
        let tried = self.command_mut(which);
        *tried = TriedCommand {
            command: tried.command.take(),
            from: tried.from.take(),
            state,
            ms,
            passed: counts.map(|c| c.0),
            total: counts.map(|c| c.1),
            ..TriedCommand::unknown()
        };
        tried
    }

    /// A command that was running when the reading stopped has no result.
    pub fn nothing_runs(&mut self) {
        for tried in [&mut self.build, &mut self.tests] {
            if tried.state == TryState::Trying {
                tried.state = if tried.fails().is_some() { TryState::Failed } else { TryState::NotTried };
            }
        }
    }

    /// Something the team keeps to; the same path again replaces it.
    pub fn follow(&mut self, file: FollowedFile) {
        match self.follows.iter_mut().find(|f| f.path == file.path) {
            Some(known) => *known = file,
            None => self.follows.push(file),
        }
    }

    /// The checkouts with work that is not committed. The team never writes in them.
    pub fn left_alone(&mut self, checkouts: &[WorktreeFact]) {
        self.left = checkouts
            .iter()
            .filter(|w| !w.dirty.is_empty())
            .map(|w| LeftFolder { path: w.name.clone(), uncommitted: w.dirty.len() as u32, here: w.main })
            .collect();
    }

    /// Counts what one tracker gave. `total`: how many open ones it has, when it says so; the person's
    /// are then the open ones among them. Otherwise theirs are all that can have a card, so that none
    /// for them means no card.
    pub fn count_tickets(&mut self, tracker: &str, tickets: &[TicketFact], total: Option<u32>) {
        let of = |yes: &dyn Fn(&TicketFact) -> bool| {
            tickets.iter().filter(|t| t.provider == tracker && yes(t)).count() as u32
        };
        let mine = match total {
            Some(_) => of(&|t| t.merged.is_none() && t.open && t.is_related()),
            None => of(&|t| t.is_related() && (t.open || t.done || t.merged == Some(true))),
        };
        let others = of(&|t| t.merged.is_none() && t.open && !t.is_related());
        let counts = TicketCounts {
            tracker: tracker.into(),
            mine,
            // Most tickets of others are only counted, never read.
            others: others.max(total.unwrap_or(0).saturating_sub(mine)),
            pull_requests: of(&|t| t.merged.is_some() && t.open && t.is_related()),
            read: of(&|t| t.merged.is_none()),
            total,
        };
        match self.tickets.iter_mut().find(|t| t.tracker == tracker) {
            Some(known) => *known = counts,
            None => self.tickets.push(counts),
        }
    }

    /// Forgets what came from a source the person left out.
    pub(super) fn forget(&mut self, source: &str) {
        let tracker = match source {
            source::GITHUB => "GitHub",
            source::JIRA => "Jira",
            source::AZURE => "Azure DevOps",
            source::COMMITS => {
                self.commits_read = 0;
                self.old_branches = 0;
                return;
            }
            source::WORKTREES => return self.left.clear(),
            source::CHECKS => {
                self.build = TriedCommand::unknown();
                self.tests = TriedCommand::unknown();
                return;
            }
            _ => return,
        };
        self.tickets.retain(|t| t.tracker != tracker);
    }

    /// Puts the person's commands and choices over what was found. `aside` keeps what they left out,
    /// so that taking it back brings it back whole.
    pub(super) fn apply(&mut self, edits: &[SetupEdit], aside: &mut Vec<FollowedFile>) {
        for edit in edits {
            match edit {
                SetupEdit::Command { which, line } => self.command_mut(*which).replace(Some(line.clone()), None),
                SetupEdit::Follow { path, on: true } => {
                    let kept = aside.iter().position(|f| f.path == *path).map(|i| aside.remove(i));
                    if !self.follows.iter().any(|f| f.path == *path) {
                        let new = || FollowedFile { path: path.clone(), lines: None, items: None, skill: false };
                        self.follows.push(kept.unwrap_or_else(new));
                    }
                }
                SetupEdit::Follow { path, on: false } => {
                    if let Some(i) = self.follows.iter().position(|f| f.path == *path) {
                        let left = self.follows.remove(i);
                        aside.retain(|f| f.path != left.path);
                        aside.push(left);
                    }
                }
                _ => {}
            }
        }
    }
}

/// Why `line` can't be the project's build or test command. It is written into the project, so it
/// must not hold a secret.
pub(super) fn refuse_command(line: &str) -> Option<&'static str> {
    if line.trim().is_empty() {
        Some("Write the command")
    } else if line.trim().contains(['\n', '\r']) {
        Some("A command is one line")
    } else if scrub(line) != line {
        Some("The command holds a secret, and it is written into the project. Put the secret into the environment")
    } else {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_result_belongs_to_its_command() {
        let mut f = SetupFacts::unknown();
        f.found_command(SetupCommand::Tests, Some("dotnet test".into()), Some("orders.sln".into()));
        f.failed(SetupCommand::Tests, 72_000.0, Some((309, 311)), Vec::new(), None);
        assert_eq!(f.tests.fails(), Some(2));
        // Found again, the same: its result stays.
        f.found_command(SetupCommand::Tests, Some("dotnet test".into()), Some("orders.sln".into()));
        assert_eq!((f.tests.state, f.tests.fails()), (TryState::Failed, Some(2)));
        f.trying(SetupCommand::Tests);
        assert_eq!(f.tests.fails(), Some(2), "until the new result is there");
        f.passed(SetupCommand::Tests, 70_000.0, Some((311, 311)));
        assert_eq!((f.tests.fails(), f.tests.from.as_deref()), (None, Some("orders.sln")));

        let own = [SetupEdit::Command { which: SetupCommand::Tests, line: "dotnet test tests/Orders".into() }];
        f.apply(&own, &mut Vec::new());
        assert_eq!((f.tests.state, f.tests.total, f.tests.from.as_deref()), (TryState::NotTried, None, None));
        f.passed(SetupCommand::Tests, 10.0, None);
        f.apply(&own, &mut Vec::new());
        assert_eq!(f.tests.state, TryState::Passed, "applying it again changes nothing");
    }

    #[test]
    fn a_file_that_is_not_followed_comes_back_whole() {
        let file = FollowedFile { path: "CLAUDE.md".into(), lines: Some(42), items: None, skill: false };
        let mut f = SetupFacts::unknown();
        f.follow(file.clone());
        let mut aside = Vec::new();
        f.apply(&[SetupEdit::Follow { path: "CLAUDE.md".into(), on: false }], &mut aside);
        assert!(f.follows.is_empty());
        // Read again, it is still left out.
        f.follow(file.clone());
        f.apply(&[SetupEdit::Follow { path: "CLAUDE.md".into(), on: false }], &mut aside);
        assert!(f.follows.is_empty());
        f.apply(&[SetupEdit::Follow { path: "CLAUDE.md".into(), on: true }], &mut aside);
        assert_eq!(f.follows, [file]);
        assert!(aside.is_empty());
    }

    #[test]
    fn a_command_with_a_secret_is_refused() {
        assert!(refuse_command(&format!("API_{}=abcd1234efgh npm test", "TOKEN")).is_some());
        assert!(refuse_command("  ").is_some() && refuse_command("a\nb").is_some());
        assert_eq!(refuse_command("dotnet test src/Orders.sln --filter Category!=Slow"), None);
    }
}
