//! An IOKit power assertion, and no App Nap while it lasts: with every window covered or the
//! display off macOS slows the app down otherwise. The system ends both when the process ends.

use crate::System;
use core_foundation::base::TCFType;
use core_foundation::string::{CFString, CFStringRef};
use objc2::rc::Retained;
use objc2::runtime::{NSObjectProtocol, ProtocolObject};
use objc2_foundation::{NSActivityOptions, NSProcessInfo, NSString};
use std::io;
use std::os::unix::process::CommandExt;
use std::path::Path;
use std::process::{Command, Stdio};

#[link(name = "IOKit", kind = "framework")]
unsafe extern "C" {
    fn IOPMAssertionCreateWithName(kind: CFStringRef, level: u32, name: CFStringRef, id: *mut u32) -> i32;
    fn IOPMAssertionRelease(id: u32) -> i32;
}

/// `kIOPMAssertPreventUserIdleSystemSleep`: the display may still turn off.
const PREVENT_IDLE_SLEEP: &str = "PreventUserIdleSystemSleep";
/// `kIOPMAssertionLevelOn`.
const LEVEL_ON: u32 = 255;

pub struct Power;

/// Released on drop.
pub struct Hold {
    _assertion: Assertion,
    _activity: Activity,
}

struct Assertion(u32);

/// The app counts as working for the user.
struct Activity(Retained<ProtocolObject<dyn NSObjectProtocol>>);

// SAFETY: the token is only handed back to `NSProcessInfo`, which is thread-safe.
unsafe impl Send for Activity {}

impl Activity {
    fn begin(reason: &str) -> Self {
        // Not the option that also prevents idle sleep: it would be a second assertion.
        let options = NSActivityOptions::UserInitiatedAllowingIdleSystemSleep;
        let info = NSProcessInfo::processInfo();
        Self(info.beginActivityWithOptions_reason(options, &NSString::from_str(reason)))
    }
}

impl Drop for Activity {
    fn drop(&mut self) {
        // SAFETY: the token is from `beginActivityWithOptions:reason:` and is ended once.
        unsafe { NSProcessInfo::processInfo().endActivity(&self.0) };
    }
}

impl System for Power {
    type Hold = Hold;

    fn hold(&self, reason: &str) -> io::Result<Hold> {
        let (kind, name) = (CFString::new(PREVENT_IDLE_SLEEP), CFString::new(reason));
        let mut id = 0;
        // SAFETY: both strings outlive the call, which copies them, and `id` is a valid place for the result.
        let result = unsafe {
            IOPMAssertionCreateWithName(kind.as_concrete_TypeRef(), LEVEL_ON, name.as_concrete_TypeRef(), &mut id)
        };
        if result == 0 {
            Ok(Hold { _assertion: Assertion(id), _activity: Activity::begin(reason) })
        } else {
            Err(io::Error::other(format!("IOPMAssertionCreateWithName failed ({result:#x})")))
        }
    }

    fn run(&self, program: &str, args: &[&str]) -> io::Result<String> {
        let output = Command::new(program).args(args).env("LC_ALL", "C").stdin(Stdio::null()).output()?;
        if output.status.success() {
            Ok(String::from_utf8_lossy(&output.stdout).into_owned())
        } else {
            Err(io::Error::other(String::from_utf8_lossy(&output.stderr).trim().to_owned()))
        }
    }

    fn detach(&self, script: &str, args: &[&str]) -> io::Result<()> {
        let mut child = Command::new("/bin/sh")
            .args(["-c", script, "openidea-keep-awake"])
            .args(args)
            .env("LC_ALL", "C")
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            // What stops the app's own group must not stop it.
            .process_group(0)
            .spawn()?;
        // Collects it when it ends before the app does.
        std::thread::spawn(move || child.wait());
        Ok(())
    }

    fn exists(&self, path: &str) -> bool {
        Path::new(path).exists()
    }
}

impl Drop for Assertion {
    fn drop(&mut self) {
        // SAFETY: the id is of an assertion this process made and has not released.
        let result = unsafe { IOPMAssertionRelease(self.0) };
        if result != 0 {
            tracing::warn!("IOPMAssertionRelease failed ({result:#x})");
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_system_lists_the_hold_until_it_is_dropped() {
        let reason = format!("OpenIDEA test {}", std::process::id());
        let listed = || {
            let out = std::process::Command::new("/usr/bin/pmset").args(["-g", "assertions"]).output().unwrap();
            let out = String::from_utf8_lossy(&out.stdout).into_owned();
            out.lines().any(|line| line.contains(PREVENT_IDLE_SLEEP) && line.contains(&reason))
        };
        let hold = Power.hold(&reason).unwrap();
        assert!(listed());
        drop(hold);
        assert!(!listed());
    }
}
