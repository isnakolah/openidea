//! `pnpm design` of this repository. Elsewhere the app itself is the command, `openidea design`.

fn main() {
    let args = std::env::args().skip(1).collect();
    std::process::exit(ide_design::cli::run(args, "pnpm design"));
}
