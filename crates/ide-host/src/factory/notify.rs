//! A notification of the system, for news that no window of the project is there to show.

use ide_core::{IdeError, IdeResult};
use std::process::{Command, Stdio};

/// The words travel as arguments and are never read as a script.
fn command(title: &str, text: &str) -> Option<Command> {
    if cfg!(target_os = "macos") {
        let mut cmd = Command::new("/usr/bin/osascript");
        for line in [
            "on run argv",
            "display notification (item 2 of argv) with title \"OpenIDEA\" subtitle (item 1 of argv)",
            "end run",
        ] {
            cmd.args(["-e", line]);
        }
        cmd.args(["--", title, text]);
        return Some(cmd);
    }
    if cfg!(target_os = "linux") {
        let mut cmd = Command::new("notify-send");
        cmd.args(["--app-name=OpenIDEA", "--", title, text]);
        return Some(cmd);
    }
    None
}

pub fn show(title: &str, text: &str) -> IdeResult<()> {
    let Some(mut cmd) = command(title, text) else { return Ok(()) };
    ide_core::process::prepare(&mut cmd);
    let out = cmd.stdin(Stdio::null()).output()?;
    if out.status.success() {
        return Ok(());
    }
    Err(IdeError::unavailable(String::from_utf8_lossy(&out.stderr).trim().to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn words_are_arguments_and_no_script() {
        let Some(cmd) = command("A \"title\"", "-e do shell script \"x\"") else { return };
        let args: Vec<_> = cmd.get_args().map(|a| a.to_string_lossy().into_owned()).collect();
        let from = args.iter().position(|a| a == "--").unwrap();
        assert_eq!(args[from + 1..], ["A \"title\"", "-e do shell script \"x\""]);
    }
}
