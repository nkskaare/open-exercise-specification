#!/usr/bin/env python3
"""Validate packs, logs, plans and analytics files.

    python validator/validate.py FILE... [--packs DIR_OR_FILE ...]

Packs named in FILE are available to the other files too. Exits with 1 if
anything is wrong.
"""

import argparse
import json
import re
import sys
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import yaml
from jsonschema import Draft202012Validator
from referencing import Registry, Resource
from referencing.jsonschema import DRAFT202012

ROOT = Path(__file__).resolve().parent.parent
SCHEMAS = ROOT / "schemas"
VOCABULARY = yaml.safe_load((SCHEMAS / "vocabulary.yaml").read_text(encoding="utf-8"))
DIMENSIONS = VOCABULARY["dimensions"]
RESERVED_FIELDS = {"side", "rest", "end"}


@dataclass(frozen=True)
class Problem:
    code: str
    where: str
    message: str

    def __str__(self):
        return f"{self.where or '(file)'}: {self.message} [{self.code}]"


# --- Reading YAML -----------------------------------------------------------

class YamlProblem(Exception):
    def __init__(self, code, mark, message):
        super().__init__(message)
        self.problem = Problem(code, f"line {mark.line + 1}", message)


# Unquoted values that YAML 1.1 and 1.2 parsers read differently.
AMBIGUOUS = re.compile(
    r"""(?ix) ^(?:
        y|yes|n|no|on|off                       # booleans in 1.1
      | [-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+(?:\.[0-9_]*)?   # 27:30 is 1650 in 1.1
      | =                                       # a special value in 1.1
      | [-+]?0[0-9_]+                           # octal in 1.1
      | [-+]?0[box][0-9a-f_]+
      | [-+]?[0-9][0-9_]*_[0-9_]*(?:\.[0-9_]*)? # 1_000
      | [-+]?(?:[0-9]+\.?[0-9]*|\.[0-9]+)e[0-9]+   # 1e3 is text in 1.1
      | [-+]\.[0-9]+(?:e[-+]?[0-9]+)?           # -.5 is text to some parsers
      | [0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:[t\s].*)? # timestamps
    )$"""
)


# Invisible characters that parsers refuse, or treat differently.
INVISIBLE = re.compile("[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u2028\u2029\ufffe\uffff]|(?<!^)\ufeff")


class Loader(yaml.SafeLoader):
    def compose_node(self, parent, index):
        event = self.peek_event()
        if isinstance(event, yaml.AliasEvent) or getattr(event, "anchor", None):
            raise YamlProblem("alias", event.start_mark, "anchors and aliases are not allowed; write it out in full")
        return super().compose_node(parent, index)

    def construct_object(self, node, deep=False):
        if isinstance(node, yaml.ScalarNode) and node.style is None:
            if node.value == "-":  # PyYAML lets this through as text
                raise YamlProblem("yaml", node.start_mark, "a lone - is not allowed within flow collections; quote it")
            if AMBIGUOUS.match(node.value):
                raise YamlProblem("quote", node.start_mark, f"{node.value} means different things to different YAML parsers; "
                                  "quote it if it is text, or write it as a plain decimal number")
            if re.fullmatch(r"(?i)[-+]?\.(inf|nan)", node.value):
                raise YamlProblem("type", node.start_mark, f"{node.value} is not a usable number")
        return super().construct_object(node, deep)

    def construct_mapping(self, node, deep=False):
        result = {}
        for key_node, value_node in node.value:
            key = self.construct_object(key_node, deep=True)
            if not isinstance(key, str):
                raise YamlProblem("type", key_node.start_mark, f"key {key!r} must be text; quote it")
            if key == "<<":
                raise YamlProblem("alias", key_node.start_mark, "merge keys are not allowed; write it out in full")
            if key in result:
                raise YamlProblem("duplicate_key", key_node.start_mark, f"key {key!r} appears twice")
            result[key] = self.construct_object(value_node, deep=True)
        return result


def _mapping(loader, node):
    return loader.construct_mapping(node, deep=True)


Loader.add_constructor("tag:yaml.org,2002:map", _mapping)
# "<<" should reach construct_mapping as an ordinary key.
Loader.add_constructor("tag:yaml.org,2002:merge", lambda loader, node: node.value)


def load(text):
    """Return (data, problems)."""
    if found := INVISIBLE.search(text):
        line = text.count("\n", 0, found.start()) + 1
        return None, [Problem("yaml", f"line {line}", f"invisible character U+{ord(found[0]):04X} is not allowed")]
    try:
        return yaml.load(text, Loader), []
    except YamlProblem as e:
        return None, [e.problem]
    except yaml.YAMLError as e:
        mark = getattr(e, "problem_mark", None)
        where = f"line {mark.line + 1}" if mark else ""
        return None, [Problem("yaml", where, getattr(e, "problem", None) or str(e))]


# --- Structure --------------------------------------------------------------

def _validators():
    schemas = {p.name: json.loads(p.read_text(encoding="utf-8")) for p in SCHEMAS.glob("*.schema.json")}
    registry = Registry().with_resources(
        (name, Resource.from_contents(s, default_specification=DRAFT202012)) for name, s in schemas.items())
    return {name.split(".")[0]: Draft202012Validator(s, registry=registry) for name, s in schemas.items()}


STRUCTURE = _validators()


def kind_of(data):
    """Which part a file is, judged by its top-level keys."""
    if isinstance(data, dict):
        for kind, keys in (("pack", {"pack"}),
                           ("plan", {"plan"}),
                           ("log", {"sessions", "measurements", "packs"}),
                           ("analytics", {"points", "bodyweight", "metrics", "same_exercise"})):
            if keys & data.keys():
                return kind
    return None


def _join(*parts):
    return ".".join(str(p) for p in parts if p != "")


def check_structure(kind, data):
    problems = []
    for e in sorted(STRUCTURE[kind].iter_errors(data), key=lambda e: list(map(str, e.absolute_path))):
        message = e.message
        if e.validator == "enum":
            message = f"{e.instance!r} is not one of: {', '.join(map(str, e.validator_value))}"
        elif e.schema is False or e.validator is None:
            message = "is not allowed here"
        elif e.validator == "anyOf" and e.schema.get("description"):
            message = e.schema["description"]
        elif e.validator == "pattern" and e.schema.get("description"):
            message = f"{e.instance!r} is not valid. {e.schema['description']}"
        problems.append(Problem("structure", _join(*e.absolute_path), message))
    return problems


# --- Packs ------------------------------------------------------------------

def dimension_of(field):
    return field if isinstance(field, str) else field["dimension"]


def spoken(text):
    """Spoken names ignore case, hyphens, underscores and extra spaces."""
    return " ".join(re.sub(r"[-_]", " ", text.lower()).split())


class Packs:
    """All available packs, possibly several versions of each."""

    def __init__(self):
        self.by_name = {}  # name -> {version: pack}

    def add(self, pack):
        versions = self.by_name.setdefault(pack["pack"], {})
        if pack["version"] in versions:
            return [Problem("duplicate_pack", "pack", f"{pack['pack']} {pack['version']} is defined in more than one file")]
        versions[pack["version"]] = pack
        return []

    def find(self, section, full_id, pins=None):
        """All definitions of an exercise or scale. With pins, only the pinned version's."""
        name, item = full_id.split("/")
        versions = self.by_name.get(name, {})
        if pins is not None:
            versions = {v: p for v, p in versions.items() if v == pins.get(name)}
        return [p[section][item] for p in versions.values() if item in p.get(section, {})]


def check_pack(pack, packs):
    problems = []
    report = lambda code, where, message: problems.append(Problem(code, where, message))
    name = pack["pack"]
    exercises = pack.get("exercises", {})

    def lookup(section, full_id):
        # A reference to this pack means this version of it.
        owner, item = full_id.split("/")
        if owner == name:
            found = pack.get(section, {}).get(item)
            return [found] if found is not None else []
        return packs.find(section, full_id)

    for key, scale in pack.get("scales", {}).items():
        if "roughly" not in scale:
            continue
        where = f"scales.{key}.roughly"
        target = scale["roughly"]["scale"]
        if target == f"{name}/{key}":
            report("scale", f"{where}.scale", "a scale cannot map to itself")
            continue
        targets = lookup("scales", target)
        if not targets:
            report("unknown_scale", f"{where}.scale", f"unknown scale {target}")
        for level, span in scale["roughly"]["map"].items():
            if level not in scale["levels"]:
                report("unknown_level", f"{where}.map.{level}", f"{level!r} is not a level of this scale")
            if targets:
                levels = targets[-1]["levels"]
                unknown = [s for s in span if s not in levels]
                for s in unknown:
                    report("unknown_level", f"{where}.map.{level}", f"{s!r} is not a level of {target}")
                if not unknown and levels.index(span[0]) > levels.index(span[1]):
                    report("scale", f"{where}.map.{level}", "a range must run from easiest to hardest")

    for key, exercise in exercises.items():
        where = f"exercises.{key}"
        for field, spec in exercise["fields"].items():
            at = f"{where}.fields.{field}"
            if field in RESERVED_FIELDS:
                report("reserved", at, f"{field!r} is reserved")
            if isinstance(spec, str):
                continue
            if "scale" in spec and not lookup("scales", spec["scale"]):
                report("unknown_scale", f"{at}.scale", f"unknown scale {spec['scale']}")
            units = DIMENSIONS[spec["dimension"]].get("units", {})
            if "show_as" in spec and spec["show_as"] not in units:
                report("unknown_unit", f"{at}.show_as",
                       f"{spec['show_as']!r} is not a unit of {spec['dimension']} ({', '.join(units) or 'it has none'})")

        family = exercise.get("family")
        if family == f"{name}/{key}":
            report("family", f"{where}.family", "an exercise cannot be its own family")
        elif family:
            bases = lookup("exercises", family)
            if not bases:
                report("family", f"{where}.family", f"unknown exercise {family}")
            elif all("family" in b for b in bases):
                report("family", f"{where}.family", f"{family} has a family itself; point to its base instead")

        trains = exercise.get("trains", {})
        for part in trains.get("primary", []):
            if part in trains.get("secondary", []):
                report("body_part_twice", f"{where}.trains", f"{part} is both primary and secondary")

    # A name that applies in a stated sport beats one that applies anywhere, so
    # only names with the same reach can clash.
    seen = {}
    for key, exercise in exercises.items():
        say = exercise.get("say", {})
        for word in sorted({spoken(w) for w in [key, *say.get("words", [])]}):
            for sport in sorted({spoken(s) for s in say.get("in", [])}) or [None]:
                other = seen.setdefault((word, sport), key)
                if other != key:
                    report("ambiguous_name", f"exercises.{key}.say",
                           f"{word!r} also means {other}" + (f" in {sport}" if sport else ""))
    return problems


def check_add_only(pack, packs):
    """A version must keep everything the version before it defined.

    description, link, say and show_as are free to change: they never affect what a
    logged value means.
    """
    number = lambda version: [int(n) for n in version.split(".")]
    earlier = [v for v in packs.by_name[pack["pack"]] if number(v) < number(pack["version"])]
    if not earlier:
        return []
    previous = max(earlier, key=number)
    old = packs.by_name[pack["pack"]][previous]
    problems = []

    def report(where, message):
        problems.append(Problem("not_add_only", where, f"{message} since {previous}; give the new meaning a new ID"))

    def keeps(before, after):
        """Whether all items remain, in the same order."""
        rest = iter(after)
        return all(item in rest for item in before)

    for section in ("exercises", "scales"):
        for key in old.get(section, {}):
            if key not in pack.get(section, {}):
                report(f"{section}.{key}", "has been removed")

    for key, before in old.get("scales", {}).items():
        after = pack.get("scales", {}).get(key)
        if after is None:
            continue
        if not keeps(before["levels"], after["levels"]):
            report(f"scales.{key}.levels", "levels have been removed or reordered")
        if "roughly" in before:
            a, b = before["roughly"], after.get("roughly", {})
            if a["scale"] != b.get("scale") or any(b["map"].get(k) != span for k, span in a["map"].items()):
                report(f"scales.{key}.roughly", "has changed")

    for key, before in old.get("exercises", {}).items():
        after = pack.get("exercises", {}).get(key)
        if after is None:
            continue
        where = f"exercises.{key}"
        if before.get("family") != after.get("family"):
            report(f"{where}.family", "has changed")
        if "trains" in before:
            parts = lambda e: [set(e.get("trains", {}).get(k, [])) for k in ("primary", "secondary")]
            if parts(before) != parts(after):
                report(f"{where}.trains", "has changed")
        for field, a in before["fields"].items():
            b = after["fields"].get(field)
            at = f"{where}.fields.{field}"
            if b is None:
                report(at, "has been removed")
            elif dimension_of(a) != dimension_of(b):
                report(at, "dimension has changed")
            elif dimension_of(a) == "level" and a["scale"] != b["scale"]:
                report(at, "default scale has changed")
            elif dimension_of(a) == "label" and not set(a["values"]) <= set(b["values"]):
                report(at, "values have been removed")
    return problems


# --- Logs -------------------------------------------------------------------

def check_number(value, dimension):
    """Return a (code, message) pair, or None if the value is fine."""
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return "type", f"{dimension} must be a number, not {value!r}"
    steps = DIMENSIONS[dimension].get("steps")
    if steps and value not in range(1, len(steps) + 1):
        return "range", f"{dimension} must be a whole number from 1 to {len(steps)}"
    if value < 0 and not DIMENSIONS[dimension].get("signed"):
        return "negative", f"{dimension} cannot be negative"
    return None


def check_time(text):
    try:
        datetime.fromisoformat(text)
    except ValueError as e:
        return "timestamp", f"{text!r} is not a real time: {e}"


def session_checks(data, packs):
    """What logs and plans share: pinned packs, and entries that use them."""
    problems = []

    def report(where, found):
        if found:
            problems.append(Problem(found[0], where, found[1]))

    pins = {}
    for pin in data.get("packs", []):
        name, version = pin.split("@")
        if name in pins:
            report("packs", ("duplicate_pin", f"{name} is pinned twice"))
            continue
        pins[name] = version
        if version not in packs.by_name.get(name, {}):
            report("packs", ("unknown_pack", f"{pin} is not available"))

    def lookup(section, full_id, where):
        """Find a pinned definition, or report why there is none."""
        name = full_id.split("/")[0]
        what = section[:-1]
        if name not in pins:
            report(where, ("unpinned_pack", f"{full_id} is used, but {name} is not listed under packs"))
        elif pins[name] in packs.by_name.get(name, {}):  # otherwise reported above
            found = packs.find(section, full_id, pins)
            if found:
                return found[0]
            report(where, (f"unknown_{what}", f"unknown {what} {full_id}"))
        return None

    def check_range(value, spec, where):
        """A target in a plan, with a from, a to, or both."""
        dimension = dimension_of(spec)
        ends = [value[key] for key in ("from", "to") if key in value]
        if dimension == "label":
            report(where, ("type", "a label cannot be a range"))
            return
        if dimension == "level":
            scale_id = value.get("scale", spec["scale"])
            before = len(problems)
            for end in ends:
                check_value({"scale": scale_id, "level": end}, spec, where)
            if len(problems) > before:
                return
            scale = lookup("scales", scale_id, where)
            if scale is None:
                return
            ends = [scale["levels"].index(end) for end in ends]
        elif "scale" in value:
            report(where, ("type", f"only a level has a scale, not {dimension}"))
            return
        else:
            found = [f for f in (check_number(end, dimension) for end in ends) if f]
            if found:
                report(where, found[0])
                return
        if ends[0] > ends[-1]:
            report(where, ("range", "from is higher than to"))

    def check_value(value, spec, where):
        dimension = dimension_of(spec)
        if isinstance(value, dict) and "level" not in value:
            check_range(value, spec, where)
        elif dimension == "label":
            if not isinstance(value, str):
                report(where, ("type", f"must be text, not {value!r}"))
            elif value not in spec["values"]:
                report(where, ("unknown_label", f"{value!r} is not one of: {', '.join(spec['values'])}"))
        elif dimension == "level":
            if isinstance(value, dict):
                scale_id, level = value["scale"], value["level"]
            else:
                scale_id, level = spec["scale"], value
            if not isinstance(level, str):
                report(where, ("type", f"a level must be quoted text, not {level!r}"))
                return
            scale = lookup("scales", scale_id, where)
            if scale and level not in scale["levels"]:
                report(where, ("unknown_level", f"{level!r} is not a level of {scale_id}"))
        else:
            report(where, check_number(value, dimension))

    def check_entry(entry, where):
        if "group" in entry:
            for i, inner in enumerate(entry["group"]):
                check_entry(inner, f"{where}.group.{i}")
            return
        check_sets(entry["exercise"], [(f"{where}.sets.{i}", s) for i, s in enumerate(entry["sets"])], where)

    def check_sets(exercise_id, sets, where):
        exercise = lookup("exercises", exercise_id, f"{where}.exercise")
        if exercise is None:
            return
        for set_where, performed in sets:
            for field, value in performed.items():
                at = f"{set_where}.{field}"
                if field == "end":
                    report(at, check_time(value))
                if field == "rest" and isinstance(value, dict):
                    check_range(value, "time", at)
                if field in RESERVED_FIELDS:
                    continue
                if field not in exercise["fields"]:
                    report(at, ("unknown_field", f"{exercise_id} has no field {field!r}"))
                else:
                    check_value(value, exercise["fields"][field], at)

    def check_ids(what, items):
        ids = set()
        for i, item in enumerate(items):
            if item["id"] in ids:
                report(f"{what}s.{i}.id", (f"duplicate_{what}", f"{item['id']!r} is used by an earlier {what}"))
            ids.add(item["id"])

    return SimpleNamespace(problems=problems, report=report, lookup=lookup, check_value=check_value, check_range=check_range,
                           check_entry=check_entry, check_sets=check_sets, check_ids=check_ids)


def check_log(log, packs):
    checks = session_checks(log, packs)
    problems, report, lookup, check_entry = checks.problems, checks.report, checks.lookup, checks.check_entry

    for i, m in enumerate(log.get("measurements", [])):
        report(f"measurements.{i}.at", check_time(m["at"]))
        report(f"measurements.{i}.value", check_number(m["value"], m["dimension"]))

    meanings = {}
    for alias, exercise in log.get("aliases", {}).items():
        lookup("exercises", exercise, f"aliases.{alias}")
        other = meanings.setdefault(spoken(alias), exercise)
        if other != exercise:
            report(f"aliases.{alias}", ("ambiguous_name", f"{spoken(alias)!r} also means {other}"))

    checks.check_ids("session", log.get("sessions", []))
    for i, session in enumerate(log.get("sessions", [])):
        where = f"sessions.{i}"
        report(f"{where}.start", check_time(session["start"]))
        for j, sensor in enumerate(session.get("sensors", [])):
            for key in ("average", "max"):
                if key in sensor:
                    report(f"{where}.sensors.{j}.{key}", check_number(sensor[key], sensor["dimension"]))
            if "average" in sensor and "max" in sensor and sensor["average"] > sensor["max"]:
                report(f"{where}.sensors.{j}", ("range", "the average is higher than the max"))
        for j, entry in enumerate(session.get("entries", [])):
            check_entry(entry, f"{where}.entries.{j}")
    return problems


# --- Plans ------------------------------------------------------------------

def check_plan(plan, packs):
    checks = session_checks(plan, packs)
    report = checks.report

    def check_date(item, where):
        if "date" in item:
            report(f"{where}.date", check_time(item["date"]))
            if item["date"] < plan.get("start", ""):
                report(f"{where}.date", ("range", f"{item['date']} is before the plan starts"))

    if "start" in plan:
        report("start", check_time(plan["start"]))
    end = plan.get("end")
    if isinstance(end, str):
        report("end", check_time(end))
        if end < plan.get("start", ""):
            report("end", ("range", "the plan ends before it starts"))
    if plan["plan"] in plan.get("blocks", []):
        report("blocks", ("own_block", "a plan cannot be a block of itself"))
    checks.check_ids("goal", plan.get("goals", []))
    for i, goal in enumerate(plan.get("goals", [])):
        where = f"goals.{i}"
        check_date(goal, where)
        if "exercise" in goal:
            checks.check_sets(goal["exercise"], [(f"{where}.target", goal["target"])], where)
        else:
            checks.check_value(goal["target"], goal["dimension"], f"{where}.target")
    checks.check_ids("session", plan.get("sessions", []))
    for i, session in enumerate(plan.get("sessions", [])):
        where = f"sessions.{i}"
        check_date(session, where)
        for j, skipped in enumerate(session.get("except", [])):
            at = f"{where}.except.{j}"
            if isinstance(skipped, str):
                report(at, check_time(skipped))
            else:
                report(f"{at}.from", check_time(skipped["from"]))
                report(f"{at}.to", check_time(skipped["to"]))
                if skipped["from"] > skipped["to"]:
                    report(at, ("range", "from is later than to"))
        days, every = session.get("days", []), session.get("every")
        if every and len({day % every for day in days}) < len(days):
            report(f"{where}.days", ("range", f"two of the days fall together when repeated every {every} days"))
        if isinstance(end, int) and days and max(days) > end:
            report(f"{where}.days", ("range", f"the plan ends on day {end}"))
        if isinstance(end, str) and session.get("date", "") > end:
            report(f"{where}.date", ("range", f"the plan ends on {end}"))
        if isinstance(session.get("duration"), dict):
            checks.check_range(session["duration"], "time", f"{where}.duration")
        for j, entry in enumerate(session.get("entries", [])):
            checks.check_entry(entry, f"{where}.entries.{j}")
    return checks.problems


# --- Analytics --------------------------------------------------------------

def check_analytics(analytics, packs):
    problems = []
    report = lambda code, where, message: problems.append(Problem(code, where, message))

    for scale_id, points in analytics.get("points", {}).items():
        scales = packs.find("scales", scale_id)
        if not scales:
            report("unknown_scale", f"points.{scale_id}", f"unknown scale {scale_id}")
            continue
        for level in points:
            if not any(level in s["levels"] for s in scales):
                report("unknown_level", f"points.{scale_id}.{level}", f"{level!r} is not a level of {scale_id}")

    for exercise in analytics.get("bodyweight", {}):
        if not packs.find("exercises", exercise):
            report("unknown_exercise", f"bodyweight.{exercise}", f"unknown exercise {exercise}")

    for name, metric in analytics.get("metrics", {}).items():
        where = f"metrics.{name}"
        exercises = packs.find("exercises", metric["exercise"])
        if not exercises:
            report("unknown_exercise", f"{where}.exercise", f"unknown exercise {metric['exercise']}")
            continue
        fields = {f: s for e in exercises for f, s in e["fields"].items()}
        weights = metric["weights"]
        for field in weights:
            if field not in fields:
                report("unknown_field", f"{where}.weights.{field}", f"{metric['exercise']} has no field {field!r}")
            elif dimension_of(fields[field]) == "label":
                report("mixed_dimensions", f"{where}.weights.{field}", "a label has no size, so it cannot be weighted")
        used = {dimension_of(fields[f]) for f in weights if f in fields}
        if len(used) > 1 and any(isinstance(w, str) for w in weights.values()):
            report("mixed_dimensions", f"{where}.weights",
                   f"adding {', '.join(sorted(used))} together needs a number for every weight")

    for i, group in enumerate(analytics.get("same_exercise", [])):
        for exercise in group:
            if not packs.find("exercises", exercise):
                report("unknown_exercise", f"same_exercise.{i}", f"unknown exercise {exercise}")
    return problems


def load_of(exercise, performed, bodyweight=None, body_mass=None):
    """The load of one set in kilograms, or None if it is not known.

    bodyweight is the exercise's share in the analytics file, if it has one.
    body_mass is the latest reading at or before the start of the session.
    """
    if "load" in exercise["fields"]:
        weight = performed.get("load")
    else:
        weight = performed.get("added_load", 0) if bodyweight is not None else None
    if bodyweight is None or weight is None:
        return weight
    return None if body_mass is None else body_mass * bodyweight + weight


# --- Putting it together ----------------------------------------------------

CHECKS = {"pack": lambda pack, packs: check_pack(pack, packs) + check_add_only(pack, packs), "log": check_log, "plan": check_plan, "analytics": check_analytics}


def validate(texts, pack_texts=None):
    """Validate {name: YAML text}. pack_texts holds further packs to look things up in.

    Returns {name: [Problem]}. Names from pack_texts appear only if they have problems.
    """
    packs, loaded, results = Packs(), {}, {}
    for name, text in {**(pack_texts or {}), **texts}.items():
        data, problems = load(text)
        kind = kind_of(data)
        if not problems and kind is None:
            problems = [Problem("structure", "", "cannot tell whether this is a pack, a log, a plan or analytics")]
        elif not problems:
            problems = check_structure(kind, data)
        if not problems and kind == "pack":
            problems = packs.add(data)
        if not problems:
            loaded[name] = kind, data
        results[name] = problems
    for name, (kind, data) in loaded.items():
        results[name] = CHECKS[kind](data, packs)
    return {name: p for name, p in results.items() if p or name in texts}


def main(argv=None):
    parser = argparse.ArgumentParser(description="Validate packs, logs, plans and analytics files.")
    parser.add_argument("files", nargs="+", type=Path)
    parser.add_argument("--packs", nargs="+", type=Path, default=[ROOT / "packs"], metavar="PATH",
                        help="pack files, or folders of them, to look things up in (default: this repo's packs)")
    args = parser.parse_args(argv)

    files = {p.resolve(): str(p) for p in args.files}
    extra = {}
    for path in args.packs:
        if not path.exists():
            parser.error(f"{path} does not exist")
        for p in sorted(path.rglob("*.yaml")) if path.is_dir() else [path]:
            if p.resolve() not in files:
                extra[p.resolve()] = str(p)
    try:
        read = lambda paths: {name: p.read_text(encoding="utf-8") for p, name in paths.items()}
        results = validate(read(files), read(extra))
    except (OSError, UnicodeDecodeError) as e:
        parser.error(str(e))

    failed = False
    for name, problems in results.items():
        failed = failed or bool(problems)
        print(f"{name}: {'ok' if not problems else ''}".rstrip())
        for problem in problems:
            print(f"  {problem}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
