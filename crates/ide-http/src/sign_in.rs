//! Sign-in profiles: who a request is sent as. `http/api.json` names the request that signs each
//! one in; the IDE keeps the token it answers with, sends it, and gets a new one when it runs out.
//!
//! ```json
//! {
//!   "address": "https://localhost:5001",
//!   "profiles": {
//!     "Member": {
//!       "signIn": { "file": "auth.http", "request": "signIn", "variables": { "email": "{{memberEmail}}" } },
//!       "refresh": { "file": "auth.http", "request": "refresh" },
//!       "token": "accessToken",
//!       "refreshToken": "refreshToken"
//!     },
//!     "Partner": { "header": "X-Api-Key", "prefix": "", "value": "{{partnerKey}}" }
//!   }
//! }
//! ```
//!
//! Passwords stay in `http-client.private.env.json`, as `{{variables}}`. Tokens are kept in memory
//! only. Requests sent together share one sign-in: some servers end the session when a refresh
//! token comes twice, and lock the account after a few wrong passwords.

use crate::exec::{HttpResponse, PreparedRequest};
use crate::parse::{self, Entry};
use crate::script::GlobalsDelta;
use crate::{Environments, PreparedRun};
use base64::Engine;
use ide_core::http_run::HttpSignInAction;
use ide_core::{CancellationToken, IdeError, IdeResult};
use parking_lot::Mutex;
use serde::{Deserialize, Serialize};
use specta::Type;
use std::collections::{BTreeMap, HashMap};
use std::hash::{Hash, Hasher};
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// The folder of a project's requests, and the setup file in it.
pub const FOLDER: &str = "http";
pub const SETUP_FILE: &str = "api.json";
/// Where sign-in requests are unless the profile says otherwise.
const AUTH_FILE: &str = "auth.http";
/// A token this close to its end is renewed first: it could run out on the way.
const MARGIN_MS: f64 = 30_000.0;
/// The profile name that means "send it signed out".
pub const SIGNED_OUT: &str = "none";

/// The parts of `http/api.json` sending a request reads. The UI owns the rest of the file.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Setup {
    /// The environment used when none is chosen.
    pub environment: Option<String>,
    /// What `{{host}}` is when no environment or file variable says.
    pub address: Option<String>,
    pub allow_untrusted_localhost: bool,
    pub default_profile: Option<String>,
    /// False keeps the IDE's startup hook out of the API.
    pub trace: Option<bool>,
    pub profiles: BTreeMap<String, Profile>,
    /// The folder the file is in; request files are relative to it.
    #[serde(skip)]
    pub dir: PathBuf,
}

#[derive(Debug, Clone, Default, Deserialize, Hash)]
#[serde(rename_all = "camelCase", default)]
pub struct Profile {
    pub sign_in: Option<RequestRef>,
    pub refresh: Option<RequestRef>,
    /// Where the answer has the token: `accessToken`, `data.token`.
    pub token: Option<String>,
    pub refresh_token: Option<String>,
    /// Where the answer says how many seconds the token lasts; a JWT says so itself.
    pub expires_in: Option<String>,
    /// The session is a cookie the sign-in answer sets.
    pub cookies: bool,
    /// A value sent as it is, with no sign-in (an API key).
    pub value: Option<String>,
    /// `Authorization` unless set.
    pub header: Option<String>,
    /// `Bearer ` unless set.
    pub prefix: Option<String>,
}

#[derive(Debug, Clone, Default, Deserialize, Hash)]
#[serde(rename_all = "camelCase", default)]
pub struct RequestRef {
    pub file: Option<String>,
    /// The request's `# @name`.
    pub request: String,
    /// Variables the request gets, over every other layer.
    pub variables: BTreeMap<String, String>,
}

impl Profile {
    fn header(&self) -> &str {
        self.header.as_deref().unwrap_or("Authorization")
    }

    fn prefix(&self) -> &str {
        self.prefix.as_deref().unwrap_or("Bearer ")
    }
}

/// The setup that applies to `file`: the nearest `http/api.json` up to the project root.
pub fn setup(file: Option<&Path>, root: &Path) -> IdeResult<Option<Setup>> {
    let start = file.and_then(Path::parent).filter(|dir| dir.starts_with(root)).unwrap_or(root);
    for dir in start.ancestors().take_while(|dir| dir.starts_with(root)) {
        let folder = dir.join(FOLDER);
        let path = folder.join(SETUP_FILE);
        let Ok(text) = std::fs::read_to_string(&path) else { continue };
        let mut setup: Setup = serde_json::from_str(text.trim_start_matches('\u{feff}'))
            .map_err(|e| IdeError::invalid(format!("{}: {e}", path.display())))?;
        setup.dir = folder;
        return Ok(Some(setup));
    }
    Ok(None)
}

/// What a sign-in needs to send its own requests.
pub struct Context<'a> {
    pub setup: &'a Setup,
    pub root: &'a Path,
    pub env: Option<&'a str>,
    pub globals: &'a HashMap<String, String>,
    pub cancel: &'a CancellationToken,
}

#[derive(Default)]
struct Session {
    token: Option<String>,
    cookies: Vec<(String, String)>,
    refresh: Option<String>,
    expires_ms: Option<f64>,
    /// The sign-in the server refused, so the same wrong password is not sent again and again.
    refused: Option<(u64, String)>,
}

impl Session {
    fn signed_in(&self) -> bool {
        self.token.is_some() || !self.cookies.is_empty()
    }

    fn headers(&self, profile: &Profile) -> Vec<(String, String)> {
        let mut headers = Vec::new();
        if let Some(token) = &self.token {
            headers.push((profile.header().to_owned(), format!("{}{token}", profile.prefix())));
        }
        if !self.cookies.is_empty() {
            let all = self.cookies.iter().map(|(k, v)| format!("{k}={v}")).collect::<Vec<_>>().join("; ");
            headers.push(("Cookie".to_owned(), all));
        }
        headers
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Next {
    Send,
    Refresh,
    SignIn,
}

/// What to do before sending: a good token is sent, one that ran out (or is about to) is
/// refreshed when there is a way to, and everything else signs in.
fn next(signed_in: bool, expires_ms: Option<f64>, can_refresh: bool, now_ms: f64) -> Next {
    let good = signed_in && expires_ms.is_none_or(|at| at - MARGIN_MS > now_ms);
    match (good, can_refresh) {
        (true, _) => Next::Send,
        (false, true) => Next::Refresh,
        (false, false) => Next::SignIn,
    }
}

/// A profile as the UI lists it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct HttpProfileState {
    pub name: String,
    /// A profile with a fixed value is always signed in.
    pub signed_in: bool,
    pub expires_ms: Option<f64>,
    /// What the server said when it refused the last sign-in.
    pub error: Option<String>,
}

/// The headers that send a request as a profile, and how they were come by.
pub struct Signed {
    pub headers: Vec<(String, String)>,
    pub action: HttpSignInAction,
    /// What the sign-in's own handlers set in `client.global`.
    pub globals: GlobalsDelta,
}

/// The signed-in profiles of a project.
#[derive(Default)]
pub struct Sessions {
    all: Mutex<HashMap<String, Arc<tokio::sync::Mutex<Session>>>>,
}

impl Sessions {
    fn session(&self, cx: &Context<'_>, name: &str) -> Arc<tokio::sync::Mutex<Session>> {
        let key = format!("{}\n{}\n{name}", cx.setup.dir.display(), cx.env.unwrap_or_default());
        self.all.lock().entry(key).or_default().clone()
    }

    /// Forgets a profile's token, so the next request signs in again.
    pub async fn sign_out(&self, cx: &Context<'_>, name: &str) {
        *self.session(cx, name).lock().await = Session::default();
    }

    pub async fn list(&self, cx: &Context<'_>) -> Vec<HttpProfileState> {
        let mut out = Vec::new();
        for (name, profile) in &cx.setup.profiles {
            let session = self.session(cx, name);
            let session = session.lock().await;
            out.push(HttpProfileState {
                name: name.clone(),
                signed_in: profile.value.is_some() || session.signed_in(),
                expires_ms: session.expires_ms,
                error: session.refused.as_ref().map(|(_, said)| said.clone()).filter(|said| !said.is_empty()),
            });
        }
        out
    }

    /// The headers for `name`, signing in or refreshing first when needed. `used` is the header
    /// value a 401 came back for: a token someone else renewed meanwhile is sent instead of
    /// renewing it again.
    pub async fn headers(&self, cx: &Context<'_>, name: &str, used: Option<&str>) -> IdeResult<Signed> {
        let profile = cx
            .setup
            .profiles
            .get(name)
            .ok_or_else(|| IdeError::not_found(format!("there is no sign-in profile \u{201c}{name}\u{201d}")))?;
        if let Some(value) = &profile.value {
            let value = resolve(cx, value)?;
            let headers = vec![(profile.header().to_owned(), format!("{}{value}", profile.prefix()))];
            return Ok(Signed { headers, action: HttpSignInAction::Reused, globals: GlobalsDelta::default() });
        }
        let session = self.session(cx, name);
        // Held while signing in: requests sent together wait for the one sign-in and share it.
        let mut session = tokio::select! {
            session = session.lock() => session,
            () = cx.cancel.cancelled() => return Err(IdeError::cancelled()),
        };
        if let Some(used) = used
            && session.headers(profile).iter().any(|(_, value)| value == used)
        {
            session.token = None;
            session.cookies.clear();
        }
        let can_refresh = profile.refresh.is_some() && session.refresh.is_some();
        let mut step = next(session.signed_in(), session.expires_ms, can_refresh, now_ms());
        let mut globals = GlobalsDelta::default();
        if step == Next::Refresh
            && let Some(request) = &profile.refresh
            // Taken out before it is sent: a refresh token works once.
            && let Some(token) = session.refresh.take()
        {
            let extra = [("refreshToken".to_owned(), token.clone())];
            match self.send(cx, request, &extra, None).await? {
                (Some(answer), delta) if (200..300).contains(&answer.status) => {
                    globals = delta;
                    store(&mut session, profile, &answer, name)?;
                    // A server that keeps its refresh tokens answers without a new one.
                    session.refresh.get_or_insert(token);
                    return Ok(Signed {
                        headers: session.headers(profile),
                        action: HttpSignInAction::Refreshed,
                        globals,
                    });
                }
                _ => step = Next::SignIn,
            }
        }
        let action = if step == Next::SignIn {
            *session = Session { refused: session.refused.take(), ..Session::default() };
            let request = profile.sign_in.as_ref().ok_or_else(|| {
                IdeError::invalid(format!("the sign-in profile \u{201c}{name}\u{201d} has no sign-in request"))
            })?;
            let (answer, delta) = self.send(cx, request, &[], Some(&mut session.refused)).await?;
            let answer = answer.ok_or_else(|| IdeError::internal("no answer to the sign-in"))?;
            if !(200..300).contains(&answer.status) {
                let why = answer.body.as_deref().and_then(reason);
                let why = why.unwrap_or_else(|| format!("{} {}", answer.status, answer.status_text));
                let message = format!("{name}: the sign-in was refused ({why})");
                // A server that broke may work again; one that said no will say it again.
                match &mut session.refused {
                    Some((_, said)) if (400..500).contains(&answer.status) => message.clone_into(said),
                    refused => *refused = None,
                }
                return Err(IdeError::invalid(message));
            }
            session.refused = None;
            store(&mut session, profile, &answer, name)?;
            globals = delta;
            HttpSignInAction::SignedIn
        } else {
            HttpSignInAction::Reused
        };
        Ok(Signed { headers: session.headers(profile), action, globals })
    }

    /// Sends a sign-in or refresh request. With `refused`, a request identical to the one the
    /// server refused last is not sent; otherwise it is remembered there.
    async fn send(
        &self,
        cx: &Context<'_>,
        request: &RequestRef,
        extra: &[(String, String)],
        refused: Option<&mut Option<(u64, String)>>,
    ) -> IdeResult<(Option<HttpResponse>, GlobalsDelta)> {
        let file = cx.setup.dir.join(request.file.as_deref().unwrap_or(AUTH_FILE));
        let name = request.request.clone();
        let overrides = extra
            .iter()
            .cloned()
            .chain(request.variables.iter().map(|(k, v)| (k.clone(), v.clone())))
            .collect::<Vec<_>>();
        let (root, env, cancel) = (cx.root.to_path_buf(), cx.env.map(str::to_owned), cx.cancel.clone());
        let globals = with_address(cx.globals, cx.setup.address.as_deref());
        let path = file.clone();
        let before = globals.clone();
        let prepared: PreparedRun = tokio::task::spawn_blocking(move || {
            let text =
                std::fs::read_to_string(&path).map_err(|e| IdeError::not_found(format!("{}: {e}", path.display())))?;
            let parsed = parse::parse_cancellable(&text, &cancel)?;
            let index = parsed
                .entries
                .iter()
                .find_map(|entry| match entry {
                    Entry::Request(r) if r.block.name.as_deref() == Some(name.as_str()) => Some(r.block.index),
                    _ => None,
                })
                .ok_or_else(|| IdeError::not_found(format!("no request `{name}` in {}", path.display())))?;
            let input = crate::RunInput {
                overrides: &overrides,
                ..crate::RunInput::new(&text, index, Some(&path), Some(&root), env.as_deref())
            };
            crate::prepare_run(&input, &globals, &cancel)
        })
        .await
        .map_err(|e| IdeError::internal(e.to_string()))??;
        if let Some(refused) = refused {
            let print = fingerprint(&prepared.request);
            if let Some((last, message)) = refused
                && *last == print
                && !message.is_empty()
            {
                return Err(IdeError::invalid(message.clone()));
            }
            *refused = Some((print, String::new()));
        }
        let trust = cx.setup.allow_untrusted_localhost;
        let (exchange, delta) = crate::execute_prepared(prepared, Some(&file), &before, None, trust, cx.cancel).await?;
        match exchange.response {
            Some(response) => Ok((Some(response), delta)),
            // The server could not be reached: nothing is known about the password or the token.
            None => Err(IdeError::unavailable(exchange.entry.error.unwrap_or_else(|| "no answer".to_owned()))),
        }
    }
}

/// What the server calls the problem: an error code, OAuth's `error`, else the problem's title.
fn reason(body: &str) -> Option<String> {
    let body: serde_json::Value = serde_json::from_str(body).ok()?;
    ["code", "errorCode", "error", "title", "message"]
        .into_iter()
        .filter_map(|key| body.get(key)?.as_str())
        .map(str::trim)
        .find(|text| !text.is_empty() && text.len() <= 120)
        .map(str::to_owned)
}

fn fingerprint(request: &PreparedRequest) -> u64 {
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    request.url.hash(&mut hasher);
    request.headers.hash(&mut hasher);
    if let Some(body) = &request.body {
        body.to_bytes().hash(&mut hasher);
    }
    hasher.finish()
}

/// `globals` with `{{host}}` from the setup when nothing set it: an environment or a file
/// variable is looked up before or after it and keeps its place.
pub(crate) fn with_address(globals: &HashMap<String, String>, address: Option<&str>) -> HashMap<String, String> {
    let mut globals = globals.clone();
    if let Some(address) = address {
        globals.entry("host".to_owned()).or_insert_with(|| address.trim_end_matches('/').to_owned());
    }
    globals
}

/// A profile's fixed value, its `{{variables}}` read from the environment files.
fn resolve(cx: &Context<'_>, value: &str) -> IdeResult<String> {
    let envs = Environments::load(Some(&cx.setup.dir.join(SETUP_FILE)), Some(cx.root))?;
    let values = envs.variables(cx.env);
    let mut out = value.to_owned();
    for (name, v) in values.iter().chain(cx.globals) {
        out = out.replace(&format!("{{{{{name}}}}}"), v);
    }
    if out.contains("{{") {
        return Err(IdeError::invalid(format!("unresolved variable in a sign-in profile: {value}")));
    }
    Ok(out)
}

/// Keeps what a sign-in or refresh answered.
fn store(session: &mut Session, profile: &Profile, answer: &HttpResponse, name: &str) -> IdeResult<()> {
    let body: serde_json::Value =
        answer.body.as_deref().and_then(|text| serde_json::from_str(text).ok()).unwrap_or_default();
    session.token = match &profile.token {
        Some(path) => at(&body, path),
        None if profile.cookies => None,
        None => ["accessToken", "access_token", "token", "jwt", "id_token"].iter().find_map(|path| at(&body, path)),
    };
    if let Some(refresh) = match &profile.refresh_token {
        Some(path) => at(&body, path),
        None => ["refreshToken", "refresh_token"].iter().find_map(|path| at(&body, path)),
    } {
        session.refresh = Some(refresh);
    }
    if profile.cookies {
        for (_, value) in answer.headers.iter().filter(|(k, _)| k.eq_ignore_ascii_case("set-cookie")) {
            let pair = value.split(';').next().unwrap_or_default();
            if let Some((k, v)) = pair.split_once('=') {
                session.cookies.retain(|(name, _)| name != k.trim());
                session.cookies.push((k.trim().to_owned(), v.trim().to_owned()));
            }
        }
    }
    if !session.signed_in() {
        return Err(IdeError::invalid(format!("{name}: the sign-in answered without a token")));
    }
    let seconds = match &profile.expires_in {
        Some(path) => at(&body, path),
        None => at(&body, "expires_in").or_else(|| at(&body, "expiresIn")),
    }
    .and_then(|s| s.parse::<f64>().ok());
    session.expires_ms =
        session.token.as_deref().and_then(jwt_expiry_ms).or_else(|| seconds.map(|s| now_ms() + s * 1000.0));
    Ok(())
}

/// The text or number at `path` (`data.items.0.id`) of `value`.
fn at(value: &serde_json::Value, path: &str) -> Option<String> {
    let found = path.split('.').try_fold(value, |v, part| match part.parse::<usize>() {
        Ok(i) if v.is_array() => v.get(i),
        _ => v.get(part),
    })?;
    match found {
        serde_json::Value::String(s) => (!s.is_empty()).then(|| s.clone()),
        serde_json::Value::Number(n) => Some(n.to_string()),
        _ => None,
    }
}

/// `exp` of a JWT, ms since the epoch.
fn jwt_expiry_ms(token: &str) -> Option<f64> {
    let mut parts = token.split('.');
    let (_, payload, _) = (parts.next()?, parts.next()?, parts.next()?);
    let bytes = base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(payload.trim_end_matches('=')).ok()?;
    let claims: serde_json::Value = serde_json::from_slice(&bytes).ok()?;
    claims.get("exp")?.as_f64().map(|seconds| seconds * 1000.0)
}

pub(crate) fn now_ms() -> f64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs_f64() * 1000.0)
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn renews_a_token_that_ran_out_or_is_about_to() {
        let now = 1_000_000.0;
        assert_eq!(next(false, None, false, now), Next::SignIn);
        assert_eq!(next(true, None, true, now), Next::Send);
        assert_eq!(next(true, Some(now + 60_000.0), true, now), Next::Send);
        assert_eq!(next(true, Some(now + 10_000.0), true, now), Next::Refresh);
        assert_eq!(next(true, Some(now - 1.0), false, now), Next::SignIn);
        assert_eq!(next(false, None, true, now), Next::Refresh);
    }

    #[test]
    fn reads_the_expiry_of_a_jwt() {
        let payload = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(r#"{"exp":1700000000}"#);
        assert_eq!(jwt_expiry_ms(&format!("h.{payload}.s")), Some(1_700_000_000_000.0));
        assert_eq!(jwt_expiry_ms("opaque"), None);
    }

    #[test]
    fn finds_the_nearest_setup() {
        let tmp = tempfile::tempdir().unwrap();
        let flows = tmp.path().join("http/flows");
        std::fs::create_dir_all(&flows).unwrap();
        assert!(setup(Some(&flows.join("a.http")), tmp.path()).unwrap().is_none());
        std::fs::write(
            tmp.path().join("http/api.json"),
            r#"{ "address": "http://localhost:5000/", "reload": {}, "profiles": { "Member": { "token": "a.b" } } }"#,
        )
        .unwrap();
        let found = setup(Some(&flows.join("a.http")), tmp.path()).unwrap().unwrap();
        assert_eq!(found.dir, tmp.path().join("http"));
        assert_eq!(found.profiles["Member"].token.as_deref(), Some("a.b"));
        assert_eq!(with_address(&HashMap::new(), found.address.as_deref())["host"], "http://localhost:5000");
    }
}
