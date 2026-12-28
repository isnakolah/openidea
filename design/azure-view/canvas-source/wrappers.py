#!/usr/bin/env python3
"""Write the wrapper boards: small screens in ../project/ that show one screen with given props.

The Islands Light boards, and the states that deserve a board of their own. Width and height come
from the imported screen's `$preview`, so run this again after a screen's height or title changes,
then layout.py. It deletes nothing and never overwrites a file without its mark. From anywhere:

    python3 design/azure-view/canvas-source/wrappers.py
"""
import json
import os
import re
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
PROJECT = os.path.join(HERE, "..", "project")
MARK = "<!-- Written by canvas-source/wrappers.py. Change the list there, not this file. -->"
DARK, LIGHT = "Islands Dark", "Islands Light"

# (file name, imported screen, props, title). No title: the screen's own, with ", Islands Light".
# The owner uses dark only ("I use dark mode exclusively"): the Islands Light copies are no longer made.
WRAPPERS = []
WRAPPERS += [
    ("MainVolume", "Main", {"theme": DARK, "show": "volume"}, "Factory board with a lot live"),
    ("AzurePast", "Azure", {"theme": DARK, "show": "past"}, "Azure view at 10:36: a suspect's menu in the past"),
]

PAGE = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
{mark}
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600&family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
<style>
body{{margin:0}}
</style>
</helmet>
<div data-theme="{{{{mode}}}}" style="width: {w}px; min-height: {h}px"><dc-import name="{screen}" theme="{{{{theme}}}}"{extra} hint-size="{w}px,{h}px"></dc-import></div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{props}'>
class Component extends DCLogic {{
  renderVals() {{
    const theme = this.props.theme ?? '{theme}';
    return {{ theme, mode: /light/i.test(theme) ? 'light' : 'dark' }};
  }}
}}
</script>
</body>
</html>
"""


def path_of(name):
    return os.path.join(PROJECT, name + ".dc.html")


def read(name):
    with open(path_of(name), encoding="utf-8") as f:
        text = f.read()
    raw = re.search(r"data-props='([^']*)'", text)
    title = re.search(r"<title>(.*?)</title>", text, re.S)
    props = json.loads(raw.group(1).replace("&#39;", "'").replace("&amp;", "&")) if raw else {}
    if "$preview" not in props or not title:
        sys.exit(f"{name}: no $preview or no <title>")
    return props, title.group(1).strip()


def build(screen, given, title):
    props, own_title = read(screen)
    for key, value in given.items():
        if value not in props.get(key, {}).get("options", []):
            sys.exit(f"{screen} does not offer {key}={value!r} in data-props")
    w, h = int(props["$preview"]["width"]), int(props["$preview"]["height"])
    own = {"theme": {"editor": "enum", "options": [DARK, LIGHT], "default": given["theme"]},
           "$preview": {"width": w, "height": h}}
    extra = "".join(f' {k}="{v}"' for k, v in given.items() if k != "theme")
    return PAGE.format(title=title or f"{own_title}, {LIGHT}", mark=MARK, screen=screen, extra=extra,
                       w=w, h=h, theme=given["theme"], props=json.dumps(own, separators=(",", ":")))


def main():
    pages = {name: build(screen, given, title) for name, screen, given, title in WRAPPERS}
    for name in pages:  # look at every target before writing any
        if os.path.exists(path_of(name)):
            with open(path_of(name), encoding="utf-8") as f:
                if MARK not in f.read():
                    sys.exit(f"{name}.dc.html was not written by this script: nothing written")
    for name, page in pages.items():
        with open(path_of(name), "w", encoding="utf-8") as f:
            f.write(page)
    print(f"{len(pages)} wrappers: {', '.join(pages)}")


if __name__ == "__main__":
    main()
