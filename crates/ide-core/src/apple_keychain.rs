//! Generic passwords in the macOS login keychain through Apple's `security` tool.
//!
//! macOS lets an app read a keychain item without asking only while it is the build that was
//! allowed: a build without a team id is named by its code hash, which every new build changes, so
//! each update asked again for every item. Items that `security` writes and reads stay readable by
//! it without asking, whichever build runs it (as Claude Code, `gh` and `az` keep theirs). An item
//! another program made asks once, the first time `security` reads it.

use std::io::Write;
use std::process::{Command, Stdio};

const SECURITY: &str = "/usr/bin/security";
/// `security`'s exit status when there is no such item.
const NOT_FOUND: i32 = 44;

#[derive(Debug, PartialEq, Eq)]
pub enum Read {
    Found(String),
    Missing,
    /// `security` could not read it (the person refused, the keychain is locked): try another way.
    Failed,
}

pub fn get(service: &str, account: &str) -> Read {
    let out = Command::new(SECURITY)
        .args(["find-generic-password", "-s", service, "-a", account, "-g"])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::piped())
        .output();
    let Ok(out) = out else { return Read::Failed };
    if out.status.code() == Some(NOT_FOUND) {
        return Read::Missing;
    }
    if !out.status.success() {
        return Read::Failed;
    }
    password_of(&String::from_utf8_lossy(&out.stderr)).map_or(Read::Failed, Read::Found)
}

/// Saves `secret`, replacing the one there. The secret goes in on standard input, as hex: never in
/// the arguments, which other processes can list. `false`: it was not saved.
pub fn set(service: &str, account: &str, secret: &str) -> bool {
    if !plain(service) || !plain(account) {
        return false;
    }
    let hex: String = secret.bytes().map(|b| format!("{b:02x}")).collect();
    let line = format!("add-generic-password -U -s \"{service}\" -a \"{account}\" -X {hex}\n");
    let child =
        Command::new(SECURITY).arg("-i").stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::piped()).spawn();
    let Ok(mut child) = child else { return false };
    let wrote = child.stdin.take().is_some_and(|mut input| input.write_all(line.as_bytes()).is_ok());
    // Interactive mode exits with 0 whatever its command did; a failed one says so.
    child.wait_with_output().is_ok_and(|out| wrote && out.status.success() && out.stderr.is_empty())
}

/// `Some(true)`: deleted; `Some(false)`: there was none; `None`: `security` could not delete it.
pub fn delete(service: &str, account: &str) -> Option<bool> {
    let status = Command::new(SECURITY)
        .args(["delete-generic-password", "-s", service, "-a", account])
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .ok()?;
    match status.code() {
        Some(0) => Some(true),
        Some(NOT_FOUND) => Some(false),
        _ => None,
    }
}

/// Names that go between the quotes of an interactive `security` command as they are.
fn plain(name: &str) -> bool {
    !name.chars().any(|c| c == '"' || c == '\\' || c.is_control())
}

/// The password in what `find-generic-password -g` says: `password: "text"`, or
/// `password: 0x<hex>  "text"` when it is not plain text.
fn password_of(said: &str) -> Option<String> {
    let line = said.lines().find_map(|l| l.strip_prefix("password: "))?;
    if let Some(hex) = line.strip_prefix("0x") {
        let hex = hex.split_whitespace().next()?;
        let bytes = (0..hex.len())
            .step_by(2)
            .map(|at| u8::from_str_radix(hex.get(at..at + 2)?, 16).ok())
            .collect::<Option<Vec<u8>>>()?;
        return String::from_utf8(bytes).ok();
    }
    Some(line.strip_prefix('"')?.strip_suffix('"')?.to_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_plain_and_hex_passwords() {
        assert_eq!(password_of("keychain: \"x\"\npassword: \"deadbeef\"\n").as_deref(), Some("deadbeef"));
        assert_eq!(password_of("password: \"say \"hi\"\"").as_deref(), Some("say \"hi\""));
        assert_eq!(
            password_of("password: 0x704073732022772220C3BC  \"p@ss \"w\" \\303\\274\"").as_deref(),
            Some("p@ss \"w\" ü")
        );
        assert_eq!(password_of("nothing here"), None);
    }

    #[test]
    fn refuses_names_it_cannot_quote() {
        assert!(plain("ai.l0ng.openidea/2827d4b8"));
        assert!(!plain("a\"b") && !plain("a\\b") && !plain("a\nb"));
    }

    /// Writes, reads and deletes a real item. `cargo test -p ide-core -- --ignored apple_keychain`.
    #[test]
    #[ignore = "uses the login keychain"]
    fn round_trips_through_the_login_keychain() {
        let (service, account) = ("openidea-test/apple_keychain", "probe");
        for secret in ["plain-Token_123", "p@ss \"w\" ü", "deadbeef"] {
            assert!(set(service, account, secret));
            assert_eq!(get(service, account), Read::Found(secret.to_owned()));
        }
        assert_eq!(delete(service, account), Some(true));
        assert_eq!(get(service, account), Read::Missing);
    }
}
