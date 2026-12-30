import json
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "validator"))
import validate as v  # noqa: E402

PACKS = {str(p): p.read_text(encoding="utf-8") for p in [*(ROOT / "packs").rglob("*.yaml"), ROOT / "examples" / "my.yaml"]}
VALID = [*(ROOT / "tests" / "valid").glob("*.yaml"), ROOT / "examples" / "log.yaml", ROOT / "examples" / "analytics.yaml"]
INVALID = sorted((ROOT / "tests" / "invalid").glob("*.yaml"))


def check(text):
    results = v.validate({"file": text}, PACKS)
    assert set(results) == {"file"}, results
    return results["file"]


def test_packs_are_valid():
    assert not any(v.validate(PACKS).values())


@pytest.mark.parametrize("path", VALID, ids=lambda p: p.stem)
def test_valid(path):
    assert check(path.read_text(encoding="utf-8")) == []


@pytest.mark.parametrize("path", INVALID, ids=lambda p: p.stem)
def test_invalid(path):
    """Each file starts with the error code it must give, and part of the message."""
    text = path.read_text(encoding="utf-8")
    code, says = re.match(r"# expect: (.+)\n# says: (.+)\n", text).groups()
    problems = check(text)
    assert [p.code for p in problems] == [code], problems
    assert says in str(problems[0])


@pytest.mark.parametrize("dimension", [d for d, spec in v.DIMENSIONS.items() if spec.get("numeric", True)])
def test_only_signed_dimensions_may_be_negative(dimension):
    signed = {"mass", "angle", "temperature", "body_temperature"}
    assert (v.check_number(-1, dimension) is None) == (dimension in signed)


def test_each_session_keeps_its_own_version():
    old = 'pack: x\nversion: "0.9"\nexercises: {a: {fields: {reps: count}}}'
    new = 'pack: x\nversion: "0.10"\nexercises: {a: {fields: {reps: count, laps: count}}}'
    session = ('  - id: "%s"\n    start: "2026-12-30T18:00:00Z"\n    packs: [x@%s]\n'
               "    entries: [{exercise: x/a, sets: [{laps: 1}]}]\n")
    log = 'version: "0.1"\nsessions:\n' + session % (1, "0.9") + session % (2, "0.10")
    results = v.validate({"log": log}, {"old": old, "new": new})
    assert list(results) == ["log"]
    assert [(p.code, p.where) for p in results["log"]] == [("unknown_field", "sessions.0.entries.0.sets.0.laps")]


BEFORE = """
pack: x
version: "0.9"
scales:
  s: {levels: [low, high], roughly: {scale: climbing/french_boulder, map: {low: ["4", "5"]}}}
exercises:
  base: {fields: {reps: count}}
  a:
    family: x/base
    fields: {reps: count, s: {dimension: level, scale: x/s}, r: {dimension: label, values: [won, lost]}}
    trains: {primary: [quads], secondary: [calves]}
"""


@pytest.mark.parametrize("old, new, where", [
    # Additions, and changes to what does not affect meaning.
    ("[low, high]", "[lowest, low, middle, high]", None),
    ('{low: ["4", "5"]}', '{low: ["4", "5"], high: ["6A", "7A"]}', None),
    ("[won, lost]", "[drawn, lost, won]", None),
    ("{fields: {reps: count}}", "{say: {words: [b]}, fields: {reps: {dimension: count}, laps: count}, trains: {primary: [abs]}}", None),
    # Everything else needs a new ID.
    ("[low, high]", "[high, low]", "scales.s.levels"),
    ('["4", "5"]', '["4", "6A"]', "scales.s.roughly"),
    (', roughly: {scale: climbing/french_boulder, map: {low: ["4", "5"]}}', "", "scales.s.roughly"),
    ("[won, lost]", "[won]", "exercises.a.fields.r"),
    ("{reps: count, s:", "{reps: duration, s:", "exercises.a.fields.reps"),
    ("{reps: count, s:", "{s:", "exercises.a.fields.reps"),
    ("scale: x/s", "scale: climbing/french_route", "exercises.a.fields.s"),
    ("    family: x/base\n", "", "exercises.a.family"),
    ("[calves]", "[abs]", "exercises.a.trains"),
    ("  a:\n", "  b:\n", "exercises.a"),
])
def test_packs_are_add_only(old, new, where):
    assert old in BEFORE
    after = BEFORE.replace(old, new, 1).replace('"0.9"', '"0.10"')
    results = v.validate({"before": BEFORE, "after": after}, PACKS)
    assert results["before"] == []
    assert [(p.code, p.where) for p in results["after"]] == ([("not_add_only", where)] if where else [])


def test_same_pack_twice():
    results = v.validate({"a": 'pack: x\nversion: "0.1"', "b": 'pack: x\nversion: "0.1"'})
    assert [p.code for p in results["b"]] == ["duplicate_pack"]


def test_command_line(tmp_path, capsys):
    assert v.main([str(ROOT / "examples" / "analytics.yaml"), str(ROOT / "examples" / "my.yaml")]) == 0
    broken = tmp_path / "broken.yaml"
    broken.write_text("pack: [")
    assert v.main([str(broken)]) == 1
    assert "[yaml]" in capsys.readouterr().out


def test_schemas_match_vocabulary():
    defs = json.loads((ROOT / "schemas" / "common.schema.json").read_text(encoding="utf-8"))["$defs"]
    assert defs["dimension"]["enum"] == list(v.DIMENSIONS)
    assert defs["numeric_dimension"]["enum"] == [d for d, s in v.DIMENSIONS.items() if s.get("numeric", True)]
    assert defs["body_part"]["enum"] == [p for group in v.VOCABULARY["body_parts"].values() for p in group]
    for schema in v.STRUCTURE.values():
        schema.check_schema(schema.schema)
