# Dogfood build on another Mac

The `dogfood` branch is local `main` with the work in progress. These steps build the dogfood
app from it on another Mac, install it in `/Applications` and bring over the settings and data
of the dogfood app you already use.

## 1. Toolchain (once)

On an Apple silicon or Intel Mac with macOS 11 or later:

```sh
xcode-select --install          # Apple's command line tools
brew install mise               # https://mise.jdx.dev — or: curl https://mise.run | sh
```

`mise install` in the repository (step 2) then installs the Rust, Node.js and pnpm versions
`mise.toml` pins. Without mise: Rust stable 1.96+ with clippy and rustfmt (rustup), Node.js
22.22.2+ and `npm install -g pnpm@11`. More detail: [docs/en/contribute/setup.mdx](docs/en/contribute/setup.mdx).

## 2. Get the code

```sh
git clone -b dogfood https://github.com/isnakolah/openidea.git
cd openidea
mise install        # skip without mise
pnpm install
```

Later, to update: `git pull` on the `dogfood` branch, then build again.

## 3. Build and install

```sh
pnpm dogfood:local
```

A release build (the first one takes 20–40 minutes and about 10 GB in `target/`), installed as
`/Applications/openidea_dogfood.app` with the grey icon. It quits nothing: close the dogfood
app first when you rebuild. `pnpm dogfood:local --build-only` builds without installing.

## 4. Bring the settings and data along

The dogfood app keeps the release app's data (`~/Library/Application Support/ai.l0ng.openidea`,
its WebKit storage and preferences). That data stays out of git; move it with the script:

On the Mac you use now:

```sh
scripts/dogfood-data.sh export ~/Desktop/openidea-data.tar.gz
```

Copy the file across (AirDrop, a USB drive), then on the new Mac, with OpenIDEA closed:

```sh
scripts/dogfood-data.sh import ~/Desktop/openidea-data.tar.gz
```

What comes along: settings, keymaps, themes, plugins, recent and trusted projects, agent
sessions, local history, scratches, terminal images, the downloaded language servers,
debuggers and SDKs, the IDE's UI state and the built-in browser's storage per project.
What doesn't: the code index and caches (rebuilt), Keychain passwords (sign in again) and the
projects themselves (clone them, ideally to the same paths: agent sessions are filed by each
project's full path; a different user name is handled for recent projects and trust).

Claude Code keeps its own data in `~/.claude`: sign in on the new Mac, and copy
`~/.claude/projects` too to resume old agent conversations there.

## Windows x64 from macOS

Open a trusted SDK-style .NET desktop or console project with a literal .NET 6 or newer target. The Run menu keeps the native .NET configuration and adds two entries per compatible target framework. The project must be an executable. Web, Aspire host, library and test projects are skipped.

- **Publish Windows x64** builds a self-contained Release executable and creates `publish/Windows-x64.zip` and its SHA-256 checksum. Send the entire ZIP when the app has accompanying files.
- **Deploy and Run Windows x64** builds into `run/app/` and starts the Windows executable under Wine. The Run console displays the build output and the app's output. This is a local deployment. Windows debugging, signing and uploading to a remote PC are separate steps.

Both directories are under `bin/OpenIDEA/<project>/<framework>/win-x64/` in the project folder. A successful repeat replaces the corresponding generated directory. Save any files you want to keep elsewhere. The existing Publish .NET Project dialog still supports custom settings and publish profiles.

Install the SDK selected by the project's `global.json` or use a compatible .NET SDK with MSBuild 17.8 or newer. Windows targeting packs may need a NuGet restore on the first build. The .NET SDK compiles the program. Wine is only needed to run the result locally. Windows apps under Wine can access files available to your macOS account. Check the final build on Windows before distributing it.

### Local Windows runner

On this Mac, dogfood builds pick up the patched Apple silicon Wine 12.0-rc3 distribution automatically. Set `DOGFOOD_WINE_DIR` to select a matching trusted distribution explicitly.

```sh
DOGFOOD_WINE_DIR="$HOME/Library/Application Support/Wine Launcher/frame/wine-12.0-rc3" \
  DOGFOOD_NOTES_AI=0 pnpm dogfood:local
```

The local bundle contains Wine, FEX translation, WineDbg, the Windows 11-style light theme, Inter, the modified Wine caption font and their licenses. The build archives the runtime's `bin`, `lib` and `share` directories. It builds the theme from Wine's matching Aero resource and the INI in `scripts/windows/profile`. No personal registry or installed Windows apps are copied. With an empty `DOGFOOD_WINE_DIR`, or when no local distribution is found, the build only adds the publish script and uses Wine from PATH with its own defaults.

The embedded runner requires Apple silicon and macOS 27 or later. On first use it checks the archive, extracts Wine under `~/Library/Caches/ai.l0ng.openidea/windows` and initializes `~/Library/Application Support/ai.l0ng.openidea/windows/prefix-v1`. It ignores inherited Wine paths. The profile uses Windows 11 compatibility mode, Retina scaling at 192 DPI and Windows title bars. Later launches check required components and reuse that profile. Moving or deleting the profile also moves or deletes the data Windows applications stored there.

To check setup without building a project, run the following in Terminal.

```sh
runner=/Applications/openidea_dogfood.app/Contents/Resources/windows/environment.sh
/bin/bash "$runner" check
```

Use `/bin/bash "$runner" run /absolute/path/to/App.exe` to test a trusted build and `/bin/bash "$runner" debug` for WineDbg's native console. Managed C# breakpoint debugging under Wine is unverified. Use the native .NET project configuration to debug shared code on macOS. Wine compatibility mode does not provide all Windows APIs or the full Windows shell.

For Avalonia desktop projects, declare `PerMonitorV2, PerMonitor` in the Windows application manifest so rendering threads agree on pixel dimensions at startup. If the editor shows black areas after a Stage Manager switch, check the published EXE for that manifest. Test the return to the window with a blinking text cursor as well as with the editor unfocused.

The Wine source changes in `scripts/windows/controls.patch` are for the Wine ARM64 12.0-rc3 tree. They cover caption controls, Stage Manager and oversized resizable windows on a single display. Standard resizable windows have 8-point edge targets on Retina. When replacing an opaque window surface during a resize, the driver keeps the previous pixels visible until the app repaints. Compile `scripts/windows/FrameTest.c` using a Windows cross compiler with `-luser32 -lgdi32` for each target architecture. Run the resulting EXE through the embedded runner once with no arguments and once with `unaware` to cover both DPI modes.
