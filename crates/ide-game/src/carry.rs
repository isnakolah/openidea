//! What a new version of a game takes over from the one that runs: what play changed, and nothing
//! else. Every value stands beside the one its scene began with, in the old version and in the new
//! one. A value play never touched is the new version's. One that both changed is the new version's
//! too: whoever edited it wants to see the edit, and a person or an agent who judges a change on the
//! old value judges the wrong game. What play had made of it is named, so nobody has to guess.

use crate::registry::Kept;
use serde::Deserialize;
use serde_json::{Map, Value as Json, json};
use std::collections::{BTreeSet, HashMap, HashSet};

/// Values as Godot writes them, by property; `$timer` and `$animation` are the bridge's own.
type Values = HashMap<String, String>;

/// Names listed of one kind; the rest would only push the others out of view.
const NAMED: usize = 20;

/// What play did in the version that runs (`_moment` in `bridge.gd`). Keys are paths of nodes.
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Moment {
    pub scene: String,
    /// The scene that version starts with.
    pub first: String,
    pub tick: i64,
    /// What seeded the random numbers of the scene.
    pub seed: i64,
    changed: Vec<Changed>,
    /// Nodes the scene began with that play took away, children first.
    removed: Vec<Removed>,
    /// Parts of nodes play made that are gone again.
    gone: Vec<String>,
    lost: Vec<String>,
}

#[derive(Debug, Default, Deserialize)]
struct Changed {
    key: String,
    name: String,
    parent: String,
    /// The scene file play made it from; empty for any other node.
    scene: String,
    /// Not there when the scene began.
    made: bool,
    /// The scene file it came with, and its path in there.
    of: String,
    at: String,
    /// What each value began with, and what it is now.
    values: HashMap<String, (Option<String>, String)>,
}

#[derive(Debug, Default, Deserialize)]
struct Removed {
    key: String,
    values: Option<Values>,
}

/// How the new version begins the same scene (`_begin_from` in `bridge.gd`).
#[derive(Debug, Default, Deserialize)]
pub(crate) struct Begun {
    nodes: HashMap<String, Begins>,
    /// The nodes of the scene files play made something from.
    files: HashMap<String, HashMap<String, Values>>,
    /// What it calls the nodes it does not read.
    cut: String,
}

#[derive(Debug, Default, Deserialize)]
struct Begins {
    /// `None`: too many nodes to read them all.
    values: Option<Values>,
}

impl Moment {
    /// Scene files play made nodes from.
    pub fn files(&self) -> BTreeSet<&str> {
        self.changed.iter().map(|c| c.of.as_str()).filter(|of| !of.is_empty()).collect()
    }
}

/// The keys of the nodes above and including `key`, topmost first. A node Godot named itself has its
/// script's path in its key: `/Main/Area3D#res://coin.gd:2/Shape`.
fn line_of(key: &str) -> Vec<&str> {
    let mut out = Vec::new();
    let mut script = None;
    for (at, c) in key.char_indices().skip(1) {
        match (c, script) {
            ('#', None) => script = Some(at),
            ('/', None) => out.push(&key[..at]),
            ('/', Some(from)) => {
                let number = key[from..at].rsplit_once(':').map(|(_, n)| n);
                if number.is_some_and(|n| !n.is_empty() && n.bytes().all(|b| b.is_ascii_digit())) {
                    out.push(&key[..at]);
                    script = None;
                }
            }
            _ => {}
        }
    }
    out.push(key);
    out
}

/// What a person calls the node.
fn name_of(key: &str) -> &str {
    let line = line_of(key);
    let above = line.len().checked_sub(2).map_or(0, |i| line[i].len());
    let own = key[above..].trim_start_matches('/');
    own.split_once('#').map_or(own, |(kind, _)| kind)
}

fn value_of(property: &str, node: &str) -> String {
    let said = match property {
        "$timer" => "timer",
        "$animation" => "animation",
        "quaternion" => "rotation",
        other => other,
    };
    format!("{said} in {node}")
}

fn add(list: &mut Vec<String>, name: String) {
    if list.len() < NAMED && !list.contains(&name) {
        list.push(name);
    }
}

/// The state to put into the new version, and what does not come along.
pub(crate) fn carry(was: &Moment, begun: &Begun) -> (Json, Kept) {
    let mut kept = Kept { lost: was.lost.clone(), ..Kept::default() };
    let mut nodes = Map::new();
    let mut unread = false;
    for node in &was.changed {
        let own = begun.nodes.get(&node.key);
        let empty = Values::new();
        let begins = match own {
            Some(Begins { values: Some(values) }) => values,
            Some(Begins { values: None }) => {
                unread = true;
                continue;
            }
            None if !node.made => {
                // The new version took it out, or calls it something else.
                let top = line_of(&node.key).into_iter().find(|k| !begun.nodes.contains_key(*k));
                add(&mut kept.missing, name_of(top.unwrap_or(&node.key)).to_owned());
                continue;
            }
            None => match begun.files.get(&node.of) {
                None => &empty,
                Some(file) => match file.get(&node.at) {
                    Some(values) => values,
                    None => {
                        if !node.values.is_empty() {
                            add(&mut kept.missing, node.name.clone());
                        }
                        continue;
                    }
                },
            },
        };
        let mut values = Map::new();
        let mut changed: Vec<_> = node.values.iter().collect();
        changed.sort();
        for (property, (from, now)) in changed {
            let new = begins.get(property);
            if new == from.as_ref() {
                values.insert(property.clone(), now.clone().into());
            } else if new != Some(now) {
                add(&mut kept.replaced, value_of(property, &node.name));
            }
        }
        // What play made has to be made again even as it came.
        if !values.is_empty() || !node.scene.is_empty() && own.is_none() {
            let line = json!({ "values": values, "scene": node.scene, "parent": node.parent, "name": node.name });
            nodes.insert(node.key.clone(), line);
        }
    }
    if unread && !kept.lost.contains(&begun.cut) {
        // First: it stands for more than any other line.
        kept.lost.insert(0, begun.cut.clone());
    }

    let taken: HashSet<&str> = was.removed.iter().map(|r| r.key.as_str()).collect();
    let mut gone = Vec::new();
    for node in &was.removed {
        let Some(own) = begun.nodes.get(&node.key) else { continue };
        gone.push(node.key.as_str());
        if own.values.is_some() && node.values.is_some() && own.values != node.values {
            let top = line_of(&node.key).into_iter().find(|k| taken.contains(k));
            add(&mut kept.unseen, name_of(top.unwrap_or(&node.key)).to_owned());
        }
    }
    gone.extend(was.gone.iter().map(String::as_str));
    (json!({ "tick": was.tick, "nodes": nodes, "gone": gone, "lost": [] }), kept)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A node of the scene with values that began as the first and are now the second.
    fn played(key: &str, values: &[(&str, &str, &str)]) -> Changed {
        let values = values.iter().map(|(p, was, now)| ((*p).into(), (Some((*was).into()), (*now).into())));
        Changed { key: key.into(), name: name_of(key).into(), values: values.collect(), ..Changed::default() }
    }

    fn values(list: &[(&str, &str)]) -> Values {
        list.iter().map(|(p, v)| ((*p).into(), (*v).into())).collect()
    }

    fn begun(nodes: &[(&str, &[(&str, &str)])]) -> Begun {
        let nodes = nodes.iter().map(|(key, v)| ((*key).to_owned(), Begins { values: Some(values(v)) }));
        Begun { nodes: nodes.collect(), ..Begun::default() }
    }

    fn moment(changed: Vec<Changed>) -> Moment {
        Moment { changed, tick: 90, ..Moment::default() }
    }

    #[test]
    fn what_play_changed_comes_along_and_nothing_else() {
        let was = moment(vec![played("/Main/Player", &[("position", "(0, 0)", "(5, 0)")])]);
        // `speed` is not in the moment at all: play never touched it.
        let new = begun(&[("/Main/Player", &[("position", "(0, 0)"), ("speed", "8")])]);
        let (state, kept) = carry(&was, &new);
        assert_eq!(state["nodes"]["/Main/Player"]["values"], json!({ "position": "(5, 0)" }));
        assert_eq!((&state["tick"], kept), (&json!(90), Kept::default()));
    }

    #[test]
    fn an_edit_wins_over_play_and_is_named() {
        let was =
            moment(vec![played("/Main/Player", &[("scale", "1", "2"), ("speed", "5", "7"), ("lives", "3", "2")])]);
        let new = begun(&[("/Main/Player", &[("scale", "1"), ("speed", "8"), ("lives", "\"three\"")])]);
        let (state, kept) = carry(&was, &new);
        assert_eq!(state["nodes"]["/Main/Player"]["values"], json!({ "scale": "2" }));
        assert_eq!(kept.replaced, ["lives in Player", "speed in Player"], "a new default, a new type");

        let same = begun(&[("/Main/Player", &[("scale", "1"), ("speed", "7"), ("lives", "3")])]);
        assert!(carry(&was, &same).1.replaced.is_empty(), "both came to the same value");
    }

    #[test]
    fn a_node_the_new_version_took_out_or_renamed_stays_out() {
        let was = moment(vec![
            played("/Main/Boss", &[("health", "9", "4")]),
            played("/Main/Boss/Arm", &[("rotation", "0", "1")]),
            Changed { scene: "res://coin.tscn".into(), ..played("/Main/Coin", &[("position", "0", "1")]) },
        ]);
        let (state, kept) = carry(&was, &begun(&[("/Main", &[])]));
        assert_eq!(state["nodes"], json!({}), "not even one that has a scene file to make it from");
        assert_eq!(kept.missing, ["Boss", "Coin"], "said once for all that is in it");
    }

    #[test]
    fn what_play_made_is_made_again_with_the_new_versions_values() {
        let bullet = |key: &str, at: &str, scene: &str, values: &[(&str, &str, &str)]| Changed {
            made: true,
            of: "res://bullet.tscn".into(),
            at: at.into(),
            scene: scene.into(),
            parent: "/Main".into(),
            ..played(key, values)
        };
        let was = moment(vec![
            bullet("/Main/Bullet", "", "res://bullet.tscn", &[("position", "0", "6")]),
            bullet("/Main/Bullet/Trail", "/Trail", "", &[("length", "1", "3")]),
            bullet("/Main/Bullet/Glow", "/Glow", "", &[("visible", "true", "false")]),
            bullet("/Main/Bullet2", "", "res://bullet.tscn", &[]),
        ]);
        assert_eq!(was.files().into_iter().collect::<Vec<_>>(), ["res://bullet.tscn"]);
        let mut new = begun(&[("/Main", &[])]);
        let file = [
            (String::new(), values(&[("position", "0"), ("speed", "500")])),
            ("/Trail".into(), values(&[("length", "2")])),
        ];
        new.files.insert("res://bullet.tscn".into(), file.into());
        let (state, kept) = carry(&was, &new);
        assert_eq!(
            state["nodes"],
            json!({
                "/Main/Bullet": { "values": { "position": "6" }, "scene": "res://bullet.tscn", "parent": "/Main", "name": "Bullet" },
                "/Main/Bullet2": { "values": {}, "scene": "res://bullet.tscn", "parent": "/Main", "name": "Bullet2" },
            })
        );
        assert_eq!((kept.replaced, kept.missing), (vec!["length in Trail".to_owned()], vec!["Glow".to_owned()]));
    }

    #[test]
    fn what_play_took_away_stays_away_and_an_edit_of_it_is_named() {
        let removed = |key: &str, v: &str| Removed { key: key.into(), values: Some(values(&[("position", v)])) };
        let was = Moment {
            removed: vec![removed("/Main/Coin/Shape", "0"), removed("/Main/Coin", "1"), removed("/Main/Gem", "1")],
            gone: vec!["/Main/Bullet/Trail".into()],
            ..Moment::default()
        };
        let new = begun(&[
            ("/Main/Coin", &[("position", "1")]),
            ("/Main/Coin/Shape", &[("position", "4")]),
            ("/Main/Gem", &[("position", "1")]),
        ]);
        let (state, kept) = carry(&was, &new);
        assert_eq!(state["gone"], json!(["/Main/Coin/Shape", "/Main/Coin", "/Main/Gem", "/Main/Bullet/Trail"]));
        assert_eq!(kept.unseen, ["Coin"]);
        assert_eq!(carry(&was, &begun(&[])).0["gone"], json!(["/Main/Bullet/Trail"]));
    }

    #[test]
    fn timers_and_animations_go_on_unless_the_new_version_has_others() {
        let changes = [("$timer", "2.0", "0.4"), ("$animation", "null", "[\"run\", 1.5]")];
        let was = moment(vec![played("/Main/Wave", &changes)]);
        let (state, _) = carry(&was, &begun(&[("/Main/Wave", &[("$timer", "2.0"), ("$animation", "null")])]));
        assert_eq!(state["nodes"]["/Main/Wave"]["values"], json!({ "$timer": "0.4", "$animation": "[\"run\", 1.5]" }));
        let (_, kept) = carry(&was, &begun(&[("/Main/Wave", &[("$timer", "9.0"), ("$animation", "[\"walk\", 0.0]")])]));
        assert_eq!(kept.replaced, ["animation in Wave", "timer in Wave"]);
    }

    #[test]
    fn nodes_past_the_cut_are_left_alone_and_said() {
        let far = vec![played("/Main/Far", &[("position", "0", "1")])];
        let was = Moment { lost: vec!["paths in Main.gd".into()], ..moment(far) };
        let nodes = [("/Main/Far".to_owned(), Begins { values: None })].into();
        let (state, kept) = carry(&was, &Begun { nodes, cut: "Nodes after the first 4000".into(), ..Begun::default() });
        assert_eq!(state["nodes"], json!({}));
        assert_eq!(kept.lost, ["Nodes after the first 4000", "paths in Main.gd"], "the note shows only the first few");
    }

    #[test]
    fn a_key_is_read_past_the_script_in_it() {
        let key = "/Main/Area3D#res://things/coin.gd:12/Shape";
        assert_eq!(line_of(key), ["/Main", "/Main/Area3D#res://things/coin.gd:12", key]);
        assert_eq!((name_of(line_of(key)[1]), name_of(key), name_of("/Main")), ("Area3D", "Shape", "Main"));
        assert_eq!(name_of("/Main/Label#:2"), "Label");
    }
}
