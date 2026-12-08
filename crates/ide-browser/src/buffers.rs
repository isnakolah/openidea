//! The page's recent console lines and requests, capped, as the drawer and `browser_console` /
//! `browser_network` read them. The page's own script reports them (see `scripts`), so image,
//! script and stylesheet loads and redirects aren't seen.

use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::VecDeque;

pub const CONSOLE_CAP: usize = 1000;
pub const NETWORK_CAP: usize = 500;
/// Longer console messages are cut to this many characters.
pub const MAX_TEXT: usize = 2000;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum ConsoleLevel {
    Debug,
    Log,
    Info,
    Warn,
    Error,
}

impl ConsoleLevel {
    pub fn parse(level: &str) -> Self {
        match level {
            "debug" => Self::Debug,
            "info" => Self::Info,
            "warn" | "warning" => Self::Warn,
            "error" => Self::Error,
            _ => Self::Log,
        }
    }
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct ConsoleEntry {
    pub id: u32,
    /// Milliseconds since the epoch.
    pub time_ms: f64,
    pub level: ConsoleLevel,
    pub text: String,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NetworkEntry {
    pub id: u32,
    pub method: String,
    pub url: String,
    /// `None` while it runs, or when it failed before a response.
    pub status: Option<u16>,
    pub started_ms: f64,
    pub duration_ms: Option<f64>,
    /// From the request's `traceparent` (the page's own, or the one the browser added).
    pub trace_id: Option<String>,
    pub error: Option<String>,
    /// `fetch` or `xhr`.
    pub via: String,
}

#[derive(Debug)]
pub struct Buffers {
    console: VecDeque<ConsoleEntry>,
    network: VecDeque<NetworkEntry>,
    /// The page's request ids (`f12`, `x3`) of entries still running, by entry id.
    running: Vec<(String, u32)>,
    next: u32,
    console_cap: usize,
    network_cap: usize,
}

impl Default for Buffers {
    fn default() -> Self {
        Self::with_caps(CONSOLE_CAP, NETWORK_CAP)
    }
}

fn clip(text: &str) -> String {
    if text.chars().count() <= MAX_TEXT {
        return text.to_owned();
    }
    let mut cut: String = text.chars().take(MAX_TEXT - 1).collect();
    cut.push('…');
    cut
}

impl Buffers {
    pub fn with_caps(console_cap: usize, network_cap: usize) -> Self {
        Self {
            console: VecDeque::new(),
            network: VecDeque::new(),
            running: Vec::new(),
            next: 1,
            console_cap: console_cap.max(1),
            network_cap: network_cap.max(1),
        }
    }

    fn id(&mut self) -> u32 {
        let id = self.next;
        self.next = self.next.wrapping_add(1).max(1);
        id
    }

    pub fn push_console(&mut self, level: ConsoleLevel, text: &str, time_ms: f64) -> ConsoleEntry {
        let entry = ConsoleEntry { id: self.id(), time_ms, level, text: clip(text) };
        if self.console.len() == self.console_cap {
            self.console.pop_front();
        }
        self.console.push_back(entry.clone());
        entry
    }

    pub fn request_started(
        &mut self,
        page_id: &str,
        method: &str,
        url: &str,
        trace_id: Option<String>,
        via: &str,
        started_ms: f64,
    ) -> NetworkEntry {
        let entry = NetworkEntry {
            id: self.id(),
            method: method.to_ascii_uppercase(),
            url: url.to_owned(),
            status: None,
            started_ms,
            duration_ms: None,
            trace_id,
            error: None,
            via: via.to_owned(),
        };
        if self.network.len() == self.network_cap
            && let Some(dropped) = self.network.pop_front()
        {
            self.running.retain(|(_, id)| *id != dropped.id);
        }
        self.network.push_back(entry.clone());
        self.running.push((page_id.to_owned(), entry.id));
        entry
    }

    /// The finished entry, or `None` for a request no longer in the buffer (or never seen).
    pub fn request_finished(
        &mut self,
        page_id: &str,
        status: Option<u16>,
        duration_ms: Option<f64>,
        error: Option<String>,
    ) -> Option<NetworkEntry> {
        let at = self.running.iter().position(|(p, _)| p == page_id)?;
        let (_, id) = self.running.remove(at);
        let entry = self.network.iter_mut().find(|e| e.id == id)?;
        entry.status = status;
        entry.duration_ms = duration_ms;
        entry.error = error;
        Some(entry.clone())
    }

    /// A new document: requests of the old one that never answered won't.
    pub fn page_changed(&mut self) {
        self.running.clear();
    }

    /// The last `limit` console lines at `min` level or above, oldest first.
    pub fn console(&self, limit: usize, min: ConsoleLevel) -> Vec<ConsoleEntry> {
        let mut out: Vec<_> = self.console.iter().rev().filter(|e| e.level >= min).take(limit).cloned().collect();
        out.reverse();
        out
    }

    /// The last `limit` requests, oldest first.
    pub fn network(&self, limit: usize) -> Vec<NetworkEntry> {
        let skip = self.network.len().saturating_sub(limit);
        self.network.iter().skip(skip).cloned().collect()
    }

    pub fn clear(&mut self) {
        self.console.clear();
        self.network.clear();
        self.running.clear();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn console_is_capped_and_filtered() {
        let mut b = Buffers::with_caps(3, 3);
        for i in 0..5 {
            b.push_console(if i % 2 == 0 { ConsoleLevel::Log } else { ConsoleLevel::Error }, &format!("m{i}"), 0.0);
        }
        let all: Vec<_> = b.console(10, ConsoleLevel::Debug).into_iter().map(|e| e.text).collect();
        assert_eq!(all, ["m2", "m3", "m4"]);
        let errors: Vec<_> = b.console(10, ConsoleLevel::Warn).into_iter().map(|e| e.text).collect();
        assert_eq!(errors, ["m3"]);
        assert_eq!(b.console(1, ConsoleLevel::Debug)[0].text, "m4");
        let long = "x".repeat(MAX_TEXT + 50);
        assert_eq!(b.push_console(ConsoleLevel::Log, &long, 0.0).text.chars().count(), MAX_TEXT);
    }

    #[test]
    fn requests_finish_by_page_id_and_cap() {
        let mut b = Buffers::with_caps(10, 2);
        b.request_started("f1", "post", "https://localhost:1/a", Some("t1".into()), "fetch", 1.0);
        b.request_started("x1", "GET", "https://localhost:1/b", None, "xhr", 2.0);
        let done = b.request_finished("f1", Some(202), Some(48.0), None).unwrap();
        assert_eq!((done.method.as_str(), done.status, done.trace_id.as_deref()), ("POST", Some(202), Some("t1")));
        assert!(b.request_finished("f1", Some(200), None, None).is_none(), "finished once");
        b.request_started("f2", "GET", "https://localhost:1/c", None, "fetch", 3.0);
        let urls: Vec<_> = b.network(10).into_iter().map(|e| e.url).collect();
        assert_eq!(urls, ["https://localhost:1/b", "https://localhost:1/c"], "the oldest dropped by the cap");
        assert_eq!(b.request_finished("x1", Some(200), None, None).map(|e| e.status), Some(Some(200)));
        assert_eq!(b.network(1)[0].url, "https://localhost:1/c");
        b.page_changed();
        assert!(b.request_finished("f2", Some(200), None, None).is_none());
    }
}
