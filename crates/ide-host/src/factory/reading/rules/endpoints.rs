//! Addresses the code answers. A route whose path or prefix only the running program knows is left out:
//! a wrong address is worse than none.

use super::source::{Class, Found, Lang, Mark, Source, Span, last_word};
use super::values::{Code, route};
use super::{Gathered, Place};
use ide_factory::ConnectionKind;
use std::collections::{HashMap, HashSet};

/// Routers are put inside routers this deep.
const DEEP: u8 = 6;
/// Ways to one router.
const WAYS: usize = 16;

/// Where routers of other files are mounted: file and name to every prefix it is reached under. `None`: one
/// that is put together in the code.
#[derive(Default)]
pub(super) struct Prefixes {
    mounts: HashMap<(usize, String), Vec<Mount>>,
    /// `app.setGlobalPrefix("api")` of Nest, by its folder.
    global: Vec<(String, Option<String>)>,
}

struct Mount {
    parent: (usize, String),
    prefix: Option<String>,
    /// It is said where it is mounted, and not left to the router.
    given: bool,
}

const ANY: &str = "ANY";

fn verb(name: &str) -> Option<&'static str> {
    Some(match name.to_ascii_lowercase().as_str() {
        "get" => "GET",
        "post" => "POST",
        "put" => "PUT",
        "patch" => "PATCH",
        "delete" | "del" => "DELETE",
        "head" => "HEAD",
        "options" => "OPTIONS",
        "all" | "any" => ANY,
        _ => return None,
    })
}

fn give(out: &mut Gathered<'_>, source: &Source, at: usize, verb: &str, path: &str) {
    out.provides(ConnectionKind::Endpoint, &format!("{verb} {}", route(path)), Place::Code(source, at));
}

fn join(prefix: &str, path: &str) -> String {
    format!("{}/{}", prefix.trim_end_matches('/'), path.trim_start_matches('/'))
}

pub(super) fn read(code: &Code, file: usize, prefixes: &Prefixes, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    match source.lang {
        Lang::CSharp => {
            controllers(code, file, out);
            minimal(code, file, out);
        }
        Lang::Java | Lang::Kotlin => spring(code, file, out),
        Lang::Script => {
            nest(code, file, prefixes, out);
            routers(code, file, prefixes, out);
            bare_node(source, out);
        }
        Lang::Python => decorated(code, file, prefixes, out),
        Lang::Go => go(code, file, out),
    }
}

// ------------------------------------------------------------------------------------------------
// ASP.NET Core

/// The path of a mark: `None` when it can't be known, `Some("")` when it has none.
fn path_of(code: &Code, file: usize, mark: &Mark) -> Option<String> {
    let source = &code.sources[file];
    let args = mark.args.map(|a| source.args(a.0, a.1)).unwrap_or_default();
    match source.positional(&args, 0) {
        Some(path) => code.text(file, path),
        None => Some(String::new()),
    }
}

fn controllers(code: &Code, file: usize, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    if !source.mentions(&["Http", "Route"]) {
        return;
    }
    for class in &source.classes {
        let marks = source.marks_of(class);
        let bases = source.slice(class.bases);
        // An interface of Refit has the same marks and answers nothing.
        let controller = class.name.ends_with("Controller")
            || bases.contains("ControllerBase")
            || marks.iter().any(|m| m.name == "ApiController");
        if !controller {
            continue;
        }
        let named = class.name.strip_suffix("Controller").unwrap_or(&class.name);
        let area = marks.iter().find(|m| m.name == "Area").and_then(|m| path_of(code, file, m));
        let of_class: Vec<Option<String>> =
            marks.iter().filter(|m| m.name == "Route").map(|m| path_of(code, file, m)).collect();
        let of_class = if of_class.is_empty() { vec![Some(String::new())] } else { of_class };
        for marked in members(source, class) {
            let own: Vec<Option<String>> =
                marked.iter().filter(|m| m.name == "Route").map(|m| path_of(code, file, m)).collect();
            let action = action_name(source, class, marked);
            for mark in marked {
                let Some(verb) = mark.name.strip_prefix("Http").and_then(verb) else { continue };
                let Some(path) = path_of(code, file, mark) else { continue };
                // `[HttpGet] [Route("open")]`.
                let paths = if path.is_empty() && !own.is_empty() { own.clone() } else { vec![Some(path)] };
                for path in paths.into_iter().flatten() {
                    for prefix in of_class.iter().flatten() {
                        let whole = match path.strip_prefix("~/").or(path.strip_prefix('/')) {
                            Some(alone) => alone.to_owned(),
                            None => join(prefix, &path),
                        };
                        // Without any route it is reached by the pattern of the app, which is not read.
                        if whole.trim_matches('/').is_empty() && path.is_empty() && prefix.is_empty() {
                            continue;
                        }
                        let Some(whole) = tokens(&whole, named, action.as_deref(), area.as_deref()) else { continue };
                        give(out, source, mark.at, verb, &whole);
                    }
                }
            }
        }
    }
}

/// `[controller]`, `[action]` and `[area]` in a template.
fn tokens(template: &str, controller: &str, action: Option<&str>, area: Option<&str>) -> Option<String> {
    let mut out = template.to_owned();
    for (token, value) in [("[controller]", Some(controller)), ("[action]", action), ("[area]", area)] {
        if out.contains(token) {
            out = out.replace(token, value?);
        }
    }
    Some(out)
}

/// The marks of each member of a class, not of a class inside it.
fn members<'a>(source: &'a Source, class: &'a Class) -> impl Iterator<Item = &'a [Mark]> {
    source
        .marked
        .iter()
        .filter(move |m| m.next > class.body.0 && m.next < class.body.1 && !source.is_of_class(m))
        .filter(move |m| source.class_at(m.next).is_some_and(|c| c.at == class.at))
        .map(|m| m.marks.as_slice())
}

/// The name of the method behind the marks, without its `Async`.
fn action_name(source: &Source, class: &Class, marks: &[Mark]) -> Option<String> {
    let last = marks.last()?;
    let from = last.args.map_or(last.at, |a| a.1);
    let n = source.calls.partition_point(|c| c.name.0 <= from);
    let method = source.calls.get(n).filter(|c| c.close < class.body.1)?;
    let name = source.name(method);
    Some(name.strip_suffix("Async").unwrap_or(name).to_owned())
}

/// `app.MapGet("/refunds/{id}", …)`, under the prefixes of `MapGroup`.
fn minimal(code: &Code, file: usize, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    if !source.mentions(&["MapGet", "MapPost", "MapPut", "MapDelete", "MapPatch", "MapMethods"]) {
        return;
    }
    for call in &source.calls {
        let Some(way) = source.name(call).strip_prefix("Map") else { continue };
        let args = source.args_of(call);
        let Some(first) = args.first().copied() else { continue };
        let verbs: Vec<String> = match (verb(way), way) {
            (Some(ANY), _) => continue,
            (Some(verb), _) => vec![verb.to_owned()],
            (None, "Methods") => match args.get(1).and_then(|a| code.texts(file, *a)) {
                Some(verbs) => verbs.into_iter().map(|v| v.to_ascii_uppercase()).collect(),
                None => continue,
            },
            _ => continue,
        };
        let Some(path) = code.text(file, first) else { continue };
        let Some(prefix) = group(code, file, call.on, source.slice(call.receiver), call.name.0, 0) else { continue };
        for verb in verbs {
            give(out, source, call.name.0, &verb, &join(&prefix, &path));
        }
    }
}

/// The prefix of what a route is mapped on; `None` when it can't be known.
fn group(code: &Code, file: usize, on: Option<usize>, receiver: &str, at: usize, deep: u8) -> Option<String> {
    let source = &code.sources[file];
    if deep > DEEP {
        return None;
    }
    let made = match on {
        Some(close) => source.call_closing(close)?,
        None => match source.assigned_at(last_word(receiver), at, false) {
            Found::One(value) => match value.1.checked_sub(1).and_then(|end| source.call_closing(end)) {
                Some(call) => call,
                None => return Some(String::new()),
            },
            // `static void Map(RouteGroupBuilder group)`: what it is called with is written elsewhere.
            Found::Nothing => {
                let given = source.is_parameter(last_word(receiver), at) && source.mentions(&["RouteGroupBuilder"]);
                return (!given).then(String::new);
            }
            Found::Unclear => return None,
        },
    };
    let above = |deep| group(code, file, made.on, source.slice(made.receiver), made.name.0, deep);
    if source.name(made) == "MapGroup" {
        let own = code.text(file, *source.args_of(made).first()?)?;
        return Some(join(&above(deep + 1)?, &own));
    }
    // `MapGroup("/x").RequireAuthorization()`; `builder.Build()` ends it.
    if made.on.is_some() { above(deep + 1) } else { Some(String::new()) }
}

// ------------------------------------------------------------------------------------------------
// Spring

/// The verb of a Spring mapping, `ANY` without one.
pub(super) fn mapped(source: &Source, mark: &Mark) -> Option<String> {
    if let Some(way) = mark.name.strip_suffix("Mapping")
        && let Some(verb) = verb(way)
    {
        return (verb != ANY).then(|| verb.to_owned());
    }
    if mark.name != "RequestMapping" {
        return None;
    }
    let args = mark.args.map(|a| source.args(a.0, a.1)).unwrap_or_default();
    let Some(method) = source.named_among(&args, &["method"]) else { return Some(ANY.into()) };
    let written = source.slice(method).trim_matches(['{', '}', '[', ']', ' ']);
    // Several of them: any of these is said by none.
    let one = verb(last_word(written)).filter(|_| !written.contains(','));
    Some(one.unwrap_or(ANY).to_owned())
}

fn spring(code: &Code, file: usize, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    if !source.mentions(&["Mapping"]) {
        return;
    }
    let paths = |mark: &Mark| -> Option<Vec<String>> {
        let args = mark.args.map(|a| source.args(a.0, a.1)).unwrap_or_default();
        match source.positional(&args, 0).or_else(|| source.named_among(&args, &["value", "path"])) {
            Some(path) => code.texts(file, path),
            None => Some(vec![String::new()]),
        }
    };
    for class in &source.classes {
        let marks = source.marks_of(class);
        if !marks.iter().any(|m| matches!(m.name.as_str(), "RestController" | "Controller")) {
            continue;
        }
        let of_class = marks.iter().find(|m| m.name == "RequestMapping");
        let Some(prefixes) = of_class.map_or_else(|| Some(vec![String::new()]), |m| paths(m)) else { continue };
        for marks in members(source, class) {
            for mark in marks {
                let Some(verb) = mapped(source, mark) else { continue };
                let Some(own) = paths(mark) else { continue };
                for prefix in &prefixes {
                    for path in &own {
                        give(out, source, mark.at, &verb, &join(prefix, path));
                    }
                }
            }
        }
    }
}

// ------------------------------------------------------------------------------------------------
// Node

fn nest(code: &Code, file: usize, prefixes: &Prefixes, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    if !source.mentions(&["@nestjs/common"]) {
        return;
    }
    let paths = |mark: &Mark| -> Option<Vec<String>> {
        let args = mark.args.map(|a| source.args(a.0, a.1)).unwrap_or_default();
        let Some(first) = args.first().copied() else { return Some(vec![String::new()]) };
        match source.members(first) {
            Some(members) => match source.named_among(&members, &["path"]) {
                Some(path) => code.texts(file, path),
                None => Some(vec![String::new()]),
            },
            None => code.texts(file, first),
        }
    };
    // The one app above this file.
    let near = prefixes.global.iter().filter(|(folder, _)| source.path.starts_with(folder.as_str()));
    let Some(global) = near.max_by_key(|(f, _)| f.len()).map_or(Some(String::new()), |(_, p)| p.clone()) else {
        return;
    };
    for class in &source.classes {
        let marks = source.marks_of(class);
        let Some(controller) = marks.iter().find(|m| m.name == "Controller") else { continue };
        let Some(of_class) = paths(controller) else { continue };
        for marks in members(source, class) {
            for mark in marks {
                let Some(verb) = verb(&mark.name).filter(|_| mark.name.starts_with(char::is_uppercase)) else {
                    continue;
                };
                for path in paths(mark).unwrap_or_default() {
                    for prefix in &of_class {
                        give(out, source, mark.at, verb, &join(&join(&global, prefix), &path));
                    }
                }
            }
        }
    }
}

const SERVERS: &[&str] =
    &["express", "fastify", "koa", "@koa/router", "koa-router", "hono", "express-promise-router", "@hapi/hapi"];

fn is_server(source: &Source) -> bool {
    SERVERS.iter().any(|s| source.mentions(&[&format!("'{s}'"), &format!("\"{s}\"")]))
}

/// Whether a value is an app or a router.
fn makes_router(value: &str) -> bool {
    let made = value.trim_start_matches("new ").trim_start_matches("await ");
    let made = made.split(['(', '<']).next().unwrap_or(made).trim();
    value.contains('(')
        && matches!(
            made,
            "express"
                | "express.Router"
                | "Router"
                | "fastify"
                | "Fastify"
                | "Hono"
                | "KoaRouter"
                | "Koa.Router"
                | "PromiseRouter"
                | "FastAPI"
                | "APIRouter"
                | "Flask"
                | "Blueprint"
                | "fastapi.FastAPI"
                | "fastapi.APIRouter"
                | "flask.Flask"
                | "flask.Blueprint"
        )
}

fn is_router(source: &Source, name: &str) -> bool {
    let made = source.assigned.get(name).is_some_and(|all| all.iter().any(|a| makes_router(source.slice(a.value))));
    // A plugin of Fastify gets its app: `async function routes(fastify, opts)`.
    made || (source.lang == Lang::Script && matches!(name, "fastify" | "app" | "router") && is_server(source))
}

/// Every place where one router is put into another, and Nest's prefix for all.
pub(super) fn prefixes(code: &Code) -> Prefixes {
    let mut out = Prefixes::default();
    let modules = Modules::new(code);
    for (file, source) in code.sources.iter().enumerate() {
        if !matches!(source.lang, Lang::Script | Lang::Python) {
            continue;
        }
        for call in &source.calls {
            let args = source.args_of(call);
            let parent = (file, source.receiver(call).to_owned());
            let mut given = true;
            let (child, prefix) = match source.name(call) {
                "setGlobalPrefix" => {
                    let folder = source.path.rsplit_once('/').map_or(String::new(), |(f, _)| format!("{f}/"));
                    out.global.push((folder, args.first().and_then(|a| code.text(file, *a))));
                    continue;
                }
                "use" | "route" if source.lang == Lang::Script && is_router(source, &parent.1) => match args.as_slice()
                {
                    [only] if source.name(call) == "use" => (*only, Some(String::new())),
                    // `use("/api", auth, router)`.
                    [path, .., last] => (*last, code.text(file, *path)),
                    _ => continue,
                },
                "register" if source.lang == Lang::Script && is_router(source, &parent.1) => {
                    let Some(first) = args.first().copied() else { continue };
                    let options = args.get(1).and_then(|a| source.members(*a)).unwrap_or_default();
                    let prefix = source.named_among(&options, &["prefix"]);
                    (first, prefix.map_or(Some(String::new()), |p| code.text(file, p)))
                }
                "include_router" | "register_blueprint" if source.lang == Lang::Python => {
                    let Some(first) = source.positional(&args, 0) else { continue };
                    let prefix = source.named_among(&args, &["prefix", "url_prefix"]);
                    given = prefix.is_some();
                    (first, prefix.map_or(Some(String::new()), |p| code.text(file, p)))
                }
                "mount" if source.lang == Lang::Python => {
                    let (Some(path), Some(app)) = (args.first(), source.positional(&args, 1)) else { continue };
                    (app, code.text(file, *path))
                }
                _ => continue,
            };
            // `router.routes()` of Koa, `require("./refunds")` in its place.
            let written = source.slice(child).trim_end_matches(".routes()").to_owned();
            for child in modules.router(code, file, &written, child) {
                out.mounts.entry(child).or_default().push(Mount {
                    parent: parent.clone(),
                    prefix: prefix.clone(),
                    given,
                });
            }
        }
    }
    out
}

/// Finds the file behind an import, by the path it is written with.
struct Modules {
    by_path: HashMap<String, usize>,
}

impl Modules {
    fn new(code: &Code) -> Self {
        let mut by_path = HashMap::new();
        for (file, source) in code.sources.iter().enumerate() {
            let bare = source.path.rsplit_once('.').map_or(source.path.as_str(), |(p, _)| p);
            by_path.insert(bare.to_owned(), file);
            for index in ["/index", "/__init__"] {
                if let Some(folder) = bare.strip_suffix(index) {
                    by_path.entry(folder.to_owned()).or_insert(file);
                }
            }
        }
        Self { by_path }
    }

    /// The file a relative import of TypeScript or JavaScript names.
    fn beside(&self, from: &str, named: &str) -> Option<usize> {
        if !named.starts_with('.') {
            return None;
        }
        let mut parts: Vec<&str> = from.split('/').collect();
        parts.pop();
        for part in named.split('/') {
            match part {
                "." | "" => {}
                ".." => drop(parts.pop()?),
                other => parts.push(other),
            }
        }
        let path = parts.join("/");
        let end = path.rsplit_once('.').filter(|(_, e)| matches!(*e, "js" | "ts" | "mjs" | "cjs" | "mts" | "cts"));
        self.by_path.get(&path).or_else(|| self.by_path.get(end?.0)).copied()
    }

    /// The file a dotted module of Python is, at whatever folder it begins.
    fn dotted(&self, from: &str, module: &str) -> Option<usize> {
        let dots = module.len() - module.trim_start_matches('.').len();
        let path = module.trim_start_matches('.').replace('.', "/");
        if dots > 0 {
            let mut parts: Vec<&str> = from.split('/').collect();
            for _ in 0..dots {
                parts.pop()?;
            }
            parts.extend(path.split('/').filter(|p| !p.is_empty()));
            return self.by_path.get(&parts.join("/")).copied();
        }
        if let Some(file) = self.by_path.get(&path) {
            return Some(*file);
        }
        let end = format!("/{path}");
        let mut found = self.by_path.iter().filter(|(p, _)| p.ends_with(&end));
        let one = found.next()?;
        found.next().is_none().then_some(*one.1)
    }

    /// The router an argument is: one of this file, or the one of the file it is imported from.
    fn router(&self, code: &Code, file: usize, written: &str, span: Span) -> Vec<(usize, String)> {
        let source = &code.sources[file];
        if is_made_here(source, written) {
            return vec![(file, written.to_owned())];
        }
        let found = if source.lang == Lang::Script {
            let text = |name: &str| import_of(source, name).and_then(|module| self.beside(&source.path, &module));
            let other = if written.starts_with("require") {
                source.literals_in(span).first().and_then(|l| l.text()).and_then(|m| self.beside(&source.path, &m))
            } else {
                text(written.split('.').next().unwrap_or(written))
            };
            other.map(|f| (f, None))
        } else {
            self.python_router(source, written)
        };
        let Some((other, name)) = found else { return Vec::new() };
        // All routers of that file, unless it says which: one file has one, as a rule.
        let there = &code.sources[other];
        let mut routers: Vec<String> = match name {
            Some(name) => vec![name],
            None => there
                .assigned
                .iter()
                .filter(|(_, a)| a.iter().any(|a| makes_router(there.slice(a.value))))
                .map(|(n, _)| n.clone())
                .collect(),
        };
        if routers.is_empty() {
            // A plugin: its routes are on what it is given.
            routers = ["fastify", "app", "router"].map(str::to_owned).to_vec();
        } else if routers.len() > 1 {
            let named = last_word(written).to_owned();
            // Two routers and none of that name: which is mounted can't be told.
            routers.retain(|r| *r == named);
        }
        routers.into_iter().map(|r| (other, r)).collect()
    }

    /// `items.router` after `from app.routers import items`, `router` after `from .items import router`.
    fn python_router(&self, source: &Source, written: &str) -> Option<(usize, Option<String>)> {
        let (head, rest) = written.split_once('.').map_or((written, None), |(h, r)| (h, Some(r)));
        for line in source.code.lines().map(str::trim) {
            if let Some((module, names)) = line.strip_prefix("from ").and_then(|l| l.split_once(" import ")) {
                for part in names.trim_matches(['(', ')']).split(',') {
                    let (name, alias) = part
                        .trim()
                        .split_once(" as ")
                        .map_or((part.trim(), part.trim()), |(n, a)| (n.trim(), a.trim()));
                    if alias != head {
                        continue;
                    }
                    let module = module.trim();
                    return match rest {
                        // `from . import items` has nothing between the dots and the name.
                        Some(rest) => {
                            let dot = if module.ends_with('.') { "" } else { "." };
                            Some((
                                self.dotted(&source.path, &format!("{module}{dot}{name}"))?,
                                Some(last_word(rest).to_owned()),
                            ))
                        }
                        None => Some((self.dotted(&source.path, module)?, Some(name.to_owned()))),
                    };
                }
            } else if let Some(module) = line.strip_prefix("import ")
                && let Some((path, name)) = written.rsplit_once('.')
                && path == module.trim()
            {
                return Some((self.dotted(&source.path, path)?, Some(name.to_owned())));
            }
        }
        None
    }
}

fn is_made_here(source: &Source, name: &str) -> bool {
    source.assigned.get(name).is_some_and(|all| all.iter().any(|a| makes_router(source.slice(a.value))))
}

/// The module a name of a script comes from.
fn import_of(source: &Source, name: &str) -> Option<String> {
    let mut at = 0;
    for line in source.code.split_inclusive('\n') {
        let start = at;
        at += line.len();
        let brings = line.trim_start().starts_with("import") || line.contains("require(");
        if !brings || !super::source::has_word(line, name) {
            continue;
        }
        return source.literals_in((start, at)).last().and_then(|l| l.text());
    }
    None
}

/// Every prefix a router is reached under, its own not included. A router nobody mounts is an app.
fn ways(
    prefixes: &Prefixes,
    of: &(usize, String),
    own: &dyn Fn(&(usize, String)) -> Option<String>,
    deep: u8,
) -> Vec<String> {
    let Some(mounts) = prefixes.mounts.get(of) else { return vec![String::new()] };
    if deep > DEEP {
        return Vec::new();
    }
    let mut out = Vec::new();
    for mount in mounts {
        if out.len() >= WAYS {
            break;
        }
        let (Some(prefix), Some(of_parent)) = (&mount.prefix, own(&mount.parent)) else { continue };
        if mount.parent == *of {
            continue;
        }
        for above in ways(prefixes, &mount.parent, own, deep + 1) {
            if out.len() < WAYS {
                out.push(join(&join(&above, &of_parent), prefix));
            }
        }
    }
    out
}

/// The prefix a router is made with: `new Router({ prefix })`, `APIRouter(prefix=…)`.
fn own_prefix(code: &Code, (file, name): &(usize, String)) -> Option<String> {
    let source = &code.sources[*file];
    let Some(all) = source.assigned.get(name) else { return Some(String::new()) };
    let Some(call) = all.iter().find_map(|a| source.call_closing(a.value.1.checked_sub(1)?)) else {
        return Some(String::new());
    };
    let mut args = source.args_of(call);
    if source.lang == Lang::Script {
        args = args.first().and_then(|a| source.members(*a)).unwrap_or_default();
    }
    match source.named_among(&args, &["prefix", "url_prefix"]) {
        Some(prefix) => code.text(*file, prefix),
        None => Some(String::new()),
    }
}

/// The routes of Express, Fastify, Koa and Hono.
fn routers(code: &Code, file: usize, prefixes: &Prefixes, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    if !is_server(source) {
        return;
    }
    let own = |of: &(usize, String)| own_prefix(code, of);
    let mut known: HashMap<String, Vec<String>> = HashMap::new();
    for call in &source.calls {
        let name = source.name(call);
        let args = source.args_of(call);
        let Some(first) = args.first().copied() else { continue };
        // `router.route("/x").get(…).post(…)`: back to what it is made on.
        let mut root = call;
        let mut path = None;
        while let Some(before) = root.on.and_then(|on| source.call_closing(on)) {
            root = before;
            if source.name(root) == "route" && path.is_none() {
                path = source.args_of(root).first().copied();
            }
        }
        let receiver = source.receiver(root).to_owned();
        if receiver.is_empty() || !is_router(source, &receiver) {
            continue;
        }
        // Fastify's `route({ method: "GET", url: "/x" })`.
        let (verbs, path) = if name == "route" {
            let Some(members) = source.members(first) else { continue };
            let Some(path) = source.named_among(&members, &["url", "path"]) else { continue };
            let Some(verbs) = source.named_among(&members, &["method"]).and_then(|m| code.texts(file, m)) else {
                continue;
            };
            (verbs, path)
        } else {
            let Some(verb) = verb(name).filter(|_| name.chars().all(|c| c.is_ascii_lowercase())) else { continue };
            // `app.get("setting")` of Express has no handler.
            if path.is_none() && args.len() < 2 {
                continue;
            }
            (vec![verb.to_owned()], path.unwrap_or(first))
        };
        let Some(paths) = code.texts(file, path) else { continue };
        let of = (file, receiver);
        let Some(mine) = own(&of) else { continue };
        let above = known.entry(of.1.clone()).or_insert_with(|| ways(prefixes, &of, &own, 0));
        for prefix in above.iter() {
            for path in &paths {
                for verb in &verbs {
                    let verb = if verb == "*" { ANY.to_owned() } else { verb.to_ascii_uppercase() };
                    give(out, source, call.name.0, &verb, &join(&join(prefix, &mine), path));
                }
            }
        }
    }
}

/// A server without a library: `req.method === "POST" && url.pathname === "/refunds"`, and a table of
/// `{ method: "GET", path: "/refunds/:id" }`.
fn bare_node(source: &Source, out: &mut Gathered<'_>) {
    if !source.mentions(&["createServer"]) {
        return;
    }
    let mut at = 0;
    // One condition is on one line, or on two that `&&` joins.
    for line in source.code.split_inclusive('\n') {
        let start = at;
        at += line.len();
        let compared = |names: &[&str]| -> Option<String> {
            source.literals_in((start, start + line.len())).iter().find_map(|l| {
                let before = source.code[start..l.start].trim_end();
                let before = before.strip_suffix("===").or_else(|| before.strip_suffix("=="))?;
                if before.ends_with('!') {
                    return None;
                }
                names.contains(&last_word(before)).then(|| l.text()).flatten()
            })
        };
        // `||` says one of several.
        if line.contains("||") {
            continue;
        }
        let (Some(method), Some(path)) = (compared(&["method"]), compared(&["url", "pathname", "path"])) else {
            continue;
        };
        if let Some(verb) = verb(&method).filter(|_| path.starts_with('/')) {
            give(out, source, start + line.len() - line.trim_start().len(), verb, &path);
        }
    }
    for literal in source.literals_in((0, source.code.len())) {
        let before = source.code[..literal.start].trim_end();
        let Some(before) = before.strip_suffix(':').map(str::trim_end) else { continue };
        if last_word(before) != "method" || !before.ends_with("method") {
            continue;
        }
        let from = before.len() - "method".len();
        let Some(open) = source.code[..from].rfind('{') else { continue };
        let Some(members) = source.object_at(open) else { continue };
        let path = source.named_among(&members, &["path", "url", "pathname"]).and_then(|p| source.string(p));
        let verb = literal.text().as_deref().and_then(verb);
        if let (Some(verb), Some(path)) = (verb, path.filter(|p| p.starts_with('/'))) {
            give(out, source, open, verb, &path);
        }
    }
}

// ------------------------------------------------------------------------------------------------
// Flask and FastAPI

fn decorated(code: &Code, file: usize, prefixes: &Prefixes, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    if !source.mentions(&["flask", "fastapi"]) {
        return;
    }
    let own = |of: &(usize, String)| own_prefix(code, of);
    for mark in source.marked.iter().flat_map(|m| &m.marks) {
        let receiver = last_word(&mark.receiver);
        if receiver.is_empty() || !is_made_here(source, receiver) {
            continue;
        }
        let args = mark.args.map(|a| source.args(a.0, a.1)).unwrap_or_default();
        let verbs = match mark.name.as_str() {
            "route" | "api_route" => match source.named_among(&args, &["methods"]) {
                Some(methods) => code.texts(file, methods),
                None => Some(vec!["GET".into()]),
            },
            name => verb(name).map(|v| vec![v.to_owned()]),
        };
        let path = source.positional(&args, 0).or_else(|| source.named_among(&args, &["path", "rule"]));
        let (Some(verbs), Some(path)) = (verbs, path.and_then(|p| code.text(file, p))) else { continue };
        let of = (file, receiver.to_owned());
        let Some(mut mine) = own(&of) else { continue };
        // The prefix a blueprint is registered with replaces its own.
        let mut made = source.assigned.get(receiver).into_iter().flatten();
        if made.any(|a| source.slice(a.value).contains("Blueprint")) && !mine.is_empty() {
            let mounts = prefixes.mounts.get(&of).map(Vec::as_slice).unwrap_or_default();
            match (mounts.iter().any(|m| m.given), mounts.iter().all(|m| m.given)) {
                (true, true) => mine.clear(),
                (true, false) => continue,
                _ => {}
            }
        }
        for prefix in ways(prefixes, &of, &own, 0).into_iter().collect::<HashSet<_>>() {
            for verb in &verbs {
                give(out, source, mark.at, &verb.to_ascii_uppercase(), &join(&join(&prefix, &mine), &path));
            }
        }
    }
}

// ------------------------------------------------------------------------------------------------
// Go

/// net/http, gorilla/mux, chi, gin and echo.
fn go(code: &Code, file: usize, out: &mut Gathered<'_>) {
    let source = &code.sources[file];
    let library = source.mentions(&["go-chi/chi", "gin-gonic/gin", "labstack/echo", "gorilla/mux", "gofiber/fiber"]);
    if !library && !source.mentions(&["\"net/http\""]) {
        return;
    }
    for call in &source.calls {
        let name = source.name(call);
        let args = source.args_of(call);
        if args.len() < 2 || source.receiver(call).is_empty() {
            continue;
        }
        let handles = matches!(name, "HandleFunc" | "Handle");
        let own = verb(name).filter(|_| library && source.receiver(call) != "http");
        if !handles && own.is_none() {
            continue;
        }
        let Some(written) = code.text(file, args[0]) else { continue };
        // Go 1.22: `"POST /refunds"`.
        let (said, path) = match written.split_once(' ') {
            Some((said, path)) if verb(said).is_some() => (verb(said), path.trim()),
            _ => (None, written.as_str()),
        };
        // A host in front, or a call that is no route.
        if !path.starts_with('/') {
            continue;
        }
        let mut verbs: Vec<String> = Vec::new();
        if handles {
            // `.Methods("GET", "POST")` of gorilla.
            let next = source.calls.partition_point(|c| c.open <= call.close);
            let methods = source.calls.get(next);
            if let Some(methods) = methods.filter(|c| c.on == Some(call.close) && source.name(c) == "Methods") {
                let all: Option<Vec<String>> =
                    source.args_of(methods).into_iter().map(|a| go_method(source, a)).collect();
                let Some(all) = all else { continue };
                verbs = all;
            }
        }
        if verbs.is_empty() {
            verbs.push(own.or(said).unwrap_or(ANY).to_owned());
        }
        let Some(prefix) = go_group(code, file, source.receiver(call), call.name.0, 0) else { continue };
        for verb in verbs {
            // `/files/` answers everything below it; gin's `*path` is the rest.
            give(out, source, call.name.0, &verb, &join(&prefix, path));
        }
    }
}

fn go_method(source: &Source, span: Span) -> Option<String> {
    let written = source.slice(span).strip_prefix("http.Method").map(str::to_ascii_uppercase);
    written.or_else(|| source.string(span))
}

/// The prefix of `g := r.Group("/api")`, `s := r.PathPrefix("/api").Subrouter()` and
/// `r.Route("/api", func(r chi.Router) { … })`.
fn go_group(code: &Code, file: usize, receiver: &str, at: usize, deep: u8) -> Option<String> {
    let source = &code.sources[file];
    if deep > DEEP {
        return None;
    }
    // The innermost `Route` around it.
    let around = source.calls.iter().filter(|c| source.name(c) == "Route" && c.open < at && at < c.close);
    if let Some(route) = around.max_by_key(|c| c.open) {
        let own = code.text(file, *source.args_of(route).first()?)?;
        return Some(join(&go_group(code, file, source.receiver(route), route.name.0, deep + 1)?, &own));
    }
    let made = match source.assigned_at(receiver, at, false) {
        Found::One(value) => value.1.checked_sub(1).and_then(|end| source.call_closing(end)),
        Found::Nothing if source.is_parameter(receiver, at) => {
            // A group that is handed over has its prefix where it is made.
            return (!source.mentions(&["RouterGroup", "echo.Group"])).then(String::new);
        }
        Found::Nothing => None,
        Found::Unclear => return None,
    };
    let Some(made) = made else { return Some(String::new()) };
    let grouped = match source.name(made) {
        "Group" => made,
        "Subrouter" => source.call_closing(made.on?).filter(|c| source.name(c) == "PathPrefix")?,
        _ => return Some(String::new()),
    };
    let own = code.text(file, *source.args_of(grouped).first()?)?;
    Some(join(&go_group(code, file, source.receiver(grouped), grouped.name.0, deep + 1)?, &own))
}
