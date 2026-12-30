import json
import re
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "validator"))
import validate as v  # noqa: E402

PACKS = {p.name: p.read_text(encoding="utf-8") for p in [*(ROOT / "packs").glob("*.yaml"), ROOT / "examples" / "my.yaml"]}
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


def test_two_versions_of_a_pack():
    """A log is read with the version it pins, whatever else is installed."""
    old = 'pack: x\nversion: "0.1"\nexercises: {a: {fields: {reps: count}}}'
    new = 'pack: x\nversion: "0.2"\nexercises: {a: {fields: {laps: count}}}'
    log = ('version: "0.1"\npacks: {x: "%s"}\nsessions:\n  - id: a\n    start: "2026-12-30T18:00:00Z"\n'
           "    entries: [{exercise: x/a, sets: [{reps: 1}]}]")
    packs = {"old": old, "new": new}
    assert v.validate({"log": log % "0.1"}, packs) == {"log": []}
    assert [p.code for p in v.validate({"log": log % "0.2"}, packs)["log"]] == ["unknown_field"]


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
