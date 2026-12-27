//! Privileged Identity Management for Groups through Microsoft Graph: the group memberships the
//! signed-in user may activate, the ones active now, and requests to activate or deactivate one.
//!
//! The Azure CLI's sign-in can't be used for this: Graph refuses its tokens for PIM for Groups, and
//! Microsoft's own apps can't be given more scopes. So the IDE signs in once in the web browser
//! (OAuth 2.0 authorization code with PKCE, RFC 8252, a loopback redirect) as a public client,
//! Microsoft Graph Command Line Tools unless `[pim] client_id` names another. The refresh token is
//! kept in the OS credential store; access tokens only in memory. No token is logged or returned.
//!
//! Like the Service Bus replay, the requests here write to Azure because `az` can't: the UI sends
//! them only from a confirmation that shows the exact request.

use crate::config::AzureConfig;
use crate::json::{items, opt_text, text};
use crate::{auth, client, resources};
use base64::Engine;
use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use ide_core::error::ErrorKind;
use ide_core::{CancellationToken, IdeError, IdeResult};
use reqwest::{Method, Url};
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use specta::Type;
use std::collections::{HashMap, HashSet};
use std::sync::LazyLock;
use std::time::{Duration, Instant};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

/// Microsoft Graph Command Line Tools: a public client that may ask for Graph's PIM scopes.
pub const DEFAULT_CLIENT_ID: &str = "14d82eec-204b-4c2f-b7e8-296a70dab67e";
const LOGIN: &str = "https://login.microsoftonline.com";
pub const GRAPH: &str = "https://graph.microsoft.com/v1.0";
const SCOPES: &str = "openid profile offline_access https://graph.microsoft.com/User.Read \
    https://graph.microsoft.com/PrivilegedEligibilitySchedule.Read.AzureADGroup \
    https://graph.microsoft.com/PrivilegedAssignmentSchedule.ReadWrite.AzureADGroup";
pub const REQUESTS_PATH: &str = "/identityGovernance/privilegedAccess/group/assignmentScheduleRequests";
const ELIGIBLE_PATH: &str =
    "/identityGovernance/privilegedAccess/group/eligibilitySchedules/filterByCurrentUser(on='principal')";
const ACTIVE_PATH: &str =
    "/identityGovernance/privilegedAccess/group/assignmentScheduleInstances/filterByCurrentUser(on='principal')";
const EXPAND_GROUP: &str = "$expand=group($select=id,displayName)";
const SERVICE: &str = "Microsoft Graph";

/// The credential-store item that keeps the refresh token.
const KEYCHAIN_SERVICE: &str = "ai.l0ng.openidea.azure-pim-groups";
const KEYCHAIN_ACCOUNT: &str = "refresh-token";

/// How long the user has to finish signing in.
const WAIT: Duration = Duration::from_secs(10 * 60);
const TIMEOUT: Duration = Duration::from_secs(30);
const MAX_REQUEST: usize = 64 << 10;
const MAX_PAGES: usize = 20;
/// How long a GET answer is reused, as `client` does for ARM.
const FRESH_FOR: Duration = Duration::from_secs(15);
/// An access token is used until this long before it expires.
const EXPIRY_MARGIN: Duration = Duration::from_secs(5 * 60);
/// The longest activation a request may ask for.
pub const MAX_HOURS: u32 = 24;

const CONSENT: &str = "Your organization hasn't allowed this sign-in to use PIM for Groups yet. Activate the group \
    in Privileged Identity Management → My roles → Groups, or ask an admin to allow it.";
const IN_PIM: &str = "Activate it in Privileged Identity Management → My roles → Groups.";
const SIGN_IN_AGAIN: &str = "The sign-in for PIM for Groups has ended. Sign in for PIM Groups again.";

// What the IDE shows

/// The signed-in user's PIM for Groups memberships. Without a sign-in, `signed_in` is false and
/// there is no error.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzPimGroups {
    pub signed_in: bool,
    /// The user principal name signed in with.
    pub account: Option<String>,
    /// The user's object id: the `principalId` of a request.
    pub principal_id: Option<String>,
    pub eligible: Vec<AzPimGroup>,
    pub active: Vec<AzPimGroupActive>,
    pub error: Option<String>,
}

/// A group membership or ownership the user may activate.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzPimGroup {
    pub id: String,
    pub group_id: String,
    /// The group's display name, else its id.
    pub group_name: String,
    /// `member` or `owner`.
    pub access_id: String,
    /// The config's environment the group's name names.
    pub environment: Option<String>,
    pub prod: bool,
    /// `direct`, or `group` when eligible through another group.
    pub member_type: String,
    /// `None` when the eligibility does not end.
    pub eligible_until: Option<String>,
}

/// A group membership or ownership the user has now.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzPimGroupActive {
    pub id: String,
    pub group_id: String,
    pub group_name: String,
    pub access_id: String,
    pub environment: Option<String>,
    pub prod: bool,
    pub start_at: Option<String>,
    /// `None` when it does not end.
    pub end_at: Option<String>,
    /// `activated` through PIM, or `assigned`.
    pub assignment_type: String,
    pub member_type: String,
}

/// What Graph said to a request to activate or deactivate.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct AzPimGroupDone {
    /// Graph's status of the request: `Provisioned`, `PendingApproval`, `Granted`…
    pub status: String,
    /// An approver must agree first.
    pub pending_approval: bool,
    /// Azure CLI tokens name the user's groups when they are issued: they take the change only
    /// after `az login` and a few minutes.
    pub sign_in_again: bool,
}

/// A request's `action`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Action {
    Activate,
    Deactivate,
}

// Sign-in

/// A PKCE verifier and its S256 challenge.
#[derive(Clone, Debug)]
pub struct Pkce {
    pub verifier: String,
    pub challenge: String,
}

impl Pkce {
    pub fn new() -> Self {
        Self::from_verifier(random())
    }

    pub fn from_verifier(verifier: String) -> Self {
        let challenge = URL_SAFE_NO_PAD.encode(Sha256::digest(verifier.as_bytes()));
        Self { verifier, challenge }
    }
}

impl Default for Pkce {
    fn default() -> Self {
        Self::new()
    }
}

/// 244 random bits from the operating system, as 64 characters a verifier and a state may hold.
fn random() -> String {
    format!("{}{}", uuid::Uuid::new_v4().simple(), uuid::Uuid::new_v4().simple())
}

/// Where the browser is sent back to: Microsoft Entra takes any port of `http://localhost` for a
/// public client.
pub fn redirect_uri(port: u16) -> String {
    format!("http://localhost:{port}")
}

/// The page that asks the user to sign in and to agree to the scopes.
pub fn authorize_url(tenant: &str, client_id: &str, port: u16, state: &str, challenge: &str) -> IdeResult<Url> {
    let mut url = Url::parse(&format!("{LOGIN}/{}/oauth2/v2.0/authorize", tenant.trim()))
        .map_err(|e| IdeError::invalid(format!("tenant \"{tenant}\": {e}")))?;
    url.query_pairs_mut()
        .append_pair("client_id", client_id)
        .append_pair("response_type", "code")
        .append_pair("redirect_uri", &redirect_uri(port))
        .append_pair("response_mode", "query")
        .append_pair("scope", SCOPES)
        .append_pair("state", state)
        .append_pair("code_challenge", challenge)
        .append_pair("code_challenge_method", "S256")
        .append_pair("prompt", "select_account");
    Ok(url)
}

fn token_url(tenant: &str) -> IdeResult<Url> {
    Url::parse(&format!("{LOGIN}/{}/oauth2/v2.0/token", tenant.trim()))
        .map_err(|e| IdeError::invalid(format!("tenant \"{tenant}\": {e}")))
}

/// The form that exchanges the browser's code for tokens.
pub fn code_form<'a>(
    client_id: &'a str,
    code: &'a str,
    redirect: &'a str,
    verifier: &'a str,
) -> Vec<(&'a str, &'a str)> {
    vec![
        ("client_id", client_id),
        ("grant_type", "authorization_code"),
        ("code", code),
        ("redirect_uri", redirect),
        ("code_verifier", verifier),
        ("scope", SCOPES),
    ]
}

/// The form that trades a refresh token for new tokens.
pub fn refresh_form<'a>(client_id: &'a str, refresh: &'a str) -> Vec<(&'a str, &'a str)> {
    vec![("client_id", client_id), ("grant_type", "refresh_token"), ("refresh_token", refresh), ("scope", SCOPES)]
}

/// The tenant to sign in to: the config's, else the tenant of its subscription, else `az`'s.
pub async fn tenant_of(config: Option<&AzureConfig>, cancel: &CancellationToken) -> IdeResult<String> {
    if let Some(t) = config.and_then(|c| c.tenant.as_deref()).map(str::trim).filter(|t| !t.is_empty()) {
        return Ok(t.to_owned());
    }
    static TENANTS: LazyLock<parking_lot::Mutex<HashMap<String, String>>> = LazyLock::new(Default::default);
    let subscription = config.map(|c| c.subscription.trim().to_lowercase()).unwrap_or_default();
    if let Some(t) = TENANTS.lock().get(&subscription) {
        return Ok(t.clone());
    }
    let from_subscription = if subscription.is_empty() {
        None
    } else {
        auth::subscriptions(cancel)
            .await
            .unwrap_or_default()
            .into_iter()
            .find(|s| s.id.eq_ignore_ascii_case(&subscription))
            .map(|s| s.tenant_id)
            .filter(|t| !t.is_empty())
    };
    let tenant = match from_subscription {
        Some(t) => t,
        None => auth::account(cancel).await.map(|a| a.tenant_id).unwrap_or_default(),
    };
    if tenant.is_empty() {
        return Err(IdeError::unavailable(format!(
            "Can't tell the Microsoft Entra tenant: set `tenant` in {} or sign in with `az login`",
            crate::config::FILE
        )));
    }
    TENANTS.lock().insert(subscription, tenant.clone());
    Ok(tenant)
}

/// The public client of the sign-in.
pub fn client_id_of(config: Option<&AzureConfig>) -> String {
    config
        .and_then(|c| c.pim.client_id.as_deref())
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .unwrap_or(DEFAULT_CLIENT_ID)
        .to_owned()
}

/// Signs in in the web browser that `open` opens; ends when the browser came back, after
/// [`WAIT`], or when `cancel` fires. Returns the account signed in with.
pub async fn sign_in(
    config: Option<&AzureConfig>,
    cancel: &CancellationToken,
    open: impl FnOnce(&str) -> IdeResult<()>,
) -> IdeResult<String> {
    let tenant = tenant_of(config, cancel).await?;
    let client_id = client_id_of(config);
    let io = |e: std::io::Error| IdeError::new(ErrorKind::Io, format!("Can't listen for the browser's answer: {e}"));
    let listener = TcpListener::bind("127.0.0.1:0").await.map_err(io)?;
    let port = listener.local_addr().map_err(io)?.port();
    // Browsers may try `localhost` over IPv6 first.
    let listener6 = TcpListener::bind(("::1", port)).await.ok();
    let (state, pkce) = (random(), Pkce::new());
    open(authorize_url(&tenant, &client_id, port, &state, &pkce.challenge)?.as_str())?;
    let redirect = redirect_uri(port);
    let wait = finish(&listener, listener6.as_ref(), &state, |code| {
        let (tenant, client_id, redirect, verifier) = (&tenant, &client_id, &redirect, &pkce.verifier);
        async move {
            let tokens = token_request(tenant, &code_form(client_id, &code, redirect, verifier), cancel).await?;
            start_session(tenant, client_id, tokens, cancel).await
        }
    });
    tokio::select! {
        r = tokio::time::timeout(WAIT, wait) => r.map_err(|_| IdeError::new(ErrorKind::TimedOut, "The sign-in was not finished in the browser in time"))?,
        () = cancel.cancelled() => Err(IdeError::cancelled()),
    }
}

/// Waits for the browser to come back with this sign-in's answer, runs `exchange` on its code and
/// tells the browser how it went.
async fn finish<F, Fut>(
    listener: &TcpListener,
    listener6: Option<&TcpListener>,
    state: &str,
    exchange: F,
) -> IdeResult<String>
where
    F: FnOnce(String) -> Fut,
    Fut: std::future::Future<Output = IdeResult<String>>,
{
    let failed = |e: std::io::Error| IdeError::new(ErrorKind::Io, format!("The browser sign-in failed: {e}"));
    loop {
        let (mut stream, _) = match listener6 {
            Some(six) => tokio::select! {
                a = listener.accept() => a.map_err(failed)?,
                a = six.accept() => a.map_err(failed)?,
            },
            None => listener.accept().await.map_err(failed)?,
        };
        let Some(answer) = read(&mut stream).await.and_then(|target| answer(&target, state)) else {
            // The tab's icon, or a page that is not this sign-in's.
            respond(&mut stream, "404 Not Found", "").await;
            continue;
        };
        let outcome = match answer {
            Answer::Code(code) => exchange(code).await,
            Answer::Error { code, description } => Err(authorize_error(&code, &description)),
        };
        let page = match &outcome {
            Ok(_) => page("Signed in for PIM Groups", "You can go back to OpenIDEA."),
            Err(_) => page("Sign-in failed", "Go back to OpenIDEA to see why and try again."),
        };
        respond(&mut stream, "200 OK", &page).await;
        return outcome;
    }
}

#[derive(Debug, PartialEq, Eq)]
enum Answer {
    Code(String),
    Error { code: String, description: String },
}

/// What the request for `target` brings back, if it belongs to the sign-in `state`.
fn answer(target: &str, state: &str) -> Option<Answer> {
    let url = Url::parse("http://localhost").ok()?.join(target).ok()?;
    let value = |name: &str| url.query_pairs().find(|(key, _)| key == name).map(|(_, value)| value.into_owned());
    if url.path() != "/" || value("state").as_deref() != Some(state) {
        return None;
    }
    match value("error") {
        Some(code) => Some(Answer::Error { code, description: value("error_description").unwrap_or_default() }),
        None => value("code").filter(|c| !c.is_empty()).map(Answer::Code),
    }
}

/// The address a `GET` asks for.
async fn read(stream: &mut TcpStream) -> Option<String> {
    let mut bytes = Vec::new();
    let mut buffer = [0; 4096];
    while !bytes.windows(4).any(|w| w == b"\r\n\r\n") {
        // Browsers open connections ahead that they never use: don't let one hold up the rest.
        let count = tokio::time::timeout(Duration::from_secs(2), stream.read(&mut buffer)).await.ok()?.ok()?;
        if count == 0 || bytes.len() + count > MAX_REQUEST {
            return None;
        }
        bytes.extend_from_slice(&buffer[..count]);
    }
    let head = String::from_utf8_lossy(&bytes);
    let mut line = head.lines().next()?.split(' ');
    (line.next() == Some("GET")).then(|| line.next().map(str::to_owned)).flatten()
}

fn page(title: &str, text: &str) -> String {
    format!(
        "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><title>{title}</title>\
         <style>:root{{color-scheme:light dark}}body{{font-family:system-ui,sans-serif;margin:4em auto;\
         max-width:32em;padding:0 1em}}h1{{font-size:1.25em}}</style></head>\
         <body><h1>{title}</h1><p>{text}</p></body></html>"
    )
}

async fn respond(stream: &mut TcpStream, status: &str, body: &str) {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\n\
         Cache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nConnection: close\r\n\r\n",
        body.len()
    );
    let _ = stream.write_all(format!("{head}{body}").as_bytes()).await;
    let _ = stream.shutdown().await;
}

// Errors

/// Says that the organization hasn't let this sign-in use PIM for Groups.
fn needs_consent(text: &str) -> bool {
    let lower = text.to_ascii_lowercase();
    ["aadsts65001", "aadsts90094", "aadsts90008", "consent_required", "permissionscopenotgranted"]
        .iter()
        .any(|m| lower.contains(m))
}

fn first_line(text: &str) -> String {
    text.lines().next().unwrap_or_default().trim().trim_end_matches('.').to_owned()
}

/// The error for the browser coming back with `error` instead of a code.
fn authorize_error(code: &str, description: &str) -> IdeError {
    if needs_consent(code) || needs_consent(description) {
        return IdeError::new(ErrorKind::PermissionDenied, CONSENT);
    }
    if code == "access_denied" {
        return IdeError::new(ErrorKind::PermissionDenied, "The sign-in was cancelled in the browser");
    }
    let said = first_line(description);
    IdeError::new(
        ErrorKind::PermissionDenied,
        if said.is_empty() { format!("Microsoft Entra refused the sign-in: {code}") } else { said },
    )
}

/// The error for a token endpoint's answer that is not a success.
pub fn token_error(body: &str) -> IdeError {
    let v: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let code = text(&v, "/error");
    let description = text(&v, "/error_description");
    if needs_consent(&code) || needs_consent(&description) {
        return IdeError::new(ErrorKind::PermissionDenied, CONSENT);
    }
    if code == "invalid_grant" || code == "interaction_required" {
        return IdeError::new(ErrorKind::PermissionDenied, SIGN_IN_AGAIN);
    }
    let said = first_line(&description);
    IdeError::new(
        ErrorKind::PermissionDenied,
        if said.is_empty() { "Microsoft Entra refused the sign-in".to_owned() } else { said },
    )
}

/// The longest activation a policy's message names (`PT8H`, `8 hours`), in hours.
fn max_hours_in(message: &str) -> Option<u32> {
    let upper = message.to_ascii_uppercase();
    if let Some(at) = upper.find("PT") {
        let digits: String = upper[at + 2..].chars().take_while(char::is_ascii_digit).collect();
        let unit = upper[at + 2 + digits.len()..].chars().next();
        if let Ok(n) = digits.parse::<u32>() {
            match unit {
                Some('H') => return Some(n),
                Some('M') if n >= 60 => return Some(n / 60),
                _ => {}
            }
        }
    }
    let words: Vec<&str> = message.split_whitespace().collect();
    words
        .windows(2)
        .find_map(|w| w[1].to_ascii_lowercase().starts_with("hour").then(|| w[0].parse::<u32>().ok()).flatten())
}

/// The error for a Graph answer that is not a success, in a sentence that says what to do.
pub fn graph_error(status: u16, body: &str) -> IdeError {
    let v: Value = serde_json::from_str(body).unwrap_or(Value::Null);
    let code = text(&v, "/error/code");
    let message = text(&v, "/error/message");
    let all = format!("{code} {message}");
    let lower = all.to_ascii_lowercase();
    let denied = |m: &str| IdeError::new(ErrorKind::PermissionDenied, m);
    if lower.contains("roleassignmentexists") || lower.contains("already exists") {
        return IdeError::new(ErrorKind::OutOfSync, "This group is already active for you.");
    }
    if needs_consent(&all) {
        return denied(CONSENT);
    }
    if status == 401 {
        return denied(SIGN_IN_AGAIN);
    }
    if lower.contains("expirationrule") || (lower.contains("duration") && lower.contains("exceed")) {
        return IdeError::invalid(match max_hours_in(&message) {
            Some(1) => "The group's policy allows at most 1 hour. Choose fewer hours.".to_owned(),
            Some(n) => format!("The group's policy allows at most {n} hours. Choose fewer hours."),
            None => "The group's policy allows fewer hours than that. Choose fewer hours.".to_owned(),
        });
    }
    if lower.contains("mfarule") || lower.contains("multifactor") || lower.contains("multi-factor") {
        return denied(&format!("The group's policy asks for multi-factor authentication to activate it. {IN_PIM}"));
    }
    if lower.contains("ticketingrule") || lower.contains("ticket") {
        return IdeError::invalid(format!("The group's policy asks for a ticket number and system. {IN_PIM}"));
    }
    if lower.contains("justificationrule") || lower.contains("justification") {
        return IdeError::invalid("The group's policy asks for a reason: write one and try again.");
    }
    client::error_for(SERVICE, status, body)
}

// Tokens

#[derive(Deserialize)]
struct Tokens {
    access_token: String,
    #[serde(default)]
    refresh_token: Option<String>,
    #[serde(default)]
    expires_in: Option<u64>,
}

/// What the credential store keeps: the refresh token and whom it is for.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    tenant: String,
    client_id: String,
    refresh_token: String,
}

struct Session {
    tenant: String,
    client_id: String,
    refresh: String,
    access: String,
    access_until: Instant,
    principal_id: String,
    account: String,
}

enum Known {
    /// The credential store was not read yet.
    Unread,
    SignedOut,
    /// Read, but no access token yet.
    Saved(Saved),
    In(Session),
}

static SESSION: LazyLock<tokio::sync::Mutex<Known>> = LazyLock::new(|| tokio::sync::Mutex::new(Known::Unread));

async fn token_request(tenant: &str, form: &[(&str, &str)], cancel: &CancellationToken) -> IdeResult<Tokens> {
    let body = client::encode_pairs(form);
    let request = ide_http::client::shared()?
        .post(token_url(tenant)?)
        .header("Content-Type", "application/x-www-form-urlencoded")
        .header("Accept", "application/json")
        .timeout(TIMEOUT)
        .body(body);
    let (status, body) = send(request, cancel).await?;
    if !(200..300).contains(&status) {
        return Err(token_error(&body));
    }
    serde_json::from_str(&body)
        .map_err(|e| IdeError::new(ErrorKind::Protocol, format!("unexpected answer from Microsoft Entra: {e}")))
}

/// Who the token is for (`/me`).
async fn me(access: &str, cancel: &CancellationToken) -> IdeResult<(String, String)> {
    let url = graph_url("/me?$select=id,userPrincipalName")?;
    let v = graph_send(Method::GET, url, access, None, cancel).await?;
    Ok((text(&v, "/id"), text(&v, "/userPrincipalName")))
}

fn expiry(tokens: &Tokens) -> Instant {
    let life = Duration::from_secs(tokens.expires_in.unwrap_or(3600));
    Instant::now() + life.saturating_sub(EXPIRY_MARGIN)
}

/// Keeps the tokens of a sign-in: the refresh token in the credential store, the rest in memory.
async fn start_session(tenant: &str, client_id: &str, tokens: Tokens, cancel: &CancellationToken) -> IdeResult<String> {
    let refresh = tokens.refresh_token.clone().filter(|r| !r.is_empty()).ok_or_else(|| {
        IdeError::new(ErrorKind::Protocol, "Microsoft Entra gave no refresh token: the sign-in can't be kept")
    })?;
    let (principal_id, account) = me(&tokens.access_token, cancel).await?;
    save(Saved { tenant: tenant.to_owned(), client_id: client_id.to_owned(), refresh_token: refresh.clone() }).await;
    *SESSION.lock().await = Known::In(Session {
        tenant: tenant.to_owned(),
        client_id: client_id.to_owned(),
        refresh,
        access_until: expiry(&tokens),
        access: tokens.access_token,
        principal_id,
        account: account.clone(),
    });
    forget_answers();
    Ok(account)
}

/// An access token for `tenant` and `client_id` and who it is for; `None` when nobody signed in.
async fn session(
    tenant: &str,
    client_id: &str,
    cancel: &CancellationToken,
) -> IdeResult<Option<(String, String, String)>> {
    let mut known = SESSION.lock().await;
    if matches!(*known, Known::Unread) {
        *known = load().await.map_or(Known::SignedOut, Known::Saved);
    }
    let refresh = match &*known {
        Known::In(s) if s.tenant == tenant && s.client_id == client_id => {
            if s.access_until > Instant::now() {
                return Ok(Some((s.access.clone(), s.principal_id.clone(), s.account.clone())));
            }
            s.refresh.clone()
        }
        Known::In(s) => {
            // Signed in to another tenant or client: that sign-in is not this project's.
            tracing::info!(
                "PIM for Groups: signed in for tenant {} and client {}, not this project's",
                s.tenant,
                s.client_id
            );
            return Ok(None);
        }
        Known::Saved(s) if s.tenant == tenant && s.client_id == client_id => s.refresh_token.clone(),
        Known::Saved(_) | Known::SignedOut | Known::Unread => return Ok(None),
    };
    let tokens = match token_request(tenant, &refresh_form(client_id, &refresh), cancel).await {
        Ok(t) => t,
        Err(e) if e.message == SIGN_IN_AGAIN => {
            *known = Known::SignedOut;
            drop(known);
            delete().await;
            return Err(e);
        }
        Err(e) => return Err(e),
    };
    let (principal_id, account) = match &*known {
        Known::In(s) => (s.principal_id.clone(), s.account.clone()),
        _ => me(&tokens.access_token, cancel).await?,
    };
    // Entra may hand out a new refresh token each time; the old one keeps working a while.
    let refresh = match tokens.refresh_token.clone().filter(|r| !r.is_empty() && *r != refresh) {
        Some(new) => {
            save(Saved { tenant: tenant.to_owned(), client_id: client_id.to_owned(), refresh_token: new.clone() })
                .await;
            new
        }
        None => refresh,
    };
    let out = (tokens.access_token.clone(), principal_id.clone(), account.clone());
    *known = Known::In(Session {
        tenant: tenant.to_owned(),
        client_id: client_id.to_owned(),
        refresh,
        access_until: expiry(&tokens),
        access: tokens.access_token,
        principal_id,
        account,
    });
    Ok(Some(out))
}

/// Forgets the sign-in: the tokens in memory and the refresh token in the credential store.
pub async fn sign_out() {
    *SESSION.lock().await = Known::SignedOut;
    delete().await;
    forget_answers();
}

// The credential store

/// Runs `f` off the async runtime, on a thread of its own: the Linux Secret Service client starts
/// a runtime of its own.
async fn blocking<T: Send + 'static>(f: impl FnOnce() -> T + Send + 'static) -> Option<T> {
    tokio::task::spawn_blocking(move || std::thread::scope(|s| s.spawn(f).join().ok())).await.ok().flatten()
}

fn read_saved() -> Option<String> {
    // Through Apple's tool, a new build of the app reads it without asking again.
    #[cfg(target_os = "macos")]
    match ide_core::apple_keychain::get(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT) {
        ide_core::apple_keychain::Read::Found(secret) => return Some(secret),
        ide_core::apple_keychain::Read::Missing => return None,
        ide_core::apple_keychain::Read::Failed => {}
    }
    keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).ok()?.get_password().ok()
}

async fn load() -> Option<Saved> {
    let text = blocking(read_saved).await.flatten()?;
    serde_json::from_str::<Saved>(&text).ok().filter(|s| !s.refresh_token.is_empty())
}

/// Saves the refresh token; when the store can't, the sign-in lasts as long as the app runs.
async fn save(saved: Saved) {
    let Ok(text) = serde_json::to_string(&saved) else { return };
    let stored = blocking(move || {
        #[cfg(target_os = "macos")]
        if ide_core::apple_keychain::set(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT, &text) {
            return true;
        }
        keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).and_then(|e| e.set_password(&text)).is_ok()
    })
    .await
    .unwrap_or(false);
    if !stored {
        tracing::warn!("PIM for Groups: the credential store did not keep the sign-in; it lasts until the app quits");
    }
}

async fn delete() {
    blocking(|| {
        #[cfg(target_os = "macos")]
        if ide_core::apple_keychain::delete(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT).is_some() {
            return;
        }
        if let Ok(entry) = keyring::Entry::new(KEYCHAIN_SERVICE, KEYCHAIN_ACCOUNT) {
            let _ = entry.delete_credential();
        }
    })
    .await;
}

// Graph requests

/// GET answers by tenant and URL, with when each came.
type Answers = HashMap<(String, String), (Instant, Value)>;

/// Recent GET answers.
static FRESH: LazyLock<parking_lot::Mutex<Answers>> = LazyLock::new(Default::default);

/// Drops the GET answers kept for [`FRESH_FOR`].
pub fn forget_answers() {
    FRESH.lock().clear();
}

fn graph_url(path_and_query: &str) -> IdeResult<Url> {
    Url::parse(&format!("{GRAPH}{path_and_query}")).map_err(|e| IdeError::invalid(format!("{path_and_query}: {e}")))
}

async fn send(request: reqwest::RequestBuilder, cancel: &CancellationToken) -> IdeResult<(u16, String)> {
    let transport = |e: reqwest::Error| {
        if e.is_timeout() {
            IdeError::new(ErrorKind::TimedOut, "Microsoft did not respond in time")
        } else {
            IdeError::new(ErrorKind::Io, ide_http::client::describe(&e))
        }
    };
    let response = tokio::select! {
        r = request.send() => r.map_err(transport)?,
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    let status = response.status().as_u16();
    let body = tokio::select! {
        b = response.text() => b.map_err(transport)?,
        () = cancel.cancelled() => return Err(IdeError::cancelled()),
    };
    Ok((status, body))
}

async fn graph_send(
    method: Method,
    url: Url,
    access: &str,
    body: Option<&Value>,
    cancel: &CancellationToken,
) -> IdeResult<Value> {
    let mut request = ide_http::client::shared()?
        .request(method, url)
        .header("Authorization", format!("Bearer {access}"))
        .header("Accept", "application/json")
        .timeout(TIMEOUT);
    if let Some(body) = body {
        request = request.header("Content-Type", "application/json").body(body.to_string());
    }
    let (status, text) = send(request, cancel).await?;
    if !(200..300).contains(&status) {
        return Err(graph_error(status, &text));
    }
    if text.trim().is_empty() {
        return Ok(Value::Null);
    }
    serde_json::from_str(&text)
        .map_err(|e| IdeError::new(ErrorKind::Protocol, format!("unexpected answer from {SERVICE}: {e}")))
}

/// Every item of a Graph list, following `@odata.nextLink` on Graph; answers are reused for
/// [`FRESH_FOR`].
async fn graph_list(tenant: &str, access: &str, url: Url, cancel: &CancellationToken) -> IdeResult<Vec<Value>> {
    let mut url = url;
    let mut out = Vec::new();
    for _ in 0..MAX_PAGES {
        let key = (tenant.to_owned(), url.to_string());
        let cached = FRESH.lock().get(&key).filter(|(at, _)| at.elapsed() < FRESH_FOR).map(|(_, v)| v.clone());
        let page = match cached {
            Some(v) => v,
            None => {
                let v = graph_send(Method::GET, url.clone(), access, None, cancel).await?;
                let mut fresh = FRESH.lock();
                fresh.retain(|_, (at, _)| at.elapsed() < FRESH_FOR);
                fresh.insert(key, (Instant::now(), v.clone()));
                v
            }
        };
        out.extend(items(&page, "/value").iter().cloned());
        match opt_text(&page, "/@odata.nextLink").and_then(|l| Url::parse(&l).ok()) {
            Some(next) if next.host_str() == Some("graph.microsoft.com") && next.scheme() == "https" => url = next,
            _ => break,
        }
    }
    Ok(out)
}

/// A list with its groups' names, or without them when Graph refuses the `$expand`.
async fn list_with_groups(tenant: &str, access: &str, path: &str, cancel: &CancellationToken) -> IdeResult<Vec<Value>> {
    match graph_list(tenant, access, graph_url(&format!("{path}?{EXPAND_GROUP}"))?, cancel).await {
        Err(e) if e.kind == ErrorKind::InvalidInput => {
            tracing::info!("PIM for Groups: reading without group names: {}", e.message);
            graph_list(tenant, access, graph_url(path)?, cancel).await
        }
        other => other,
    }
}

// Reading

/// The config's environment a group's name names, and whether it changes prod. A name part that
/// is an environment's name counts first, then the environment word of the name (`nonprod`, `np`,
/// `prod`…); `nonprod` is never prod.
pub fn group_env(name: &str, config: Option<&AzureConfig>) -> (Option<String>, bool) {
    let lower = name.to_ascii_lowercase();
    let parts: Vec<&str> = lower.split(['-', '_', '.', ' ']).filter(|p| !p.is_empty()).collect();
    let word = resources::suggest_env(name);
    if let Some(config) = config {
        let envs = &config.environments;
        let found = envs.iter().find(|e| parts.contains(&e.name.to_ascii_lowercase().as_str())).or_else(|| {
            let w = word.as_deref()?;
            envs.iter()
                .find(|e| e.name.eq_ignore_ascii_case(w))
                .or_else(|| envs.iter().find(|e| resources::suggest_env(&e.name).as_deref() == Some(w)))
        });
        if let Some(env) = found {
            return (Some(env.name.clone()), env.prod);
        }
    }
    (None, word.as_deref() == Some("prod"))
}

fn group_name(v: &Value) -> String {
    opt_text(v, "/group/displayName").unwrap_or_else(|| text(v, "/groupId"))
}

/// An `eligibilitySchedules` item.
pub fn parse_eligible(v: &Value, config: Option<&AzureConfig>) -> AzPimGroup {
    let group_name = group_name(v);
    let (environment, prod) = group_env(&group_name, config);
    let never = text(v, "/scheduleInfo/expiration/type").eq_ignore_ascii_case("noExpiration");
    AzPimGroup {
        id: text(v, "/id"),
        group_id: text(v, "/groupId"),
        group_name,
        access_id: text(v, "/accessId"),
        environment,
        prod,
        member_type: text(v, "/memberType"),
        eligible_until: if never { None } else { opt_text(v, "/scheduleInfo/expiration/endDateTime") },
    }
}

/// An `assignmentScheduleInstances` item.
pub fn parse_active(v: &Value, config: Option<&AzureConfig>) -> AzPimGroupActive {
    let group_name = group_name(v);
    let (environment, prod) = group_env(&group_name, config);
    AzPimGroupActive {
        id: text(v, "/id"),
        group_id: text(v, "/groupId"),
        group_name,
        access_id: text(v, "/accessId"),
        environment,
        prod,
        start_at: opt_text(v, "/startDateTime"),
        end_at: opt_text(v, "/endDateTime"),
        assignment_type: text(v, "/assignmentType"),
        member_type: text(v, "/memberType"),
    }
}

fn dedup_sorted<T>(mut list: Vec<T>, id: impl Fn(&T) -> String, key: impl Fn(&T) -> (String, String)) -> Vec<T> {
    let mut seen = HashSet::new();
    list.retain(|x| seen.insert(id(x).to_lowercase()));
    list.sort_by_key(|x| {
        let (a, b) = key(x);
        (a.to_lowercase(), b)
    });
    list
}

/// The user's eligible and active group memberships; `signed_in: false` without a sign-in.
pub async fn groups(config: Option<&AzureConfig>, cancel: &CancellationToken) -> AzPimGroups {
    let failed = |e: IdeError| AzPimGroups { error: Some(e.message), ..Default::default() };
    let tenant = match tenant_of(config, cancel).await {
        Ok(t) => t,
        Err(e) => return failed(e),
    };
    let (access, principal_id, account) = match session(&tenant, &client_id_of(config), cancel).await {
        Ok(Some(s)) => s,
        Ok(None) => return AzPimGroups::default(),
        Err(e) => return failed(e),
    };
    let (eligible, active) = futures::join!(
        list_with_groups(&tenant, &access, ELIGIBLE_PATH, cancel),
        list_with_groups(&tenant, &access, ACTIVE_PATH, cancel),
    );
    let mut out = AzPimGroups {
        signed_in: true,
        account: Some(account).filter(|a| !a.is_empty()),
        principal_id: Some(principal_id).filter(|p| !p.is_empty()),
        ..Default::default()
    };
    match (eligible, active) {
        (Ok(e), Ok(a)) => {
            out.eligible = dedup_sorted(
                e.iter().map(|v| parse_eligible(v, config)).collect(),
                |g| g.id.clone(),
                |g| (g.group_name.clone(), g.access_id.clone()),
            );
            out.active = dedup_sorted(
                a.iter().map(|v| parse_active(v, config)).collect(),
                |g| g.id.clone(),
                |g| (g.group_name.clone(), g.access_id.clone()),
            );
        }
        (Err(e), _) | (_, Err(e)) => out.error = Some(e.message),
    }
    out
}

// Requests

/// The body of a request to activate (for `hours`, from `now`) or deactivate a membership.
pub fn request_body(
    action: Action,
    principal_id: &str,
    group_id: &str,
    access_id: &str,
    hours: u32,
    justification: &str,
    now: &str,
) -> Value {
    let justification = justification.trim();
    match action {
        Action::Activate => json!({
            "accessId": access_id,
            "principalId": principal_id,
            "groupId": group_id,
            "action": "selfActivate",
            "scheduleInfo": {
                "startDateTime": now,
                "expiration": { "type": "afterDuration", "duration": format!("PT{hours}H") },
            },
            "justification": justification,
        }),
        Action::Deactivate => {
            let mut body = json!({
                "accessId": access_id,
                "principalId": principal_id,
                "groupId": group_id,
                "action": "selfDeactivate",
            });
            if !justification.is_empty() {
                body["justification"] = json!(justification);
            }
            body
        }
    }
}

fn check_request(group_id: &str, access_id: &str, hours: u32, action: Action) -> IdeResult<()> {
    if !crate::config::is_guid(group_id.trim()) {
        return Err(IdeError::invalid(format!("\"{group_id}\" is not a group id")));
    }
    if !matches!(access_id, "member" | "owner") {
        return Err(IdeError::invalid(format!("\"{access_id}\" is neither member nor owner")));
    }
    if action == Action::Activate && !(1..=MAX_HOURS).contains(&hours) {
        return Err(IdeError::invalid(format!("A group is activated for 1 to {MAX_HOURS} hours")));
    }
    Ok(())
}

/// Asks PIM to activate or deactivate the user's membership or ownership of a group. After it
/// went through, the `az` tokens and the answers kept are dropped: they predate the change.
pub async fn request(
    config: Option<&AzureConfig>,
    action: Action,
    group_id: &str,
    access_id: &str,
    hours: u32,
    justification: &str,
    cancel: &CancellationToken,
) -> IdeResult<AzPimGroupDone> {
    let (group_id, access_id) = (group_id.trim(), access_id.trim());
    check_request(group_id, access_id, hours, action)?;
    if action == Action::Activate && justification.trim().is_empty() {
        return Err(IdeError::invalid("Write the reason for the activation"));
    }
    let tenant = tenant_of(config, cancel).await?;
    let (access, principal_id, _) = session(&tenant, &client_id_of(config), cancel)
        .await?
        .ok_or_else(|| IdeError::new(ErrorKind::PermissionDenied, "Sign in for PIM Groups first"))?;
    let body = request_body(action, &principal_id, group_id, access_id, hours, justification, &crate::now_rfc3339());
    let answer = graph_send(Method::POST, graph_url(REQUESTS_PATH)?, &access, Some(&body), cancel).await?;
    forget_answers();
    client::forget_answers();
    auth::forget_all();
    let status = text(&answer, "/status");
    Ok(AzPimGroupDone {
        pending_approval: status.to_ascii_lowercase().contains("pendingapproval"),
        sign_in_again: action == Action::Activate,
        status,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::{AzureEnvironment, AzurePim};

    const GROUP: &str = "a0000000-0000-4000-8000-000000000008";

    fn config(envs: &[(&str, bool)]) -> AzureConfig {
        AzureConfig {
            version: 1,
            subscription: "00000000-0000-0000-0000-000000000001".into(),
            tenant: Some("contoso.onmicrosoft.com".into()),
            environments: envs
                .iter()
                .map(|(name, prod)| AzureEnvironment {
                    name: (*name).into(),
                    label: None,
                    resource_groups: vec![format!("rg-{name}")],
                    subscription: None,
                    prod: *prod,
                })
                .collect(),
            registries: Vec::new(),
            pim: AzurePim::default(),
            refresh_seconds: 30,
        }
    }

    #[test]
    fn builds_the_authorize_url_with_pkce() {
        let pkce = Pkce::from_verifier("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk".into());
        // RFC 7636, appendix B.
        assert_eq!(pkce.challenge, "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM");
        let url = authorize_url("contoso.onmicrosoft.com", DEFAULT_CLIENT_ID, 50123, "s1", &pkce.challenge).unwrap();
        assert!(
            url.as_str()
                .starts_with("https://login.microsoftonline.com/contoso.onmicrosoft.com/oauth2/v2.0/authorize?")
        );
        let q: HashMap<String, String> = url.query_pairs().into_owned().collect();
        assert_eq!(q["client_id"], DEFAULT_CLIENT_ID);
        assert_eq!(q["response_type"], "code");
        assert_eq!(q["redirect_uri"], "http://localhost:50123");
        assert_eq!(q["code_challenge"], pkce.challenge);
        assert_eq!(q["code_challenge_method"], "S256");
        assert_eq!(q["state"], "s1");
        let scopes: Vec<&str> = q["scope"].split(' ').collect();
        assert!(scopes.contains(&"offline_access"));
        assert!(scopes.contains(&"https://graph.microsoft.com/PrivilegedEligibilitySchedule.Read.AzureADGroup"));
        assert!(scopes.contains(&"https://graph.microsoft.com/PrivilegedAssignmentSchedule.ReadWrite.AzureADGroup"));
        // Every resource scope is Graph's: one token answers them all.
        assert!(scopes.iter().filter(|s| s.contains("://")).all(|s| s.starts_with("https://graph.microsoft.com/")));
        let fresh = Pkce::new();
        assert!((43..=128).contains(&fresh.verifier.len()));
        assert_ne!(fresh.verifier, Pkce::new().verifier);
    }

    #[test]
    fn builds_the_token_forms() {
        let form = code_form(DEFAULT_CLIENT_ID, "c0de", "http://localhost:1", "v");
        assert!(form.contains(&("grant_type", "authorization_code")));
        assert!(form.contains(&("code_verifier", "v")));
        assert!(form.contains(&("redirect_uri", "http://localhost:1")));
        assert!(!form.iter().any(|(k, _)| *k == "client_secret"));
        let refresh = refresh_form(DEFAULT_CLIENT_ID, "r");
        assert!(refresh.contains(&("grant_type", "refresh_token")) && refresh.contains(&("refresh_token", "r")));
    }

    #[test]
    fn takes_only_the_answer_of_this_sign_in() {
        assert_eq!(answer("/?code=a%2Bb&state=s&session_state=x", "s"), Some(Answer::Code("a+b".into())));
        assert_eq!(
            answer("/?error=access_denied&error_description=AADSTS65004%3A+declined&state=s", "s"),
            Some(Answer::Error { code: "access_denied".into(), description: "AADSTS65004: declined".into() })
        );
        assert_eq!(answer("/?code=a&state=other", "s"), None);
        assert_eq!(answer("/?code=a", "s"), None);
        assert_eq!(answer("/favicon.ico?code=a&state=s", "s"), None);
        assert_eq!(answer("/?state=s", "s"), None);
    }

    #[test]
    fn says_why_a_sign_in_failed() {
        let admin = authorize_error("access_denied", "AADSTS90094: The grant requires admin permission.");
        assert_eq!(admin.message, CONSENT);
        assert_eq!(authorize_error("consent_required", "").message, CONSENT);
        assert!(authorize_error("access_denied", "AADSTS65004: User declined").message.contains("cancelled"));
        let body = r#"{"error":"invalid_client","error_description":"AADSTS65001: The user or administrator has not consented to use the application.\r\nTrace ID: 1"}"#;
        assert_eq!(token_error(body).message, CONSENT);
        let ended = r#"{"error":"invalid_grant","error_description":"AADSTS700082: The refresh token has expired.\r\nTrace ID: 2"}"#;
        assert_eq!(token_error(ended).message, SIGN_IN_AGAIN);
        let other = r#"{"error":"invalid_request","error_description":"AADSTS50011: The redirect URI does not match.\r\nTrace ID: 3"}"#;
        assert_eq!(token_error(other).message, "AADSTS50011: The redirect URI does not match");
    }

    #[test]
    fn maps_graph_errors_to_sentences() {
        let exists = r#"{"error":{"code":"RoleAssignmentExists","message":"The Role assignment already exists."}}"#;
        let e = graph_error(400, exists);
        assert_eq!((e.kind, e.message.as_str()), (ErrorKind::OutOfSync, "This group is already active for you."));
        let scope = r#"{"error":{"code":"PermissionScopeNotGranted","message":"Authorization failed due to missing permission scope PrivilegedAccess.ReadWrite.AzureADGroup."}}"#;
        assert_eq!(graph_error(403, scope).message, CONSENT);
        let long = r#"{"error":{"code":"RoleAssignmentRequestPolicyValidationFailed","message":"The following policy rules failed: [\"ExpirationRule\"]. Maximum duration allowed is PT8H."}}"#;
        assert_eq!(graph_error(400, long).message, "The group's policy allows at most 8 hours. Choose fewer hours.");
        let vague = r#"{"error":{"code":"RoleAssignmentRequestPolicyValidationFailed","message":"The following policy rules failed: [\"ExpirationRule\"]"}}"#;
        assert!(graph_error(400, vague).message.contains("fewer hours than that"));
        let mfa = r#"{"error":{"code":"RoleAssignmentRequestPolicyValidationFailed","message":"The following policy rules failed: [\"MfaRule\"]"}}"#;
        assert!(graph_error(400, mfa).message.contains("multi-factor authentication"));
        let ticket = r#"{"error":{"code":"RoleAssignmentRequestPolicyValidationFailed","message":"The following policy rules failed: [\"TicketingRule\"]"}}"#;
        assert!(graph_error(400, ticket).message.contains("ticket number"));
        let reason = r#"{"error":{"code":"RoleAssignmentRequestPolicyValidationFailed","message":"The following policy rules failed: [\"JustificationRule\"]"}}"#;
        assert!(graph_error(400, reason).message.contains("a reason"));
        assert_eq!(graph_error(401, "").message, SIGN_IN_AGAIN);
        let other = r#"{"error":{"code":"BadRequest","message":"Invalid group.\nInner: x"}}"#;
        assert_eq!(graph_error(400, other).message, "Invalid group");
        assert_eq!(max_hours_in("at most 4 hours"), Some(4));
        assert_eq!(max_hours_in("PT90M"), Some(1));
    }

    #[test]
    fn tells_nonprod_groups_from_prod_ones() {
        let c = config(&[("nonprod", false), ("prod", true)]);
        assert_eq!(group_env("SG_APP_orders_nonprod_Owners", Some(&c)), (Some("nonprod".into()), false));
        assert_eq!(group_env("SG_APP_orders_prod_Owners", Some(&c)), (Some("prod".into()), true));
        // Without a config, only the word says.
        assert_eq!(group_env("SG_APP_orders_nonprod_Owners", None), (None, false));
        assert_eq!(group_env("SG_APP_orders_prod_Owners", None), (None, true));
        // An environment named otherwise is found by its word.
        let short = config(&[("np", false), ("prd", true)]);
        assert_eq!(group_env("SG-APP-orders-nonprod-Owners", Some(&short)), (Some("np".into()), false));
        assert_eq!(group_env("SG-APP-orders-prod-Owners", Some(&short)), (Some("prd".into()), true));
        let none = config(&[("dev", false), ("prod", true)]);
        assert_eq!(group_env("SG_Platform_Readers", Some(&none)), (None, false));
        assert_eq!(group_env("SG_APP_orders_nonprod_Owners", Some(&none)), (None, false));
    }

    fn eligibility() -> Value {
        json!({
            "@odata.type": "#microsoft.graph.privilegedAccessGroupEligibilitySchedule",
            "id": format!("{GROUP}_member_a0000000-0000-4000-8000-000000000009"),
            "createdDateTime": "2026-03-14T19:26:07.06Z",
            "modifiedDateTime": "0001-01-01T08:00:00Z",
            "createdUsing": "a0000000-0000-4000-8000-000000000009",
            "status": "Provisioned",
            "scheduleInfo": {
                "startDateTime": "2026-03-14T19:26:07.06Z",
                "recurrence": null,
                "expiration": {"type": "afterDateTime", "endDateTime": "2027-03-14T19:25:46.4Z", "duration": null}
            },
            "principalId": "a0000000-0000-4000-8000-000000000007",
            "accessId": "member",
            "groupId": GROUP,
            "memberType": "direct",
            "group": {"id": GROUP, "displayName": "SG_APP_orders_prod_Owners"}
        })
    }

    #[test]
    fn parses_eligible_memberships() {
        let c = config(&[("nonprod", false), ("prod", true)]);
        let g = parse_eligible(&eligibility(), Some(&c));
        assert_eq!(g.group_name, "SG_APP_orders_prod_Owners");
        assert_eq!((g.access_id.as_str(), g.member_type.as_str()), ("member", "direct"));
        assert_eq!((g.environment.as_deref(), g.prod), (Some("prod"), true));
        assert_eq!(g.eligible_until.as_deref(), Some("2027-03-14T19:25:46.4Z"));
        let mut forever = eligibility();
        forever["scheduleInfo"]["expiration"] = json!({"type": "noExpiration", "endDateTime": null, "duration": null});
        forever.as_object_mut().unwrap().remove("group");
        let g = parse_eligible(&forever, Some(&c));
        assert_eq!(g.eligible_until, None);
        // Without the group's name, its id stands in.
        assert_eq!(g.group_name, GROUP);
    }

    #[test]
    fn parses_active_memberships() {
        let v = json!({
            "@odata.type": "#microsoft.graph.privilegedAccessGroupAssignmentScheduleInstance",
            "id": "lAPpYvVpN0KRkAEhdxReEJC2sEqbR_9Hr48lds9SGHI-1-e",
            "startDateTime": "2026-12-27T08:00:00Z",
            "endDateTime": "2026-12-27T10:00:00Z",
            "principalId": "a0000000-0000-4000-8000-000000000007",
            "accessId": "owner",
            "groupId": GROUP,
            "memberType": "direct",
            "assignmentType": "activated",
            "assignmentScheduleId": "lAPpYvVpN0KRkAEhdxReEJC2sEqbR_9Hr48lds9SGHI-1",
            "group": {"id": GROUP, "displayName": "SG_APP_orders_nonprod_Owners"}
        });
        let c = config(&[("nonprod", false), ("prod", true)]);
        let a = parse_active(&v, Some(&c));
        assert_eq!((a.access_id.as_str(), a.assignment_type.as_str()), ("owner", "activated"));
        assert_eq!((a.environment.as_deref(), a.prod), (Some("nonprod"), false));
        assert_eq!(a.end_at.as_deref(), Some("2026-12-27T10:00:00Z"));
        let list =
            dedup_sorted(vec![a.clone(), a.clone()], |g| g.id.clone(), |g| (g.group_name.clone(), String::new()));
        assert_eq!(list.len(), 1);
    }

    #[test]
    fn builds_the_request_bodies() {
        let me = "a0000000-0000-4000-8000-000000000007";
        let on =
            request_body(Action::Activate, me, GROUP, "member", 2, " ORD-1 · Read config ", "2026-12-27T08:00:00Z");
        assert_eq!(
            on,
            json!({
                "accessId": "member",
                "principalId": me,
                "groupId": GROUP,
                "action": "selfActivate",
                "scheduleInfo": {
                    "startDateTime": "2026-12-27T08:00:00Z",
                    "expiration": {"type": "afterDuration", "duration": "PT2H"}
                },
                "justification": "ORD-1 · Read config"
            })
        );
        let off = request_body(Action::Deactivate, me, GROUP, "owner", 0, "", "ignored");
        assert_eq!(off, json!({"accessId": "owner", "principalId": me, "groupId": GROUP, "action": "selfDeactivate"}));
        let off = request_body(Action::Deactivate, me, GROUP, "owner", 0, "done", "ignored");
        assert_eq!(off["justification"], "done");
        assert!(off.get("scheduleInfo").is_none());
    }

    #[test]
    fn checks_a_request_before_it_goes() {
        assert!(check_request(GROUP, "member", 2, Action::Activate).is_ok());
        assert!(check_request(GROUP, "owner", 0, Action::Deactivate).is_ok());
        assert!(check_request("SG_x", "member", 2, Action::Activate).is_err());
        assert!(check_request(GROUP, "admin", 2, Action::Activate).is_err());
        assert!(check_request(GROUP, "member", 0, Action::Activate).is_err());
        assert!(check_request(GROUP, "member", 25, Action::Activate).is_err());
    }

    #[test]
    fn uses_the_configured_client() {
        let mut c = config(&[]);
        assert_eq!(client_id_of(Some(&c)), DEFAULT_CLIENT_ID);
        c.pim.client_id = Some(" 11111111-2222-3333-4444-555555555555 ".into());
        assert_eq!(client_id_of(Some(&c)), "11111111-2222-3333-4444-555555555555");
        assert_eq!(client_id_of(None), DEFAULT_CLIENT_ID);
    }
}
