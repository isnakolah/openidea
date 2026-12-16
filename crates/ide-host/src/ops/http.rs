//! HTTP Client commands shared by the desktop shell's IPC commands and the remote server: a remote
//! window sends its requests from the project host and keeps their history there.
use crate::Host;
use ide_command::command;
use ide_core::{IdeResult, IpcPath, Location, RequestId};
use ide_http::{HistoryEntry, HttpExchange};
use std::path::PathBuf;

use super::blocking;

/// The root of the window's project, when one is open.
fn root(host: &Host, window: &str) -> Option<PathBuf> {
    host.project(window).ok().map(|p| p.root.clone())
}

/// Environment names from the `http-client(.private).env.json` files that apply to `path`.
#[command(trust = trusted)]
pub async fn http_environments(host: &Host, window: &str, path: Option<IpcPath>) -> IdeResult<Vec<String>> {
    let root = root(host, window);
    blocking(move || ide_http::environments(path.as_deref(), root.as_deref())).await
}

/// Sends request `index` of `text` (the editor buffer of `path`) and records
/// the exchange in the response history. Cancel with `cancel_request(request)`.
#[allow(clippy::too_many_arguments)]
#[command(trust = trusted)]
pub async fn http_execute(
    host: &Host,
    window: &str,
    request: RequestId,
    path: Option<IpcPath>,
    text: String,
    index: u32,
    env: Option<String>,
    env_path: Option<IpcPath>,
    overrides: Vec<(String, String)>,
) -> IdeResult<HttpExchange> {
    let project = host.project(window)?;
    let cancel = host.begin_request(request);
    let root = project.root.clone();
    let globals = project.http_globals.lock().clone();
    let path_prepare = path.clone();
    let env_path_prepare = env_path;
    let overrides_prepare = overrides;
    let globals_prepare = globals.clone();
    let cancel_prepare = cancel.clone();
    // Scripts run on the blocking pool. The globals lock is not held across the send.
    let result = async {
        let prepared = blocking(move || {
            ide_http::prepare_run(
                &ide_http::RunInput {
                    text: &text,
                    index,
                    file: path_prepare.as_deref(),
                    root: Some(&root),
                    env: env.as_deref(),
                    overrides: &overrides_prepare,
                    env_file: env_path_prepare.as_deref(),
                },
                &globals_prepare,
                &cancel_prepare,
            )
        })
        .await?;
        ide_http::execute_prepared(prepared, path.as_deref(), &globals, false, &cancel).await
    }
    .await;
    host.end_request(request);
    let (exchange, delta) = result?;
    delta.apply(&mut project.http_globals.lock());
    let history = project.http_history.clone();
    let saved = exchange.clone();
    tokio::task::spawn_blocking(move || {
        if let Err(e) = history.add(&saved) {
            tracing::warn!("http history: {}", e.message);
        }
    });
    Ok(exchange)
}

#[command(trust = trusted)]
pub fn http_history(host: &Host, window: &str) -> IdeResult<Vec<HistoryEntry>> {
    Ok(host.project(window)?.http_history.list())
}

#[command(trust = trusted)]
pub fn http_history_get(host: &Host, window: &str, id: String) -> IdeResult<HttpExchange> {
    host.project(window)?.http_history.get(&id)
}

#[command(trust = trusted)]
pub fn http_history_clear(host: &Host, window: &str) -> IdeResult<()> {
    host.project(window)?.http_history.clear()
}

/// Convert to cURL and Copy: request `index` of `text` (the editor buffer of `path`), with
/// the variables of `env` substituted, as a cURL command.
#[command(trust = trusted)]
pub async fn http_curl(
    host: &Host,
    window: &str,
    path: Option<IpcPath>,
    text: String,
    index: u32,
    env: Option<String>,
) -> IdeResult<String> {
    let root = root(host, window);
    let globals = host.project(window).map(|p| p.http_globals.lock().clone()).unwrap_or_default();
    blocking(move || {
        ide_http::curl(
            &ide_http::RunInput::new(&text, index, path.as_deref(), root.as_deref(), env.as_deref()),
            &globals,
        )
    })
    .await
}

/// The environment file for the request file `path` (`is_private`: the private one): the nearest
/// existing one, else a new one next to it.
#[command(trust = trusted)]
pub async fn http_environment_file(host: &Host, window: &str, path: IpcPath, is_private: bool) -> IdeResult<IpcPath> {
    let root = root(host, window);
    blocking(move || ide_http::env::environment_file(&path, root.as_deref(), is_private).map(IpcPath::from)).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Host, HostConfig};
    use ide_core::RequestId;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpListener;

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn pre_request_and_handler_deltas_apply_to_http_globals() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("project");
        std::fs::create_dir_all(&root).unwrap();
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let mut buf = [0u8; 1024];
            let _ = socket.read(&mut buf).await;
            let _ = socket.write_all(b"HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nok").await;
        });
        let text = format!(
            "< {{%\nclient.global.set(\"fromPre\", \"1\");\n%}}\nGET http://{addr}/\n\n> {{%\nclient.global.set(\"fromHandler\", \"1\");\n%}}\n"
        );
        let file = root.join("api.http");
        std::fs::write(&file, &text).unwrap();
        let host = Host::new(HostConfig::for_test(tmp.path()));
        host.open_project("main", &root).unwrap();
        let exchange =
            http_execute(&host, "main", RequestId::next(), Some(file.as_path().into()), text, 0, None, None, vec![])
                .await
                .unwrap();
        assert_eq!(exchange.response.as_ref().map(|response| response.status), Some(200));
        let globals = host.project("main").unwrap().http_globals.lock().clone();
        assert_eq!(globals.get("fromPre").map(String::as_str), Some("1"));
        assert_eq!(globals.get("fromHandler").map(String::as_str), Some("1"));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_failed_pre_request_script_leaves_no_history_and_no_globals() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("project");
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join("a.http");
        let text = "< {% client.global.set(\"g\", \"1\"); throw new Error(\"no key\"); %}\nGET http://127.0.0.1:9/\n"
            .to_owned();
        std::fs::write(&file, &text).unwrap();
        let host = Host::new(HostConfig::for_test(tmp.path()));
        host.open_project("main", &root).unwrap();
        let path = Some(file.as_path().into());
        let error =
            http_execute(&host, "main", RequestId::next(), path, text, 0, None, None, vec![]).await.unwrap_err();
        assert!(error.message.contains("no key"), "{}", error.message);
        let project = host.project("main").unwrap();
        assert!(project.http_history.list().is_empty());
        assert!(project.http_globals.lock().is_empty());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn http_run_steps_returns_steps_without_sending() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("project");
        std::fs::create_dir_all(&root).unwrap();
        std::fs::write(root.join("auth.http"), "### login\nGET http://127.0.0.1:9/login\n").unwrap();
        let text = "import ./auth.http\nrun #login\n".to_owned();
        let orders = root.join("orders.http");
        std::fs::write(&orders, &text).unwrap();
        let host = Host::new(HostConfig::for_test(tmp.path()));
        host.open_project("main", &root).unwrap();
        let steps =
            http_run_steps(&host, "main", RequestId::next(), Some(orders.as_path().into()), text, 0).await.unwrap();
        assert_eq!(steps.len(), 1);
        assert!(steps[0].text.contains("/login"), "{}", steps[0].text);
        assert!(steps[0].file.ends_with("auth.http"));
        assert!(steps[0].overrides.is_empty());
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn http_run_steps_honours_stop_before_dispatch() {
        let tmp = tempfile::tempdir().unwrap();
        let host = Host::new(HostConfig::for_test(tmp.path()));
        let request = RequestId::next();
        host.cancel_request(request);
        let error = http_run_steps(&host, "main", request, None, "run missing.http".into(), 0).await.unwrap_err();
        assert_eq!(error.kind, ide_core::error::ErrorKind::Cancelled);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn http_execute_resolves_environment_from_env_path() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("project");
        let caller = root.join("caller");
        let leaf = root.join("leaf");
        std::fs::create_dir_all(&caller).unwrap();
        std::fs::create_dir_all(&leaf).unwrap();
        std::fs::write(caller.join("http-client.env.json"), r#"{"dev":{"host":"from-caller"}}"#).unwrap();
        std::fs::write(leaf.join("http-client.env.json"), r#"{"dev":{"host":"from-leaf"}}"#).unwrap();
        let env_file = caller.join("orders.http");
        std::fs::write(&env_file, "GET https://example.test/\n").unwrap();
        let file = leaf.join("leaf.http");
        let text = "GET https://{{host}}.invalid/leaf\n".to_owned();
        std::fs::write(&file, &text).unwrap();
        let host = Host::new(HostConfig::for_test(tmp.path()));
        host.open_project("main", &root).unwrap();
        let exchange = http_execute(
            &host,
            "main",
            RequestId::next(),
            Some(file.as_path().into()),
            text,
            0,
            Some("dev".into()),
            Some(env_file.as_path().into()),
            vec![],
        )
        .await
        .unwrap();
        assert!(exchange.request.url.contains("from-caller"), "{}", exchange.request.url);
        assert!(!exchange.request.url.contains("from-leaf"), "{}", exchange.request.url);
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn http_execute_with_overrides_substitutes_value() {
        let tmp = tempfile::tempdir().unwrap();
        let root = tmp.path().join("project");
        std::fs::create_dir_all(&root).unwrap();
        let file = root.join("a.http");
        let text = "GET https://{{host}}.invalid/x\n".to_owned();
        std::fs::write(&file, &text).unwrap();
        let host = Host::new(HostConfig::for_test(tmp.path()));
        host.open_project("main", &root).unwrap();
        let exchange = http_execute(
            &host,
            "main",
            RequestId::next(),
            Some(file.as_path().into()),
            text,
            0,
            None,
            None,
            vec![("host".into(), "override.test".into())],
        )
        .await
        .unwrap();
        assert_eq!(exchange.request.url, "https://override.test.invalid/x");
    }
}

/// Where `{{name}}` is defined in the environment files that apply to request file `path`
/// (Navigate › Declaration on a variable), private file first. With `env`, only the key a request
/// run in that environment reads.
#[command(trust = trusted)]
pub async fn http_variable_definitions(
    host: &Host,
    window: &str,
    path: IpcPath,
    name: String,
    env: Option<String>,
) -> IdeResult<Vec<Location>> {
    let root = root(host, window);
    blocking(move || Ok(ide_http::env::variable_definitions(&path, root.as_deref(), &name, env.as_deref()))).await
}

/// Expands the `run` directive at `index` into the requests it sends. Does not send them.
/// File reads happen on the blocking pool.
#[command(trust = trusted)]
pub async fn http_run_steps(
    host: &Host,
    window: &str,
    request: RequestId,
    path: Option<IpcPath>,
    text: String,
    index: u32,
) -> IdeResult<Vec<ide_http::RunStep>> {
    let root = root(host, window);
    let cancel = host.begin_request(request);
    let result =
        blocking(move || ide_http::resolve_run_cancellable(path.as_deref(), &text, index, root.as_deref(), &cancel))
            .await;
    host.end_request(request);
    result
}

/// Sends a request with everything it needs first, or a whole flow, each request as its sign-in
/// profile. Every step is announced as [`ide_core::event::IdeEvent::HttpRun`] as it happens.
/// Cancel with `cancel_request(request)`.
#[command(trust = trusted)]
pub async fn http_run(
    host: &Host,
    window: &str,
    request: RequestId,
    run: ide_http::HttpRunRequest,
    agent: Option<String>,
) -> IdeResult<ide_core::http_run::HttpRunResult> {
    let project = host.project(window)?;
    let cancel = host.begin_request(request);
    let sink = project.sink.clone();
    let runner = ide_http::flow::Runner {
        root: &project.root,
        sessions: &project.http_sessions,
        history: project.http_history.clone(),
        globals: &project.http_globals,
        agent,
        holds: &project.http_holds,
        report: &|event| sink.emit(ide_core::event::IdeEvent::HttpRun { event }),
    };
    let result = ide_http::flow::run(&runner, run, &cancel).await;
    host.end_request(request);
    result
}

/// Lets a run that waits before its last request go on.
#[command(trust = trusted)]
pub fn http_continue(host: &Host, window: &str, hold: String) -> IdeResult<()> {
    host.project(window)?.http_holds.release(&hold);
    Ok(())
}

/// Whether something accepts connections at the host and port of `address`: the API has started.
#[command(trust = trusted)]
pub async fn http_answers(address: String) -> IdeResult<bool> {
    let url = url::Url::parse(&address).map_err(|e| ide_core::IdeError::invalid(format!("{address}: {e}")))?;
    let (Some(host), Some(port)) = (url.host_str(), url.port_or_known_default()) else { return Ok(false) };
    let host = host.trim_start_matches('[').trim_end_matches(']').to_owned();
    let connect = tokio::net::TcpStream::connect((host, port));
    Ok(tokio::time::timeout(std::time::Duration::from_secs(2), connect).await.is_ok_and(|r| r.is_ok()))
}

/// The process that serves `address` on this machine, for an API started outside the IDE.
#[command(trust = trusted)]
pub async fn http_port_holder(address: String) -> IdeResult<Option<crate::port_holder::PortHolder>> {
    let Some(port) = crate::port_holder::local_port(&address) else { return Ok(None) };
    blocking(move || Ok(crate::port_holder::find(port))).await
}

/// Stops the process `http_port_holder` named, once the user agreed, and waits until its port is free.
#[command(trust = trusted)]
pub async fn http_port_release(address: String, pid: u32) -> IdeResult<()> {
    let Some(port) = crate::port_holder::local_port(&address) else { return Ok(()) };
    blocking(move || crate::port_holder::stop(port, pid)).await
}

/// What the API did for the request sent with `trace_id`, when the IDE started it.
#[command(trust = trusted)]
pub async fn http_trace(host: &Host, window: &str, trace_id: String) -> IdeResult<crate::api_trace::HttpTrace> {
    let project = host.project(window)?;
    let data_dir = host.local_data_dir.clone();
    blocking(move || Ok(crate::api_trace::read(&data_dir, &project.root, &trace_id))).await
}

/// The requests that reached the project's APIs after `since`, whoever sent them; without it, only
/// the host's time, to ask with next.
#[command(trust = trusted)]
pub async fn http_arrivals(host: &Host, window: &str, since: Option<f64>) -> IdeResult<crate::api_trace::HttpArrivals> {
    let project = host.project(window)?;
    let data_dir = host.local_data_dir.clone();
    blocking(move || Ok(crate::api_trace::arrivals(&data_dir, &project.root, since))).await
}

/// The sign-in profiles that apply to `path`, and which are signed in.
#[command(trust = trusted)]
pub async fn http_profiles(
    host: &Host,
    window: &str,
    path: Option<IpcPath>,
    env: Option<String>,
) -> IdeResult<Vec<ide_http::HttpProfileState>> {
    let project = host.project(window)?;
    let Some(setup) = http_setup(&project.root, path).await? else { return Ok(Vec::new()) };
    let env = env.or_else(|| setup.environment.clone());
    let (globals, cancel) = (Default::default(), ide_core::CancellationToken::new());
    let cx = ide_http::sign_in::Context {
        setup: &setup,
        root: &project.root,
        env: env.as_deref(),
        globals: &globals,
        cancel: &cancel,
    };
    Ok(project.http_sessions.list(&cx).await)
}

/// Signs `profile` in now, whatever it has; `sign_out` only forgets what it has. `address` is where
/// the API answers when its setup file doesn't say.
#[allow(clippy::too_many_arguments)]
#[command(trust = trusted)]
pub async fn http_sign_in(
    host: &Host,
    window: &str,
    request: RequestId,
    path: Option<IpcPath>,
    env: Option<String>,
    address: Option<String>,
    profile: String,
    sign_out: bool,
) -> IdeResult<()> {
    let project = host.project(window)?;
    let mut setup = http_setup(&project.root, path)
        .await?
        .ok_or_else(|| ide_core::IdeError::not_found("the project has no http/api.json"))?;
    setup.address = setup.address.or(address);
    let env = env.or_else(|| setup.environment.clone());
    let globals = project.http_globals.lock().clone();
    let cancel = host.begin_request(request);
    let cx = ide_http::sign_in::Context {
        setup: &setup,
        root: &project.root,
        env: env.as_deref(),
        globals: &globals,
        cancel: &cancel,
    };
    project.http_sessions.sign_out(&cx, &profile).await;
    let signed = if sign_out {
        Ok(())
    } else {
        project.http_sessions.headers(&cx, &profile, None).await.map(|signed| {
            signed.globals.apply(&mut project.http_globals.lock());
        })
    };
    host.end_request(request);
    signed
}

async fn http_setup(root: &std::path::Path, path: Option<IpcPath>) -> IdeResult<Option<ide_http::sign_in::Setup>> {
    let root = root.to_path_buf();
    blocking(move || ide_http::sign_in::setup(path.as_deref(), &root)).await
}

ide_command::domain!(
    http: http_answers,
    http_continue,
    http_curl,
    http_environment_file,
    http_environments,
    http_execute,
    http_history,
    http_history_clear,
    http_history_get,
    http_port_holder,
    http_port_release,
    http_profiles,
    http_run,
    http_run_steps,
    http_sign_in,
    http_trace,
    http_arrivals,
    http_variable_definitions,
);
