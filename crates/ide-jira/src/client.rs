//! Requests to a site's REST API (`{base}/rest/api/2/…`), through the IDE's shared HTTP client
//! (proxy settings apply), with Jira's answers mapped onto [`IdeError`] kinds.

use crate::auth::{Auth, SIGN_IN_HINT};
use crate::remote::JiraSite;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::{Method, Url};
use serde::de::DeserializeOwned;
use std::time::Duration;

const TIMEOUT: Duration = Duration::from_secs(30);

/// One site's API, with the token [`Auth`] finds.
#[derive(Clone)]
pub struct JiraClient {
    site: JiraSite,
    auth: Auth,
}

/// A response body and status, before it is decoded.
struct Response {
    status: u16,
    html: bool,
    /// `X-Seraph-LoginReason`: Jira Server's word on a token it did not accept.
    login_failed: bool,
    body: String,
}

impl JiraClient {
    pub fn new(site: JiraSite, auth: Auth) -> Self {
        Self { site, auth }
    }

    pub fn site(&self) -> &JiraSite {
        &self.site
    }

    /// GETs and decodes a JSON response.
    pub async fn get<T: DeserializeOwned>(
        &self,
        segments: &[&str],
        query: &[(&str, String)],
        cancel: &CancellationToken,
    ) -> IdeResult<T> {
        let url = self.site.api_url(segments, query)?;
        let response = self.send(Method::GET, url, None, cancel).await?;
        decode(&response.body)
    }

    /// Sends a JSON body (`POST`, `PUT`); Jira answers most writes with 204 and no body.
    pub async fn write(
        &self,
        method: Method,
        segments: &[&str],
        body: &serde_json::Value,
        cancel: &CancellationToken,
    ) -> IdeResult<()> {
        let url = self.site.api_url(segments, &[])?;
        let body = serde_json::to_string(body).map_err(|e| IdeError::internal(e.to_string()))?;
        self.send(method, url, Some(body), cancel).await.map(drop)
    }

    /// POSTs a JSON body and decodes what was made.
    pub async fn create<T: DeserializeOwned>(
        &self,
        segments: &[&str],
        body: &serde_json::Value,
        cancel: &CancellationToken,
    ) -> IdeResult<T> {
        let url = self.site.api_url(segments, &[])?;
        let response = self.send(Method::POST, url, Some(body.to_string()), cancel).await?;
        decode(&response.body)
    }

    /// `DELETE`s what `segments` and `query` name; the answer has no body.
    pub async fn delete(
        &self,
        segments: &[&str],
        query: &[(&str, String)],
        cancel: &CancellationToken,
    ) -> IdeResult<()> {
        let url = self.site.api_url(segments, query)?;
        self.send(Method::DELETE, url, None, cancel).await.map(drop)
    }

    async fn send(
        &self,
        method: Method,
        url: Url,
        body: Option<String>,
        cancel: &CancellationToken,
    ) -> IdeResult<Response> {
        let credential = self.auth.credential(&self.site).await?;
        let client = ide_http::client::shared()?;
        let mut request = client
            .request(method, url)
            .header("Authorization", credential.header())
            .header("Accept", "application/json")
            .timeout(TIMEOUT);
        if let Some(body) = body {
            request = request.header("Content-Type", "application/json").body(body);
        }
        let response = tokio::select! {
            r = request.send() => r.map_err(transport)?,
            () = cancel.cancelled() => return Err(IdeError::cancelled()),
        };
        let status = response.status().as_u16();
        let header = |name: &str| response.headers().get(name).and_then(|v| v.to_str().ok()).map(str::to_owned);
        let html = header("content-type").is_some_and(|v| v.contains("text/html"));
        let login_failed = header("x-seraph-loginreason").is_some_and(|v| v.contains("FAILED"));
        let body = tokio::select! {
            b = response.text() => b.map_err(transport)?,
            () = cancel.cancelled() => return Err(IdeError::cancelled()),
        };
        check(Response { status, html, login_failed, body })
    }
}

fn transport(e: reqwest::Error) -> IdeError {
    if e.is_timeout() {
        return IdeError::new(ErrorKind::TimedOut, "Jira did not respond in time");
    }
    IdeError::new(ErrorKind::Io, ide_http::client::describe(&e))
}

fn check(r: Response) -> IdeResult<Response> {
    if r.status >= 300 || r.login_failed || (r.html && r.status < 300) {
        return Err(error_for(r.status, r.html || r.login_failed, &r.body));
    }
    Ok(r)
}

/// The error for a response that is not a success. `rejected` is a sign-in page or a failed
/// login reported with a success status.
pub fn error_for(status: u16, rejected: bool, body: &str) -> IdeError {
    let message = server_message(body);
    match status {
        401 => IdeError::new(
            ErrorKind::PermissionDenied,
            format!("Jira rejected the personal access token. {SIGN_IN_HINT}"),
        ),
        403 => IdeError::new(
            ErrorKind::PermissionDenied,
            match message {
                Some(m) => format!("{m}. {SIGN_IN_HINT}"),
                None => format!("Jira refused access. {SIGN_IN_HINT}"),
            },
        ),
        _ if rejected && status < 300 => {
            IdeError::new(ErrorKind::PermissionDenied, format!("Jira asked to sign in. {SIGN_IN_HINT}"))
        }
        404 => IdeError::new(ErrorKind::NotFound, message.unwrap_or_else(|| "Not found on Jira".to_owned())),
        409 => IdeError::new(ErrorKind::OutOfSync, message.unwrap_or_else(|| "The issue changed on Jira".to_owned())),
        400 => {
            IdeError::new(ErrorKind::InvalidInput, message.unwrap_or_else(|| "Jira rejected the request".to_owned()))
        }
        _ => IdeError::new(
            ErrorKind::Io,
            match message {
                Some(m) => format!("Jira answered {status}: {m}"),
                None => format!("Jira answered {status}"),
            },
        ),
    }
}

/// Jira's `errorMessages` and per-field `errors`, joined.
fn server_message(body: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    let mut parts: Vec<String> = v
        .get("errorMessages")
        .and_then(|m| m.as_array())
        .into_iter()
        .flatten()
        .filter_map(|m| m.as_str())
        .map(str::to_owned)
        .collect();
    if let Some(errors) = v.get("errors").and_then(|e| e.as_object()) {
        let of = |(field, m): (&String, &serde_json::Value)| {
            let m = m.as_str()?;
            // The number of a site's own field says nothing; the message has its name.
            Some(if field.starts_with("customfield_") { m.to_owned() } else { format!("{field}: {m}") })
        };
        parts.extend(errors.iter().filter_map(of));
    }
    if let Some(m) = v.get("message").and_then(|m| m.as_str()) {
        parts.push(m.to_owned());
    }
    let joined = parts.iter().map(|p| p.trim().trim_end_matches('.')).filter(|p| !p.is_empty()).collect::<Vec<_>>();
    (!joined.is_empty()).then(|| joined.join("; "))
}

pub(crate) fn decode<T: DeserializeOwned>(body: &str) -> IdeResult<T> {
    serde_json::from_str(body)
        .map_err(|e| IdeError::new(ErrorKind::Protocol, format!("unexpected response from Jira: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_statuses_to_error_kinds() {
        assert_eq!(error_for(401, false, "").kind, ErrorKind::PermissionDenied);
        assert!(error_for(401, false, "").message.contains("Settings › Version Control › Jira"));
        assert_eq!(error_for(403, false, "").kind, ErrorKind::PermissionDenied);
        assert_eq!(error_for(200, true, "<html>Log in</html>").kind, ErrorKind::PermissionDenied);
        assert_eq!(error_for(404, false, "").kind, ErrorKind::NotFound);
        assert_eq!(error_for(409, false, "").kind, ErrorKind::OutOfSync);
        assert_eq!(error_for(500, false, "oops").kind, ErrorKind::Io);
    }

    #[test]
    fn keeps_jiras_error_messages() {
        let body = r#"{"errorMessages":["Issue does not exist or you do not have permission to see it."],"errors":{}}"#;
        let e = error_for(404, false, body);
        assert_eq!(e.message, "Issue does not exist or you do not have permission to see it");
        let fields = r#"{"errorMessages":[],"errors":{"summary":"You must specify a summary of the issue."}}"#;
        let e = error_for(400, false, fields);
        assert_eq!(
            (e.kind, e.message.as_str()),
            (ErrorKind::InvalidInput, "summary: You must specify a summary of the issue")
        );
        let own = r#"{"errorMessages":[],"errors":{"customfield_10001":"Team is required."}}"#;
        assert_eq!(error_for(400, false, own).message, "Team is required");
    }

    #[test]
    fn treats_a_failed_login_as_a_rejection() {
        let r = Response { status: 200, html: false, login_failed: true, body: "{}".into() };
        assert_eq!(check(r).err().unwrap().kind, ErrorKind::PermissionDenied);
        let ok = Response { status: 204, html: false, login_failed: false, body: String::new() };
        assert!(check(ok).is_ok());
    }

    #[test]
    fn reports_bad_json_as_a_protocol_error() {
        assert_eq!(decode::<serde_json::Value>("<html>").unwrap_err().kind, ErrorKind::Protocol);
    }
}
