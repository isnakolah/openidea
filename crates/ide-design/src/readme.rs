//! The `README.md` in the book, for agents and people who have never seen one.

use crate::model::DesignBuiltBy;

pub(crate) const FILE: &str = "README.md";

const BUILT: &str = "{Built}";
const TEXT: &str = r#"# The design book

How this project looks, as small files. OpenIDEA's Software Factory shows it under Design. An editor and git do as well.

- `built/` is what the product looks like now. {Built} Never edit it, nor `styles/`, `icons.html`, `fonts/`, `pictures/`.
- `next/` is what is proposed. Draw here.
- `entries/` has colours, type, spacing and components.

A drawing is one state of one screen: `<page>/<frame>.<state>.html`. It holds markup only; its classes are rules in `styles/`.
A proposal is a changed copy of a built drawing, so its difference says what to build.

    openidea design list orders
    openidea design copy orders/list --page "Refund an order"
    openidea design read refund-an-order/list
    openidea design read refund-an-order/list --part ".toolbar"
    openidea design change refund-an-order/list --edits edits.json
    openidea design read refund-an-order/list --diff
    openidea design check

`openidea design --help` has the rest. The command is there in OpenIDEA's terminal; elsewhere use
"Install 'openidea' Command" in OpenIDEA once.

Read the outline and the part you need, not whole drawings. Use the classes and tokens that are there; new rules go
in the page's `page.css` as `.new__name`. Show the empty, long and error state where they matter. Use made-up names.
Run `check` before you commit.
"#;
/// Every text a released version wrote, so that it can be told from one that somebody changed. When
/// [`TEXT`] changes, the one before goes here.
const OLDER: &[&str] = &[];

const BROWSER: &str = "OpenIDEA's browser draws the screens listed in `screens/`; add yours there. \
    `screens/open.json` says how all are opened. Its `scheme`, `light` or `dark`, is written by the first capture, \
    which uses OpenIDEA's theme.";
const PICTURES: &str = "It holds the Tester's pictures.";

fn built(by: DesignBuiltBy, capture: Option<&str>) -> String {
    let command = capture.map(|c| c.split_whitespace().collect::<Vec<_>>().join(" ").replace('`', "'"));
    match (by, command.filter(|c| !c.is_empty())) {
        (DesignBuiltBy::Browser, _) => BROWSER.to_owned(),
        (DesignBuiltBy::Command, Some(command)) => format!("`{command}` writes it."),
        (DesignBuiltBy::Command, None) => "A command of the project writes it.".to_owned(),
        (DesignBuiltBy::Pictures, _) => PICTURES.to_owned(),
    }
}

/// The file for a book whose built side is filled this way.
pub fn text(by: DesignBuiltBy, capture: Option<&str>) -> String {
    TEXT.replace(BUILT, &built(by, capture))
}

/// Whether this is a text of ours, byte for byte, for whichever way Built was filled.
pub(crate) fn is_ours(text: &str) -> bool {
    std::iter::once(&TEXT).chain(OLDER).any(|ours| {
        let (before, after) = ours.split_once(BUILT).unwrap_or((ours, ""));
        let said = text.strip_prefix(before).and_then(|rest| rest.strip_suffix(after));
        said.is_some_and(|said| {
            let command = said.strip_prefix('`').and_then(|c| c.strip_suffix("` writes it."));
            [BROWSER, PICTURES, &built(DesignBuiltBy::Command, None)].contains(&said)
                || command.is_some_and(|c| !c.contains(['`', '\n']))
        })
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn it_says_who_draws_built() {
        for (by, capture, says) in [
            (DesignBuiltBy::Browser, None, "now. OpenIDEA's browser draws the screens listed in `screens/`; add yours"),
            (DesignBuiltBy::Pictures, None, "now. It holds the Tester's pictures. Never"),
            (DesignBuiltBy::Command, Some("pnpm shots {frames}"), "now. `pnpm shots {frames}` writes it. Never"),
        ] {
            let text = text(by, capture);
            assert!(text.contains(says) && !text.contains(BUILT), "{text}");
            assert!(is_ours(&text));
            assert!(!is_ours(&text.replace("Draw here.", "Draw here, please.")));
            assert!(!is_ours(
                &text.replace("the Tester's", "Ida's").replace("writes it", "draws it").replace("yours", "ours")
            ));
            assert!(!is_ours(&format!("{text}\nOurs.\n")));
        }
    }
}
