//! A run of `.http` requests as the UI follows it: one request with what it needs first, or a
//! whole flow. The user's runs and an agent's send the same events.

use crate::IpcPath;
use serde::{Deserialize, Serialize};
use specta::Type;

/// One request of a run, before it is sent.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpRunStep {
    /// The file that holds the request (an imported one for a request another needs).
    pub file: Option<IpcPath>,
    /// 0-based index of the request in that file.
    pub request: u32,
    /// 0-based line of the request line.
    pub line: u32,
    pub name: Option<String>,
    /// The text of its `###` line, for people.
    pub title: Option<String>,
    pub method: String,
    /// As written, variables not substituted.
    pub url: String,
    /// The sign-in profile it is sent as.
    pub profile: Option<String>,
    /// The step that asked for this one with `# @needs`.
    pub needed_by: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpRunInfo {
    pub id: String,
    /// The flow's name, else the request's.
    pub title: String,
    pub file: Option<IpcPath>,
    /// The one request asked for; `None` when the whole file runs.
    pub only: Option<u32>,
    /// Unix epoch, ms.
    pub started_ms: f64,
    /// The agent task that runs it; `None` for the user.
    pub agent: Option<String>,
    pub steps: Vec<HttpRunStep>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum HttpStepState {
    Passed,
    Failed,
    /// Not sent: an earlier request failed or the run was stopped.
    Skipped,
}

/// One `client.test` of a step.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpRunCheck {
    pub name: String,
    pub passed: bool,
    pub message: Option<String>,
}

/// A variable a step read or set.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpRunValue {
    pub name: String,
    /// Dots for a secret (a token, a password).
    pub value: String,
    pub secret: bool,
    /// The step of this run that set it.
    pub from: Option<u32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub enum HttpSignInAction {
    /// The token was still good.
    Reused,
    Refreshed,
    SignedIn,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpSignInUse {
    pub profile: String,
    pub action: HttpSignInAction,
    pub ms: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpStepResult {
    pub step: u32,
    pub state: HttpStepState,
    /// Its exchange in the response history.
    pub exchange: Option<String>,
    /// ms after the run started.
    pub start_ms: f64,
    pub total_ms: f64,
    /// Until the response headers.
    pub ttfb_ms: f64,
    pub status: Option<u16>,
    pub status_text: String,
    pub size: f64,
    /// Why it could not be sent or answered.
    pub error: Option<String>,
    pub checks: Vec<HttpRunCheck>,
    pub script_error: Option<String>,
    pub uses: Vec<HttpRunValue>,
    pub saved: Vec<HttpRunValue>,
    /// The W3C trace id it was sent with, to find its server log.
    pub trace_id: Option<String>,
    pub sign_in: Option<HttpSignInUse>,
    /// A 401 got a new token and the request was sent once more.
    pub resent: bool,
    /// Broken answers its checks were tried on (asked for with `prove`).
    pub tried: Vec<String>,
    /// Those its checks did not notice.
    pub unnoticed: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase", rename_all_fields = "camelCase", tag = "type")]
pub enum HttpRunEvent {
    Started {
        run: HttpRunInfo,
    },
    StepStarted {
        run: String,
        step: u32,
        start_ms: f64,
    },
    /// It is on its way: its trace can be followed while the server works, or waits at a breakpoint.
    StepSent {
        run: String,
        step: u32,
        trace_id: String,
    },
    /// Waiting for `http_continue`, with everything the last request needs done.
    Held {
        run: String,
        hold: String,
    },
    StepDone {
        run: String,
        result: Box<HttpStepResult>,
    },
    Finished {
        run: String,
        passed: bool,
        stopped: bool,
        total_ms: f64,
    },
}

/// A finished run.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpRunResult {
    pub run: HttpRunInfo,
    pub results: Vec<HttpStepResult>,
    pub passed: bool,
    pub stopped: bool,
    pub total_ms: f64,
}
