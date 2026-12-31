// The same files as test_validator.py, run through the TypeScript validator.
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { parse, stringify } from "yaml";
import { load, loadOf, packs, validate, vocabulary } from "../dist/validate.js";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const list = (folder) => readdirSync(new URL(`../${folder}/`, import.meta.url)).map((file) => `${folder}/${file}`);
const available = { ...packs, my: read("examples/my.yaml") };

function check(text) {
  const results = validate({ file: text }, available);
  assert.deepEqual(Object.keys(results), ["file"], JSON.stringify(results));
  return results.file;
}

test("packs are valid", () => {
  assert.ok(Object.keys(packs).length >= 5);
  assert.ok(Object.values(validate(available)).every((problems) => problems.length === 0));
});

for (const path of [...list("tests/valid"), "examples/log.yaml", "examples/analytics.yaml", "examples/plan.yaml", "examples/program.yaml"]) {
  test(path, () => assert.deepEqual(check(read(path)), []));
}

for (const path of list("tests/invalid")) {
  test(path, () => {
    const text = read(path);
    const [, code, says] = /^# expect: (.+)\n# says: (.+)\n/.exec(text);
    const problems = check(text);
    assert.deepEqual(problems.map((p) => p.code), [code], JSON.stringify(problems));
    assert.ok(`${problems[0].where}: ${problems[0].message}`.includes(says), problems[0].message);
  });
}

const { before, cases } = parse(read("tests/add_only.yaml"));
for (const { from, to, where } of cases) {
  test(`add-only: ${JSON.stringify(from)} to ${JSON.stringify(to)}`, () => {
    assert.ok(before.includes(from));
    const after = before.replace(from, () => to).replace('"0.9"', '"0.10"');
    const results = validate({ before, after }, available);
    assert.deepEqual(results.before, []);
    assert.deepEqual(results.after.map((p) => [p.code, p.where]), where ? [["not_add_only", where]] : []);
  });
}

for (const { exercise, bodyweight, body_mass: bodyMass, set, load: expected } of parse(read("tests/loads.yaml"))) {
  test(`load: ${exercise} ${JSON.stringify(set)} at ${bodyMass} kg, share ${bodyweight}`, () => {
    const [pack, name] = exercise.split("/");
    assert.equal(loadOf(parse(packs[`packs/${pack}/0.1.yaml`]).exercises[name], set, { bodyweight, bodyMass }), expected);
  });
}

test("each log keeps its own version", () => {
  const pack = (version, fields) => `pack: x\nversion: "${version}"\nexercises: {a: {fields: {${fields}}}}`;
  const log = (version) => `version: "0.1"\npacks: [x@${version}]\nsessions:\n  - id: a\n    start: "2026-12-30"\n    entries: [{exercise: x/a, sets: [{laps: 1}]}]`;
  const results = validate({ old: log("0.9"), new: log("0.10") }, { a: pack("0.9", "reps: count"), b: pack("0.10", "reps: count, laps: count") });
  assert.deepEqual(results.old.map((p) => p.code), ["unknown_field"]);
  assert.deepEqual(results.new, []);
});

test("the same pack twice", () => {
  const text = 'pack: x\nversion: "0.1"';
  assert.deepEqual(validate({ a: text, b: text }).b.map((p) => p.code), ["duplicate_pack"]);
});

test("names that JavaScript objects already have", () => {
  const log = 'version: "0.1"\npacks: [core@0.1]\nsessions: [{id: a, start: "2026-12-30", entries: [{exercise: core/constructor, sets: [{}]}]}]';
  assert.deepEqual(check(log).map((p) => p.code), ["unknown_exercise"]);
});

test("writing YAML as the README says", () => {
  const same = ["yes", "27:30"];
  const data = { version: "0.1", packs: ["core@0.1"], aliases: { no: "core/pull_up" }, sessions: [{ id: "010", start: "2026-12-30", entries: [
    { exercise: "core/pull_up", tags: same, sets: [{ reps: 5 }] }, { exercise: "core/dip", tags: same, sets: [{ reps: 5, added_load: 2.5 }] }] }] };
  const text = stringify(data, { defaultStringType: "QUOTE_DOUBLE", aliasDuplicateObjects: false });
  assert.deepEqual(check(text), []);
  assert.deepEqual(JSON.parse(JSON.stringify(load(text).data)), data);
});

test("the vocabulary is available", () => assert.equal(vocabulary.dimensions.time.units.min.factor, 60));
