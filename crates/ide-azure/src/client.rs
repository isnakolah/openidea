//! Requests to Azure Resource Manager and the data planes through the IDE's shared HTTP client
//! (proxy settings apply), with Azure's answers mapped onto [`IdeError`] kinds. Only reads: the
//! one POST to ARM is a Cost Management query, which changes nothing.

use crate::auth::{self, Resource};
use futures::StreamExt;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use parking_lot::Mutex;
use reqwest::{Method, Url};
use serde_json::Value;
use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, LazyLock};
use std::time::{Duration, Instant};

pub const ARM: &str = "https://management.azure.com";
const TIMEOUT: Duration = Duration::from_secs(30);
/// Log queries can take longer than a resource read.
const QUERY_TIMEOUT: Duration = Duration::from_secs(90);
/// The most pages a list follows.
const MAX_PAGES: usize = 50;
/// How many requests run at once.
pub const CONCURRENCY: usize = 8;
const JSON: &str = "application/json";
/// How long a GET answer is reused: pages and the band that refresh together share one request.
const FRESH_FOR: Duration = Duration::from_secs(15);
/// The longest wait a throttled request honours before it is tried once more.
const MAX_RETRY_AFTER: Duration = Duration::from_secs(20);
/// Requests to Azure in flight at once, across every view: keeps refreshes under Azure's limits.
const IN_FLIGHT: usize = 12;

type Key = (Resource, Option<String>, String);

/// Recent GET answers, by resource, tenant and URL.
static FRESH: LazyLock<Mutex<HashMap<Key, (Instant, Value)>>> = LazyLock::new(Default::default);
/// One request per key at a time: a second caller waits and then takes the first one's answer.
static FLIGHTS: LazyLock<Mutex<HashMap<Key, Arc<tokio::sync::Mutex<()>>>>> = LazyLock::new(Default::default);
static SLOTS: LazyLock<tokio::sync::Semaphore> = LazyLock::new(|| tokio::sync::Semaphore::new(IN_FLIGHT));

/// Requests with `az` tokens, in one tenant (else `az`'s current one).
#[derive(Clone, Debug, Default)]
pub struct AzClient {
    tenant: Option<String>,
}

/// A request body.
enum Payload {
    Json(String),
    Form(String),
}

struct Reply {
    status: u16,
    body: String,
    /// `Retry-After` of a throttled answer.
    retry_after: Option<Duration>,
}

impl AzClient {
    pub fn new(tenant: Option<String>) -> Self {
        Self { tenant: tenant.map(|t| t.trim().to_owned()).filter(|t| !t.is_empty()) }
    }

    pub fn tenant(&self) -> Option<&str> {
        self.tenant.as_deref()
    }

    /// GETs JSON from `resource` with an `az` token. An answer younger than [`FRESH_FOR`] is reused,
    /// and callers asking for the same URL at once share one request.
    pub async fn get(&self, resource: Resource, url: Url, cancel: &CancellationToken) -> IdeResult<Value> {
        let key: Key = (resource, self.tenant.clone(), url.to_string());
        if let Some(v) = fresh(&key) {
            return Ok(v);
        }
        let flight = FLIGHTS.lock().entry(key.clone()).or_default().clone();
        let _turn = tokio::select! {
            g = flight.lock() => g,
            () = cancel.cancelled() => return Err(IdeError::cancelled()),
        };
        if let Some(v) = fresh(&key) {
            return Ok(v);
        }
        let result = self.send(resource, Method::GET, url, None, TIMEOUT, cancel).await;
        if let Ok(v) = &result {
            let mut cache = FRESH.lock();
            cache.retain(|_, (at, _)| at.elapsed() < FRESH_FOR);
            cache.insert(key.clone(), (Instant::now(), v.clone()));
        }
        FLIGHTS.lock().remove(&key);
        result
    }

    /// POSTs a JSON query to `resource` and returns the JSON answer.
    pub async fn query(
        &self,
        resource: Resource,
        url: Url,
        body: &Value,
        cancel: &CancellationToken,
    ) -> IdeResult<Value> {
        self.send(resource, Method::POST, url, Some(Payload::Json(body.to_string())), QUERY_TIMEOUT, cancel).await
    }

    /// GETs an ARM path (`/subscriptions/…`).
    pub async fn arm_get(&self, path: &str, api_version: &str, cancel: &CancellationToken) -> IdeResult<Value> {
        self.get(Resource::Arm, arm_url(path, api_version, &[])?, cancel).await
    }

    /// Every item of an ARM list, following `nextLink`.
    pub async fn arm_list(
        &self,
        path: &str,
        api_version: &str,
        query: &[(&str, &str)],
        cancel: &CancellationToken,
    ) -> IdeResult<Vec<Value>> {
        self.list(Resource::Arm, arm_url(path, api_version, query)?, "value", "nextLink", MAX_PAGES, cancel).await
    }

    /// Every item (under `items`) of a data-plane list, following the link under `next` (absolute
    /// or relative) for at most `max_pages` pages. A link to another host is not followed.
    pub async fn list(
        &self,
        resource: Resource,
        url: Url,
        items: &str,
        next: &str,
        max_pages: usize,
        cancel: &CancellationToken,
    ) -> IdeResult<Vec<Value>> {
        let origin = url.clone();
        let mut url = url;
        let mut out = Vec::new();
        for _ in 0..max_pages {
            let mut page = self.get(resource, url.clone(), cancel).await?;
            let link = page.get(next).and_then(Value::as_str).filter(|l| !l.is_empty()).map(str::to_owned);
            if let Some(Value::Array(found)) = page.get_mut(items).map(Value::take) {
                out.extend(found);
            }
            match link.and_then(|l| origin.join(&l).ok()) {
                Some(n) if n.host_str() == origin.host_str() && n.scheme() == "https" => url = n,
                _ => break,
            }
        }
        Ok(out)
    }

    async fn send(
        &self,
        resource: Resource,
        method: Method,
        url: Url,
        payload: Option<Payload>,
        timeout: Duration,
        cancel: &CancellationToken,
    ) -> IdeResult<Value> {
        let token = auth::token(resource, self.tenant(), cancel).await?;
        let accept = resource.accept();
        let mut reply =
            request(method.clone(), url.clone(), Some(&token), accept, payload.as_ref(), timeout, cancel).await?;
        if reply.status == 401 {
            // A token revoked before it expired: ask `az` once more.
            auth::forget(resource, self.tenant()).await;
            let token = auth::token(resource, self.tenant(), cancel).await?;
            reply =
                request(method.clone(), url.clone(), Some(&token), accept, payload.as_ref(), timeout, cancel).await?;
        }
        if let Some(wait) = throttled(&reply) {
            // Azure asked to slow down: wait as long as it says, once, then try again.
            tracing::info!("{} is limiting requests; trying again in {} s", resource.service(), wait.as_secs());
            tokio::select! {
                () = tokio::time::sleep(wait) => {}
                () = cancel.cancelled() => return Err(IdeError::cancelled()),
            }
            let token = auth::token(resource, self.tenant(), cancel).await?;
            reply = request(method, url, Some(&token), accept, payload.as_ref(), timeout, cancel).await?;
        }
        decode(resource.service(), reply)
    }

    /// GETs JSON with a bearer token that did not come from `az` (a registry's).
    pub async fn get_with(
        &self,
        url: Url,
        bearer: &str,
        service: &str,
        cancel: &CancellationToken,
    ) -> IdeResult<Value> {
        decode(service, request(Method::GET, url, Some(bearer), JSON, None, TIMEOUT, cancel).await?)
    }

    /// POSTs a form without a token (a registry's token exchange).
    pub async fn post_form(
        &self,
        url: Url,
        form: &[(&str, &str)],
        service: &str,
        cancel: &CancellationToken,
    ) -> IdeResult<Value> {
        let body = Payload::Form(encode_pairs(form));
        decode(service, request(Method::POST, url, None, JSON, Some(&body), TIMEOUT, cancel).await?)
    }
}

/// An answer as it came, headers included, for data planes that answer in headers (Service Bus).
#[derive(Clone, Debug, Default)]
pub struct RawReply {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl RawReply {
    /// The first header named `name`, in any case.
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }

    /// The error for an answer that is not a success.
    pub fn error(&self, service: &str) -> IdeError {
        error_for(service, self.status, &String::from_utf8_lossy(&self.body))
    }
}

impl AzClient {
    /// Sends one request to a data plane with an `az` token and returns the answer as it came. Not
    /// cached and not retried, except once with a new token after a 401: the caller decides what a
    /// status means.
    pub async fn raw(
        &self,
        resource: Resource,
        method: Method,
        url: Url,
        headers: &[(&str, String)],
        body: Option<Vec<u8>>,
        cancel: &CancellationToken,
    ) -> IdeResult<RawReply> {
        let token = auth::token(resource, self.tenant(), cancel).await?;
        let reply = raw_request(method.clone(), url.clone(), &token, headers, body.clone(), cancel).await?;
        if reply.status != 401 {
            return Ok(reply);
        }
        auth::forget(resource, self.tenant()).await;
        let token = auth::token(resource, self.tenant(), cancel).await?;
        raw_request(method, url, &token, headers, body, cancel).await
    }
}

async fn raw_request(
    method: Method,
    url: Url,
    bearer: &str,
    headers: &[(&str, String)],
    body: Option<Vec<u8>>,
    cancel: &CancellationToken,
) -> IdeResult<RawReply> {
    let http = ide_http::client::shared()?;
    let _slot = tokio::select! {
        s = SLOTS.acquire() => s.map_err(|_| IdeError::cancelled())?,
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    let mut builder = http.request(method, url).header("Authorization", format!("Bearer {bearer}")).timeout(TIMEOUT);
    for (name, value) in headers {
        builder = builder.header(*name, value.as_str());
    }
    if let Some(body) = body {
        builder = builder.body(body);
    }
    let response = tokio::select! {
        r = builder.send() => r.map_err(transport)?,
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    let status = response.status().as_u16();
    let headers = response
        .headers()
        .iter()
        .filter_map(|(k, v)| v.to_str().ok().map(|v| (k.as_str().to_owned(), v.to_owned())))
        .collect();
    let body = tokio::select! {
        b = response.bytes() => b.map_err(transport)?.to_vec(),
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    Ok(RawReply { status, headers, body })
}

/// `https://management.azure.com{path}?api-version={version}&{query}`.
pub fn arm_url(path: &str, api_version: &str, query: &[(&str, &str)]) -> IdeResult<Url> {
    if !path.starts_with('/') {
        return Err(IdeError::invalid(format!("not an Azure resource path: {path}")));
    }
    let mut url = Url::parse(&format!("{ARM}{path}")).map_err(|e| IdeError::invalid(format!("{path}: {e}")))?;
    let mut pairs = vec![("api-version", api_version)];
    pairs.extend_from_slice(query);
    url.set_query(Some(&encode_pairs(&pairs)));
    Ok(url)
}

/// `k=v&…` with everything but unreserved characters percent-encoded (a space as `%20`, which
/// OData filters need), for a query string or a form body.
pub fn encode_pairs(pairs: &[(&str, &str)]) -> String {
    let encode = |s: &str| {
        let mut out = String::with_capacity(s.len());
        for b in s.bytes() {
            if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'.' | b'_' | b'~') {
                out.push(char::from(b));
            } else {
                out.push_str(&format!("%{b:02X}"));
            }
        }
        out
    };
    pairs.iter().map(|(k, v)| format!("{}={}", encode(k), encode(v))).collect::<Vec<_>>().join("&")
}

/// Runs `futures` at most [`CONCURRENCY`] at a time and returns their outputs in order.
pub async fn all<F: Future>(futures: Vec<F>) -> Vec<F::Output> {
    futures::stream::iter(futures).buffered(CONCURRENCY).collect().await
}

/// The values of results of which some may have failed: an error only when all failed. The
/// failures are logged.
pub fn gather<T>(what: &str, results: Vec<IdeResult<Vec<T>>>) -> IdeResult<Vec<T>> {
    let mut out = Vec::new();
    let mut first_error = None;
    let mut any_ok = false;
    for r in results {
        match r {
            Ok(v) => {
                any_ok = true;
                out.extend(v);
            }
            Err(e) => {
                tracing::warn!("reading {what}: {}", e.message);
                first_error.get_or_insert(e);
            }
        }
    }
    match first_error {
        Some(e) if !any_ok => Err(e),
        _ => Ok(out),
    }
}

async fn request(
    method: Method,
    url: Url,
    bearer: Option<&str>,
    accept: &str,
    payload: Option<&Payload>,
    timeout: Duration,
    cancel: &CancellationToken,
) -> IdeResult<Reply> {
    let http = ide_http::client::shared()?;
    let _slot = tokio::select! {
        s = SLOTS.acquire() => s.map_err(|_| IdeError::cancelled())?,
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    let mut builder = http.request(method, url).header("Accept", accept).timeout(timeout);
    if let Some(token) = bearer {
        builder = builder.header("Authorization", format!("Bearer {token}"));
    }
    builder = match payload {
        Some(Payload::Json(body)) => builder.header("Content-Type", "application/json").body(body.clone()),
        Some(Payload::Form(body)) => {
            builder.header("Content-Type", "application/x-www-form-urlencoded").body(body.clone())
        }
        None => builder,
    };
    let response = tokio::select! {
        r = builder.send() => r.map_err(transport)?,
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    let status = response.status().as_u16();
    let retry_after = response
        .headers()
        .get("retry-after")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<u64>().ok())
        .map(Duration::from_secs);
    let body = tokio::select! {
        b = response.text() => b.map_err(transport)?,
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    Ok(Reply { status, body, retry_after })
}

/// Drops the GET answers kept for [`FRESH_FOR`]: after a change they would hide.
pub fn forget_answers() {
    FRESH.lock().clear();
}

/// A GET answer still fresh enough to reuse.
fn fresh(key: &Key) -> Option<Value> {
    FRESH.lock().get(key).filter(|(at, _)| at.elapsed() < FRESH_FOR).map(|(_, v)| v.clone())
}

/// How long to wait before trying a throttled request again; `None` when it was not throttled.
fn throttled(reply: &Reply) -> Option<Duration> {
    match reply.status {
        429 => Some(reply.retry_after.unwrap_or(Duration::from_secs(5)).min(MAX_RETRY_AFTER)),
        503 => reply.retry_after.map(|d| d.min(MAX_RETRY_AFTER)),
        _ => None,
    }
}

fn transport(e: reqwest::Error) -> IdeError {
    if e.is_timeout() {
        return IdeError::new(ErrorKind::TimedOut, "Azure did not respond in time");
    }
    IdeError::new(ErrorKind::Io, ide_http::client::describe(&e))
}

fn decode(service: &str, reply: Reply) -> IdeResult<Value> {
    if !(200..300).contains(&reply.status) {
        return Err(error_for(service, reply.status, &reply.body));
    }
    if reply.body.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&reply.body)
        .map_err(|e| IdeError::new(ErrorKind::Protocol, format!("unexpected response from {service}: {e}")))
}

/// The error for a response that is not a success.
pub fn error_for(service: &str, status: u16, body: &str) -> IdeError {
    let message = server_message(body);
    let or = |fallback: String| message.clone().unwrap_or(fallback);
    match status {
        401 => IdeError::new(
            ErrorKind::PermissionDenied,
            match &message {
                Some(m) => format!("{service} rejected the sign-in: {m}. Run `az login`"),
                None => format!("{service} rejected the sign-in. Run `az login`"),
            },
        ),
        403 => IdeError::new(ErrorKind::PermissionDenied, or(format!("You have no access to this in {service}"))),
        404 => IdeError::not_found(or(format!("Not found in {service}"))),
        400 | 422 => IdeError::invalid(or(format!("{service} refused the request"))),
        409 | 412 => IdeError::new(ErrorKind::OutOfSync, or(format!("{service} reports a conflict"))),
        429 => IdeError::unavailable(format!("{service} is limiting requests; try again in a minute")),
        _ => IdeError::new(
            ErrorKind::Io,
            match &message {
                Some(m) => format!("{service} answered {status}: {m}"),
                None => format!("{service} answered {status}"),
            },
        ),
    }
}

/// The message of an Azure error body: ARM's `error.message` (with the inner error's, as Log
/// queries give the reason there), a data plane's `message`, a problem's `detail` or `title`, or a
/// registry's `errors[0].message`.
fn server_message(body: &str) -> Option<String> {
    let v: Value = serde_json::from_str(body).ok()?;
    // Only the first line: Key Vault and others go on with the caller's ids and the assignment
    // they looked for, which mean nothing in the IDE.
    let at = |ptr: &str| {
        v.pointer(ptr)
            .and_then(Value::as_str)
            .map(|m| m.lines().next().unwrap_or_default().trim().trim_end_matches('.').to_owned())
            .filter(|m| !m.is_empty())
    };
    if let Some(outer) = at("/error/message") {
        let inner = at("/error/innererror/innererror/message").or_else(|| at("/error/innererror/message"));
        return Some(match inner {
            Some(i) if i != outer => format!("{outer}: {i}"),
            _ => outer,
        });
    }
    ["/message", "/Message", "/detail", "/title", "/errors/0/message", "/error_description"].into_iter().find_map(at)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_arm_urls_with_the_api_version() {
        let url = arm_url("/subscriptions/s/resourceGroups/rg (x)/resources", "2021-04-01", &[("$filter", "a eq 'b'")])
            .unwrap();
        assert_eq!(
            url.as_str(),
            "https://management.azure.com/subscriptions/s/resourceGroups/rg%20(x)/resources?api-version=2021-04-01&%24filter=a%20eq%20%27b%27"
        );
        assert_eq!(arm_url("subscriptions", "1", &[]).unwrap_err().kind, ErrorKind::InvalidInput);
    }

    #[test]
    fn encodes_queries_and_forms() {
        assert_eq!(
            encode_pairs(&[("scope", "repository:a/b:pull"), ("x", "1 2~")]),
            "scope=repository%3Aa%2Fb%3Apull&x=1%202~"
        );
    }

    #[test]
    fn maps_statuses_to_error_kinds() {
        let arm = r#"{"error":{"code":"AuthorizationFailed","message":"The client does not have authorization."}}"#;
        let e = error_for("Azure Resource Manager", 403, arm);
        assert_eq!(e.kind, ErrorKind::PermissionDenied);
        assert_eq!(e.message, "The client does not have authorization");
        assert!(error_for("Key Vault", 401, "").message.contains("az login"));
        assert_eq!(error_for("x", 404, "").kind, ErrorKind::NotFound);
        assert_eq!(error_for("x", 400, "").kind, ErrorKind::InvalidInput);
        assert_eq!(error_for("x", 429, "").kind, ErrorKind::Unavailable);
        assert_eq!(error_for("x", 503, "oops").kind, ErrorKind::Io);
    }

    #[test]
    fn keeps_the_reason_a_log_query_failed() {
        let body = r#"{"error":{"message":"The request had some invalid properties","code":"BadArgumentError",
            "innererror":{"code":"SyntaxError","message":"A recognition error occurred in the query.",
            "innererror":{"code":"SYN0002","message":"Query could not be parsed at 'whre'"}}}}"#;
        assert_eq!(
            server_message(body).unwrap(),
            "The request had some invalid properties: Query could not be parsed at 'whre'"
        );
        let registry = r#"{"errors":[{"code":"UNAUTHORIZED","message":"authentication required"}]}"#;
        assert_eq!(server_message(registry).unwrap(), "authentication required");
        let problem =
            r#"{"type":"https://azconfig.io/errors/invalid-argument","title":"Invalid request","detail":"Bad label"}"#;
        assert_eq!(server_message(problem).unwrap(), "Bad label");
    }

    #[test]
    fn gathers_partial_results() {
        let some: Vec<IdeResult<Vec<u8>>> = vec![Ok(vec![1]), Err(IdeError::not_found("x")), Ok(vec![2, 3])];
        assert_eq!(gather("things", some).unwrap(), [1, 2, 3]);
        let none: Vec<IdeResult<Vec<u8>>> = vec![Err(IdeError::not_found("x"))];
        assert_eq!(gather("things", none).unwrap_err().kind, ErrorKind::NotFound);
        assert!(gather::<u8>("things", Vec::new()).unwrap().is_empty());
    }
}
