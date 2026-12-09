#!/bin/bash
# Moves the dogfood (release) app's settings and data between Macs. The data never goes in git:
# it holds agent sessions, the built-in browser's cookies and per-machine paths.
#
#   scripts/dogfood-data.sh export [file.tar.gz]   on the Mac it comes from (the app may stay open)
#   scripts/dogfood-data.sh import  file.tar.gz    on the new Mac, with the app closed
#
# Left out, as the app rebuilds them: the code index, caches, and state of the running app
# (its MCP server session, automation locks). Keychain items (Git, SSH, database passwords)
# don't move: sign in again.
set -euo pipefail

ID="ai.l0ng.openidea"
SUPPORT="$HOME/Library/Application Support/$ID"
WEBKIT="$HOME/Library/WebKit"

export_data() {
  local out="${1:-$HOME/Desktop/openidea-data.tar.gz}"
  [ -d "$SUPPORT" ] || { echo "No OpenIDEA data at $SUPPORT." >&2; exit 1; }
  local stage
  stage="$(mktemp -d)"
  trap 'rm -rf "$stage"' RETURN
  mkdir -p "$stage/data/Application Support" "$stage/data/WebKit" "$stage/data/Preferences"
  rsync -a --exclude 'index/' --exclude 'cache/' --exclude 'mcp/sessions/' --exclude '*.lock' \
    --exclude 'automations/owners/' "$SUPPORT" "$stage/data/Application Support/"
  for d in "$WEBKIT/$ID" "$WEBKIT/openidea"; do
    [ -d "$d" ] && rsync -a "$d" "$stage/data/WebKit/"
  done
  defaults export "$ID" "$stage/data/Preferences/$ID.plist" 2>/dev/null || true
  echo "$HOME" >"$stage/data/source-home.txt"
  tar -C "$stage" -czf "$out" data
  echo "Wrote $out ($(du -h "$out" | cut -f1)). Copy it to the other Mac; keep it private."
}

import_data() {
  local in="${1:?Usage: dogfood-data.sh import file.tar.gz}"
  [ -f "$in" ] || { echo "No file at $in." >&2; exit 1; }
  if pgrep -f "openidea_dogfood.app/Contents/MacOS/openidea" >/dev/null || pgrep -f "OpenIDEA.app/Contents/MacOS/" >/dev/null; then
    echo "Quit OpenIDEA first: it rewrites its settings when it quits." >&2
    exit 1
  fi
  # Anything already here is kept aside, not overwritten.
  local backup
  backup="$HOME/OpenIDEA-backup-$(date +%Y%m%d-%H%M%S)"
  # Application Support and WebKit both hold a folder named after the app: keep them apart.
  for d in "$SUPPORT" "$WEBKIT/$ID" "$WEBKIT/openidea"; do
    if [ -e "$d" ]; then
      case "$d" in "$WEBKIT"/*) dest="$backup/WebKit" ;; *) dest="$backup" ;; esac
      mkdir -p "$dest"
      mv "$d" "$dest/"
    fi
  done
  [ -d "$backup" ] && echo "What was here before is in $backup"

  local tmp
  tmp="$(mktemp -d)"
  trap 'rm -rf "$tmp"' RETURN
  tar -C "$tmp" -xzf "$in"
  mkdir -p "$HOME/Library/Application Support" "$WEBKIT"
  ditto "$tmp/data/Application Support/$ID" "$SUPPORT"
  # Unpacking a downloaded archive quarantines every file; macOS then kills the tools when they start.
  [ -d "$SUPPORT/tools" ] && xattr -dr com.apple.quarantine "$SUPPORT/tools"
  for d in "$ID" openidea; do
    [ -d "$tmp/data/WebKit/$d" ] && ditto "$tmp/data/WebKit/$d" "$WEBKIT/$d"
  done
  [ -f "$tmp/data/Preferences/$ID.plist" ] && defaults import "$ID" "$tmp/data/Preferences/$ID.plist"

  # Another user name: the project lists and the launchers of downloaded tools
  # (tools/*/bin) point at the old home folder.
  local old_home
  old_home="$(cat "$tmp/data/source-home.txt")"
  if [ "$old_home" != "$HOME" ]; then
    echo "Pointing project and tool paths at $HOME instead of $old_home"
    for f in recent.json project-trust.json window-groups.json settings.toml "$SUPPORT"/tools/*/bin/*; do
      [ "${f#/}" = "$f" ] && f="$SUPPORT/$f"
      [ -f "$f" ] && ! [ -L "$f" ] && grep -qsIF "$old_home" "$f" &&
        OLD="$old_home" NEW="$HOME" perl -pi -e 's/\Q$ENV{OLD}\E/$ENV{NEW}/g' "$f"
    done
  fi
  echo "Imported. Open OpenIDEA."
}

case "${1:-}" in
  export) shift; export_data "$@" ;;
  import) shift; import_data "$@" ;;
  *) sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 1 ;;
esac
