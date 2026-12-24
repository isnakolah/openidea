//! The page's recent console lines and requests, capped, as the Console and Network tool windows
//! and `browser_console` / `browser_network` read them. The page's own script reports fetch/XHR
//! (see `scripts`) and the native view reports page loads, so image, script and stylesheet loads
//! and redirects aren't seen. Bodies are kept in memory only, within a byte budget, and read on
//! demand (`body`), so events stay small.

use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::{HashMap, VecDeque};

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
    /// `fetch`, `xhr`, or `document` for a page loaded as a whole.
    pub via: String,
    /// The headers the page set (fetch init, `setRequestHeader`), in order.
    #[serde(default)]
    pub request_headers: Vec<(String, String)>,
    /// The response headers the page could read (a cross-origin response shows only the allowed ones).
    #[serde(default)]
    pub response_headers: Vec<(String, String)>,
    pub content_type: Option<String>,
    /// The response body's size in bytes, when known.
    pub size: Option<u64>,
    /// A request body (Payload) is kept, read with `browser_network_body`.
    #[serde(default)]
    pub has_payload: bool,
    /// A text response body is kept, read with `browser_network_body`.
    #[serde(default)]
    pub has_body: bool,
}

/// What a request carried and what came back, kept apart from the entries so events stay small.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct NetworkBody {
    pub payload: Option<String>,
    pub response: Option<String>,
    /// The response was longer than the kept part.
    pub truncated: bool,
}

/// A response as the page or the native view reported it.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct ResponseInfo {
    pub status: Option<u16>,
    pub duration_ms: Option<f64>,
    pub error: Option<String>,
    pub headers: Vec<(String, String)>,
    pub content_type: Option<String>,
    pub size: Option<u64>,
}

/// A request body (or a fetch/XHR response) is kept up to this many bytes.
pub const MAX_BODY: usize = 256 * 1024;
/// A JSON document shown in the viewer is kept up to this many bytes.
pub const MAX_DOCUMENT: usize = 5 * 1024 * 1024;
/// All kept bodies of a view together; the oldest go first.
pub const BODY_BUDGET: usize = 48 * 1024 * 1024;
/// Header names and values longer than this are cut.
const MAX_HEADER: usize = 8 * 1024;
const MAX_HEADERS: usize = 200;

#[derive(Debug)]
pub struct Buffers {
    console: VecDeque<ConsoleEntry>,
    network: VecDeque<NetworkEntry>,
    /// The page's request ids (`f12`, `x3`) of entries still running, by entry id.
    running: Vec<(String, u32)>,
    /// The page's request ids of finished entries whose response body may still come.
    awaiting_body: VecDeque<(String, u32)>,
    bodies: HashMap<u32, NetworkBody>,
    /// Entry ids with a kept body, oldest first.
    body_order: VecDeque<u32>,
    body_bytes: usize,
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

/// `text` cut to at most `max` bytes on a character boundary, and whether it was cut.
pub fn clip_bytes(text: &str, max: usize) -> (String, bool) {
    if text.len() <= max {
        return (text.to_owned(), false);
    }
    let mut end = max;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    (text[..end].to_owned(), true)
}

fn clean_headers(headers: Vec<(String, String)>) -> Vec<(String, String)> {
    headers
        .into_iter()
        .filter(|(name, _)| !name.trim().is_empty())
        .take(MAX_HEADERS)
        .map(|(name, value)| (clip_bytes(name.trim(), MAX_HEADER).0, clip_bytes(&value, MAX_HEADER).0))
        .collect()
}

fn body_len(body: &NetworkBody) -> usize {
    body.payload.as_ref().map_or(0, String::len) + body.response.as_ref().map_or(0, String::len)
}

impl Buffers {
    pub fn with_caps(console_cap: usize, network_cap: usize) -> Self {
        Self {
            console: VecDeque::new(),
            network: VecDeque::new(),
            running: Vec::new(),
            awaiting_body: VecDeque::new(),
            bodies: HashMap::new(),
            body_order: VecDeque::new(),
            body_bytes: 0,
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

    fn drop_body(&mut self, id: u32) {
        if let Some(body) = self.bodies.remove(&id) {
            self.body_bytes -= body_len(&body);
            self.body_order.retain(|b| *b != id);
        }
    }

    /// Keeps `update`'s change to entry `id`'s body, then drops the oldest bodies over the budget.
    fn edit_body(&mut self, id: u32, update: impl FnOnce(&mut NetworkBody)) {
        let body = self.bodies.entry(id).or_default();
        let before = body_len(body);
        update(body);
        let after = body_len(body);
        self.body_bytes = self.body_bytes + after - before;
        if !self.body_order.contains(&id) {
            self.body_order.push_back(id);
        }
        while self.body_bytes > BODY_BUDGET {
            let Some(oldest) = self.body_order.front().copied() else { break };
            if oldest == id && self.body_order.len() == 1 {
                break;
            }
            self.drop_body(oldest);
            if let Some(entry) = self.network.iter_mut().find(|e| e.id == oldest) {
                entry.has_body = false;
                entry.has_payload = false;
            }
        }
    }

    fn push_entry(&mut self, entry: NetworkEntry) {
        if self.network.len() == self.network_cap
            && let Some(dropped) = self.network.pop_front()
        {
            self.running.retain(|(_, id)| *id != dropped.id);
            self.awaiting_body.retain(|(_, id)| *id != dropped.id);
            self.drop_body(dropped.id);
        }
        self.network.push_back(entry);
    }

    #[allow(clippy::too_many_arguments)]
    pub fn request_started(
        &mut self,
        page_id: &str,
        method: &str,
        url: &str,
        trace_id: Option<String>,
        via: &str,
        started_ms: f64,
        headers: Vec<(String, String)>,
        payload: Option<&str>,
    ) -> NetworkEntry {
        let id = self.id();
        let payload = payload.filter(|p| !p.is_empty()).map(|p| clip_bytes(p, MAX_BODY).0);
        let entry = NetworkEntry {
            id,
            method: method.to_ascii_uppercase(),
            url: url.to_owned(),
            status: None,
            started_ms,
            duration_ms: None,
            trace_id,
            error: None,
            via: via.to_owned(),
            request_headers: clean_headers(headers),
            response_headers: Vec::new(),
            content_type: None,
            size: None,
            has_payload: payload.is_some(),
            has_body: false,
        };
        self.push_entry(entry.clone());
        self.running.push((page_id.to_owned(), id));
        if let Some(payload) = payload {
            self.edit_body(id, |b| b.payload = Some(payload));
        }
        entry
    }

    /// The finished entry, or `None` for a request no longer in the buffer (or never seen).
    pub fn request_finished(&mut self, page_id: &str, response: ResponseInfo) -> Option<NetworkEntry> {
        let at = self.running.iter().position(|(p, _)| p == page_id)?;
        let (page, id) = self.running.remove(at);
        let entry = self.network.iter_mut().find(|e| e.id == id)?;
        entry.status = response.status;
        entry.duration_ms = response.duration_ms;
        entry.error = response.error;
        entry.response_headers = clean_headers(response.headers);
        entry.content_type = response.content_type.filter(|c| !c.is_empty());
        entry.size = response.size;
        let done = entry.clone();
        self.awaiting_body.push_back((page, id));
        while self.awaiting_body.len() > 64 {
            self.awaiting_body.pop_front();
        }
        Some(done)
    }

    /// The response text of a finished request (sent after its response, once read); the entry
    /// with `has_body` set, or `None` when the request is gone.
    pub fn response_body(&mut self, page_id: &str, text: &str, size: Option<u64>) -> Option<NetworkEntry> {
        let at = self.awaiting_body.iter().position(|(p, _)| p == page_id)?;
        let (_, id) = self.awaiting_body.remove(at)?;
        let (text, cut) = clip_bytes(text, MAX_BODY);
        self.network.iter().position(|e| e.id == id)?;
        self.edit_body(id, |b| {
            b.response = Some(text);
            b.truncated = cut;
        });
        let entry = self.network.iter_mut().find(|e| e.id == id)?;
        entry.has_body = true;
        if entry.size.is_none() {
            entry.size = size;
        }
        Some(entry.clone())
    }

    /// A page loaded as a whole document (a navigation, a form post): from the native view's
    /// navigation response, or from the page itself once it loaded. A second report of the same
    /// load (same URL, within `MERGE_MS`) completes the first instead of adding a row.
    pub fn document(
        &mut self,
        method: &str,
        url: &str,
        started_ms: f64,
        response: ResponseInfo,
        text: Option<&str>,
    ) -> NetworkEntry {
        const MERGE_MS: f64 = 30_000.0;
        let existing = self
            .network
            .iter()
            .rposition(|e| e.via == "document" && e.url == url && (started_ms - e.started_ms).abs() < MERGE_MS);
        let id = match existing {
            Some(at) => {
                let entry = &mut self.network[at];
                entry.status = entry.status.or(response.status);
                entry.duration_ms = entry.duration_ms.or(response.duration_ms);
                entry.error = entry.error.take().or(response.error);
                if entry.response_headers.is_empty() {
                    entry.response_headers = clean_headers(response.headers);
                }
                entry.content_type = entry.content_type.take().or(response.content_type);
                entry.size = entry.size.or(response.size);
                entry.id
            }
            None => {
                let id = self.id();
                self.push_entry(NetworkEntry {
                    id,
                    method: method.to_ascii_uppercase(),
                    url: url.to_owned(),
                    status: response.status,
                    started_ms,
                    duration_ms: response.duration_ms,
                    trace_id: None,
                    error: response.error,
                    via: "document".into(),
                    request_headers: Vec::new(),
                    response_headers: clean_headers(response.headers),
                    content_type: response.content_type.filter(|c| !c.is_empty()),
                    size: response.size,
                    has_payload: false,
                    has_body: false,
                });
                id
            }
        };
        if let Some(text) = text {
            let (text, cut) = clip_bytes(text, MAX_DOCUMENT);
            self.edit_body(id, |b| {
                b.response = Some(text);
                b.truncated = cut;
            });
            if let Some(entry) = self.network.iter_mut().find(|e| e.id == id) {
                entry.has_body = true;
            }
        }
        self.network.iter().find(|e| e.id == id).cloned().expect("the document entry was just kept")
    }

    /// What request `id` sent and got back, when still kept.
    pub fn body(&self, id: u32) -> Option<NetworkBody> {
        self.bodies.get(&id).cloned()
    }

    pub fn entry(&self, id: u32) -> Option<NetworkEntry> {
        self.network.iter().find(|e| e.id == id).cloned()
    }

    /// A new document: requests of the old one that never answered won't.
    pub fn page_changed(&mut self) {
        self.running.clear();
        self.awaiting_body.clear();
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
        self.awaiting_body.clear();
        self.bodies.clear();
        self.body_order.clear();
        self.body_bytes = 0;
    }

    pub fn clear_console(&mut self) {
        self.console.clear();
    }

    pub fn clear_network(&mut self) {
        let console = std::mem::take(&mut self.console);
        self.clear();
        self.console = console;
    }

    #[cfg(test)]
    fn kept_bytes(&self) -> usize {
        self.body_bytes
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

    fn done(status: u16) -> ResponseInfo {
        ResponseInfo { status: Some(status), duration_ms: Some(48.0), ..Default::default() }
    }

    fn start(b: &mut Buffers, page: &str, method: &str, url: &str) -> NetworkEntry {
        b.request_started(page, method, url, None, "fetch", 1.0, Vec::new(), None)
    }

    #[test]
    fn requests_finish_by_page_id_and_cap() {
        let mut b = Buffers::with_caps(10, 2);
        b.request_started("f1", "post", "https://localhost:1/a", Some("t1".into()), "fetch", 1.0, Vec::new(), None);
        b.request_started("x1", "GET", "https://localhost:1/b", None, "xhr", 2.0, Vec::new(), None);
        let finished = b.request_finished("f1", done(202)).unwrap();
        assert_eq!(
            (finished.method.as_str(), finished.status, finished.trace_id.as_deref()),
            ("POST", Some(202), Some("t1"))
        );
        assert!(b.request_finished("f1", done(200)).is_none(), "finished once");
        start(&mut b, "f2", "GET", "https://localhost:1/c");
        let urls: Vec<_> = b.network(10).into_iter().map(|e| e.url).collect();
        assert_eq!(urls, ["https://localhost:1/b", "https://localhost:1/c"], "the oldest dropped by the cap");
        assert_eq!(b.request_finished("x1", done(200)).map(|e| e.status), Some(Some(200)));
        assert_eq!(b.network(1)[0].url, "https://localhost:1/c");
        b.page_changed();
        assert!(b.request_finished("f2", done(200)).is_none());
    }

    #[test]
    fn keeps_headers_payload_and_response_body() {
        let mut b = Buffers::default();
        let headers =
            vec![("Content-Type".to_owned(), "application/json".to_owned()), (" ".to_owned(), "x".to_owned())];
        let entry = b.request_started(
            "f1",
            "POST",
            "http://localhost:5173/api/v1/orders",
            None,
            "fetch",
            1.0,
            headers,
            Some("{\"a\":1}"),
        );
        assert_eq!(entry.request_headers, [("Content-Type".to_owned(), "application/json".to_owned())]);
        assert!(entry.has_payload && !entry.has_body);
        let finished = b
            .request_finished(
                "f1",
                ResponseInfo {
                    status: Some(500),
                    headers: vec![("content-type".into(), "application/problem+json".into())],
                    content_type: Some("application/problem+json".into()),
                    ..Default::default()
                },
            )
            .unwrap();
        assert_eq!(finished.response_headers.len(), 1);
        let with_body = b.response_body("f1", "{\"title\":\"boom\"}", Some(16)).unwrap();
        assert!(with_body.has_body);
        assert_eq!(with_body.size, Some(16));
        let body = b.body(entry.id).unwrap();
        assert_eq!(body.payload.as_deref(), Some("{\"a\":1}"));
        assert_eq!(body.response.as_deref(), Some("{\"title\":\"boom\"}"));
        assert!(!body.truncated);
        assert!(b.response_body("f1", "again", None).is_none(), "one body per response");
    }

    #[test]
    fn bodies_are_capped_and_budgeted() {
        let mut b = Buffers::with_caps(10, 1000);
        start(&mut b, "f1", "GET", "http://localhost/big");
        b.request_finished("f1", done(200));
        let big = "é".repeat(MAX_BODY);
        b.response_body("f1", &big, None);
        let body = b.body(b.network(1)[0].id).unwrap();
        assert!(body.truncated);
        assert!(body.response.unwrap().len() <= MAX_BODY);
        // Fill past the budget: the oldest bodies go, the entries stay.
        for i in 0..(BODY_BUDGET / MAX_BODY + 4) {
            let page = format!("f{}", i + 2);
            start(&mut b, &page, "GET", "http://localhost/x");
            b.request_finished(&page, done(200));
            b.response_body(&page, &"x".repeat(MAX_BODY), None);
        }
        assert!(b.kept_bytes() <= BODY_BUDGET);
        let first = b.network(1000)[0].clone();
        assert!(!first.has_body && b.body(first.id).is_none());
        b.clear_network();
        assert_eq!(b.kept_bytes(), 0);
    }

    #[test]
    fn dropping_an_entry_drops_its_body() {
        let mut b = Buffers::with_caps(10, 1);
        b.request_started("f1", "POST", "http://localhost/a", None, "fetch", 1.0, Vec::new(), Some("payload"));
        let id = b.network(1)[0].id;
        start(&mut b, "f2", "GET", "http://localhost/b");
        assert!(b.body(id).is_none());
        assert_eq!(b.kept_bytes(), 0);
    }

    #[test]
    fn documents_merge_native_and_page_reports() {
        let mut b = Buffers::default();
        let native = ResponseInfo {
            status: Some(200),
            headers: vec![("Content-Type".into(), "application/json; charset=utf-8".into())],
            content_type: Some("application/json".into()),
            ..Default::default()
        };
        let first = b.document("GET", "https://localhost:5500/api/v1/dishes?page=1", 10.0, native, None);
        assert_eq!((first.via.as_str(), first.status), ("document", Some(200)));
        let page = ResponseInfo { duration_ms: Some(42.0), size: Some(312), ..Default::default() };
        let merged =
            b.document("GET", "https://localhost:5500/api/v1/dishes?page=1", 900.0, page, Some("{\"dishes\":[]}"));
        assert_eq!(merged.id, first.id);
        assert_eq!((merged.duration_ms, merged.size, merged.has_body), (Some(42.0), Some(312), true));
        assert_eq!(merged.response_headers.len(), 1);
        assert_eq!(b.body(first.id).unwrap().response.as_deref(), Some("{\"dishes\":[]}"));
        let other = b.document("POST", "https://b2c.example/SelfAsserted", 1000.0, ResponseInfo::default(), None);
        assert_ne!(other.id, first.id);
        assert_eq!(b.network(10).len(), 2);
    }

    #[test]
    fn clearing_the_console_keeps_requests() {
        let mut b = Buffers::default();
        b.push_console(ConsoleLevel::Log, "hi", 0.0);
        start(&mut b, "f1", "GET", "http://localhost/a");
        b.clear_console();
        assert!(b.console(10, ConsoleLevel::Debug).is_empty());
        assert_eq!(b.network(10).len(), 1);
        b.push_console(ConsoleLevel::Log, "again", 0.0);
        b.clear_network();
        assert!(b.network(10).is_empty());
        assert_eq!(b.console(10, ConsoleLevel::Debug).len(), 1);
    }
}
