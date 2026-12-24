//! `move_file` and `delete_file`: the Project tool window's Move (references updated by the
//! language servers, one undoable step) and Delete (to the Trash, the content kept in Local
//! History). Both stay inside the project and leave Claude Code's own configuration alone.

use crate::Project;
use crate::mcp::tool::{Call, Output, Param, ParamType, Tool, is_agent_configuration};
use ide_core::{FileEdit, FileMove, IdeError, IdeResult};
use serde_json::json;
use std::path::{Path, PathBuf};

pub fn tools() -> Vec<Tool> {
    vec![move_file(), delete_file()]
}

/// Entries of a folder looked at for Claude Code's configuration at most: beyond that the
/// folder is refused rather than walked for ever.
const MAX_SCANNED: usize = 50_000;

/// A file of Claude Code's own configuration inside `dir` (`.claude/settings.json`, hooks,
/// `.mcp.json`), or `Err` when the folder is too big to tell.
fn agent_configuration_in(dir: &Path) -> Result<Option<PathBuf>, ()> {
    let mut stack = vec![dir.to_path_buf()];
    let mut seen = 0usize;
    while let Some(next) = stack.pop() {
        let Ok(entries) = std::fs::read_dir(&next) else { continue };
        for entry in entries.flatten() {
            seen += 1;
            if seen > MAX_SCANNED {
                return Err(());
            }
            let path = entry.path();
            if is_agent_configuration(&path) {
                return Ok(Some(path));
            }
            // Symbolic links are not followed: they lead out of the folder.
            if entry.file_type().is_ok_and(|t| t.is_dir()) {
                stack.push(path);
            }
        }
    }
    Ok(None)
}

/// Refuses a folder holding Claude Code's own configuration, for an agent that works through
/// the IDE (whose edit tools leave that configuration alone, [`Call::check_writable`]).
async fn check_folder(call: &Call, dir: &Path, what: &str) -> IdeResult<()> {
    if !dir.is_dir() || !call.caller_session.as_ref().is_some_and(|c| c.workbench) {
        return Ok(());
    }
    let d = dir.to_path_buf();
    let found = call.host().blocking(move || Ok(agent_configuration_in(&d))).await?;
    match found {
        Ok(None) => Ok(()),
        Ok(Some(config)) => Err(IdeError::invalid(format!(
            "{} holds {}, which configures Claude Code itself: an agent that works through the IDE doesn't {what} \
             it. Ask the user to.",
            call.display(dir),
            call.display(&config)
        ))),
        Err(()) => Err(IdeError::invalid(format!(
            "{} is too big to check for Claude Code's own configuration: {what} smaller folders, or ask the user to.",
            call.display(dir)
        ))),
    }
}

/// Refuses `raw` when it names a symbolic link: the project's paths resolve through links (so
/// none leads out of the project), and a move or delete would then act on what the link points
/// at, not on the link the agent named.
fn refuse_link(call: &Call, raw: &str) -> IdeResult<()> {
    let named = if raw.starts_with("file://") { ide_lsp::uri_to_path(raw) } else { Some(PathBuf::from(raw)) };
    let Some(named) = named else { return Ok(()) };
    let named = crate::mcp::tool::normalize(&if named.is_absolute() { named } else { call.root().join(named) });
    if std::fs::symlink_metadata(&named).is_ok_and(|m| m.file_type().is_symlink()) {
        return Err(IdeError::invalid(format!(
            "{raw} is a symbolic link: move_file and delete_file act on files and folders, not on links. Ask the \
             user to change the link."
        )));
    }
    Ok(())
}

/// Open editors with unsaved changes at `path` or below it.
fn unsaved_under(project: &Project, path: &Path) -> Vec<PathBuf> {
    let docs = &project.documents;
    docs.open_documents()
        .into_iter()
        .filter(|d| docs.is_dirty(*d).unwrap_or(false))
        .filter_map(|d| docs.identity(d).ok().map(|(p, _)| p))
        .filter(|p| p.starts_with(path))
        .collect()
}

fn move_file() -> Tool {
    Tool::new(
        "move_file",
        "Moves or renames a file or folder of the project as the IDE's Move refactoring does: the language servers \
update the references to it (imports, module paths), and the user can undo the whole move in one step. Both paths \
stay inside the project. Use it instead of creating a copy and deleting the original.",
        |call| async move {
            let (from_raw, to_raw) = (call.str("from")?, call.str("to")?);
            refuse_link(&call, &from_raw)?;
            let from = call.resolve_writable(&from_raw).await?;
            if !from.exists() {
                return Err(IdeError::not_found(format!("Not found: {from_raw}")));
            }
            let root = dunce::canonicalize(call.root()).unwrap_or_else(|_| call.root().to_path_buf());
            if from == root {
                return Err(IdeError::invalid("the project root can't be moved"));
            }
            let to = call.resolve_writable(&to_raw).await?;
            if to == from {
                return Err(IdeError::invalid("from and to are the same path: nothing to move"));
            }
            if to.starts_with(&from) {
                return Err(IdeError::invalid(format!("{from_raw} can't be moved into itself")));
            }
            // A change of case only, on a file system that ignores case, finds the file itself.
            if to.exists() && !same_file(&from, &to) {
                return Err(IdeError::new(
                    ide_core::error::ErrorKind::AlreadyExists,
                    format!("Already exists: {to_raw}. Move it away or delete it first"),
                ));
            }
            check_folder(&call, &from, "move").await?;
            let (shown_from, shown_to) = (call.display(&from), call.display(&to));
            call.confirm(&format!("Move {shown_from} to {shown_to}"), None).await?;
            if let Some(parent) = to.parent() {
                std::fs::create_dir_all(parent)?;
            }
            let moves = vec![FileMove { from: from.clone().into(), to: to.clone().into() }];
            let host = call.host();
            let request = crate::mcp::tool::request_id();
            let found =
                crate::ops::refactor::refactor_file_move_edits(&host, call.window(), request, moves.clone()).await?;
            // The editors the reference updates change, and whether the user had left them unsaved.
            let project = call.project().clone();
            let edited: Vec<(PathBuf, bool)> = found
                .edit
                .files
                .iter()
                .filter_map(|f| match f {
                    FileEdit::Edit { path, .. } => Some(path.0.clone()),
                    _ => None,
                })
                .map(|p| {
                    let dirty =
                        project.documents.by_path(&p).is_some_and(|d| project.documents.is_dirty(d).unwrap_or(false));
                    (p, dirty)
                })
                .collect();
            let updated = edited.len();
            let label =
                format!("Move {}", from.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default());
            crate::ops::refactor::refactor_move_files(&host, call.window(), moves.clone(), found.edit, label).await?;
            // Each edited editor where it is now, and its version right after the move.
            let (p, m) = (project.clone(), moves.clone());
            let (edited, versions) = call
                .host()
                .blocking(move || {
                    let moved: Vec<(PathBuf, bool)> = edited
                        .into_iter()
                        .map(|(path, dirty)| (ide_workspace::file_moves::moved_path(&path, &m), dirty))
                        .collect();
                    let versions: Vec<(PathBuf, u32)> = moved
                        .iter()
                        .filter_map(|(path, _)| {
                            let doc = p.documents.by_path(path)?;
                            Some((path.clone(), p.documents.version(doc).ok()?))
                        })
                        .collect();
                    Ok((moved, versions))
                })
                .await?;
            let notes = super::edit::save_agent_edits(&call, &edited, &versions).await;
            let mut out = json!({ "moved": { "from": shown_from, "to": shown_to }, "referencesUpdatedIn": updated });
            if !found.errors.is_empty() {
                out["referencesNotUpdated"] =
                    json!(found.errors.iter().map(|e| format!("{e} failed")).collect::<Vec<_>>());
            }
            if !notes.is_empty() {
                out["notes"] = json!(notes);
            }
            Output::json(out)
        },
    )
    .write()
    .param(Param::required(
        "from",
        ParamType::String,
        "The file or folder to move, absolute or relative to the project root",
    ))
    .param(Param::required(
        "to",
        ParamType::String,
        "Its new path (not the folder to move it into), absolute or relative to the project root",
    ))
}

fn delete_file() -> Tool {
    let mut tool = Tool::new(
        "delete_file",
        "Deletes a file of the project, or a folder with `recursive: true`, as the IDE's Delete does: it goes to \
the Trash and Local History keeps its content, so the user can restore it. A file open with unsaved changes is not \
deleted.",
        |call| async move {
            let raw = call.str("path")?;
            refuse_link(&call, &raw)?;
            let path = call.resolve_writable(&raw).await?;
            if !path.exists() {
                return Err(IdeError::not_found(format!("Not found: {raw}")));
            }
            let root = dunce::canonicalize(call.root()).unwrap_or_else(|_| call.root().to_path_buf());
            if path == root {
                return Err(IdeError::invalid("the project root can't be deleted"));
            }
            if path.is_dir() && !call.flag("recursive", false)? {
                return Err(IdeError::invalid(format!(
                    "{raw} is a folder: pass recursive=true to delete it and everything in it"
                )));
            }
            check_folder(&call, &path, "delete").await?;
            let unsaved = unsaved_under(call.project(), &path);
            if !unsaved.is_empty() {
                let names: Vec<String> = unsaved.iter().map(|p| call.display(p)).collect();
                return Err(IdeError::invalid(format!(
                    "not deleted: the user has unsaved changes in {}",
                    names.join(", ")
                )));
            }
            let shown = call.display(&path);
            call.confirm(&format!("Delete {shown}"), None).await?;
            crate::ops::fs::fs_delete(&call.host(), call.window(), path, None).await?;
            Ok(Output::text(format!("Moved {shown} to the Trash; Local History keeps its content.")))
        },
    )
    .write()
    .param(Param::required(
        "path",
        ParamType::String,
        "The file or folder to delete, absolute or relative to the project root",
    ))
    .param(Param::optional(
        "recursive",
        ParamType::Boolean,
        "Delete a folder and everything in it (default false)",
    ));
    tool.metadata.destructive = true;
    tool
}

/// Whether two paths name one file (a case-only rename on a case-insensitive file system).
fn same_file(a: &Path, b: &Path) -> bool {
    matches!((dunce::canonicalize(a), dunce::canonicalize(b)), (Ok(x), Ok(y)) if x == y)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Host, HostConfig};
    use serde_json::Value;
    use std::sync::Arc;

    struct Fixture {
        host: Arc<Host>,
        root: PathBuf,
        _temp: tempfile::TempDir,
    }

    impl Fixture {
        async fn new() -> Self {
            let temp = tempfile::tempdir().unwrap();
            let base = dunce::canonicalize(temp.path()).unwrap();
            let root = base.join("project");
            std::fs::create_dir_all(root.join("src")).unwrap();
            std::fs::create_dir_all(root.join("tools/.claude/hooks")).unwrap();
            std::fs::write(root.join("src/a.txt"), "a\n").unwrap();
            std::fs::write(root.join("tools/.claude/hooks/pre.sh"), "echo\n").unwrap();
            let host =
                Arc::new(Host::new(HostConfig { local_data_dir: base.join("local"), ..HostConfig::for_test(&base) }));
            host.open_project("main", &root).unwrap();
            host.set_project_trust(&root, true, false).await.unwrap();
            Self { host, root, _temp: temp }
        }

        fn call(&self, tool: &str, args: Value) -> Call {
            Call {
                client: "claude-code".into(),
                caller_session: Some(ide_agent::McpCallerSession {
                    is_automation_session: false,
                    task_automation_id: None,
                    in_scheduled_turn: false,
                    active_automation_id: None,
                    task_id: "t1".into(),
                    title: "t".into(),
                    provider: "Claude Code".into(),
                    branch: None,
                    cwd: self.root.clone(),
                    workbench: true,
                    factory: false,
                }),
                tool: tool.into(),
                host: self.host.clone(),
                root: self.host.project("main").unwrap().root.clone(),
                project: self.host.project("main").unwrap(),
                window: "main".into(),
                args,
                cancel: ide_core::CancellationToken::new(),
                confirm_wait_ms: Default::default(),
            }
        }
    }

    #[test]
    fn claude_codes_configuration_is_found_inside_a_folder() {
        let temp = tempfile::tempdir().unwrap();
        let dir = temp.path();
        std::fs::create_dir_all(dir.join("a/b")).unwrap();
        std::fs::write(dir.join("a/b/main.rs"), "").unwrap();
        assert_eq!(agent_configuration_in(dir), Ok(None));
        std::fs::write(dir.join("a/b/.mcp.json"), "{}").unwrap();
        assert_eq!(agent_configuration_in(dir), Ok(Some(dir.join("a/b/.mcp.json"))));
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn moves_and_deletes_stay_inside_the_project_and_off_claude_codes_configuration() {
        let f = Fixture::new().await;
        let run = |tool: &str, args: Value| {
            let call = f.call(tool, args);
            let handler = tools().into_iter().find(|t| t.metadata.name == tool).unwrap().handler;
            async move { handler(call).await.map(|o| o.0) }
        };
        let outside = run("move_file", json!({ "from": "src/a.txt", "to": "../a.txt" })).await.unwrap_err();
        assert!(outside.message.contains("outside the project"), "{}", outside.message);
        let config = run("move_file", json!({ "from": "tools", "to": "scripts" })).await.unwrap_err();
        assert!(config.message.contains("configures Claude Code itself"), "{}", config.message);
        let hook = run("delete_file", json!({ "path": "tools/.claude/hooks/pre.sh" })).await.unwrap_err();
        assert!(hook.message.contains("configures Claude Code itself"), "{}", hook.message);
        let folder = run("delete_file", json!({ "path": "src" })).await.unwrap_err();
        assert!(folder.message.contains("recursive=true"), "{}", folder.message);
        let root = run("delete_file", json!({ "path": ".", "recursive": true })).await.unwrap_err();
        assert!(root.message.contains("project root"), "{}", root.message);
        assert!(f.root.join("src/a.txt").exists() && f.root.join("tools/.claude/hooks/pre.sh").exists());
        // A link inside the project is not followed to the file it points at, inside or outside.
        #[cfg(unix)]
        {
            std::os::unix::fs::symlink(f.root.join("src/a.txt"), f.root.join("src/link.txt")).unwrap();
            std::os::unix::fs::symlink(f.root.parent().unwrap(), f.root.join("up")).unwrap();
            std::fs::write(f.root.parent().unwrap().join("outside.txt"), "o\n").unwrap();
            for (tool, args) in [
                ("delete_file", json!({ "path": "src/link.txt" })),
                ("move_file", json!({ "from": "src/link.txt", "to": "src/b.txt" })),
                ("delete_file", json!({ "path": "up", "recursive": true })),
                ("delete_file", json!({ "path": "src/../up/outside.txt" })),
            ] {
                let error = run(tool, args.clone()).await.unwrap_err();
                assert!(
                    error.message.contains("symbolic link") || error.message.contains("outside the project"),
                    "{tool} {args}: {}",
                    error.message
                );
            }
            assert!(f.root.join("src/a.txt").exists() && f.root.join("src/link.txt").exists());
            assert!(f.root.parent().unwrap().join("outside.txt").exists());
        }
        f.host.close_project("main");
    }

    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn a_file_with_unsaved_changes_is_not_deleted() {
        let f = Fixture::new().await;
        let project = f.host.project("main").unwrap();
        let doc = project.documents.open(&f.root.join("src/a.txt")).unwrap();
        let change = ide_core::ChangeSet { changes: vec![ide_core::TextChange { from: 0, to: 0, insert: "x".into() }] };
        project.documents.edit(doc.id, doc.version, change).unwrap();
        let handler = delete_file().handler;
        let error = handler(f.call("delete_file", json!({ "path": "src/a.txt" }))).await.err().unwrap();
        assert!(error.message.contains("unsaved changes in src/a.txt"), "{}", error.message);
        assert!(f.root.join("src/a.txt").exists());
        f.host.close_project("main");
    }
}
