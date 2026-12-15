//! What hover shows of a C# documentation comment, against the real `dotnet` and the Roslyn language
//! server, installed as Settings does (network). Ignored by default:
//! `cargo test -p ide-host --test integration roslyn_hover_docs -- --ignored`; skipped without a .NET SDK.

use crate::common;

use ide_core::{Pos, RequestId};
use ide_host::{Host, HostConfig, ops};
use std::process::Command;
use std::sync::Arc;
use std::time::{Duration, Instant};

const WINDOW: &str = "main";

const SOURCE: &str = r#"public class Page<T> { public T? Data; }
public class Svc
{
    /// <summary>Returns <see cref="Page{T}.Data"/> (default <paramref name="id"/>, oldest first).</summary>
    /// <remarks><list type="bullet"><item>One</item></list><code>
    /// Get(1);
    /// </code></remarks>
    /// <returns>The <c>id</c> (or <see langword="null"/>).</returns>
    /// <exception cref="System.IO.IOException">When it fails.</exception>
    public int? Get(int id) => id;
}
"#;

#[tokio::test(flavor = "multi_thread", worker_threads = 4)]
#[ignore = "installs roslyn-language-server and needs the .NET SDK"]
async fn csharp_hover_documentation_reads_as_written() {
    if !Command::new("dotnet").arg("--version").output().is_ok_and(|o| o.status.success()) {
        return;
    }
    let tmp = tempfile::tempdir().unwrap();
    let base = dunce::canonicalize(tmp.path()).unwrap();
    let root = base.join("app");
    std::fs::create_dir_all(&root).unwrap();
    std::fs::write(
        root.join("App.csproj"),
        "<Project Sdk=\"Microsoft.NET.Sdk\"><PropertyGroup><TargetFramework>net10.0</TargetFramework>\
         <Nullable>enable</Nullable></PropertyGroup></Project>\n",
    )
    .unwrap();
    std::fs::write(root.join("Docs.cs"), SOURCE).unwrap();
    let restore = Command::new("dotnet").arg("restore").current_dir(&root).output().unwrap();
    assert!(restore.status.success(), "{}", String::from_utf8_lossy(&restore.stdout));

    let tools = base.join("tools");
    let languages = ide_language::LanguageRegistry::load(None).unwrap().all();
    ide_tools::Tools::new(&tools).install("roslyn-language-server", &languages, &Default::default(), &|_| {}).unwrap();
    ide_tools::extend_process_path(&tools);

    let host = Arc::new(Host::new(HostConfig { ..common::host_config(&base.join("host")) }));
    host.set_project_trust(&root, true, false).await.unwrap();
    host.open_project(WINDOW, &root).unwrap();
    let doc = ops::doc::doc_open(&host, WINDOW, root.join("Docs.cs")).await.unwrap().id;
    let line = SOURCE.lines().position(|l| l.contains("Get(int id)")).unwrap() as u32;
    let start = Instant::now();
    let hover = loop {
        let hover = ops::lsp::lsp_hover(&host, WINDOW, RequestId(1), doc, Pos::new(line, 16)).await;
        // Before the project is loaded, the references don't resolve.
        if let Ok(Some(h)) = hover
            && h.contents.value.contains("Page<T>")
        {
            break h.contents.value;
        }
        assert!(start.elapsed() < Duration::from_secs(180), "the C# server did not start");
        tokio::time::sleep(Duration::from_millis(500)).await;
    };
    let docs = hover.split_once("```\n").unwrap().1;
    let lines = docs.lines().map(str::trim_end).collect::<Vec<_>>().join("\n");
    assert_eq!(
        lines.trim(),
        "Returns `Page<T>.Data` (default `id`, oldest first).\n\n- One\n\n```csharp\nGet(1);\n```\n\n\
         **Returns:**\nThe `id` (or `null`).\n\n**Exceptions:**\n- `System.IO.IOException`"
    );
    host.shutdown().await;
}
