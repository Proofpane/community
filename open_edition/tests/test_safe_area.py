"""The safe area in one place. The page runs under a phone's status bar and home indicator (its viewport has
viewport-fit=cover), so every full-screen layer keeps its controls clear of them; on the phone app's TestFlight build
Linked sessions' header, its Close among it, was found under the status bar, out of reach (PHONE-TEST).

The insets are read in one place, index.css (`--safe-top` and the rest, from env(safe-area-inset-*)), and given by its
two classes, `safe-pad`, for a panel whose own background runs under the bars, and `safe-margin`, for a panel that
floats over the page, or read as those variables. So no other file names env(safe-area-inset-*); every file that draws
a full-screen layer (`fixed inset-0`, or a strip `fixed inset-x-0 top-0`) uses one of the classes, its comments not
counted; and every class string that pins something to the screen's top or foot (`fixed` with `top-0` or `bottom-...`,
a toast) reads the safe area in that same string. Where each control then stands, upright and on its side, is measured
in a browser by tests/test_phone_fit_layout.py.

A sheet that comes up from the screen's foot (what a full-screen layer that sets its child at its foot holds:
`fixed inset-0` with `items-end`) stands on that foot: its own background runs under the home indicator, as the phone's
list sheet shows its own under both bars, and never stops short of it with the dimmed page showing below. So each file
that draws such a layer has, for each, a class string that takes `safe-margin` for a phone's sides, takes the foot's
margin off again (`mb-0`), pads its foot by the larger of its own padding and `--safe-bottom` (which keeps its last
line above the home indicator), and is lower than the screen (a `max-h-[..%]` below a hundred: the margin at its top
does not move a sheet that is set at the foot, so one as tall as the screen would stand under the status bar). Each is
a class of its own: none behind a variant, none longer by a suffix. And `safe-margin` stays a component's class, below
the utilities, or `mb-0` would not take its margin off (MANAGER-PATH-2: with safe-margin alone the path's three sheets
stood 34 pixels above the foot). Where each then stands is measured in a browser by lane 1's own tool for that task;
the page's layout harness does not draw these three."""

import os
import re

SRC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "ui", "src")
LAYER = re.compile(r"\bfixed inset-0\b|\bfixed inset-x-0 top-0\b")
CLASSES = re.compile(r"\bsafe-(?:pad|margin)\b")
# a comment: /* ... */, or // to the line's end where it does not follow a colon or a quote (an address's //)
COMMENT = re.compile(r"/\*.*?\*/|(?<![:\"'\w])//[^\n]*", re.S)
STRING = re.compile(r"\"[^\"\n]*\"|`[^`]*`")
PINNED = re.compile(r"\bfixed\b(?=.*(?:\btop-0\b|\bbottom-[^\s\"`]+))", re.S)
READS = re.compile(r"\bsafe-(?:pad|margin)\b|--safe-(?:top|right|bottom|left)\b")
# string literals joined by +, taken as the one class string they make
JOINED = re.compile(r"(?:\"[^\"\n]*\"|`[^`]*`)(?:\s*\+\s*(?:\"[^\"\n]*\"|`[^`]*`))*")
# a full-screen layer that sets what it holds at its foot, and what a sheet in one takes: each a class of its own
FOOT_LAYER = re.compile(r"\bfixed inset-0\b[^\"`]*\bitems-end\b|\bitems-end\b[^\"`]*\bfixed inset-0\b")
SHEET_WANTS = (
    r"(?<![\w:\[.-])safe-margin(?![\w.-])",
    r"(?<![\w:\[.-])mb-0(?![\w.-])",
    r"(?<![\w:\[.-])pb-\[max\([^\]\s]*var\(--safe-bottom\)[^\]\s]*\)\]",
    r"(?<![\w:\[.-])max-h-\[[1-9]?\d%\]",
)

def _sources():
    for root, _dirs, names in os.walk(SRC):
        for name in names:
            if name.endswith((".ts", ".tsx", ".css")) and ".test." not in name and not name.endswith(".d.ts"):
                path = os.path.join(root, name)
                with open(path, encoding="utf-8") as f:
                    yield os.path.relpath(path, SRC), f.read()


def _code(text):
    """A source file's text without its comments."""
    return COMMENT.sub("", text)


def test_the_safe_area_insets_are_read_in_index_css_alone():
    named = sorted(rel for rel, text in _sources() if "env(safe-area-inset" in text and rel != "index.css")
    assert named == [], named
    with open(os.path.join(SRC, "index.css"), encoding="utf-8") as f:
        css = f.read()
    for side in ("top", "right", "bottom", "left"):
        assert f"env(safe-area-inset-{side}" in css, side
    assert re.search(r"\.safe-pad\s*\{", css) and re.search(r"\.safe-margin\s*\{", css)


def test_every_file_that_draws_a_full_screen_layer_keeps_it_clear_of_the_bars():
    code = {rel: _code(text) for rel, text in _sources() if rel.endswith(".tsx")}
    layers = sorted(rel for rel, text in code.items() if LAYER.search(text))
    assert len(layers) >= 8, layers             # the layers read: Channel, Agents, Calendar, Board, Approvals, ...
    bare = [rel for rel in layers if not CLASSES.search(code[rel])]
    assert bare == [], bare


def test_every_class_string_that_pins_something_to_the_top_or_foot_reads_the_safe_area():
    pinned = [(rel, s) for rel, text in _sources() if rel.endswith(".tsx")
              for s in STRING.findall(_code(text)) if PINNED.search(s)]
    assert len(pinned) >= 3, pinned             # the two toasts and a failed part's line at the foot, at least
    bare = [(rel, s[:80]) for rel, s in pinned if not READS.search(s)]
    assert bare == [], bare


def test_a_sheet_from_the_screens_foot_stands_on_it_with_its_own_background_under_the_home_indicator():
    code = {rel: _code(text) for rel, text in _sources() if rel.endswith(".tsx")}
    layers = {rel: len([s for s in STRING.findall(text) if FOOT_LAYER.search(s)]) for rel, text in code.items()}
    layers = {rel: n for rel, n in layers.items() if n}
    assert len(layers) >= 3, layers             # an i's words, a lane and a cut's terms on the Manager's path
    sheets = {rel: [s for s in JOINED.findall(code[rel]) if all(re.search(w, s) for w in SHEET_WANTS)]
              for rel in layers}
    bare = sorted(rel for rel, n in layers.items() if len(sheets[rel]) < n)
    assert bare == [], bare
    with open(os.path.join(SRC, "index.css"), encoding="utf-8") as f:
        css = f.read()
    assert re.search(r"@layer components\s*\{[^@]*\.safe-margin\s*\{", css)
