//! A closed lid puts a laptop to sleep whatever an app holds, unless sleep is switched off for the
//! whole system, which only root may do. What is run for that, word for word, and what the answers
//! mean. Nothing but the checked user name ever becomes part of what root runs.

use crate::System;
use std::io;

pub const RULE_PATH: &str = "/etc/sudoers.d/openidea-keep-awake";

/// What sudo lets one user run without a password; `%s` is the user.
macro_rules! rule {
    () => {
        "%s ALL=(root) NOPASSWD: /usr/bin/pmset -a disablesleep 0, /usr/bin/pmset -a disablesleep 1, \
         /bin/rm -f /etc/sudoers.d/openidea-keep-awake"
    };
}

/// Run once as root, with the user name as its one argument. sudo skips a file with a dot in its
/// name, so the rule counts only once it is checked and in place.
const INSTALL: &str = concat!(
    r#"set -eu
export LC_ALL=C
umask 077
case "$1" in ''|-*|ALL|*[!A-Za-z0-9._-]*) exit 64 ;; esac
new=$(/usr/bin/mktemp /etc/sudoers.d/.openidea-keep-awake.XXXXXX)
trap '/bin/rm -f "$new"' EXIT
/usr/bin/printf '"#,
    rule!(),
    r#"\n' "$1" > "$new"
/usr/sbin/chown root:wheel "$new"
/bin/chmod 0440 "$new"
/usr/sbin/visudo -cf "$new" > /dev/null
/bin/mv -f "$new" /etc/sudoers.d/openidea-keep-awake
"#
);

/// Shows the system's password prompt, then runs its first argument with the second as root.
const ASK: [&str; 3] = [
    "on run argv",
    "do shell script \"/bin/sh -c \" & quoted form of (item 1 of argv) & \" openidea \" & quoted form of (item 2 of argv) \
     with prompt \"OpenIDEA wants to keep this computer awake while its lid is closed.\" with administrator privileges",
    "end run",
];

/// Waits until the app is gone or has let go, and restores sleep in the first case. Arguments: the
/// app's process, the marker file, and the marker's text for this hold.
pub(crate) const WATCHDOG: &str = r#"born() { /bin/ps -o lstart= -p "$1"; }
ours() { [ "$(/bin/cat "$2" 2>/dev/null)" = "$3" ]; }
start=$(born "$@")
while ours "$@" && [ -n "$start" ] && [ "$(born "$@")" = "$start" ]; do /bin/sleep 5; done
ours "$@" || exit 0
/usr/bin/sudo -n /usr/bin/pmset -a disablesleep 0 || exit 1
/bin/rm -f "$2"
lid=$(/usr/sbin/ioreg -r -k AppleClamshellState -d 1)
case "$lid" in *'"AppleClamshellCausesSleep" = No'*) exit 0 ;; esac
case "$lid" in *'"AppleClamshellState" = Yes'*) /usr/bin/pmset sleepnow ;; esac
"#;

/// Why the lid can't be allowed for.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Refusal {
    /// The person closed the password prompt.
    Cancelled,
    Failed(String),
}

/// The rule's text for `user`. `ALL` is every user to sudo.
pub fn rule(user: &str) -> io::Result<String> {
    let plain = |c: char| c.is_ascii_alphanumeric() || "._-".contains(c);
    if user.is_empty() || user.starts_with('-') || user == "ALL" || !user.chars().all(plain) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "the user name can't be used in a sudo rule"));
    }
    Ok(format!("{}\n", rule!().replacen("%s", user, 1)))
}

pub fn is_installed(system: &impl System) -> bool {
    system.exists(RULE_PATH)
}

/// Whether the rule is there and is this user's.
fn is_allowed(system: &impl System) -> bool {
    is_installed(system)
        && system.run("/usr/bin/sudo", &["-n", "-l", "/usr/bin/pmset", "-a", "disablesleep", "1"]).is_ok()
}

/// Installs the rule, after the system's password prompt. Blocks until the person has answered.
pub fn install(system: &impl System) -> Result<(), Refusal> {
    let failed = |e: io::Error| Refusal::Failed(e.to_string());
    if is_allowed(system) {
        return Ok(());
    }
    let user = system.run("/usr/bin/id", &["-un"]).map_err(failed)?;
    let user = user.trim();
    rule(user).map_err(failed)?;
    let [run, ask, end] = ASK;
    system.run("/usr/bin/osascript", &["-e", run, "-e", ask, "-e", end, INSTALL, user]).map_err(|e| {
        // "User canceled. (-128)"
        if e.to_string().contains("(-128)") { Refusal::Cancelled } else { failed(e) }
    })?;
    if is_allowed(system) { Ok(()) } else { Err(Refusal::Failed("sudo does not accept the installed rule".into())) }
}

pub(crate) fn remove_rule(system: &impl System) -> io::Result<()> {
    if !is_installed(system) {
        return Ok(());
    }
    system.run("/usr/bin/sudo", &["-n", "/bin/rm", "-f", RULE_PATH]).map(drop)
}

/// Whether sleep is switched off for the whole system, by anyone. The line is missing until
/// someone has switched it once.
pub(crate) fn is_sleep_off(system: &impl System) -> io::Result<bool> {
    let settings = system.run("/usr/bin/pmset", &["-g"])?;
    Ok(settings.lines().any(|line| line.split_whitespace().eq(["SleepDisabled", "1"])))
}

pub(crate) fn switch_sleep_off(system: &impl System, off: bool) -> io::Result<()> {
    let value = if off { "1" } else { "0" };
    system.run("/usr/bin/sudo", &["-n", "/usr/bin/pmset", "-a", "disablesleep", value]).map(drop)
}

/// Sleeps at once if the lid is closed. With a display on it a closed laptop is in use
/// (`AppleClamshellCausesSleep` is No then).
pub(crate) fn sleep_if_closed(system: &impl System) {
    let lid = system.run("/usr/sbin/ioreg", &["-r", "-k", "AppleClamshellState", "-d", "1"]).unwrap_or_default();
    if lid.contains("\"AppleClamshellState\" = Yes")
        && !lid.contains("\"AppleClamshellCausesSleep\" = No")
        && let Err(error) = system.run("/usr/bin/pmset", &["sleepnow"])
    {
        tracing::warn!(%error, "cannot put the computer to sleep");
    }
}

/// Where the power comes from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Supply {
    Mains {
        /// A desktop computer has no battery to change to.
        battery: bool,
    },
    /// On battery, with the charge in percent.
    Battery(u8),
    Unknown,
}

pub(crate) fn supply(system: &impl System) -> Supply {
    system.run("/usr/bin/pmset", &["-g", "batt"]).map_or(Supply::Unknown, |text| read_supply(&text))
}

fn read_supply(text: &str) -> Supply {
    let battery = text.lines().find(|line| line.contains("InternalBattery"));
    if text.contains("'Battery Power'") {
        let charge = battery
            .and_then(|line| line.split_whitespace().find_map(|word| word.trim_end_matches(';').strip_suffix('%')))
            .and_then(|percent| percent.parse().ok());
        return charge.map_or(Supply::Unknown, Supply::Battery);
    }
    if text.contains("Now drawing from") { Supply::Mains { battery: battery.is_some() } } else { Supply::Unknown }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tests::Fake;

    #[test]
    fn the_rule_names_one_user_and_three_commands() {
        assert_eq!(
            rule("noor.bakr").unwrap(),
            "noor.bakr ALL=(root) NOPASSWD: /usr/bin/pmset -a disablesleep 0, /usr/bin/pmset -a disablesleep 1, \
             /bin/rm -f /etc/sudoers.d/openidea-keep-awake\n"
        );
        // The script root runs writes the same text, checks it and only then puts it in place.
        assert!(INSTALL.contains(&format!("printf '{}\\n' \"$1\"", rule!())));
        let at = |part: &str| INSTALL.find(part).unwrap_or_else(|| panic!("{part}"));
        assert!(at("chmod 0440") < at("visudo -cf \"$new\"") && at("visudo -cf") < at("/bin/mv -f"));
        assert!(INSTALL.contains("chown root:wheel"));
        assert!(INSTALL.contains(RULE_PATH));
    }

    #[test]
    fn a_name_that_means_more_to_sudo_is_refused() {
        for name in ["", "ALL", "-n", "noor bakr", "noor,ida", "%admin", "#0", "noor\nALL", "noor$(id)", "nöor"] {
            assert!(rule(name).is_err(), "{name:?}");
            let system = Fake::default();
            system.answers("/usr/bin/id -un", Ok(name));
            assert!(matches!(install(&system), Err(Refusal::Failed(_))), "{name:?}");
            assert!(!system.ran().iter().any(|c| c.starts_with("/usr/bin/osascript")), "{name:?}");
        }
    }

    #[test]
    fn the_password_is_asked_for_once() {
        let system = Fake::default();
        system.installs_rule();
        assert_eq!(install(&system), Ok(()));
        let asked = || system.ran().iter().filter(|c| c.starts_with("/usr/bin/osascript")).count();
        assert_eq!(asked(), 1);
        let command = system.ran().into_iter().find(|c| c.starts_with("/usr/bin/osascript")).unwrap();
        assert!(command.ends_with(&format!("{INSTALL} noor")), "the script and the name are the arguments");
        assert_eq!(install(&system), Ok(()));
        assert_eq!(asked(), 1);
    }

    #[test]
    fn a_closed_prompt_and_a_failure_are_told_apart() {
        let system = Fake::default();
        system.answers("/usr/bin/osascript", Err("execution error: User canceled. (-128)"));
        assert_eq!(install(&system), Err(Refusal::Cancelled));
        system.answers("/usr/bin/osascript", Err("visudo: syntax error (1)"));
        assert_eq!(install(&system), Err(Refusal::Failed("visudo: syntax error (1)".into())));
        // No error, but no rule either.
        system.answers("/usr/bin/osascript", Ok(""));
        assert!(matches!(install(&system), Err(Refusal::Failed(_))));
    }

    #[test]
    fn the_power_supply_is_read_from_pmset() {
        let battery = |state: &str| format!(" -InternalBattery-0 (id=1)\t{state} present: true\n");
        let on = |source: &str, rest: &str| read_supply(&format!("Now drawing from '{source}'\n{rest}"));
        assert_eq!(on("AC Power", &battery("100%; charged; 0:00 remaining")), Supply::Mains { battery: true });
        assert_eq!(on("AC Power", ""), Supply::Mains { battery: false });
        assert_eq!(on("Battery Power", &battery("19%; discharging; 0:41 remaining")), Supply::Battery(19));
        assert_eq!(on("Battery Power", ""), Supply::Unknown);
        assert_eq!(read_supply(""), Supply::Unknown);
    }

    #[test]
    fn the_watchdog_waits_for_the_process_and_the_marker() {
        let at = |part: &str| WATCHDOG.find(part).unwrap_or_else(|| panic!("{part}"));
        assert!(at("/bin/sleep 5") < at("ours \"$@\" || exit 0"));
        assert!(at("ours \"$@\" || exit 0") < at("/usr/bin/sudo -n /usr/bin/pmset -a disablesleep 0"));
        assert!(at("disablesleep 0") < at("/bin/rm -f \"$2\"") && at("/bin/rm -f") < at("sleepnow"));
    }

    /// The real script, with the app gone and the hold let go: it ends without touching anything.
    #[cfg(unix)]
    #[test]
    fn the_watchdog_ends_when_the_hold_was_let_go() {
        let dir = tempfile::tempdir().unwrap();
        let marker = dir.path().join("marker");
        std::fs::write(&marker, "another hold").unwrap();
        let app = std::process::id().to_string();
        let done = std::process::Command::new("/bin/sh")
            .args(["-c", WATCHDOG, "watchdog", &app, marker.to_str().unwrap(), "this hold"])
            .status()
            .unwrap();
        assert!(done.success());
        assert_eq!(std::fs::read_to_string(&marker).unwrap(), "another hold");
    }
}
