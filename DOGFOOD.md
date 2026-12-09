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
