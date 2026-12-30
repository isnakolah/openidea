#!/bin/bash
# Used by publish.sh and directly from a terminal. All paths are relative to this bundle or HOME.
set -euo pipefail
windows_error() { printf '%s\n' "$*" >&2; exit 1; }

prepare_windows() (
    set -e
    umask 077
    export PATH=/usr/bin:/bin:/usr/sbin:/sbin
    local unpack= lock="$windows_home/setup.lock" attempts=0
    [[ $(/usr/bin/uname -m) == arm64 && $(/usr/bin/sw_vers -productVersion | /usr/bin/cut -d. -f1) -ge 27 ]] ||
        windows_error "This Windows runner requires Apple silicon and macOS 27 or newer. Publish Windows x64 remains available."
    /bin/mkdir -p "$windows_home" "$cache"
    until /usr/bin/shlock -p "$$" -f "$lock"; do
        (( ++attempts < 120 )) || windows_error "Timed out waiting for OpenIDEA Windows setup."
        /bin/sleep 1
    done
    trap 'if [[ -n $unpack ]]; then /bin/rm -rf "$unpack"; fi; /bin/rm -f "$lock"' EXIT

    if [[ ! -d $runtime ]]; then
        echo "Preparing the bundled Windows runtime…"
        local actual
        actual=$(/usr/bin/shasum -a 256 "$resources/wine.tar.gz")
        [[ ${actual%% *} == "$digest" ]] || windows_error "Bundled Wine checksum mismatch."
        unpack=$(/usr/bin/mktemp -d "$cache/.extract.XXXXXXXX")
        /usr/bin/tar -xzf "$resources/wine.tar.gz" -C "$unpack"
        /bin/mv "$unpack" "$runtime"
        unpack=
    fi
    [[ -x $wine && -x $runtime/bin/wineserver && ! -L $runtime ]] &&
        (cd "$runtime" && /usr/bin/shasum -a 256 -cs "$resources/runtime.sha256") ||
        windows_error "Incomplete Wine installation. Close Windows apps, move $runtime aside and retry."
    (cd "$resources/profile" && /usr/bin/shasum -a 256 -cs "$resources/profile.sha256") ||
        windows_error "The bundled Windows theme or fonts are damaged. Reinstall OpenIDEA dogfood."

    local windows="$WINEPREFIX/drive_c/windows"
    local theme="$windows/Resources/Themes/FluentLight"
    [[ ! -L $WINEPREFIX ]] || windows_error "Refusing a symlinked OpenIDEA Wine profile."
    if [[ -f $WINEPREFIX/.ready ]]; then
        [[ -s $WINEPREFIX/system.reg && -s $WINEPREFIX/user.reg && -s $theme/FluentLight.msstyles &&
           -s $windows/Fonts/Inter-Regular.ttf && -s $windows/Fonts/Inter-Bold.ttf && -s $windows/Fonts/FluentCaption.ttf ]] ||
            windows_error "Incomplete Windows profile. Close Windows apps, move $WINEPREFIX aside and retry."
        exit 0
    fi
    if [[ -d $WINEPREFIX && ! -f $WINEPREFIX/.initializing ]]; then
        windows_error "Refusing to initialize an existing Wine profile at $WINEPREFIX."
    fi
    echo "Setting up the OpenIDEA Windows profile…"
    /bin/mkdir -p "$WINEPREFIX"
    /usr/bin/touch "$WINEPREFIX/.initializing"
    export WINEDEBUG=-all WINEDLLOVERRIDES='mscoree,mshtml='
    "$wine" wineboot.exe --init
    "$wine" winecfg.exe -v win11
    /bin/mkdir -p "$windows/Fonts" "$theme"
    /bin/cp "$resources/profile/"*.ttf "$windows/Fonts/"
    /bin/cp "$resources/profile/FluentLight.msstyles" "$theme/"
    /bin/cp "$resources/profile/profile.reg" "$WINEPREFIX/drive_c/openidea.reg"
    "$wine" reg.exe import 'C:\openidea.reg'
    /bin/rm "$WINEPREFIX/drive_c/openidea.reg"
    # Wait only during initial setup so the next process reads the new DPI and driver settings.
    "$runtime/bin/wineserver" -w
    [[ -s $WINEPREFIX/system.reg && -s $WINEPREFIX/user.reg ]] &&
        /usr/bin/grep -q 'FluentLight.msstyles' "$WINEPREFIX/user.reg" ||
        windows_error "Wine failed to save the OpenIDEA Windows profile."
    /bin/mv "$WINEPREFIX/.initializing" "$WINEPREFIX/.ready"
)

configure_windows() {
    local resources cache runtime digest windows_home
    resources=$(cd "$(/usr/bin/dirname "${BASH_SOURCE[0]}")" && pwd -P)
    read -r digest < "$resources/wine.sha256"
    [[ $digest =~ ^[0-9a-f]{64}$ ]] || windows_error "Invalid bundled Wine checksum."
    cache="$HOME/Library/Caches/ai.l0ng.openidea/windows"
    windows_home="$HOME/Library/Application Support/ai.l0ng.openidea/windows"
    runtime="$cache/$digest"
    wine="$runtime/bin/wine"
    unset WINEARCH WINESERVER WINELOADER WINEDLLPATH WINEDLLOVERRIDES
    export WINEPREFIX="$windows_home/prefix-v1" WINEDEBUG="${WINEDEBUG:--all,err+all}"
    prepare_windows
}

if [[ ${BASH_SOURCE[0]} == "$0" ]]; then
    configure_windows
    case ${1:-check} in
        check)
            "$wine" --version
            "$wine" cmd.exe /c ver
            "$wine" reg.exe query 'HKCU\Software\Microsoft\Windows\CurrentVersion\ThemeManager' /v DllName
            echo "Windows profile  $WINEPREFIX"
            ;;
        debug) shift; exec "$wine" winedbg.exe "$@" ;;
        run) shift; exec "$wine" "$@" ;;
        *) windows_error "Expected check, run or debug." ;;
    esac
fi
