//! Keeps the computer from going to sleep on its own: System Settings › Keep the computer awake.
//!
//! [`reason`] decides from the setting and the work at hand, and [`KeepAwake`] holds what the
//! operating system needs for it, one hold at a time. The display may still turn off, and closing
//! the lid still puts a laptop to sleep, unless [`lid`] is allowed to prevent that.
//!
//! Each operating system is one file with a [`System`]. Windows (`SetThreadExecutionState`) and
//! Linux (a logind or portal inhibitor) have none yet: see [`SUPPORTED`].

use ide_core::work::Work;
use std::io;
use std::path::PathBuf;
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

pub mod lid;
use lid::Supply;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
pub use macos::Power;

#[cfg(not(target_os = "macos"))]
mod unsupported;
#[cfg(not(target_os = "macos"))]
pub use unsupported::Power;

/// Whether [`Power`] can do it here. The Settings page offers the choice on the same systems.
pub const SUPPORTED: bool = cfg!(target_os = "macos");

/// Between two steps of the same work nothing runs for a moment. A computer left alone for long
/// enough would go to sleep in that moment, so the hold outlasts the work by this.
const LINGER: Duration = Duration::from_secs(30);

/// Changes of the work are told. This catches the ones that are not (a run of a checkout no window
/// shows, an agent on a remote host), and the battery.
const LOOK_AGAIN: Duration = Duration::from_secs(60);

/// `general.keepAwake`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Setting {
    Never,
    WhileWorking,
    Always,
}

impl Setting {
    /// The setting as its file spells it; anything else is the default.
    pub fn of(value: &str) -> Self {
        match value {
            "whileWorking" => Self::WhileWorking,
            "always" => Self::Always,
            _ => Self::Never,
        }
    }
}

/// Why the computer stays awake.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reason {
    Working,
    Open,
}

impl Reason {
    /// What the system lists for the hold (`pmset -g assertions`).
    pub fn text(self) -> &'static str {
        match self {
            Self::Working => "OpenIDEA: agents or tasks are running",
            Self::Open => "OpenIDEA is open",
        }
    }
}

/// On battery nothing is held from this charge down...
const LOW: u8 = 20;
/// ...until it is above this one again, or the power is back.
const ENOUGH: u8 = 25;

/// Whether the work or the setting asks for it, whatever the battery says.
pub fn reason(setting: Setting, work: Work) -> Option<Reason> {
    match setting {
        Setting::Never => None,
        Setting::WhileWorking => work.any().then_some(Reason::Working),
        Setting::Always => Some(Reason::Open),
    }
}

/// Whether the battery is too low to hold anything; `was` is the answer before this one.
pub fn is_low(supply: Supply, was: bool) -> bool {
    match supply {
        Supply::Mains { .. } => false,
        Supply::Battery(charge) => charge <= if was { ENOUGH } else { LOW },
        Supply::Unknown => was,
    }
}

/// What the person chose, and what goes on.
#[derive(Clone, Copy, Debug)]
pub struct Ask {
    pub setting: Setting,
    /// "Also with the lid closed".
    pub lid: bool,
    pub work: Work,
}

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum Decision {
    #[default]
    Rest,
    /// It would be kept awake, but the battery is low.
    LowBattery,
    Awake {
        reason: Reason,
        lid: bool,
    },
}

/// `allowed`: the sudo rule is installed. `was_low`: [`is_low`] before.
pub fn decide(ask: Ask, supply: Supply, was_low: bool, allowed: bool) -> Decision {
    match reason(ask.setting, ask.work) {
        None => Decision::Rest,
        Some(_) if is_low(supply, was_low) => Decision::LowBattery,
        // Without knowing the charge a closed laptop could run empty.
        Some(reason) => Decision::Awake { reason, lid: ask.lid && allowed && supply != Supply::Unknown },
    }
}

/// What an operating system offers against sleep, and how its tools are run.
pub trait System {
    /// The computer stays awake until this is dropped.
    type Hold;

    fn hold(&self, reason: &str) -> io::Result<Self::Hold>;
    /// Runs a program to its end; its output, or an error with what it said.
    fn run(&self, program: &str, args: &[&str]) -> io::Result<String>;
    /// Starts a shell script that outlives this process.
    fn detach(&self, script: &str, args: &[&str]) -> io::Result<()>;
    fn exists(&self, path: &str) -> bool;
}

/// Who switched the system's sleep off.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Lid {
    On,
    Ours,
    /// It was off before: someone's own setting, which stays as it is.
    Theirs,
}

/// The setting, "Also with the lid closed", and why it stays awake: what a look goes by.
type Asked = (Setting, bool, Option<Reason>);

pub struct KeepAwake<S: System> {
    system: S,
    /// Exists while sleep is switched off by this app, also across a crash.
    marker: PathBuf,
    held: Option<(Reason, S::Hold)>,
    lid: Lid,
    decision: Decision,
    low: bool,
    /// Since when a hold for work has had none.
    idle_since: Option<Instant>,
    /// What was asked at the last look, and when. Looking runs programs, and changes come often.
    looked: Option<(Asked, Instant)>,
    /// The system refused, which is logged once.
    refused: bool,
}

impl<S: System> KeepAwake<S> {
    pub fn new(system: S, marker: PathBuf) -> Self {
        Self {
            system,
            marker,
            held: None,
            lid: Lid::On,
            decision: Decision::Rest,
            low: false,
            idle_since: None,
            looked: None,
            refused: false,
        }
    }

    /// What is in force, which is less than decided where the system refused.
    pub fn status(&self) -> Decision {
        match (self.decision, &self.held) {
            (Decision::Awake { .. }, None) => Decision::Rest,
            (Decision::Awake { reason, .. }, Some(_)) => Decision::Awake { reason, lid: self.lid != Lid::On },
            (decision, _) => decision,
        }
    }

    /// Takes, changes or gives up the hold as `ask` and the battery want it. Runs programs, so it
    /// blocks. Answers when to look again if no change is told before; `None` leaves it to the
    /// next change.
    pub fn update(&mut self, mut ask: Ask, now: Instant) -> Option<Duration> {
        let mut linger = None;
        let held = self.held.as_ref().map(|(reason, _)| *reason);
        if ask.setting == Setting::WhileWorking && !ask.work.any() && held == Some(Reason::Working) {
            let idle = now.saturating_duration_since(*self.idle_since.get_or_insert(now));
            if idle < LINGER {
                linger = Some(LINGER - idle);
                ask.work.agents = true;
            }
        }
        if linger.is_none() {
            self.idle_since = None;
        }
        let asked = (ask.setting, ask.lid, reason(ask.setting, ask.work));
        if let Some((before, at)) = self.looked
            && before == asked
            && let Some(left) = LOOK_AGAIN.checked_sub(now.saturating_duration_since(at)).filter(|d| !d.is_zero())
        {
            return Some(linger.map_or(left, |l| l.min(left)));
        }
        self.looked = asked.2.map(|_| (asked, now));

        let supply = if asked.2.is_some() { lid::supply(&self.system) } else { Supply::Unknown };
        let was_low = self.low && ask.setting != Setting::Never;
        self.decision = decide(ask, supply, was_low, lid::is_installed(&self.system));
        self.low = is_low(supply, was_low);

        let (wanted, closed) = match self.decision {
            Decision::Awake { reason, lid } => (Some(reason), lid),
            _ => (None, false),
        };
        if held != wanted {
            // The old hold goes first: there is never more than one.
            self.held = None;
            self.held = wanted.and_then(|reason| {
                let hold = self.system.hold(reason.text());
                Some((reason, self.told(hold)?))
            });
        }
        let missing = wanted.is_some() && self.held.is_none();
        let lid = if closed { self.keep_lid().map(|()| false) } else { self.release_lid() };
        // Without the rule a try more changes nothing.
        let failed = lid.is_err() && lid::is_installed(&self.system);
        if self.told(lid) == Some(true) {
            lid::sleep_if_closed(&self.system);
        }
        if missing || failed || ask.setting == Setting::WhileWorking {
            return Some(linger.unwrap_or(LOOK_AGAIN));
        }
        // On a computer without a battery only a change of the setting matters now.
        (wanted.is_some() && (closed || supply != Supply::Mains { battery: false })
            || self.decision == Decision::LowBattery)
            .then_some(LOOK_AGAIN)
    }

    /// The rule was installed: the next look goes by it.
    pub fn lid_allowed(&mut self) {
        self.looked = None;
    }

    /// Lets go of everything, at the end of the app. `sleep`: a closed laptop goes to sleep then.
    pub fn stop(&mut self, sleep: bool) {
        self.held = None;
        self.decision = Decision::Rest;
        let released = self.release_lid();
        if self.told(released) == Some(true) && sleep {
            lid::sleep_if_closed(&self.system);
        }
    }

    /// "Also with the lid closed" was turned off: restores sleep, then removes the rule it needs.
    pub fn forbid_lid(&mut self) -> io::Result<()> {
        self.looked = None;
        let ours = self.release_lid()?;
        lid::remove_rule(&self.system)?;
        if ours {
            lid::sleep_if_closed(&self.system);
        }
        Ok(())
    }

    /// Switches the system's sleep off, unless it is.
    fn keep_lid(&mut self) -> io::Result<()> {
        let off = lid::is_sleep_off(&self.system)?;
        match self.lid {
            Lid::Ours if off => return Ok(()),
            _ if off && !self.marker.exists() => {
                self.lid = Lid::Theirs;
                return Ok(());
            }
            // On, or switched on by someone meanwhile: another OpenIDEA that stopped, most likely.
            _ => {}
        }
        // The marker and the watchdog first: from here on a crash leaves nothing switched off.
        let started = SystemTime::now().duration_since(UNIX_EPOCH).unwrap_or_default().as_nanos();
        let app = std::process::id().to_string();
        let token = format!("{app} {started}");
        std::fs::write(&self.marker, &token)?;
        let marker = self.marker.to_string_lossy().into_owned();
        let begun = self.system.detach(lid::WATCHDOG, &[&app, &marker, &token]);
        if let Err(error) = begun.and_then(|()| lid::switch_sleep_off(&self.system, true)) {
            // With sleep still off from before a crash the marker stays, to restore it later.
            if !off {
                self.unmark()?;
            }
            self.lid = Lid::On;
            return Err(error);
        }
        self.lid = Lid::Ours;
        Ok(())
    }

    /// Restores sleep if this app switched it off, now or before a crash; whether it did.
    fn release_lid(&mut self) -> io::Result<bool> {
        if self.lid != Lid::Ours && !self.marker.exists() {
            self.lid = Lid::On;
            return Ok(false);
        }
        if lid::is_sleep_off(&self.system)? {
            lid::switch_sleep_off(&self.system, false)?;
        }
        self.lid = Lid::On;
        // Without the marker the watchdog ends too.
        self.unmark()?;
        Ok(true)
    }

    fn unmark(&self) -> io::Result<()> {
        match std::fs::remove_file(&self.marker) {
            Err(e) if e.kind() != io::ErrorKind::NotFound => Err(e),
            _ => Ok(()),
        }
    }

    fn told<T>(&mut self, result: io::Result<T>) -> Option<T> {
        match result {
            Ok(value) => Some(value),
            Err(error) => {
                if !std::mem::replace(&mut self.refused, true) {
                    tracing::warn!(%error, "cannot change whether the computer sleeps");
                }
                None
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::{Cell, RefCell};
    use std::collections::HashMap;
    use std::rc::Rc;

    const NOTHING: Work = Work { agents: false, runs: false, debugging: false, builds: false };
    const AGENT: Work = Work { agents: true, ..NOTHING };
    const MAINS: Supply = Supply::Mains { battery: true };
    const OFF: &str = "/usr/bin/sudo -n /usr/bin/pmset -a disablesleep 1";
    const ON: &str = "/usr/bin/sudo -n /usr/bin/pmset -a disablesleep 0";
    const SLEEP: &str = "/usr/bin/pmset sleepnow";

    /// A Mac: its holds, its settings, and every program run on it.
    #[derive(Clone)]
    pub(crate) struct Fake(Rc<Mac>);

    struct Mac {
        held: RefCell<Vec<String>>,
        refuses: Cell<bool>,
        sleep_off: Cell<bool>,
        lid: Cell<&'static str>,
        power: RefCell<String>,
        rule: Cell<bool>,
        installs: Cell<bool>,
        answers: RefCell<HashMap<String, Result<String, String>>>,
        ran: RefCell<Vec<String>>,
        watchdogs: RefCell<Vec<Vec<String>>>,
    }

    impl Default for Fake {
        fn default() -> Self {
            let mac = Self(Rc::new(Mac {
                held: RefCell::default(),
                refuses: Cell::new(false),
                sleep_off: Cell::new(false),
                lid: Cell::new("\"AppleClamshellCausesSleep\" = Yes\n\"AppleClamshellState\" = No"),
                power: RefCell::default(),
                rule: Cell::new(false),
                installs: Cell::new(false),
                answers: RefCell::default(),
                ran: RefCell::default(),
                watchdogs: RefCell::default(),
            }));
            mac.answers("/usr/bin/id -un", Ok("noor\n"));
            mac.power(None);
            mac
        }
    }

    pub(crate) struct FakeHold(Fake, String);

    impl Drop for FakeHold {
        fn drop(&mut self) {
            self.0.0.held.borrow_mut().retain(|reason| *reason != self.1);
        }
    }

    impl System for Fake {
        type Hold = FakeHold;

        fn hold(&self, reason: &str) -> io::Result<FakeHold> {
            if self.0.refuses.get() {
                return Err(io::Error::other("refused"));
            }
            assert!(self.held().is_empty(), "a second hold beside {:?}", self.held());
            self.0.held.borrow_mut().push(reason.to_owned());
            Ok(FakeHold(self.clone(), reason.to_owned()))
        }

        fn run(&self, program: &str, args: &[&str]) -> io::Result<String> {
            let command = format!("{program} {}", args.join(" "));
            self.0.ran.borrow_mut().push(command.clone());
            let answers = self.0.answers.borrow();
            if let Some(answer) = answers.iter().find(|(start, _)| command.starts_with(*start)).map(|(_, a)| a) {
                return answer.clone().map_err(io::Error::other);
            }
            if program == "/usr/bin/sudo" && !self.0.rule.get() {
                return Err(io::Error::other("sudo: a password is required"));
            }
            match command.as_str() {
                OFF => self.0.sleep_off.set(true),
                ON => self.0.sleep_off.set(false),
                "/usr/bin/sudo -n /bin/rm -f /etc/sudoers.d/openidea-keep-awake" => self.0.rule.set(false),
                "/usr/bin/pmset -g" => {
                    let off = if self.0.sleep_off.get() { " SleepDisabled\t\t1\n" } else { "" };
                    return Ok(format!("System-wide power settings:\n{off} sleep                1\n"));
                }
                "/usr/bin/pmset -g batt" => return Ok(self.0.power.borrow().clone()),
                _ if program == "/usr/sbin/ioreg" => return Ok(self.0.lid.get().into()),
                _ if program == "/usr/bin/osascript" => self.0.rule.set(self.0.installs.get()),
                _ => {}
            }
            Ok(String::new())
        }

        fn detach(&self, script: &str, args: &[&str]) -> io::Result<()> {
            assert_eq!(script, lid::WATCHDOG);
            self.0.watchdogs.borrow_mut().push(args.iter().map(|a| (*a).to_owned()).collect());
            Ok(())
        }

        fn exists(&self, path: &str) -> bool {
            assert_eq!(path, lid::RULE_PATH);
            self.0.rule.get()
        }
    }

    impl Fake {
        /// With the lid allowed for.
        fn allowed() -> Self {
            let system = Self::default();
            system.0.rule.set(true);
            system
        }

        pub(crate) fn installs_rule(&self) {
            self.0.installs.set(true);
        }

        pub(crate) fn answers(&self, command: &str, answer: Result<&str, &str>) {
            let answer = answer.map(str::to_owned).map_err(str::to_owned);
            self.0.answers.borrow_mut().insert(command.into(), answer);
        }

        pub(crate) fn ran(&self) -> Vec<String> {
            self.0.ran.borrow().clone()
        }

        fn count(&self, command: &str) -> usize {
            self.ran().iter().filter(|c| *c == command).count()
        }

        fn held(&self) -> Vec<String> {
            self.0.held.borrow().clone()
        }

        fn close_lid(&self) {
            self.0.lid.set("\"AppleClamshellCausesSleep\" = Yes\n\"AppleClamshellState\" = Yes");
        }

        /// On battery with this charge, or on mains.
        fn power(&self, battery: Option<u8>) {
            let (source, charge) = battery.map_or(("AC Power", 80), |charge| ("Battery Power", charge));
            *self.0.power.borrow_mut() =
                format!("Now drawing from '{source}'\n -InternalBattery-0 (id=1)\t{charge}%; present: true\n");
        }
    }

    struct Desk {
        system: Fake,
        awake: KeepAwake<Fake>,
        start: Instant,
        dir: tempfile::TempDir,
    }

    impl Desk {
        fn new(system: Fake) -> Self {
            let dir = tempfile::tempdir().unwrap();
            let awake = KeepAwake::new(system.clone(), dir.path().join("marker"));
            Self { system, awake, start: Instant::now(), dir }
        }

        fn marked(&self) -> bool {
            self.dir.path().join("marker").exists()
        }

        /// With "Also with the lid closed" on, `at` seconds in.
        fn look(&mut self, setting: Setting, work: Work, at: u64) -> Option<Duration> {
            self.ask(setting, true, work, at)
        }

        fn ask(&mut self, setting: Setting, lid: bool, work: Work, at: u64) -> Option<Duration> {
            self.awake.update(Ask { setting, lid, work }, self.start + Duration::from_secs(at))
        }
    }

    #[test]
    fn the_setting_and_the_work_give_the_reason() {
        use Setting::{Always, Never, WhileWorking};
        let run = Work { runs: true, ..NOTHING };
        let debug = Work { debugging: true, ..NOTHING };
        let build = Work { builds: true, ..NOTHING };
        let all = Work { agents: true, runs: true, debugging: true, builds: true };
        for work in [NOTHING, AGENT, run, debug, build, all] {
            assert_eq!(reason(Never, work), None, "{work:?}");
            assert_eq!(reason(WhileWorking, work), (work != NOTHING).then_some(Reason::Working), "{work:?}");
            assert_eq!(reason(Always, work), Some(Reason::Open), "{work:?}");
        }
    }

    #[test]
    fn everything_decides() {
        use Decision::{Awake, LowBattery, Rest};
        use Setting::{Always, Never, WhileWorking};
        let working = |lid| Awake { reason: Reason::Working, lid };
        let open = |lid| Awake { reason: Reason::Open, lid };
        let desktop = Supply::Mains { battery: false };
        for (setting, lid, work, supply, was_low, allowed, expected) in [
            // Nothing asks for it: nothing else matters.
            (Never, false, AGENT, MAINS, false, false, Rest),
            (Never, true, AGENT, MAINS, false, true, Rest),
            (Never, true, AGENT, Supply::Battery(10), true, true, Rest),
            (WhileWorking, true, NOTHING, MAINS, false, true, Rest),
            (WhileWorking, true, NOTHING, Supply::Battery(10), true, true, Rest),
            // The lid needs the checkbox and the rule.
            (WhileWorking, false, AGENT, MAINS, false, false, working(false)),
            (WhileWorking, false, AGENT, MAINS, false, true, working(false)),
            (WhileWorking, true, AGENT, MAINS, false, false, working(false)),
            (WhileWorking, true, AGENT, MAINS, false, true, working(true)),
            (Always, false, NOTHING, MAINS, false, true, open(false)),
            (Always, true, NOTHING, MAINS, false, false, open(false)),
            (Always, true, NOTHING, MAINS, false, true, open(true)),
            (Always, true, NOTHING, desktop, false, true, open(true)),
            // A low battery ends all of it, until there is enough again.
            (WhileWorking, true, AGENT, Supply::Battery(21), false, true, working(true)),
            (WhileWorking, true, AGENT, Supply::Battery(20), false, true, LowBattery),
            (WhileWorking, false, AGENT, Supply::Battery(20), false, false, LowBattery),
            (WhileWorking, true, AGENT, Supply::Battery(25), true, true, LowBattery),
            (WhileWorking, true, AGENT, Supply::Battery(26), true, true, working(true)),
            (Always, true, NOTHING, Supply::Battery(20), false, true, LowBattery),
            (Always, true, NOTHING, Supply::Battery(25), true, true, LowBattery),
            (Always, true, NOTHING, MAINS, true, true, open(true)),
            // The charge can't be read.
            (WhileWorking, true, AGENT, Supply::Unknown, false, true, working(false)),
            (WhileWorking, true, AGENT, Supply::Unknown, true, true, LowBattery),
        ] {
            let ask = Ask { setting, lid, work };
            assert_eq!(decide(ask, supply, was_low, allowed), expected, "{ask:?} {supply:?} {was_low} {allowed}");
        }
    }

    #[test]
    fn a_missing_or_unknown_setting_is_never() {
        let default = ide_core::settings::GeneralSettings::default();
        assert_eq!(Setting::of(&default.keep_awake), Setting::Never);
        assert!(!default.keep_awake_lid_closed);
        assert_eq!(Setting::of(""), Setting::Never);
        assert_eq!(Setting::of("sometimes"), Setting::Never);
        assert_eq!(Setting::of("whileWorking"), Setting::WhileWorking);
        assert_eq!(Setting::of("always"), Setting::Always);
    }

    #[test]
    fn the_hold_follows_the_setting() {
        let mut desk = Desk::new(Fake::default());
        assert_eq!(desk.look(Setting::Never, AGENT, 0), None);
        assert!(desk.system.held().is_empty());

        desk.look(Setting::Always, NOTHING, 0);
        assert_eq!(desk.system.held(), ["OpenIDEA is open"]);
        desk.look(Setting::WhileWorking, AGENT, 0);
        assert_eq!(desk.system.held(), ["OpenIDEA: agents or tasks are running"]);
        // Turning it off does not wait.
        assert_eq!(desk.look(Setting::Never, AGENT, 0), None);
        assert!(desk.system.held().is_empty());

        desk.look(Setting::Always, NOTHING, 0);
        desk.look(Setting::WhileWorking, NOTHING, 0);
        assert!(desk.system.held().is_empty(), "nothing runs");
        // Never was the lid touched: the rule is not there.
        assert_eq!(desk.system.count(OFF) + desk.system.count(ON), 0);
    }

    #[test]
    fn the_hold_ends_a_moment_after_the_work() {
        let mut desk = Desk::new(Fake::allowed());
        assert_eq!(desk.look(Setting::WhileWorking, AGENT, 0), Some(LOOK_AGAIN));
        assert_eq!(desk.look(Setting::WhileWorking, NOTHING, 100), Some(LINGER));
        assert_eq!(desk.look(Setting::WhileWorking, NOTHING, 110), Some(Duration::from_secs(20)));
        assert_eq!(desk.system.held().len(), 1);
        assert!(desk.system.0.sleep_off.get());

        // The next step starts the wait over.
        desk.look(Setting::WhileWorking, AGENT, 120);
        assert_eq!(desk.look(Setting::WhileWorking, NOTHING, 200), Some(LINGER));
        assert_eq!(desk.look(Setting::WhileWorking, NOTHING, 230), Some(LOOK_AGAIN));
        assert!(desk.system.held().is_empty());
        assert!(!desk.system.0.sleep_off.get());
    }

    #[test]
    fn only_a_computer_with_a_battery_is_looked_at_while_it_is_always_awake() {
        let mut desk = Desk::new(Fake::default());
        assert_eq!(desk.look(Setting::Always, NOTHING, 0), Some(LOOK_AGAIN));
        *desk.system.0.power.borrow_mut() = "Now drawing from 'AC Power'\n".into();
        assert_eq!(desk.look(Setting::Always, NOTHING, 60), None);
    }

    #[test]
    fn changes_that_change_nothing_run_nothing() {
        let mut desk = Desk::new(Fake::allowed());
        desk.look(Setting::WhileWorking, AGENT, 0);
        let ran = desk.system.ran().len();
        let run = Work { runs: true, ..NOTHING };
        assert_eq!(desk.look(Setting::WhileWorking, run, 20), Some(Duration::from_secs(40)));
        assert_eq!(desk.system.ran().len(), ran);
        desk.look(Setting::WhileWorking, run, 60);
        assert!(desk.system.ran().len() > ran, "the battery is read again");
    }

    #[test]
    fn dropping_it_releases_the_hold() {
        let mut desk = Desk::new(Fake::default());
        desk.look(Setting::Always, NOTHING, 0);
        assert_eq!(desk.system.held().len(), 1);
        let Desk { system, awake, .. } = desk;
        drop(awake);
        assert!(system.held().is_empty());
    }

    #[test]
    fn a_refusal_is_tried_again() {
        let mut desk = Desk::new(Fake::default());
        desk.system.0.refuses.set(true);
        assert_eq!(desk.look(Setting::Always, NOTHING, 0), Some(LOOK_AGAIN));
        assert_eq!(desk.awake.status(), Decision::Rest);
        desk.system.0.refuses.set(false);
        desk.look(Setting::Always, NOTHING, 60);
        assert_eq!(desk.awake.status(), Decision::Awake { reason: Reason::Open, lid: false });
    }

    #[test]
    fn sleep_is_off_only_while_the_hold_needs_it() {
        let mut desk = Desk::new(Fake::allowed());
        desk.look(Setting::Always, NOTHING, 0);
        assert_eq!(desk.awake.status(), Decision::Awake { reason: Reason::Open, lid: true });
        assert!(desk.system.0.sleep_off.get() && desk.marked());
        let watchdogs = desk.system.0.watchdogs.borrow().clone();
        let marker = desk.dir.path().join("marker");
        let token = std::fs::read_to_string(&marker).unwrap();
        let app = std::process::id().to_string();
        assert_eq!(watchdogs, [vec![app, marker.to_string_lossy().into_owned(), token]]);
        // Another look changes nothing.
        desk.look(Setting::Always, NOTHING, 60);
        assert_eq!((desk.system.count(OFF), desk.system.0.watchdogs.borrow().len()), (1, 1));

        // Unchecked: the idle hold stays.
        desk.ask(Setting::Always, false, NOTHING, 70);
        assert_eq!(desk.awake.status(), Decision::Awake { reason: Reason::Open, lid: false });
        assert!(!desk.system.0.sleep_off.get() && !desk.marked());
        assert_eq!(desk.system.count(SLEEP), 0, "the lid is open");
    }

    #[test]
    fn a_closed_computer_sleeps_when_the_hold_ends() {
        let mut desk = Desk::new(Fake::allowed());
        desk.look(Setting::WhileWorking, AGENT, 0);
        desk.system.close_lid();
        desk.look(Setting::WhileWorking, NOTHING, 10);
        assert_eq!(desk.system.count(SLEEP), 0);
        desk.look(Setting::WhileWorking, NOTHING, 40);
        let ran = desk.system.ran();
        let at = |command: &str| ran.iter().position(|c| c == command).unwrap();
        assert!(at(ON) < at(SLEEP), "sleep is possible again first");

        // With a display on it, a closed laptop is in use.
        let mut desk = Desk::new(Fake::allowed());
        desk.look(Setting::Always, NOTHING, 0);
        desk.system.0.lid.set("\"AppleClamshellCausesSleep\" = No\n\"AppleClamshellState\" = Yes");
        desk.look(Setting::Never, NOTHING, 10);
        assert_eq!((desk.system.count(ON), desk.system.count(SLEEP)), (1, 0));
    }

    #[test]
    fn quitting_restores_sleep() {
        for (sleep, expected) in [(true, 1), (false, 0)] {
            let mut desk = Desk::new(Fake::allowed());
            desk.look(Setting::Always, NOTHING, 0);
            desk.system.close_lid();
            desk.awake.stop(sleep);
            assert!(desk.system.held().is_empty() && !desk.system.0.sleep_off.get() && !desk.marked());
            assert_eq!(desk.system.count(SLEEP), expected);
        }
    }

    #[test]
    fn someone_elses_setting_stays() {
        let mut desk = Desk::new(Fake::allowed());
        desk.system.0.sleep_off.set(true);
        desk.look(Setting::Always, NOTHING, 0);
        assert_eq!(desk.awake.status(), Decision::Awake { reason: Reason::Open, lid: true });
        assert!(!desk.marked());
        desk.system.close_lid();
        desk.look(Setting::Never, NOTHING, 10);
        desk.awake.stop(true);
        assert!(desk.system.0.sleep_off.get());
        assert_eq!(desk.system.count(OFF) + desk.system.count(ON) + desk.system.count(SLEEP), 0);
        assert!(desk.system.0.watchdogs.borrow().is_empty());
    }

    #[test]
    fn what_a_crash_left_is_restored_at_the_next_start() {
        let mut desk = Desk::new(Fake::allowed());
        std::fs::write(desk.dir.path().join("marker"), "1 1").unwrap();
        desk.system.0.sleep_off.set(true);
        desk.look(Setting::Never, NOTHING, 0);
        assert!(!desk.system.0.sleep_off.get() && !desk.marked());

        // Or taken over, with a watchdog of its own.
        let mut desk = Desk::new(Fake::allowed());
        std::fs::write(desk.dir.path().join("marker"), "1 1").unwrap();
        desk.system.0.sleep_off.set(true);
        desk.look(Setting::Always, NOTHING, 0);
        assert_eq!(desk.system.0.watchdogs.borrow().len(), 1);
        assert_ne!(std::fs::read_to_string(desk.dir.path().join("marker")).unwrap(), "1 1");
        desk.look(Setting::Never, NOTHING, 10);
        assert!(!desk.system.0.sleep_off.get());
    }

    #[test]
    fn a_sleep_that_was_not_restored_is_tried_again() {
        let mut desk = Desk::new(Fake::allowed());
        desk.look(Setting::Always, NOTHING, 0);
        desk.system.answers(ON, Err("sudo: a password is required"));
        assert_eq!(desk.look(Setting::Never, NOTHING, 10), Some(LOOK_AGAIN));
        assert!(desk.marked(), "the watchdog and the next start still know");
        desk.system.0.answers.borrow_mut().remove(ON);
        assert_eq!(desk.look(Setting::Never, NOTHING, 70), None);
        assert!(!desk.marked() && !desk.system.0.sleep_off.get());
    }

    #[test]
    fn a_low_battery_ends_the_hold_until_there_is_enough() {
        let mut desk = Desk::new(Fake::allowed());
        desk.system.power(Some(21));
        desk.look(Setting::WhileWorking, AGENT, 0);
        assert!(desk.system.0.sleep_off.get());
        desk.system.power(Some(20));
        assert_eq!(desk.look(Setting::WhileWorking, AGENT, 60), Some(LOOK_AGAIN));
        assert_eq!(desk.awake.status(), Decision::LowBattery);
        assert!(desk.system.held().is_empty() && !desk.system.0.sleep_off.get());
        desk.system.power(Some(25));
        desk.look(Setting::WhileWorking, AGENT, 120);
        assert_eq!(desk.awake.status(), Decision::LowBattery);
        desk.system.power(Some(26));
        desk.look(Setting::WhileWorking, AGENT, 180);
        assert_eq!(desk.awake.status(), Decision::Awake { reason: Reason::Working, lid: true });
        desk.system.power(Some(9));
        desk.look(Setting::WhileWorking, AGENT, 240);
        desk.system.power(None);
        desk.look(Setting::WhileWorking, AGENT, 300);
        assert_eq!(desk.awake.status(), Decision::Awake { reason: Reason::Working, lid: true });
    }

    #[test]
    fn unchecking_restores_sleep_before_the_rule_goes() {
        let mut desk = Desk::new(Fake::allowed());
        desk.look(Setting::Always, NOTHING, 0);
        desk.awake.forbid_lid().unwrap();
        let ran = desk.system.ran();
        let at = |start: &str| ran.iter().position(|c| c.starts_with(start)).unwrap();
        assert!(at(ON) < at("/usr/bin/sudo -n /bin/rm -f"));
        assert!(!desk.system.0.rule.get() && !desk.system.0.sleep_off.get());
        // Without the rule there is nothing left to do.
        let before = desk.system.ran().len();
        desk.awake.forbid_lid().unwrap();
        assert_eq!(desk.system.ran().len(), before);
    }
}
