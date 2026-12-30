#!/bin/bash
# OpenIDEA dogfood. Run from the project directory with the project filename and target framework.
set -euo pipefail

fail() { printf '%s\n' "$*" >&2; exit 1; }
[[ $# == 3 && ( $1 == run || $1 == publish ) ]] || fail "Expected run or publish, a .NET project and a framework."
mode=$1
project=$2
tfm=$3
[[ $project != */* && -f ./$project && $tfm =~ ^net[0-9]+\.[0-9]+(-windows[0-9.]*)?$ ]] || fail "Invalid project or target framework."
resources=$(cd "$(dirname "$0")" && pwd -P)
export PATH="$PATH:/usr/local/share/dotnet:/usr/local/bin:/opt/homebrew/bin:$HOME/.dotnet"
command -v dotnet >/dev/null || fail "Install the .NET SDK required by this project."
stage=
cleanup() {
    if [[ -n $stage ]]; then /bin/rm -rf "$stage"; fi
}
trap cleanup EXIT

if [[ $mode == run ]]; then
    if [[ -f $resources/environment.sh || -f $resources/wine.tar.gz || -f $resources/wine.sha256 ]]; then
        [[ -f $resources/environment.sh && -f $resources/wine.tar.gz && -f $resources/wine.sha256 ]] ||
            fail "Incomplete bundled Windows resources. Reinstall OpenIDEA dogfood."
        source "$resources/environment.sh"
        configure_windows
    else
        wine=$(command -v wine) || fail "Install Wine or use the dogfood build with bundled Wine."
    fi
fi

base="$PWD/bin/OpenIDEA/${project%.*}/$tfm/win-x64"
mkdir -p "$base"
stage=$(mktemp -d "$base/.build.XXXXXXXX")
output="$stage/$mode"
echo "Publishing $project ($tfm) for Windows x64…"
props=(-p:EnableWindowsTargeting=true -p:PublishSingleFile=true -p:IncludeNativeLibrariesForSelfExtract=true -p:DebugType=embedded)
dotnet publish "./$project" -c Release -f "$tfm" -r win-x64 --self-contained true \
    "${props[@]}" --output "$output/app"
# Resolve the MSBuild assembly name, which can differ from the project file or a bundled helper.
assembly=$(dotnet msbuild "./$project" -nologo -getProperty:AssemblyName \
    -p:Configuration=Release -p:TargetFramework="$tfm" -p:RuntimeIdentifier=win-x64 -p:SelfContained=true "${props[@]}")
[[ -n $assembly && $assembly != */* && $assembly != *$'\n'* ]] || fail "Could not resolve the Windows assembly name."
exe="$assembly.exe"
[[ -f $output/app/$exe && ! -L $output/app/$exe ]] || fail "Publish did not produce $exe."
/usr/bin/file -b "$output/app/$exe" | grep -Eq 'PE32\+ executable .*x86-64' || fail "Expected a Windows x64 executable."
# Keep sidecar content and libraries. Omit external debug symbols from release packages.
if [[ $mode == publish ]]; then
    ( cd "$output/app" && /usr/bin/zip -qr "$output/Windows-x64.zip" . -x '*.pdb' )
    /usr/bin/unzip -tq "$output/Windows-x64.zip"
    ( cd "$output" && /usr/bin/shasum -a 256 Windows-x64.zip > Windows-x64.zip.sha256 )
fi

# Only replace generated output. Keep package and live test builds separate.
dest="$base/$mode"
if [[ -e $dest || -L $dest ]]; then
    [[ ! -L $dest && -f $dest/.openidea-windows ]] || fail "Refusing to overwrite an unrelated folder at $dest."
fi
touch "$output/.openidea-windows"
if [[ -d $dest ]]; then mv "$dest" "$stage/previous"; fi
if ! mv -n "$output" "$base/" || [[ -d $output ]]; then
    if [[ -d $stage/previous && ! -e $dest ]]; then mv "$stage/previous" "$dest"; fi
    fail "Could not install the new build."
fi
cleanup
stage=
echo "Windows executable  $dest/app/$exe"
if [[ $mode == publish ]]; then
    echo "Release package  $dest/Windows-x64.zip"
    cat "$dest/Windows-x64.zip.sha256"
else
    cd "$dest/app"
    export WINEDEBUG="${WINEDEBUG:--all,err+all}"
    exec "$wine" "$PWD/$exe"
fi
