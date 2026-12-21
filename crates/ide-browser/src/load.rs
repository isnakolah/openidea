//! When a page is ready: its navigation finished, and no request of its own has run for a
//! moment. The pane shows it and `browser_navigate` waits for it, from the same report.
//!
//! Streams (EventSource, WebSocket, long polls) never end, so they don't hold a page back; it is
//! reported as live. A request that still runs [`SLOW_AFTER_MS`] after the page finished makes
//! the page slow, and the report names it.

use serde::Serialize;
use specta::Type;

/// How long no request may run before the page counts as ready.
pub const QUIET_MS: f64 = 500.0;
/// How long after the page finished (or, while it hasn't, after it started) it counts as slow.
pub const SLOW_AFTER_MS: f64 = 10_000.0;
/// At that point, a page whose running requests are all younger than this polls: it is live.
const STEADY_MS: f64 = 3_000.0;
const MAX_LISTED: usize = 20;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum LoadPhase {
    /// No page was opened yet.
    #[default]
    Idle,
    Loading,
    Ready,
    /// Something it asked for hasn't answered; it turns ready once that does.
    Slow,
    /// The user stopped it, or it became a download.
    Stopped,
    Failed,
}

/// A request of the page that failed, or that it still waits for.
#[derive(Clone, Debug, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LoadRequest {
    pub method: String,
    pub url: String,
    pub status: Option<u16>,
    pub error: Option<String>,
    /// When it started (ms since the epoch).
    pub started_ms: f64,
}

#[derive(Clone, Debug, Default, PartialEq, Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct LoadReport {
    pub phase: LoadPhase,
    /// When the load started (ms since the epoch).
    pub started_ms: f64,
    /// How long it took, once ready.
    pub duration_ms: Option<f64>,
    /// The page's own HTTP status, when it has one.
    pub status: Option<u16>,
    /// Requests that failed or answered 4xx/5xx while it loaded.
    pub failed: Vec<LoadRequest>,
    /// Requests it waits for, oldest first (while slow).
    pub waiting: Vec<LoadRequest>,
    /// It keeps connections open, or never stops asking.
    pub live: bool,
}

#[derive(Debug)]
struct Running {
    id: String,
    request: LoadRequest,
}

/// Follows one view's load; times are milliseconds since the epoch.
#[derive(Debug, Default)]
pub struct LoadTracker {
    /// Counts loads: a timer of an earlier one stops.
    generation: u64,
    report: LoadReport,
    /// `begin` was called and the native navigation has not started yet.
    expected: bool,
    finished_ms: Option<f64>,
    /// When a request last started or ended.
    active_ms: f64,
    running: Vec<Running>,
    streams: Vec<String>,
}

/// Whether a request is a stream or a long poll by what it says of itself.
pub fn is_stream(url: &str, headers: &[(String, String)]) -> bool {
    if headers.iter().any(|(n, v)| n.eq_ignore_ascii_case("accept") && v.contains("text/event-stream")) {
        return true;
    }
    let url = url.to_ascii_lowercase();
    ["longpoll", "long-poll", "long_poll", "transport=polling"].iter().any(|mark| url.contains(mark))
}

impl LoadTracker {
    pub fn generation(&self) -> u64 {
        self.generation
    }

    pub fn phase(&self) -> LoadPhase {
        self.report.phase
    }

    pub fn report(&self) -> LoadReport {
        self.report.clone()
    }

    fn settled(&self) -> bool {
        !matches!(self.report.phase, LoadPhase::Loading | LoadPhase::Slow)
    }

    /// The IDE opens a page: what is still told of the page before no longer counts.
    pub fn begin(&mut self, now: f64) {
        self.reset(now);
        self.expected = true;
    }

    /// The navigation started; the page's own (a link, a redirect) start a new load too.
    pub fn started(&mut self, now: f64) {
        if self.expected {
            self.expected = false;
            return;
        }
        self.reset(now);
    }

    fn reset(&mut self, now: f64) {
        *self = Self {
            generation: self.generation + 1,
            report: LoadReport { phase: LoadPhase::Loading, started_ms: now, ..Default::default() },
            active_ms: now,
            ..Default::default()
        };
    }

    /// The new document replaced the old one, whose last requests don't count.
    pub fn committed(&mut self) {
        self.running.clear();
        self.streams.clear();
        self.report.failed.clear();
    }

    pub fn status(&mut self, status: Option<u16>) {
        if !self.settled() {
            self.report.status = status;
        }
    }

    pub fn finished(&mut self, now: f64) {
        if !self.settled() && self.finished_ms.is_none() {
            self.finished_ms = Some(now);
        }
    }

    pub fn request_started(&mut self, id: &str, method: &str, url: &str, headers: &[(String, String)], now: f64) {
        if self.settled() {
            return;
        }
        if is_stream(url, headers) {
            self.report.live = true;
            return;
        }
        self.active_ms = now;
        let request =
            LoadRequest { method: method.to_owned(), url: url.to_owned(), status: None, error: None, started_ms: now };
        self.running.push(Running { id: id.to_owned(), request });
    }

    /// `aborted`: the page itself gave the request up, which is no failure.
    pub fn request_finished(&mut self, id: &str, status: Option<u16>, error: Option<&str>, aborted: bool, now: f64) {
        let Some(at) = self.running.iter().position(|r| r.id == id) else { return };
        let mut request = self.running.remove(at).request;
        self.active_ms = now;
        let bad = error.is_some() || status.is_some_and(|s| s >= 400);
        if bad && !aborted && self.report.failed.len() < MAX_LISTED {
            request.status = status;
            request.error = error.map(str::to_owned);
            self.report.failed.push(request);
        }
    }

    /// An EventSource or a WebSocket opened or closed.
    pub fn stream(&mut self, id: &str, open: bool) {
        self.streams.retain(|s| s != id);
        if open && self.streams.len() < 1000 {
            self.streams.push(id.to_owned());
        }
    }

    pub fn stopped(&mut self) -> Option<LoadReport> {
        self.end(LoadPhase::Stopped)
    }

    pub fn failed(&mut self) -> Option<LoadReport> {
        self.end(LoadPhase::Failed)
    }

    /// A navigation was cancelled and nothing took its place, unless the one the IDE asked for
    /// is still to start.
    pub fn cancelled(&mut self, generation: u64) -> Option<LoadReport> {
        if self.generation != generation || self.expected || self.finished_ms.is_some() {
            return None;
        }
        self.end(LoadPhase::Stopped)
    }

    /// The page may not go where it was sent: one that never set out leaves the page shown as it is.
    pub fn blocked(&mut self) -> Option<LoadReport> {
        if self.expected {
            self.expected = false;
            self.report.phase = LoadPhase::Idle;
            return None;
        }
        self.end(LoadPhase::Stopped)
    }

    fn end(&mut self, phase: LoadPhase) -> Option<LoadReport> {
        if self.settled() {
            return None;
        }
        self.report.phase = phase;
        self.report.waiting.clear();
        self.expected = false;
        Some(self.report())
    }

    /// Whether the load of `generation` still needs `tick`.
    pub fn watching(&self, generation: u64) -> bool {
        self.generation == generation && !self.settled()
    }

    /// Looks at the load now; the report when it became ready or slow, or waits for something else.
    pub fn tick(&mut self, now: f64) -> Option<LoadReport> {
        if self.settled() {
            return None;
        }
        if let Some(finished) = self.finished_ms
            && self.running.is_empty()
            && now - self.active_ms.max(finished) >= QUIET_MS
        {
            return Some(self.ready(finished));
        }
        // The last request just ended: it is ready in a moment, and waits for nothing.
        if self.report.phase == LoadPhase::Slow && self.finished_ms.is_some() && self.running.is_empty() {
            return None;
        }
        if now - self.finished_ms.unwrap_or(self.report.started_ms) < SLOW_AFTER_MS {
            return None;
        }
        let steady = self.running.iter().all(|r| now - r.request.started_ms < STEADY_MS);
        if let Some(finished) = self.finished_ms
            && self.report.phase == LoadPhase::Loading
            && steady
        {
            self.report.live = true;
            self.active_ms = finished;
            return Some(self.ready(finished));
        }
        let waiting: Vec<_> = self.running.iter().take(MAX_LISTED).map(|r| r.request.clone()).collect();
        if self.report.phase == LoadPhase::Slow && self.report.waiting == waiting {
            return None;
        }
        self.report.phase = LoadPhase::Slow;
        self.report.waiting = waiting;
        self.report.live |= !self.streams.is_empty();
        Some(self.report())
    }

    fn ready(&mut self, finished: f64) -> LoadReport {
        self.report.phase = LoadPhase::Ready;
        self.report.waiting.clear();
        self.report.live |= !self.streams.is_empty();
        self.report.duration_ms = Some((self.active_ms.max(finished) - self.report.started_ms).max(0.0));
        self.report()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn loading() -> LoadTracker {
        let mut t = LoadTracker::default();
        t.started(1_000.0);
        t.committed();
        t.status(Some(200));
        t
    }

    #[test]
    fn a_page_is_ready_once_its_requests_are_quiet() {
        let mut t = loading();
        t.request_started("f1", "GET", "http://localhost/api/todos", &[], 1_200.0);
        t.finished(1_300.0);
        assert_eq!(t.tick(2_000.0), None);
        t.request_finished("f1", Some(200), None, false, 2_100.0);
        assert_eq!(t.tick(2_500.0), None);
        // A second request right after the first starts the wait again.
        t.request_started("f2", "GET", "http://localhost/api/me", &[], 2_550.0);
        t.request_finished("f2", Some(500), None, false, 2_600.0);
        let report = t.tick(3_100.0).unwrap();
        assert_eq!(report.phase, LoadPhase::Ready);
        // The moment waited to be sure is not the page's time.
        assert_eq!(report.duration_ms, Some(1_600.0));
        assert_eq!((report.status, report.live), (Some(200), false));
        assert_eq!(report.failed.iter().map(|f| f.status).collect::<Vec<_>>(), [Some(500)]);
        assert!(!t.watching(t.generation()));
        assert_eq!(t.tick(9_000.0), None);
    }

    #[test]
    fn a_request_that_never_answers_makes_it_slow_and_is_named() {
        let mut t = loading();
        t.finished(1_100.0);
        t.request_started("f1", "GET", "http://localhost/api/todos", &[], 1_200.0);
        assert_eq!(t.tick(11_000.0), None);
        let report = t.tick(11_200.0).unwrap();
        assert_eq!(report.phase, LoadPhase::Slow);
        assert_eq!(report.waiting[0].url, "http://localhost/api/todos");
        // Nothing new to say until it answers.
        assert_eq!(t.tick(12_000.0), None);
        t.request_finished("f1", Some(200), None, false, 13_000.0);
        assert_eq!(t.tick(13_100.0), None);
        let report = t.tick(13_600.0).unwrap();
        assert_eq!((report.phase, report.duration_ms), (LoadPhase::Ready, Some(12_000.0)));
        assert!(report.waiting.is_empty());
    }

    #[test]
    fn a_document_that_does_not_answer_is_slow_too() {
        let mut t = LoadTracker::default();
        t.started(0.0);
        assert_eq!(t.tick(9_000.0), None);
        let report = t.tick(10_000.0).unwrap();
        assert_eq!((report.phase, report.waiting.len()), (LoadPhase::Slow, 0));
    }

    #[test]
    fn streams_and_polls_do_not_hold_it_back() {
        let mut t = loading();
        t.stream("s1", true);
        let accept = [("Accept".to_owned(), "text/event-stream".to_owned())];
        t.request_started("f1", "GET", "http://localhost/events", &accept, 1_100.0);
        t.request_started("x2", "GET", "http://localhost/socket.io/?EIO=4&transport=polling", &[], 1_100.0);
        t.finished(1_200.0);
        let report = t.tick(1_700.0).unwrap();
        assert_eq!((report.phase, report.live), (LoadPhase::Ready, true));

        // A page that asks again every 300 ms is never quiet.
        let mut t = loading();
        t.finished(1_100.0);
        let mut at = 1_200.0;
        let report = loop {
            let id = format!("f{at}");
            t.request_started(&id, "GET", "http://localhost/api/now", &[], at);
            t.request_finished(&id, Some(200), None, false, at + 20.0);
            if let Some(report) = t.tick(at + 100.0) {
                break report;
            }
            at += 300.0;
        };
        assert_eq!((report.phase, report.live, report.duration_ms), (LoadPhase::Ready, true, Some(100.0)));
    }

    #[test]
    fn a_request_the_page_gave_up_is_no_failure() {
        let mut t = loading();
        t.request_started("f1", "GET", "/a", &[], 1_100.0);
        t.request_finished("f1", None, Some("Fetch is aborted"), true, 1_200.0);
        t.finished(1_300.0);
        assert!(t.tick(1_900.0).unwrap().failed.is_empty());
    }

    #[test]
    fn a_blocked_page_does_not_lend_its_time_to_the_next() {
        let mut t = loading();
        t.begin(2_000.0);
        assert_eq!(t.blocked(), None);
        t.started(60_000.0);
        assert_eq!(t.report().started_ms, 60_000.0);
        // Sent on to a blocked site while on its way: that load is over.
        assert_eq!(t.blocked().unwrap().phase, LoadPhase::Stopped);
    }

    #[test]
    fn stop_and_cancel_end_the_load_once() {
        let mut t = loading();
        assert_eq!(t.stopped().unwrap().phase, LoadPhase::Stopped);
        assert_eq!(t.stopped(), None);
        // The cancel WebKit reports afterwards says nothing new.
        assert_eq!(t.cancelled(t.generation()), None);

        // Cancelled because another page starts: that one goes on.
        let mut t = loading();
        let old = t.generation();
        t.started(2_000.0);
        assert_eq!(t.cancelled(old), None);
        assert_eq!(t.phase(), LoadPhase::Loading);
        t.begin(3_000.0);
        assert_eq!(t.cancelled(t.generation()), None);
        // The navigation `begin` announced is the same load.
        let generation = t.generation();
        t.started(3_050.0);
        assert_eq!(t.generation(), generation);
        assert_eq!(t.cancelled(generation).unwrap().phase, LoadPhase::Stopped);
    }
}
