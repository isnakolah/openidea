//! Requests to an organization's REST API (`https://dev.azure.com/{org}/…`, `api-version=7.1`),
//! through the IDE's shared HTTP client (proxy settings apply), with Azure DevOps' answers
//! mapped onto [`IdeError`] kinds.

use crate::auth::{AdoAuthSource, Auth, Credential, SIGN_IN_HINT, forget_az_token};
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::{Method, Url};
use serde::de::DeserializeOwned;
use std::time::Duration;

pub const API_VERSION: &str = "7.1";
const TIMEOUT: Duration = Duration::from_secs(30);

/// One organization's API, with the credentials [`Auth`] finds.
#[derive(Clone)]
pub struct AdoClient {
    org: String,
    auth: Auth,
}

/// A response body and status, before it is decoded.
struct Response {
    status: u16,
    html: bool,
    body: String,
}

impl AdoClient {
    pub fn new(org: impl Into<String>, auth: Auth) -> Self {
        Self { org: org.into(), auth }
    }

    pub fn org(&self) -> &str {
        &self.org
    }

    /// `https://dev.azure.com/{org}/{segments…}?{query}&api-version=7.1`; segments are encoded.
    pub fn url(&self, segments: &[&str], query: &[(&str, String)]) -> IdeResult<Url> {
        self.url_with_version(segments, query, API_VERSION)
    }

    /// [`AdoClient::url`] with another `api-version` (preview resources such as policy evaluations).
    pub fn url_with_version(&self, segments: &[&str], query: &[(&str, String)], version: &str) -> IdeResult<Url> {
        let mut url = Url::parse("https://dev.azure.com/").map_err(|e| IdeError::internal(e.to_string()))?;
        url.path_segments_mut()
            .map_err(|()| IdeError::internal("dev.azure.com URL has no path"))?
            .push(&self.org)
            .extend(segments);
        {
            let mut pairs = url.query_pairs_mut();
            for (k, v) in query {
                pairs.append_pair(k, v);
            }
            pairs.append_pair("api-version", version);
        }
        Ok(url)
    }

    /// GETs and decodes a JSON response; returns where the credential came from too.
    pub async fn get<T: DeserializeOwned>(
        &self,
        segments: &[&str],
        query: &[(&str, String)],
        cancel: &CancellationToken,
    ) -> IdeResult<(T, AdoAuthSource)> {
        let url = self.url(segments, query)?;
        let (response, source) = self.send(Method::GET, url, None, cancel).await?;
        Ok((decode(&response.body)?, source))
    }

    /// [`AdoClient::get`] of a resource that needs another `api-version`.
    pub async fn get_version<T: DeserializeOwned>(
        &self,
        segments: &[&str],
        query: &[(&str, String)],
        version: &str,
        cancel: &CancellationToken,
    ) -> IdeResult<T> {
        let url = self.url_with_version(segments, query, version)?;
        let (response, _) = self.send(Method::GET, url, None, cancel).await?;
        decode(&response.body)
    }

    /// Sends with the first available credential. When Azure DevOps rejects it, tries each
    /// later source once (a rejected `az` token is forgotten first).
    async fn send(
        &self,
        method: Method,
        url: Url,
        body: Option<&serde_json::Value>,
        cancel: &CancellationToken,
    ) -> IdeResult<(Response, AdoAuthSource)> {
        match self.send_once(method.clone(), url.clone(), body, cancel).await {
            // Some organizations still serve a resource as a preview of the api-version asked for
            // (creating a pull request, for one): ask again with that preview.
            Err(e) if wants_preview(&e.message) => match preview_of(&url) {
                Some(preview) => self.send_once(method, preview, body, cancel).await,
                None => Err(e),
            },
            other => other,
        }
    }

    async fn send_once(
        &self,
        method: Method,
        url: Url,
        body: Option<&serde_json::Value>,
        cancel: &CancellationToken,
    ) -> IdeResult<(Response, AdoAuthSource)> {
        let mut credential = self.auth.credential(&self.org, cancel).await?;
        loop {
            let response = request(method.clone(), url.clone(), body, &credential, cancel).await?;
            if !rejected(&response) {
                return check(response).map(|r| (r, credential.source));
            }
            if credential.source == AdoAuthSource::AzCli {
                forget_az_token().await;
            }
            if credential.source == AdoAuthSource::CliPat {
                crate::auth::forget_os_secrets();
            }
            match self.auth.credential_after(&self.org, Some(credential.source), cancel).await {
                Ok(next) => credential = next,
                Err(e) if e.kind == ErrorKind::Cancelled => return Err(e),
                Err(_) => return check(response).map(|r| (r, credential.source)),
            }
        }
    }

    /// Sends `body` as JSON with `method` and decodes the JSON answer.
    pub async fn send_json<T: DeserializeOwned>(
        &self,
        method: Method,
        segments: &[&str],
        query: &[(&str, String)],
        body: &serde_json::Value,
        cancel: &CancellationToken,
    ) -> IdeResult<T> {
        let url = self.url(segments, query)?;
        let (response, _) = self.send(method, url, Some(body), cancel).await?;
        decode(&response.body)
    }

    /// Sends a request whose answer has no body worth reading.
    pub async fn send_empty(&self, method: Method, segments: &[&str], cancel: &CancellationToken) -> IdeResult<()> {
        let url = self.url(segments, &[])?;
        // A POST without a body needs one of length zero to be let through.
        let body = (method == Method::POST).then(|| serde_json::json!({}));
        self.send(method, url, body.as_ref(), cancel).await.map(drop)
    }
}

/// Azure DevOps refused the api-version because the resource is still a preview of it.
fn wants_preview(message: &str) -> bool {
    message.contains("-preview flag must be supplied")
}

/// `url` with `api-version=X` changed to `X-preview`; None when it is a preview already.
fn preview_of(url: &Url) -> Option<Url> {
    let pairs: Vec<(String, String)> = url.query_pairs().map(|(k, v)| (k.into_owned(), v.into_owned())).collect();
    let version = pairs.iter().find(|(k, _)| k == "api-version").map(|(_, v)| v.clone())?;
    if version.contains("-preview") {
        return None;
    }
    let mut preview = url.clone();
    preview.query_pairs_mut().clear().extend_pairs(
        pairs.iter().map(
            |(k, v)| if k == "api-version" { (k.clone(), format!("{v}-preview")) } else { (k.clone(), v.clone()) },
        ),
    );
    Some(preview)
}

/// What Azure DevOps answers a missing or bad credential: 401, 403, or a sign-in page
/// (203, or 200 after a redirect) instead of JSON.
fn rejected(r: &Response) -> bool {
    matches!(r.status, 401 | 403) || (r.html && r.status < 300)
}

async fn request(
    method: Method,
    url: Url,
    body: Option<&serde_json::Value>,
    credential: &Credential,
    cancel: &CancellationToken,
) -> IdeResult<Response> {
    let client = ide_http::client::shared()?;
    let mut builder = client
        .request(method, url)
        .header("Authorization", credential.header())
        .header("Accept", "application/json")
        .header("X-TFS-FedAuthRedirect", "Suppress")
        .timeout(TIMEOUT);
    if let Some(body) = body {
        builder = builder.header("Content-Type", "application/json").body(body.to_string());
    }
    let send = builder.send();
    let response = tokio::select! {
        r = send => r.map_err(transport)?,
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    let status = response.status().as_u16();
    let html = response
        .headers()
        .get(reqwest::header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|v| v.contains("text/html"));
    let body = tokio::select! {
        b = response.text() => b.map_err(transport)?,
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    Ok(Response { status, html, body })
}

fn transport(e: reqwest::Error) -> IdeError {
    if e.is_timeout() {
        return IdeError::new(ErrorKind::TimedOut, "Azure DevOps did not respond in time");
    }
    IdeError::new(ErrorKind::Io, ide_http::client::describe(&e))
}

fn check(r: Response) -> IdeResult<Response> {
    if rejected(&r) || r.status >= 300 {
        return Err(error_for(r.status, r.html, &r.body));
    }
    Ok(r)
}

/// The error for a response that is not a success.
pub fn error_for(status: u16, html: bool, body: &str) -> IdeError {
    let message = server_message(body);
    match status {
        401 | 403 => IdeError::new(
            ErrorKind::PermissionDenied,
            match message {
                Some(m) if status == 403 => format!("{m}. {SIGN_IN_HINT}"),
                _ => format!("Azure DevOps rejected the credentials. {SIGN_IN_HINT}"),
            },
        ),
        _ if html && status < 300 => {
            IdeError::new(ErrorKind::PermissionDenied, format!("Azure DevOps asked to sign in. {SIGN_IN_HINT}"))
        }
        404 => IdeError::new(ErrorKind::NotFound, message.unwrap_or_else(|| "Not found on Azure DevOps".to_owned())),
        409 | 412 => IdeError::new(
            ErrorKind::OutOfSync,
            message.unwrap_or_else(|| "The pull request changed on Azure DevOps; refresh it".to_owned()),
        ),
        400 => IdeError::new(ErrorKind::InvalidInput, message.unwrap_or_else(|| "Bad request".to_owned())),
        _ => IdeError::new(
            ErrorKind::Io,
            match message {
                Some(m) => format!("Azure DevOps answered {status}: {m}"),
                None => format!("Azure DevOps answered {status}"),
            },
        ),
    }
}

/// The `message` of an Azure DevOps error body.
fn server_message(body: &str) -> Option<String> {
    let v: serde_json::Value = serde_json::from_str(body).ok()?;
    v.get("message")
        .and_then(|m| m.as_str())
        .map(|m| m.trim().trim_end_matches('.').to_owned())
        .filter(|m| !m.is_empty())
}

pub(crate) fn decode<T: DeserializeOwned>(body: &str) -> IdeResult<T> {
    serde_json::from_str(body)
        .map_err(|e| IdeError::new(ErrorKind::Protocol, format!("unexpected response from Azure DevOps: {e}")))
}

#[cfg(test)]
mod tests {
    use super::*;

    const ERROR_400: &str = include_str!("../tests/fixtures/error_400.json");

    #[test]
    fn maps_statuses_to_error_kinds() {
        assert_eq!(error_for(401, false, "").kind, ErrorKind::PermissionDenied);
        assert!(error_for(401, false, "").message.contains("az login"));
        assert_eq!(
            error_for(403, false, r#"{"message":"TF401027: You need Git 'PullRequestContribute'."}"#).kind,
            ErrorKind::PermissionDenied
        );
        assert_eq!(error_for(203, true, "<html>Sign in</html>").kind, ErrorKind::PermissionDenied);
        assert_eq!(error_for(200, true, "<html>Sign in</html>").kind, ErrorKind::PermissionDenied);
        assert_eq!(error_for(404, false, "").kind, ErrorKind::NotFound);
        assert_eq!(error_for(409, false, "").kind, ErrorKind::OutOfSync);
        assert_eq!(error_for(412, false, "").kind, ErrorKind::OutOfSync);
        assert_eq!(error_for(500, false, "oops").kind, ErrorKind::Io);
    }

    #[test]
    fn keeps_the_server_message_of_a_bad_request() {
        let e = error_for(400, false, ERROR_400);
        assert_eq!(e.kind, ErrorKind::InvalidInput);
        assert!(e.message.starts_with("The value specified for the following variable must be"), "{}", e.message);
    }

    #[test]
    fn treats_sign_in_pages_as_rejections() {
        assert!(rejected(&Response { status: 203, html: true, body: String::new() }));
        assert!(rejected(&Response { status: 401, html: false, body: String::new() }));
        assert!(!rejected(&Response { status: 200, html: false, body: "{}".into() }));
        assert!(!rejected(&Response { status: 404, html: true, body: String::new() }));
    }

    #[test]
    fn builds_encoded_urls_with_the_api_version() {
        let client = AdoClient::new("acme", Auth::without_saved_pats());
        let url = client
            .url(&["My Project", "_apis", "git", "repositories"], &[("searchCriteria.status", "active".into())])
            .unwrap();
        assert_eq!(
            url.as_str(),
            "https://dev.azure.com/acme/My%20Project/_apis/git/repositories?searchCriteria.status=active&api-version=7.1"
        );
    }

    #[test]
    fn reports_bad_json_as_a_protocol_error() {
        assert_eq!(decode::<serde_json::Value>("<html>").unwrap_err().kind, ErrorKind::Protocol);
    }

    #[test]
    fn a_preview_only_resource_is_asked_again_as_a_preview() {
        assert!(wants_preview(
            "The requested version \"7.1\" of the resource is under preview. The -preview flag must be supplied in the api-version for such requests. For example: \"7.1-preview\""
        ));
        let url = Url::parse("https://dev.azure.com/acme/p/_apis/git/repositories/r/pullrequests?a=1&api-version=7.1")
            .unwrap();
        assert_eq!(
            preview_of(&url).unwrap().as_str(),
            "https://dev.azure.com/acme/p/_apis/git/repositories/r/pullrequests?a=1&api-version=7.1-preview"
        );
        assert!(preview_of(&preview_of(&url).unwrap()).is_none());
    }
}
