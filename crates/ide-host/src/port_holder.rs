//! Who listens on a port of this machine: an API that was started outside the IDE has to make room
//! before the IDE can start it.

use ide_core::{IdeError, IdeResult};
use serde::Serialize;
use specta::Type;
use std::process::Command;
use std::time::{Duration, Instant};

/// How long a server gets to finish after it was asked to stop.
const GRACE: Duration = Duration::from_secs(8);
/// What forwards a port from a container, a virtual machine or another host: stopping it would take
/// much more down than one API.
const FORWARDERS: [&str; 11] =
    ["docker", "com.docke", "orbstack", "podman", "gvproxy", "vpnkit", "colima", "lima", "rancher", "kubectl", "ssh"];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct PortHolder {
    pub pid: u32,
    /// `node`.
    pub name: String,
    /// A container engine or a tunnel: only its own tool can stop what is behind it.
    pub forwarder: bool,
}

/// The port of `address` when it is on this machine.
pub fn local_port(address: &str) -> Option<u16> {
    let url = url::Url::parse(address).ok()?;
    let here = match url.host()? {
        url::Host::Domain(d) => d == "localhost" || d.ends_with(".localhost"),
        url::Host::Ipv4(ip) => ip.is_loopback() || ip.is_unspecified(),
        url::Host::Ipv6(ip) => ip.is_loopback() || ip.is_unspecified(),
    };
    here.then(|| url.port_or_known_default()).flatten()
}

/// The process that listens on `port`; none when it is free or the system doesn't say.
pub fn find(port: u16) -> Option<PortHolder> {
    let mut cmd = Command::new("lsof");
    cmd.args(["-nP", "-Fpc", "-sTCP:LISTEN"]).arg(format!("-iTCP:{port}"));
    let out = ide_core::process::prepare(&mut cmd).output().ok()?;
    parse(&String::from_utf8_lossy(&out.stdout))
}

/// `lsof -Fpc`: one field a line, `p` the process and `c` its command.
fn parse(text: &str) -> Option<PortHolder> {
    let pid = text.lines().find_map(|l| l.strip_prefix('p'))?.parse().ok()?;
    let name = text.lines().find_map(|l| l.strip_prefix('c'))?.to_owned();
    let lower = name.to_lowercase();
    Some(PortHolder { pid, forwarder: FORWARDERS.iter().any(|f| lower.starts_with(f)), name })
}

/// Asks `pid` to stop, and waits until the port is free. Only the process the user was shown: when
/// another one holds the port by now, nothing is stopped.
pub fn stop(port: u16, pid: u32) -> IdeResult<()> {
    let Some(holder) = find(port) else { return Ok(()) };
    if holder.pid != pid || holder.forwarder {
        return Err(IdeError::invalid(format!("port {port} is now used by {} ({})", holder.name, holder.pid)));
    }
    signal(pid)?;
    let until = Instant::now() + GRACE;
    while Instant::now() < until {
        std::thread::sleep(Duration::from_millis(100));
        match find(port) {
            None => return Ok(()),
            Some(h) if h.pid != pid => {
                return Err(IdeError::unavailable(format!(
                    "{} started again on port {port} by itself. Stop it where it was started.",
                    h.name
                )));
            }
            Some(_) => {}
        }
    }
    Err(IdeError::unavailable(format!("{} ({pid}) didn't stop", holder.name)))
}

#[cfg(unix)]
fn signal(pid: u32) -> IdeResult<()> {
    let target = i32::try_from(pid).ok().and_then(rustix::process::Pid::from_raw);
    let target = target.ok_or_else(|| IdeError::invalid(format!("no process {pid}")))?;
    rustix::process::kill_process(target, rustix::process::Signal::TERM)
        .map_err(|e| IdeError::unavailable(format!("cannot stop process {pid}: {e}")))
}

#[cfg(not(unix))]
fn signal(pid: u32) -> IdeResult<()> {
    Err(IdeError::unavailable(format!("cannot stop process {pid} here")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_ports_of_this_machine_have_a_holder() {
        for (address, port) in [
            ("http://localhost:5310", Some(5310)),
            ("https://127.0.0.1", Some(443)),
            ("http://[::1]:80/x", Some(80)),
            ("http://shop.localhost:3000", Some(3000)),
            ("https://api.example.com", None),
            ("http://192.168.1.4:5000", None),
            ("nonsense", None),
        ] {
            assert_eq!(local_port(address), port, "{address}");
        }
    }

    #[test]
    fn reads_the_first_listener_and_knows_a_forwarder() {
        let node = parse("p82972\ncnode\nf12\n").unwrap();
        assert_eq!((node.pid, node.name.as_str(), node.forwarder), (82972, "node", false));
        assert!(parse("p1\nccom.docker.backend\nf3\n").unwrap().forwarder);
        assert!(parse("p1\ncssh\n").unwrap().forwarder);
        assert_eq!(parse(""), None);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn finds_this_process_and_never_stops_another_than_the_one_shown() {
        let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
        let port = listener.local_addr().unwrap().port();
        assert_eq!(find(port).unwrap().pid, std::process::id());
        assert!(stop(port, std::process::id() + 1).is_err());
        assert_eq!(find(port).unwrap().pid, std::process::id());
        drop(listener);
        assert_eq!(find(port), None);
        stop(port, 1).unwrap();
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn stops_the_process_that_was_shown() {
        let free = std::net::TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let mut cmd = Command::new("/usr/bin/nc");
        cmd.args(["-lk", "127.0.0.1", &free.to_string()]);
        let mut server = ide_core::process::prepare(&mut cmd).spawn().unwrap();
        let until = Instant::now() + Duration::from_secs(5);
        while find(free).is_none() && Instant::now() < until {
            std::thread::sleep(Duration::from_millis(50));
        }
        let holder = find(free).unwrap();
        assert_eq!(holder.pid, server.id());
        // Reaps it as soon as it ends, as its own parent would.
        let waiter = std::thread::spawn(move || server.wait().unwrap());
        stop(free, holder.pid).unwrap();
        waiter.join().unwrap();
        assert_eq!(find(free), None);
    }
}
