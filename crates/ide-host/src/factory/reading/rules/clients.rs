//! Addresses the code calls. Only calls of clients that are known as such: `get("/x")` on something else
//! may be a map or a route.

use super::settings::{self, Values};
use super::source::{Call, Lang, Mark, Piece, Source, Span, last_word};
use super::values::{Address, Code, address, host_in, parameter};
use super::{Gathered, OPEN, Place};
use ide_factory::ConnectionKind;
use std::collections::{HashMap, HashSet};

/// What is known about a client where it is set up, by the name of its class or its own.
pub(super) type Registered = HashMap<String, Vec<String>>;

struct Asked {
    /// `None`: only the running program knows.
    verb: Option<String>,
    address: Address,
    at: usize,
}

/// `AddHttpClient<PaymentsClient>(c => c.BaseAddress = new Uri(config["Payments:BaseUrl"]))` in any file.
pub(super) fn registered(code: &Code, values: &Values) -> Registered {
    let mut out = Registered::new();
    for (file, source) in code.sources.iter().enumerate().filter(|(_, s)| s.lang == Lang::CSharp) {
        for call in &source.calls {
            if !matches!(source.name(call), "AddHttpClient" | "AddRefitClient" | "AddTypedClient") {
                continue;
            }
            let near = hints_in(code, file, source.statement(call.name.0), values);
            if near.is_empty() {
                continue;
            }
            let mut names: Vec<String> = Vec::new();
            if let Some(generic) = call.generic {
                names.extend(source.slice(generic).split(',').map(|n| last_word(n).to_owned()));
            }
            names.extend(source.args_of(call).first().and_then(|a| source.string(*a)));
            for name in names {
                out.entry(name).or_default().extend(near.iter().cloned());
            }
        }
    }
    out
}

/// The one service an area of the code speaks to: its setting and its hosts. Nothing when there are two.
fn hints_in(code: &Code, file: usize, (from, to): Span, values: &Values) -> Vec<String> {
    let source = &code.sources[file];
    let reads = code.reads[file].iter().filter(|r| r.span.0 >= from && r.span.1 <= to && settings::is_address(&r.key));
    let keys: HashSet<&str> = reads.map(|r| r.key.as_str()).collect();
    let hosts: HashSet<String> = source.literals_in((from, to)).iter().filter_map(|l| host_in(&l.text()?)).collect();
    match (keys.len(), hosts.len()) {
        // A host beside a setting is what it falls back to.
        (1, 0 | 1) => {
            let key = keys.into_iter().next().unwrap_or_default().to_owned();
            let mut out = values.hosts(&key);
            out.extend(hosts);
            out.insert(0, key);
            out
        }
        (0, 1) => hosts.into_iter().collect(),
        _ => Vec::new(),
    }
}

pub(super) fn read(code: &Code, file: usize, registered: &Registered, values: &Values, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    let mut asked = match source.lang {
        Lang::CSharp => csharp(code, file, registered),
        Lang::Script => script(code, file),
        Lang::Java | Lang::Kotlin => spring(code, file),
        Lang::Python => python(code, file),
        Lang::Go => go(code, file),
    };
    if asked.is_empty() {
        return;
    }
    // Only when the call itself doesn't say whose address it is.
    let of_file = hints_in(code, file, (0, source.code.len()), values);
    for one in &mut asked {
        let own = &mut one.address.hints;
        if own.is_empty() {
            let class = source.class_at(one.at);
            let bases = class.map_or("", |c| source.slice(c.bases));
            let mut names =
                class.map(|c| c.name.as_str()).into_iter().chain(bases.split(|c: char| !super::source::is_word(c)));
            let known = names.find_map(|n| registered.get(n));
            own.extend(known.unwrap_or(&of_file).iter().cloned());
        }
        for hint in own.clone() {
            for host in values.hosts(&hint) {
                if !own.contains(&host) {
                    own.push(host);
                }
            }
        }
        let path = one.address.path.as_deref().unwrap_or(OPEN);
        let name = one.verb.as_ref().map_or_else(|| path.to_owned(), |v| format!("{v} {path}"));
        let hints = std::mem::take(&mut one.address.hints);
        out.uses(ConnectionKind::Endpoint, &name, Place::Code(source, one.at), hints);
    }
}

fn verb(name: &str) -> Option<String> {
    let name = name.to_ascii_uppercase();
    matches!(name.as_str(), "GET" | "POST" | "PUT" | "PATCH" | "DELETE" | "HEAD" | "OPTIONS").then_some(name)
}

/// The names a file gives to what `makes` tells is a client.
fn named_by(source: &Source, makes: impl Fn(&str) -> bool) -> HashSet<String> {
    let mut out = HashSet::new();
    for (name, all) in &source.assigned {
        if all.iter().any(|a| makes(source.slice(a.value))) {
            out.insert(name.clone());
        }
    }
    out
}

/// The names behind a type: `HttpClient http`, or `http: HttpClient` and `val http: HttpClient`.
fn typed(source: &Source, types: &[&str], behind: bool) -> HashSet<String> {
    let mut out = HashSet::new();
    for kind in types {
        for (at, _) in source.code.match_indices(kind) {
            let whole = !source.code[..at].ends_with(super::source::is_word)
                && !source.code[at + kind.len()..].starts_with(super::source::is_word);
            if !whole {
                continue;
            }
            let name = if behind {
                let after = source.code[at + kind.len()..].trim_start_matches(['?', ' ']);
                after.chars().take_while(|c| super::source::is_word(*c)).collect::<String>()
            } else {
                let before = source.code[..at].trim_end();
                before
                    .strip_suffix(':')
                    .map_or(String::new(), |b| last_word(b.trim_end().trim_end_matches('?')).to_owned())
            };
            if !name.is_empty() {
                out.insert(name);
            }
        }
    }
    out
}

/// The address, with the base the client was made with in front of it.
fn with_base(base: Option<&[Piece]>, mut own: Vec<Piece>) -> Address {
    let whole = matches!(own.first(), Some(Piece::Text(t)) if t.contains("://"));
    let Some(base) = base.filter(|b| !b.is_empty() && !whole) else { return address(&own, false) };
    let mut all = base.to_vec();
    let slash = matches!(all.last(), Some(Piece::Text(t)) if t.ends_with('/'));
    let rooted = matches!(own.first(), Some(Piece::Text(t)) if t.starts_with('/'));
    match (slash, rooted) {
        (false, false) => all.push(Piece::Text("/".into())),
        (true, true) => {
            if let Some(Piece::Text(first)) = own.first_mut() {
                first.remove(0);
            }
        }
        _ => {}
    }
    for piece in own {
        match (all.last_mut(), piece) {
            (Some(Piece::Text(known)), Piece::Text(more)) => known.push_str(&more),
            (_, piece) => all.push(piece),
        }
    }
    address(&all, false)
}

// ------------------------------------------------------------------------------------------------
// C#

fn csharp(code: &Code, file: usize, registered: &Registered) -> Vec<Asked> {
    let source = &code.sources[file];
    let mut out = Vec::new();
    if source.mentions(&["HttpClient", "HttpRequestMessage"]) {
        let mut clients = typed(source, &["HttpClient"], true);
        let made = named_by(source, |value| value.contains("CreateClient") || value.starts_with("new HttpClient"));
        clients.extend(made);
        // Primary constructors and constructors give the field another name.
        let fields = named_by(source, |value| clients.contains(value));
        clients.extend(fields);
        for call in &source.calls {
            let name = source.name(call);
            let args = source.args_of(call);
            if name == "HttpRequestMessage" {
                let (Some(method), Some(url)) = (args.first(), args.get(1)) else { continue };
                let written = source.slice(*method);
                let known = written.strip_prefix("HttpMethod.").and_then(verb);
                out.push(Asked { verb: known, address: address(&code.pieces(file, *url), true), at: call.name.0 });
                continue;
            }
            let Some(rest) = name.strip_suffix("Async") else { continue };
            let ways = ["", "String", "Stream", "ByteArray", "FromJson", "AsJson", "FromJsonAsAsyncEnumerable"];
            let known = ["Get", "Post", "Put", "Patch", "Delete"]
                .iter()
                .find(|v| rest.strip_prefix(**v).is_some_and(|way| ways.contains(&way)));
            let on_client = clients.contains(source.receiver(call))
                || call.on.and_then(|on| source.call_closing(on)).is_some_and(|c| source.name(c) == "CreateClient");
            let (Some(known), Some(url), true) = (known, args.first(), on_client) else { continue };
            let mut found = address(&code.pieces(file, *url), true);
            if found.hints.is_empty()
                && let Some(near) = client_name(source, call).and_then(|n| registered.get(&n))
            {
                found.hints.extend(near.iter().cloned());
            }
            out.push(Asked { verb: verb(known), address: found, at: call.name.0 });
        }
    }
    // Refit: the interface is the client.
    if source.mentions(&["Refit"]) {
        for mark in source.marked.iter().flat_map(|m| &m.marks) {
            out.extend(verb(&mark.name).map(|v| declared(code, file, mark, v, "")));
        }
    }
    // A client NSwag wrote says what it sends in a comment.
    const OPERATION: &str = "// Operation Path: \"";
    for (at, _) in source.text.match_indices(OPERATION) {
        let Some((path, _)) = source.text[at + OPERATION.len()..].split_once('"') else { continue };
        let before = &source.text[..at];
        let method = before.rfind("HttpMethod(\"").map(|n| &before[n + 12..]);
        let known = method.and_then(|m| m.split('"').next()).and_then(verb);
        out.push(Asked { verb: known, address: address(&[Piece::Text(path.to_owned())], true), at });
    }
    out
}

/// The name a client was asked for: `factory.CreateClient("payments")`.
fn client_name(source: &Source, call: &Call) -> Option<String> {
    let made = match call.on {
        Some(on) => source.call_closing(on),
        None => match source.assigned_at(source.receiver(call), call.name.0, false) {
            super::source::Found::One(value) => source.call_closing(value.1.checked_sub(1)?),
            _ => None,
        },
    }?;
    (source.name(made) == "CreateClient").then(|| source.string(*source.args_of(made).first()?)).flatten()
}

/// A method of an interface that is a client: `[Get("/refunds/{id}")]`.
fn declared(code: &Code, file: usize, mark: &Mark, verb: String, base: &str) -> Asked {
    let source = &code.sources[file];
    let args = mark.args.map(|a| source.args(a.0, a.1)).unwrap_or_default();
    let path = source.positional(&args, 0).or_else(|| source.named_among(&args, &["value", "path"]));
    let own = match path {
        Some(path) => code.texts(file, path).and_then(|t| t.into_iter().next()),
        None => Some(String::new()),
    };
    let address = own.map_or_else(Address::default, |own| {
        let whole = format!("{}/{}", base.trim_end_matches('/'), own.trim_start_matches('/'));
        let parts: Vec<String> =
            whole.split('?').next().unwrap_or("").split('/').filter(|p| !p.is_empty()).map(parameter).collect();
        Address { path: Some(format!("/{}", parts.join("/"))), hints: Vec::new() }
    });
    Asked { verb: Some(verb), address, at: mark.at }
}

// ------------------------------------------------------------------------------------------------
// TypeScript and JavaScript

fn script(code: &Code, file: usize) -> Vec<Asked> {
    let source = &code.sources[file];
    let mut out = Vec::new();
    // Clients made for one service, with what they put in front.
    let mut bases: HashMap<&str, Vec<Piece>> = HashMap::new();
    for (name, all) in &source.assigned {
        let [one] = all.as_slice() else { continue };
        let Some(call) = one.value.1.checked_sub(1).and_then(|end| source.call_closing(end)) else { continue };
        let makes = matches!(
            (source.receiver(call), source.name(call)),
            ("axios" | "ky" | "ofetch", "create") | ("got" | "ky", "extend")
        );
        if !makes {
            continue;
        }
        let members = source.args_of(call).first().and_then(|a| source.members(*a)).unwrap_or_default();
        let base = source.named_among(&members, &["baseURL", "baseUrl", "prefixUrl"]);
        bases.insert(name, base.map(|b| code.pieces(file, b)).unwrap_or_default());
    }
    let library = |name: &str| {
        let from = [format!("'{name}'"), format!("\"{name}\"")];
        source.mentions(&[&from[0], &from[1]]) && source.imports(name)
    };
    let libraries: Vec<&str> =
        ["axios", "ky", "got", "superagent", "needle"].into_iter().filter(|n| library(n)).collect();
    let angular = source.mentions(&["@angular/common/http", "@nestjs/axios"]);
    let typed = if angular || source.mentions(&["AxiosInstance"]) {
        typed(source, &["HttpClient", "HttpService", "AxiosInstance"], false)
    } else {
        HashSet::new()
    };
    let node = source.mentions(&["node:http", "'http'", "\"http\"", "'https'", "\"https\""]);
    for call in &source.calls {
        let (receiver, name) = (source.receiver(call), source.name(call));
        let args = source.args_of(call);
        let Some(first) = args.first().copied() else { continue };
        let plain = call.receiver.0 == call.receiver.1 && call.on.is_none();
        let (verb, base) = match name {
            // `fetch(url, { method })`, and node's `request` alike.
            "fetch" | "$fetch" if plain || matches!(receiver, "window" | "globalThis" | "self") => {
                // `function fetch(…)` and a method of that name are not a call.
                let after = source.code.get(call.close + 1..).unwrap_or("").trim_start();
                if after.starts_with(['{', ':']) || source.code[..call.name.0].trim_end().ends_with("function") {
                    continue;
                }
                (method_in(source, args.get(1).copied()), None)
            }
            "request" | "get" if node && matches!(receiver, "http" | "https") => {
                let own = if name == "get" { Some("GET".into()) } else { method_in(source, args.get(1).copied()) };
                if source.members(first).is_some() {
                    continue;
                }
                (own, None)
            }
            _ if plain && libraries.contains(&name) => {
                if let Some(members) = source.members(first) {
                    let Some(url) = source.named_among(&members, &["url"]) else { continue };
                    let address = address(&code.pieces(file, url), false);
                    out.push(Asked { verb: method_in(source, Some(first)), address, at: call.name.0 });
                    continue;
                }
                (method_in(source, args.get(1).copied()), None)
            }
            _ => {
                let base = bases.get(receiver).map(Vec::as_slice);
                let client = base.is_some() || libraries.contains(&receiver) || typed.contains(receiver);
                let Some(verb) = verb(name).filter(|_| client && name.chars().all(|c| c.is_ascii_lowercase())) else {
                    continue;
                };
                (Some(verb), base)
            }
        };
        out.push(Asked { verb, address: with_base(base, code.pieces(file, first)), at: call.name.0 });
    }
    out
}

/// `GET` without options; `None` when the options don't say it in the open.
fn method_in(source: &Source, options: Option<Span>) -> Option<String> {
    let Some(options) = options else { return Some("GET".into()) };
    let members = source.members(options)?;
    match source.named_among(&members, &["method"]) {
        Some(method) => source.string(method).as_deref().and_then(verb),
        None => {
            let unclear = members.iter().any(|m| {
                let text = source.slice(*m);
                text.starts_with("...") || text == "method"
            });
            (!unclear).then(|| "GET".into())
        }
    }
}

// ------------------------------------------------------------------------------------------------
// Java and Kotlin

fn spring(code: &Code, file: usize) -> Vec<Asked> {
    let source = &code.sources[file];
    let mut out = Vec::new();
    if source.mentions(&["FeignClient"]) {
        feign(code, file, &mut out);
    }
    if source.mentions(&["retrofit2"]) {
        for mark in source.marked.iter().flat_map(|m| &m.marks) {
            // `@GET`, not Kotlin's or Spring's `@Get`.
            if verb(&mark.name).as_deref() == Some(mark.name.as_str()) {
                out.push(declared(code, file, mark, mark.name.clone(), ""));
            }
        }
    }
    let rest = source.mentions(&["RestTemplate", "RestOperations"]);
    let fluent = source.mentions(&["WebClient", "RestClient"]);
    let native = source.mentions(&["java.net.http"]);
    if !(rest || fluent || native) {
        return out;
    }
    let templates = typed(source, &["RestTemplate", "RestOperations"], source.lang == Lang::Java);
    let bases: Vec<Vec<Piece>> = source
        .calls
        .iter()
        .filter(|c| {
            fluent
                && (source.name(c) == "baseUrl"
                    || (source.name(c) == "create" && matches!(source.receiver(c), "WebClient" | "RestClient")))
        })
        .filter_map(|c| source.args_of(c).first().map(|a| code.pieces(file, *a)))
        .collect();
    // With two clients in one file it can't be told which one a call is made on.
    let base = if let [one] = bases.as_slice() { Some(one.as_slice()) } else { None };
    for call in &source.calls {
        let name = source.name(call);
        let args = source.args_of(call);
        let Some(first) = args.first().copied() else { continue };
        if rest && templates.contains(source.receiver(call)) {
            let known = match name {
                "getForObject" | "getForEntity" => Some("GET"),
                "headForHeaders" => Some("HEAD"),
                "postForObject" | "postForEntity" | "postForLocation" => Some("POST"),
                "patchForObject" => Some("PATCH"),
                "put" => Some("PUT"),
                "delete" => Some("DELETE"),
                "exchange" => None,
                _ => continue,
            };
            let known = match known {
                Some(known) => Some(known.to_owned()),
                None => {
                    args.get(1).and_then(|a| source.slice(*a).rsplit_once("HttpMethod.")).and_then(|(_, v)| verb(v))
                }
            };
            out.push(Asked { verb: known, address: address(&code.pieces(file, first), true), at: call.name.0 });
        } else if fluent && name == "uri" {
            // `.get().uri("…")`, `.method(HttpMethod.PUT).uri("…")`.
            let Some(before) = call.on.and_then(|on| source.call_closing(on)) else { continue };
            let known = match source.name(before) {
                "method" => source.slice((before.open + 1, before.close)).rsplit('.').next().and_then(verb),
                other => match verb(other) {
                    Some(v) => Some(v),
                    None => continue,
                },
            };
            // `uri(b -> b.path("…").build())` is put together.
            out.push(Asked { verb: known, address: with_base(base, code.pieces(file, first)), at: call.name.0 });
        } else if native && (name == "newBuilder" || name == "uri") {
            let of_builder = name == "uri" || source.receiver(call) == "HttpRequest";
            let slice = source.slice(first);
            if !of_builder || !(slice.starts_with("URI.create") || slice.starts_with("new URI")) {
                continue;
            }
            let (from, to) = source.statement(call.close);
            let inside = |c: &&Call| c.name.0 >= from && c.close <= to;
            let known = source.calls.iter().filter(inside).find_map(|c| match source.name(c) {
                "method" => Some(source.args_of(c).first().and_then(|a| source.string(*a)).as_deref().and_then(verb)),
                n @ ("GET" | "POST" | "PUT" | "DELETE" | "HEAD") => Some(Some(n.to_owned())),
                _ => None,
            });
            // The builder asks with GET when nothing is said.
            let known = known.unwrap_or_else(|| Some("GET".into()));
            out.push(Asked { verb: known, address: address(&code.pieces(file, first), false), at: call.name.0 });
        }
    }
    out
}

/// The methods of an interface with `@FeignClient(name = "payments", path = "/api")`.
fn feign(code: &Code, file: usize, out: &mut Vec<Asked>) {
    let source = &code.sources[file];
    for class in &source.classes {
        let marks = source.marks_of(class);
        let Some(mark) = marks.iter().find(|m| m.name == "FeignClient") else { continue };
        let args = mark.args.map(|a| source.args(a.0, a.1)).unwrap_or_default();
        let text = |names: &[&str]| source.named_among(&args, names).map(|a| code.text(file, a));
        let mut hints = Vec::new();
        for said in [source.positional(&args, 0).map(|a| code.text(file, a)), text(&["name", "value"]), text(&["url"])]
        {
            let Some(said) = said.flatten() else { continue };
            let hint = super::source::placeholder(&said).or_else(|| host_in(&said)).unwrap_or(said);
            if !hint.contains(['$', '/']) {
                hints.push(hint);
            }
        }
        // A path that can't be read leaves the whole route open.
        let base = text(&["path"]).unwrap_or_else(|| Some(String::new()));
        for marked in source.marked.iter().filter(|m| m.next > class.body.0 && m.next < class.body.1) {
            for mark in &marked.marks {
                let Some(verb) = super::endpoints::mapped(source, mark) else { continue };
                let verb = if verb == "ANY" { "GET".to_owned() } else { verb };
                let mut one = declared(code, file, mark, verb, base.as_deref().unwrap_or(""));
                if base.is_none() {
                    one.address.path = None;
                }
                one.address.hints = hints.clone();
                out.push(one);
            }
        }
    }
}

// ------------------------------------------------------------------------------------------------
// Python and Go

fn python(code: &Code, file: usize) -> Vec<Asked> {
    let source = &code.sources[file];
    let mut out = Vec::new();
    if !source.mentions(&["requests", "httpx", "aiohttp"]) {
        return out;
    }
    let modules: Vec<&str> = ["requests", "httpx"].into_iter().filter(|m| source.imports(m)).collect();
    let makes = |value: &str| {
        let made = value.split('(').next().unwrap_or(value).trim();
        value.contains('(')
            && ["requests.Session", "requests.session", "httpx.Client", "httpx.AsyncClient", "aiohttp.ClientSession"]
                .contains(&made)
    };
    let mut clients: HashMap<String, Option<Span>> = HashMap::new();
    let base_of = |call: &Call| source.named_among(&source.args_of(call), &["base_url"]);
    for name in named_by(source, makes) {
        let all = &source.assigned[&name];
        let made = all.first().filter(|_| all.len() == 1).and_then(|a| source.call_closing(a.value.1.checked_sub(1)?));
        clients.insert(name, made.and_then(base_of));
    }
    // `async with httpx.AsyncClient(base_url=…) as client:`.
    for call in &source.calls {
        let made = matches!(source.name(call), "Client" | "AsyncClient" | "ClientSession" | "Session")
            && matches!(source.receiver(call), "httpx" | "aiohttp" | "requests");
        let after = source.code.get(call.close + 1..).unwrap_or("").trim_start_matches(' ');
        if let Some(rest) = after.strip_prefix("as ").filter(|_| made) {
            let name: String = rest.chars().take_while(|c| super::source::is_word(*c)).collect();
            clients.insert(name, base_of(call));
        }
    }
    for call in &source.calls {
        let receiver = source.receiver(call);
        let base = match clients.get(receiver) {
            Some(base) => *base,
            None if modules.contains(&receiver) => None,
            None => continue,
        };
        let args = source.args_of(call);
        let (known, at) = match source.name(call) {
            "request" => (source.positional(&args, 0).and_then(|a| source.string(a)).as_deref().and_then(verb), 1),
            name => match verb(name) {
                Some(v) => (Some(v), 0),
                None => continue,
            },
        };
        let Some(url) = source.positional(&args, at).or_else(|| source.named_among(&args, &["url"])) else { continue };
        let base = base.map(|b| code.pieces(file, b));
        out.push(Asked { verb: known, address: with_base(base.as_deref(), code.pieces(file, url)), at: call.name.0 });
    }
    out
}

fn go(code: &Code, file: usize) -> Vec<Asked> {
    let source = &code.sources[file];
    let mut out = Vec::new();
    if !source.mentions(&["\"net/http\""]) {
        return out;
    }
    let method = |span: Span| {
        let written = source.slice(span);
        written.strip_prefix("http.Method").and_then(verb).or_else(|| source.string(span).as_deref().and_then(verb))
    };
    let clients = named_by(source, |v| {
        v.starts_with("http.Client{") || v.starts_with("&http.Client{") || v == "http.DefaultClient"
    });
    for call in &source.calls {
        let (receiver, name) = (source.receiver(call), source.name(call));
        let args = source.args_of(call);
        let on = receiver == "http" || clients.contains(receiver);
        let (known, url) = match name {
            "Get" | "Head" if on => (verb(name), args.first()),
            "Post" | "PostForm" if on => (Some("POST".into()), args.first()),
            "NewRequest" if receiver == "http" => (args.first().and_then(|a| method(*a)), args.get(1)),
            "NewRequestWithContext" if receiver == "http" => (args.get(1).and_then(|a| method(*a)), args.get(2)),
            _ => continue,
        };
        let Some(url) = url else { continue };
        out.push(Asked { verb: known, address: address(&code.pieces(file, *url), false), at: call.name.0 });
    }
    out
}
