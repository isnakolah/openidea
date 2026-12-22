//! Where the result of a task runs: the address a program started in its workspace serves pages at.
//! Read from the system, so it doesn't matter who started it.

use std::collections::{BTreeMap, BTreeSet};
use std::io::{Read, Write};
use std::net::{Ipv4Addr, Ipv6Addr, SocketAddr, TcpStream};
use std::path::PathBuf;
use std::process::Command;
use std::time::Duration;

const ANSWER: Duration = Duration::from_millis(400);

/// The address of each task whose folder serves one. Only programs this host started count.
pub fn addresses(folders: Vec<(u32, PathBuf)>) -> BTreeMap<u32, String> {
    let folders: Vec<(u32, PathBuf)> =
        folders.into_iter().map(|(id, path)| (id, ide_core::canonicalize(&path).unwrap_or(path))).collect();
    let mut of: BTreeMap<u32, u32> = BTreeMap::new();
    for pid in ide_core::process::descendants(std::process::id()) {
        let Some(cwd) = ide_terminal::process_cwd(pid) else { continue };
        if let Some((id, _)) = folders.iter().find(|(_, folder)| cwd.starts_with(folder)) {
            of.insert(pid, *id);
        }
    }
    if of.is_empty() {
        return BTreeMap::new();
    }
    let pids: Vec<String> = of.keys().map(u32::to_string).collect();
    let mut cmd = Command::new("lsof");
    cmd.args(["-nP", "-a", "-iTCP", "-sTCP:LISTEN", "-Fpn", "-p", &pids.join(",")]);
    // Without it (Windows) no address is claimed.
    let Ok(out) = ide_core::process::prepare(&mut cmd).output() else { return BTreeMap::new() };
    let mut found = BTreeMap::new();
    for (pid, port) in listening(&String::from_utf8_lossy(&out.stdout)) {
        if let Some(id) = of.get(&pid)
            && !found.contains_key(id)
            && serves_pages(port)
        {
            found.insert(*id, format!("http://localhost:{port}"));
        }
    }
    found
}

/// `lsof -Fpn`: a line `p<pid>`, then `n<address>:<port>` for each of its sockets.
fn listening(text: &str) -> BTreeSet<(u32, u16)> {
    let mut pid = None;
    let mut out = BTreeSet::new();
    for line in text.lines() {
        if let Some(p) = line.strip_prefix('p') {
            pid = p.parse().ok();
        } else if let Some(name) = line.strip_prefix('n')
            && let (Some(pid), Some(port)) = (pid, name.rsplit(':').next().and_then(|p| p.parse().ok()))
        {
            out.insert((pid, port));
        }
    }
    out
}

/// A database or a debugger listens too; only what answers like a web server is an address to open.
fn serves_pages(port: u16) -> bool {
    let hosts = [SocketAddr::from((Ipv4Addr::LOCALHOST, port)), SocketAddr::from((Ipv6Addr::LOCALHOST, port))];
    hosts.iter().any(|at| {
        let Ok(mut stream) = TcpStream::connect_timeout(at, ANSWER) else { return false };
        let _ = stream.set_read_timeout(Some(ANSWER));
        let _ = stream.set_write_timeout(Some(ANSWER));
        let ask = format!("HEAD / HTTP/1.1\r\nHost: localhost:{port}\r\nConnection: close\r\n\r\n");
        let mut start = [0; 5];
        stream.write_all(ask.as_bytes()).is_ok() && stream.read_exact(&mut start).is_ok() && &start == b"HTTP/"
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sockets_are_read_with_their_process() {
        let text = "p12\nf20\nn127.0.0.1:5173\nf21\nn[::1]:5173\np14\nf3\nn*:9229\n";
        assert_eq!(listening(text), BTreeSet::from([(12, 5173), (14, 9229)]));
    }

    #[test]
    fn only_a_web_server_is_an_address() {
        let answer = |text: &'static str| {
            let server = std::net::TcpListener::bind((Ipv4Addr::LOCALHOST, 0)).unwrap();
            let port = server.local_addr().unwrap().port();
            std::thread::spawn(move || {
                let (mut client, _) = server.accept().unwrap();
                let _ = client.read(&mut [0; 512]);
                let _ = client.write_all(text.as_bytes());
            });
            port
        };
        assert!(serves_pages(answer("HTTP/1.1 404 Not Found\r\n\r\n")));
        assert!(!serves_pages(answer("SSH-2.0-x\r\n")));
    }
}
