//! Gives back the memory .NET keeps in build servers between builds.
//!
//! After a build, MSBuild's reusable worker nodes, the MSBuild server and the C# compiler server
//! (`VBCSCompiler`) stay alive so the next build starts warm: often 1.5 to 2 GB together. An
//! agent that builds and tests in turn keeps them alive all day. Once no build has run for
//! [`QUIET`], `dotnet build-server shutdown` stops them; the next build starts them again, a few
//! seconds slower.

use std::process::Command;
use std::time::{Duration, Instant};

/// How long no build may run before the servers are stopped.
const QUIET: Duration = Duration::from_secs(3 * 60);
/// How often the processes are looked at.
const EVERY: Duration = Duration::from_secs(60);
/// `dotnet run` and `dotnet watch` build first, then keep running the program: they count as a
/// build only while they are this young.
const RUN_BUILDS_FOR: Duration = Duration::from_secs(3 * 60);

/// What one look at the processes found.
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub struct Seen {
    /// Build servers that stay after their build: reusable MSBuild nodes, the MSBuild server and
    /// the compiler server.
    pub servers: usize,
    /// A build is running now, so its servers are in use.
    pub building: bool,
}

/// Reads `ps -axo etime=,command=` output.
pub fn classify(ps: &str) -> Seen {
    let mut seen = Seen::default();
    for line in ps.lines() {
        let line = line.trim_start();
        let Some((etime, command)) = line.split_once(char::is_whitespace) else { continue };
        let Some(age) = parse_etime(etime) else { continue };
        let args: Vec<&str> = command.split_whitespace().collect();
        match process_kind(&args, age) {
            Some(Kind::Server) => seen.servers += 1,
            Some(Kind::Build) => seen.building = true,
            None => {}
        }
    }
    seen
}

enum Kind {
    Server,
    Build,
}

fn process_kind(args: &[&str], age: Duration) -> Option<Kind> {
    let program = basename(args.first()?);
    if program.eq_ignore_ascii_case("VBCSCompiler") || args.iter().any(|a| a.ends_with("VBCSCompiler.dll")) {
        return Some(Kind::Server);
    }
    let msbuild =
        program.eq_ignore_ascii_case("MSBuild") || args.iter().any(|a| basename(a).eq_ignore_ascii_case("MSBuild.dll"));
    if msbuild {
        let node = args.iter().find_map(|a| a.strip_prefix("/nodemode:").or_else(|| a.strip_prefix("-nodemode:")));
        let reused = args.iter().any(|a| a.eq_ignore_ascii_case("/nodeReuse:true"));
        return match node {
            // The MSBuild server, or a worker kept for the next build.
            Some("8") => Some(Kind::Server),
            Some(_) if reused => Some(Kind::Server),
            // A worker of one build only, or MSBuild run as a build itself.
            _ => Some(Kind::Build),
        };
    }
    if !program.eq_ignore_ascii_case("dotnet") {
        return None;
    }
    let verb = args.iter().skip(1).find(|a| !a.starts_with('-'))?;
    match *verb {
        "build" | "test" | "publish" | "pack" | "restore" | "msbuild" | "clean" | "vstest" => Some(Kind::Build),
        "run" | "watch" if age < RUN_BUILDS_FOR => Some(Kind::Build),
        _ => None,
    }
}

fn basename(path: &str) -> &str {
    let name = path.rsplit(['/', '\\']).next().unwrap_or(path);
    name.strip_suffix(".exe").unwrap_or(name)
}

/// `ps` elapsed time: `[[dd-]hh:]mm:ss`.
fn parse_etime(text: &str) -> Option<Duration> {
    let (days, clock) = match text.split_once('-') {
        Some((d, rest)) => (d.parse::<u64>().ok()?, rest),
        None => (0, text),
    };
    let mut secs = 0u64;
    for part in clock.split(':') {
        secs = secs * 60 + part.parse::<u64>().ok()?;
    }
    Some(Duration::from_secs(days * 86_400 + secs))
}

/// Decides, look by look, when the servers have been idle long enough to stop.
#[derive(Debug)]
pub struct Janitor {
    last_build: Instant,
}

impl Janitor {
    pub fn new(now: Instant) -> Self {
        Self { last_build: now }
    }

    /// Whether to stop the servers now.
    pub fn tick(&mut self, now: Instant, seen: Seen) -> bool {
        if seen.building {
            self.last_build = now;
            return false;
        }
        if seen.servers == 0 || now.duration_since(self.last_build) < QUIET {
            return false;
        }
        // Wait another quiet spell before trying again, should some survive.
        self.last_build = now;
        true
    }
}

/// Looks every minute, for as long as the app runs.
#[cfg(unix)]
pub fn start() {
    let spawned = std::thread::Builder::new().name("dotnet-build-servers".into()).spawn(|| {
        let mut janitor = Janitor::new(Instant::now());
        loop {
            std::thread::sleep(EVERY);
            let Some(ps) = list_processes() else { continue };
            let seen = classify(&ps);
            if janitor.tick(Instant::now(), seen) {
                shutdown(seen.servers);
            }
        }
    });
    if let Err(error) = spawned {
        tracing::warn!(%error, "cannot watch .NET build servers");
    }
}

#[cfg(not(unix))]
pub fn start() {}

#[cfg(unix)]
fn list_processes() -> Option<String> {
    let out = Command::new("ps").args(["-axo", "etime=,command="]).output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).into_owned())
}

fn shutdown(servers: usize) {
    let mut cmd = Command::new("dotnet");
    cmd.args(["build-server", "shutdown"]);
    ide_core::process::prepare(&mut cmd);
    if let Some(home) = dirs::home_dir() {
        cmd.current_dir(home);
    }
    match cmd.output() {
        Ok(out) if out.status.success() => tracing::info!(servers, "stopped idle .NET build servers"),
        Ok(out) => {
            tracing::warn!(status = %out.status, stderr = %String::from_utf8_lossy(&out.stderr), "dotnet build-server shutdown failed")
        }
        Err(error) => tracing::debug!(%error, "cannot run dotnet build-server shutdown"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SDK: &str = "/usr/local/share/dotnet/sdk/11.0.100";

    #[test]
    fn kept_servers_are_counted_and_a_build_is_seen() {
        let ps = format!(
            "01:42:03 {SDK}/MSBuild /nologo /nodemode:8\n\
             28:13 {SDK}/MSBuild /noautoresponse /nologo /nodemode:1 /nodeReuse:true /low:false\n\
             10:27 {SDK}/Roslyn/bincore/VBCSCompiler -pipename:abc\n"
        );
        assert_eq!(classify(&ps), Seen { servers: 3, building: false });
        let building = format!("{ps}00:04 dotnet test --no-build --filter X\n");
        assert_eq!(classify(&building), Seen { servers: 3, building: true });
    }

    #[test]
    fn a_worker_of_one_build_and_an_msbuild_client_are_builds() {
        let ps = format!(
            "00:10 /usr/local/share/dotnet/dotnet {SDK}/MSBuild.dll /noautoresponse /nologo /nodemode:1 /nodeReuse:false\n\
             00:02 /usr/local/share/dotnet/dotnet exec {SDK}/MSBuild.dll -restore App.csproj\n"
        );
        assert_eq!(classify(&ps), Seen { servers: 0, building: true });
    }

    #[test]
    fn a_running_program_and_roslyn_are_neither() {
        let ps = "1-02:00:00 dotnet run --project Api\n\
                  05:00 dotnet watch run\n\
                  27:08 /Users/me/tools/roslyn/Microsoft.CodeAnalysis.LanguageServer --stdio\n\
                  27:00 dotnet /Users/me/tools/roslyn/Microsoft.CodeAnalysis.Workspaces.MSBuild.BuildHost.dll\n\
                  04:35 /usr/local/share/dotnet/dotnet exec --runtimeconfig x.json testhost.dll\n";
        assert_eq!(classify(ps), Seen::default());
        // Young, `dotnet run` is still building.
        assert!(classify("00:30 dotnet run --project Api\n").building);
    }

    #[test]
    fn elapsed_times_parse() {
        assert_eq!(parse_etime("04:35"), Some(Duration::from_secs(275)));
        assert_eq!(parse_etime("01:42:03"), Some(Duration::from_secs(6123)));
        assert_eq!(parse_etime("2-00:00:01"), Some(Duration::from_secs(172_801)));
        assert_eq!(parse_etime("ELAPSED"), None);
    }

    #[test]
    fn servers_stop_only_after_a_quiet_spell_without_builds() {
        let start = Instant::now();
        let mut janitor = Janitor::new(start);
        let idle = Seen { servers: 3, building: false };
        let at = |minutes: u64| start + Duration::from_secs(minutes * 60);
        assert!(!janitor.tick(at(1), idle));
        assert!(!janitor.tick(at(2), Seen { servers: 3, building: true }));
        assert!(!janitor.tick(at(4), idle), "a build two minutes ago");
        assert!(janitor.tick(at(5), idle));
        assert!(!janitor.tick(at(6), idle), "not again right away");
        assert!(!janitor.tick(at(20), Seen::default()), "nothing to stop");
    }
}
