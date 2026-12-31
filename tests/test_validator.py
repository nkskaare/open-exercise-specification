import json
import re
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "validator"))
import validate as v  # noqa: E402

PACKS = {str(p): p.read_text(encoding="utf-8") for p in [*(ROOT / "packs").rglob("*.yaml"), ROOT / "examples" / "my.yaml"]}
VALID = [*(ROOT / "tests" / "valid").glob("*.yaml"), ROOT / "examples" / "log.yaml", ROOT / "examples" / "analytics.yaml",
         ROOT / "examples" / "plan.yaml", ROOT / "examples" / "program.yaml"]
INVALID = sorted((ROOT / "tests" / "invalid").glob("*.yaml"))


def check(text):
    results = v.validate({"file": text}, PACKS)
    assert set(results) == {"file"}, results
    return results["file"]


def test_packs_are_valid():
    assert not any(v.validate(PACKS).values())


@pytest.mark.parametrize("path", sorted((ROOT / "packs").rglob("*")), ids=lambda p: str(p.relative_to(ROOT)))
def test_pack_files_are_named_after_their_pack(path):
    if path.is_dir():
        return
    pack = yaml.safe_load(path.read_text(encoding="utf-8"))
    assert path.relative_to(ROOT / "packs").as_posix() == f"{pack['pack']}/{pack['version']}.yaml"
    assert pack["pack"] != "my", "my is reserved for each user's own pack"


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


def test_each_log_keeps_its_own_version():
    old = 'pack: x\nversion: "0.9"\nexercises: {a: {fields: {reps: count}}}'
    new = 'pack: x\nversion: "0.10"\nexercises: {a: {fields: {reps: count, laps: count}}}'
    log = ('version: "0.1"\npacks: [x@%s]\nsessions:\n  - id: a\n    start: "2026-12-30T18:00:00Z"\n'
           "    entries: [{exercise: x/a, sets: [{laps: 1}]}]\n")
    results = v.validate({"old log": log % "0.9", "new log": log % "0.10"}, {"old": old, "new": new})
    assert [p.code for p in results.pop("old log")] == ["unknown_field"]
    assert results == {"new log": []}


ADD_ONLY = yaml.safe_load((ROOT / "tests" / "add_only.yaml").read_text(encoding="utf-8"))


@pytest.mark.parametrize("case", ADD_ONLY["cases"], ids=lambda c: c["from"].strip()[:30])
def test_packs_are_add_only(case):
    before = ADD_ONLY["before"]
    assert case["from"] in before
    after = before.replace(case["from"], case["to"], 1).replace('"0.9"', '"0.10"')
    results = v.validate({"before": before, "after": after}, PACKS)
    assert results["before"] == []
    assert [(p.code, p.where) for p in results["after"]] == ([("not_add_only", case["where"])] if case["where"] else [])


def test_same_pack_twice():
    results = v.validate({"a": 'pack: x\nversion: "0.1"', "b": 'pack: x\nversion: "0.1"'})
    assert [p.code for p in results["b"]] == ["duplicate_pack"]


@pytest.mark.parametrize("case", yaml.safe_load((ROOT / "tests" / "loads.yaml").read_text(encoding="utf-8")), ids=str)
def test_load(case):
    pack, exercise = case["exercise"].split("/")
    definition = yaml.safe_load((ROOT / "packs" / pack / "0.1.yaml").read_text(encoding="utf-8"))["exercises"][exercise]
    assert v.load_of(definition, case["set"], case["bodyweight"], case["body_mass"]) == case["load"]


DOC_EXAMPLES = [(name, block) for name in ("SPEC.md", "README.md")
                for block in re.findall(r"```yaml\n(.*?)```", (ROOT / name).read_text(encoding="utf-8"), re.S)]


@pytest.mark.parametrize("name, block", DOC_EXAMPLES)
def test_examples_in_the_docs(name, block):
    """Whole files must be valid. Fragments must at least be valid YAML."""
    data, problems = v.load(block)
    assert problems == []
    kind = v.kind_of(data)
    if kind == "pack":
        assert v.check_structure(kind, data) == []  # it may leave out what it refers to
    elif kind:
        assert check(block) == []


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
