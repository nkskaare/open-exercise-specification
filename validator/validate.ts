/**
 * Validate packs, logs, plans and analytics files. The same rules as validate.py, with
 * the same error codes. Needs no file system.
 */
import { Ajv2020, type ErrorObject } from "ajv/dist/2020.js";
import { isAlias, isMap, isScalar, isSeq, LineCounter, parseDocument, visit, type Node } from "yaml";
import { packs as builtInPacks, schemas, vocabulary } from "./embedded.js";
import type { Analytics, Entry, Exercise, Field, FieldObject, Log, Pack, PerformedSet, Plan, PlanEntry, Range, Scale } from "./types.js";

export type * from "./types.js";
export { vocabulary };
/** The packs in this repo: file name to YAML text. */
export const packs: Readonly<Record<string, string>> = builtInPacks;

export interface Problem { code: string; where: string; message: string }
export type Kind = "pack" | "log" | "plan" | "analytics";

const DIMENSIONS = vocabulary.dimensions;
const RESERVED_FIELDS = new Set(["side", "rest", "end"]);

type Dict<T> = Record<string, T>;
/** Own properties only, so that names such as "constructor" are safe. */
const get = <T>(object: Dict<T> | undefined, key: string): T | undefined =>
  object && Object.hasOwn(object, key) ? object[key] : undefined;
const entries = <T>(object: Dict<T> | undefined): [string, T][] => Object.entries(object ?? {});
const show = (value: unknown): string => (typeof value === "string" ? `'${value}'` : JSON.stringify(value));
const split = (fullId: string) => fullId.split("/") as [string, string];

// --- Reading YAML -----------------------------------------------------------

/** Unquoted values that YAML 1.1 and 1.2 parsers read differently. */
const AMBIGUOUS = new RegExp("^(?:" + [
  "y|yes|n|no|on|off", // booleans in 1.1
  "[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+(?:\\.[0-9_]*)?", // 27:30 is 1650 in 1.1
  "=", // a special value in 1.1
  "[-+]?0[0-9_]+", // octal in 1.1
  "[-+]?0[box][0-9a-f_]+",
  "[-+]?[0-9][0-9_]*_[0-9_]*(?:\\.[0-9_]*)?", // 1_000
  "[-+]?(?:[0-9]+\\.?[0-9]*|\\.[0-9]+)e[0-9]+", // 1e3 is text in 1.1
  "[-+]\\.[0-9]+(?:e[-+]?[0-9]+)?", // -.5 is text to some parsers
  "[0-9]{4}-[0-9]{1,2}-[0-9]{1,2}(?:[t\\s].*)?", // timestamps
].join("|") + ")$", "i");

/** Invisible characters that parsers refuse, or treat differently. */
const INVISIBLE = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u2028\u2029\ufffe\uffff]|(?<!^)\ufeff/;

class YamlProblem extends Error {
  constructor(readonly code: string, readonly node: unknown, message: string) { super(message); }
}

function construct(node: Node | null, inBrackets = false): unknown {
  if (node === null) return null;
  if (isSeq(node)) return node.items.map((item) => construct(item as Node | null, inBrackets || node.flow));
  if (isMap(node)) {
    const result: Dict<unknown> = Object.create(null);
    const flow = inBrackets || node.flow;
    for (const pair of node.items) {
      const keyNode = pair.key as Node | null;
      const key = construct(keyNode, flow);
      if (typeof key !== "string") throw new YamlProblem("type", keyNode ?? node, `key ${show(key)} must be text; quote it`);
      if (key === "<<") throw new YamlProblem("alias", keyNode, "merge keys are not allowed; write it out in full");
      if (Object.hasOwn(result, key)) throw new YamlProblem("duplicate_key", keyNode, `key ${show(key)} appears twice`);
      result[key] = construct(pair.value as Node | null, flow);
    }
    return result;
  }
  if (!isScalar(node)) throw new YamlProblem("yaml", node, "unexpected content");
  if (node.type === "PLAIN") {
    const source = node.source ?? "";
    // Valid YAML 1.2, but not every parser accepts it.
    if (source.includes("\t")) throw new YamlProblem("yaml", node, "found character '\\t' in unquoted text; quote it");
    if (inBrackets && /^:|\?/.test(source)) {
      throw new YamlProblem("yaml", node, `found '${source.startsWith(":") ? ":" : "?"}' in unquoted text inside brackets; quote it`);
    }
    if (AMBIGUOUS.test(source)) {
      throw new YamlProblem("quote", node, `${source} means different things to different YAML parsers; ` +
        "quote it if it is text, or write it as a plain decimal number");
    }
    if (/^[-+]?\.(inf|nan)$/i.test(source)) throw new YamlProblem("type", node, `${source} is not a usable number`);
  }
  return node.value;
}

/** Parse YAML text under the rules in SPEC.md. The data is only usable if there are no problems. */
export function load(text: string): { data: unknown; problems: Problem[] } {
  const lines = new LineCounter();
  const line = (offset: number) => `line ${lines.linePos(offset).line}`;
  const invisible = INVISIBLE.exec(text);
  if (invisible) {
    const code = invisible[0].charCodeAt(0).toString(16).toUpperCase().padStart(4, "0");
    return { data: null, problems: [{ code: "yaml", where: `line ${text.slice(0, invisible.index).split("\n").length}`, message: `invisible character U+${code} is not allowed` }] };
  }
  const document = parseDocument(text, { version: "1.2", schema: "core", uniqueKeys: false, lineCounter: lines, prettyErrors: false });
  const error = document.errors[0] ?? document.warnings[0];
  if (error) return { data: null, problems: [{ code: "yaml", where: line(error.pos[0]), message: error.message }] };
  try {
    visit(document, {
      Node(_, node) {
        if (isAlias(node) || node.anchor) {
          throw new YamlProblem("alias", node, "anchors and aliases are not allowed; write it out in full");
        }
      },
    });
    return { data: construct(document.contents), problems: [] };
  } catch (e) {
    if (!(e instanceof YamlProblem)) throw e;
    const offset = (e.node as Node | null)?.range?.[0] ?? 0;
    return { data: null, problems: [{ code: e.code, where: line(offset), message: e.message }] };
  }
}

// --- Structure --------------------------------------------------------------

const ajv = new Ajv2020({ allErrors: true, verbose: true, strict: false });
for (const [name, schema] of Object.entries(schemas)) ajv.addSchema(schema, name);

/** Which part a file is, judged by its top-level keys. */
export function kindOf(data: unknown): Kind | null {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return null;
  const has = (...keys: string[]) => keys.some((key) => Object.hasOwn(data, key));
  if (has("pack")) return "pack";
  if (has("plan")) return "plan";
  if (has("sessions", "measurements", "packs")) return "log";
  if (has("points", "bodyweight", "metrics", "same_exercise")) return "analytics";
  return null;
}

function describe(e: ErrorObject): string {
  const value = show(e.data);
  const limit = e.schema as number;
  switch (e.keyword) {
    case "enum": return `${value} is not one of: ${(e.schema as unknown[]).join(", ")}`;
    case "const": return `${show(e.schema)} was expected`;
    case "false schema": return "is not allowed here";
    case "anyOf": return e.parentSchema?.description ?? "is not valid";
    case "pattern": {
      const help = e.parentSchema?.description;
      return help ? `${show(e.propertyName ?? e.data)} is not valid. ${help}` : `${show(e.propertyName ?? e.data)} does not match '${e.schema}'`;
    }
    case "type": return `${value} is not of type ${[e.schema].flat().map(show).join(", ")}`;
    case "required": return `${show(e.params.missingProperty)} is a required property`;
    case "dependentRequired": return `${show(e.params.missingProperty)} is a dependency of ${show(e.params.property)}`;
    case "additionalProperties": return `Additional properties are not allowed (${show(e.params.additionalProperty)} was unexpected)`;
    case "minimum": return `${value} is less than the minimum of ${limit}`;
    case "exclusiveMinimum": return `${value} is less than or equal to the minimum of ${limit}`;
    case "maximum": return `${value} is greater than the maximum of ${limit}`;
    case "minItems": case "minProperties": return limit === 1 ? `${value} should be non-empty` : `${value} is too short`;
    case "maxItems": return `${value} is too long`;
    case "uniqueItems": return `${value} has non-unique elements`;
    default: return e.message ?? e.keyword;
  }
}

function checkStructure(kind: Kind, data: unknown): Problem[] {
  const check = ajv.getSchema(`${kind}.schema.json`)!;
  if (check(data)) return [];
  return check.errors!
    // These only repeat, or lead up to, another error.
    .filter((e) => e.keyword !== "if" && e.keyword !== "propertyNames" && !/\/anyOf\/\d/.test(e.schemaPath))
    .map((e) => ({
      code: "structure",
      where: e.instancePath.split("/").slice(1).map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~")).join("."),
      message: describe(e),
    }));
}

// --- Packs ------------------------------------------------------------------

const dimensionOf = (field: Field): string => (typeof field === "string" ? field : field.dimension);

/** Spoken names ignore case, hyphens, underscores and extra spaces. */
export const spoken = (text: string): string =>
  text.toLowerCase().replace(/[-_]/g, " ").split(/\s+/).filter(Boolean).join(" ");

function compareVersions(a: string, b: string): number {
  const [x, y] = [a.split(".").map(Number), b.split(".").map(Number)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) {
    const difference = (x[i] ?? -1) - (y[i] ?? -1);
    if (difference) return difference;
  }
  return 0;
}

interface Sections { exercises: Exercise; scales: Scale }

/** All available packs, possibly several versions of each. */
class Packs {
  private byName = new Map<string, Map<string, Pack>>();

  add(pack: Pack): Problem[] {
    const versions = this.versions(pack.pack);
    if (versions.has(pack.version)) {
      return [{ code: "duplicate_pack", where: "pack", message: `${pack.pack} ${pack.version} is defined in more than one file` }];
    }
    this.byName.set(pack.pack, versions.set(pack.version, pack));
    return [];
  }

  versions(name: string): Map<string, Pack> {
    return this.byName.get(name) ?? new Map();
  }

  /** All definitions of an exercise or scale. With pins, only the pinned version's. */
  find<S extends keyof Sections>(section: S, fullId: string, pins?: Map<string, string>): Sections[S][] {
    const [name, item] = split(fullId);
    return [...this.versions(name)]
      .filter(([version]) => !pins || pins.get(name) === version)
      .map(([, pack]) => get(pack[section] as Dict<Sections[S]> | undefined, item))
      .filter((found) => found !== undefined);
  }
}

function checkPack(pack: Pack, available: Packs): Problem[] {
  const problems: Problem[] = [];
  const report = (code: string, where: string, message: string) => problems.push({ code, where, message });
  const name = pack.pack;

  function lookup<S extends keyof Sections>(section: S, fullId: string): Sections[S][] {
    // A reference to this pack means this version of it.
    const [owner, item] = split(fullId);
    if (owner !== name) return available.find(section, fullId);
    const found = get(pack[section] as Dict<Sections[S]> | undefined, item);
    return found === undefined ? [] : [found];
  }

  for (const [key, scale] of entries(pack.scales)) {
    if (!scale.roughly) continue;
    const where = `scales.${key}.roughly`;
    const target = scale.roughly.scale;
    if (target === `${name}/${key}`) {
      report("scale", `${where}.scale`, "a scale cannot map to itself");
      continue;
    }
    const levels = lookup("scales", target).at(-1)?.levels;
    if (!levels) report("unknown_scale", `${where}.scale`, `unknown scale ${target}`);
    for (const [level, span] of entries(scale.roughly.map)) {
      const at = `${where}.map.${level}`;
      if (!scale.levels.includes(level)) report("unknown_level", at, `${show(level)} is not a level of this scale`);
      if (!levels) continue;
      const unknown = span.filter((s) => !levels.includes(s));
      for (const s of unknown) report("unknown_level", at, `${show(s)} is not a level of ${target}`);
      if (!unknown.length && levels.indexOf(span[0]) > levels.indexOf(span[1])) {
        report("scale", at, "a range must run from easiest to hardest");
      }
    }
  }

  for (const [key, exercise] of entries(pack.exercises)) {
    const where = `exercises.${key}`;
    for (const [field, spec] of entries(exercise.fields)) {
      const at = `${where}.fields.${field}`;
      if (RESERVED_FIELDS.has(field)) report("reserved", at, `${show(field)} is reserved`);
      if (typeof spec === "string") continue;
      if (spec.scale !== undefined && !lookup("scales", spec.scale).length) {
        report("unknown_scale", `${at}.scale`, `unknown scale ${spec.scale}`);
      }
      const units = DIMENSIONS[spec.dimension]?.units ?? {};
      if (spec.show_as !== undefined && !Object.hasOwn(units, spec.show_as)) {
        report("unknown_unit", `${at}.show_as`,
          `${show(spec.show_as)} is not a unit of ${spec.dimension} (${Object.keys(units).join(", ") || "it has none"})`);
      }
    }

    if (exercise.family === `${name}/${key}`) {
      report("family", `${where}.family`, "an exercise cannot be its own family");
    } else if (exercise.family !== undefined) {
      const bases = lookup("exercises", exercise.family);
      if (!bases.length) {
        report("family", `${where}.family`, `unknown exercise ${exercise.family}`);
      } else if (bases.every((base) => base.family !== undefined)) {
        report("family", `${where}.family`, `${exercise.family} has a family itself; point to its base instead`);
      }
    }

    for (const part of exercise.trains?.primary ?? []) {
      if (exercise.trains?.secondary?.includes(part)) {
        report("body_part_twice", `${where}.trains`, `${part} is both primary and secondary`);
      }
    }
  }

  // A name that applies in a stated sport beats one that applies anywhere, so
  // only names with the same reach can clash.
  const seen = new Map<string, string>();
  for (const [key, exercise] of entries(pack.exercises)) {
    const words = new Set([key, ...(exercise.say?.words ?? [])].map(spoken));
    const sports = new Set<string | null>((exercise.say?.in ?? []).map(spoken));
    for (const word of [...words].sort()) {
      for (const sport of sports.size ? [...sports].sort() : [null]) {
        const id = JSON.stringify([word, sport]);
        const other = seen.get(id) ?? key;
        seen.set(id, other);
        if (other !== key) {
          report("ambiguous_name", `exercises.${key}.say`, `${show(word)} also means ${other}${sport === null ? "" : ` in ${sport}`}`);
        }
      }
    }
  }
  return problems;
}

/**
 * A version must keep everything the version before it defined.
 *
 * description, link, say and show_as are free to change: they never affect what
 * a logged value means.
 */
function checkAddOnly(pack: Pack, available: Packs): Problem[] {
  const versions = available.versions(pack.pack);
  const previous = [...versions.keys()].filter((v) => compareVersions(v, pack.version) < 0).sort(compareVersions).at(-1);
  if (previous === undefined) return [];
  const old = versions.get(previous)!;
  const problems: Problem[] = [];
  const report = (where: string, message: string) =>
    problems.push({ code: "not_add_only", where, message: `${message} since ${previous}; give the new meaning a new ID` });
  const sameItems = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((item) => b.includes(item));

  for (const section of ["exercises", "scales"] as const) {
    for (const [key] of entries<Exercise | Scale>(old[section])) {
      if (!get<Exercise | Scale>(pack[section], key)) report(`${section}.${key}`, "has been removed");
    }
  }

  for (const [key, before] of entries(old.scales)) {
    const after = get(pack.scales, key);
    if (!after) continue;
    const kept = after.levels.filter((level) => before.levels.includes(level));
    if (kept.join("\n") !== before.levels.join("\n")) report(`scales.${key}.levels`, "levels have been removed or reordered");
    if (before.roughly) {
      const same = before.roughly.scale === after.roughly?.scale && entries(before.roughly.map).every(([level, span]) => {
        const now = get(after.roughly?.map, level);
        return now !== undefined && now[0] === span[0] && now[1] === span[1];
      });
      if (!same) report(`scales.${key}.roughly`, "has changed");
    }
  }

  for (const [key, before] of entries(old.exercises)) {
    const after = get(pack.exercises, key);
    if (!after) continue;
    const where = `exercises.${key}`;
    if (before.family !== after.family) report(`${where}.family`, "has changed");
    if (before.trains && !(sameItems(before.trains.primary, after.trains?.primary) &&
        sameItems(before.trains.secondary, after.trains?.secondary))) {
      report(`${where}.trains`, "has changed");
    }
    for (const [field, a] of entries(before.fields)) {
      const b = get(after.fields, field);
      const at = `${where}.fields.${field}`;
      if (b === undefined) {
        report(at, "has been removed");
      } else if (dimensionOf(a) !== dimensionOf(b)) {
        report(at, "dimension has changed");
      } else if (dimensionOf(a) === "level" && (a as FieldObject).scale !== (b as FieldObject).scale) {
        report(at, "default scale has changed");
      } else if (dimensionOf(a) === "label" && !(a as FieldObject).values!.every((v) => (b as FieldObject).values!.includes(v))) {
        report(at, "values have been removed");
      }
    }
  }
  return problems;
}

// --- Logs -------------------------------------------------------------------

type Found = [code: string, message: string] | null;

function checkNumber(value: unknown, dimension: string): Found {
  if (typeof value !== "number") return ["type", `${dimension} must be a number, not ${show(value)}`];
  const steps = DIMENSIONS[dimension]?.steps;
  if (steps && !(Number.isInteger(value) && value >= 1 && value <= steps.length)) {
    return ["range", `${dimension} must be a whole number from 1 to ${steps.length}`];
  }
  if (value < 0 && !DIMENSIONS[dimension]?.signed) return ["negative", `${dimension} cannot be negative`];
  return null;
}

/** The structure has been checked, so only impossible times are left to find. */
function checkTime(text: string): Found {
  const [year, month, day, hour = 0, minute = 0, second = 0] = text.split(/[-T:.Z+]/).map(Number) as [number, number, number, ...number[]];
  const offset = /T.*[+-](\d\d):(\d\d)$/.exec(text);
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1] ?? 0;
  const real = year >= 1 && day >= 1 && day <= days &&
    (!text.includes("T") || (hour < 24 && minute < 60 && (/T\d\d:\d\d:/.test(text) ? second < 60 : true))) &&
    (!offset || (Number(offset[1]) < 24 && Number(offset[2]) < 60));
  return real ? null : ["timestamp", `${show(text)} is not a real time`];
}

/** What logs and plans share: pinned packs, and entries that use them. */
function sessionChecks(data: Log | Plan, available: Packs) {
  const problems: Problem[] = [];
  const report = (where: string, found: Found) => {
    if (found) problems.push({ code: found[0], where, message: found[1] });
  };

  const pins = new Map<string, string>();
  for (const pin of data.packs ?? []) {
    const [name, version] = pin.split("@") as [string, string];
    if (pins.has(name)) {
      report("packs", ["duplicate_pin", `${name} is pinned twice`]);
      continue;
    }
    pins.set(name, version);
    if (!available.versions(name).has(version)) report("packs", ["unknown_pack", `${pin} is not available`]);
  }

  /** Find a pinned definition, or report why there is none. */
  function lookup<S extends keyof Sections>(section: S, fullId: string, where: string): Sections[S] | null {
    const [name] = split(fullId);
    const version = pins.get(name);
    const what = section.slice(0, -1);
    if (version === undefined) {
      report(where, ["unpinned_pack", `${fullId} is used, but ${name} is not listed under packs`]);
    } else if (available.versions(name).has(version)) { // otherwise reported above
      const [found] = available.find(section, fullId, pins);
      if (found) return found;
      report(where, [`unknown_${what}`, `unknown ${what} ${fullId}`]);
    }
    return null;
  }

  /** A target in a plan, with a from, a to, or both. */
  function checkRange(value: Range<unknown>, spec: Field, where: string): void {
    const dimension = dimensionOf(spec);
    let ends = [value.from, value.to].filter((end) => end !== undefined);
    if (dimension === "label") {
      report(where, ["type", "a label cannot be a range"]);
      return;
    }
    if (dimension === "level") {
      const scaleId = value.scale ?? (spec as FieldObject).scale!;
      const before = problems.length;
      for (const level of ends) checkValue({ scale: scaleId, level }, spec, where);
      if (problems.length > before) return;
      const scale = lookup("scales", scaleId, where);
      if (!scale) return;
      ends = ends.map((level) => scale.levels.indexOf(level as string));
    } else if (value.scale !== undefined) {
      report(where, ["type", `only a level has a scale, not ${dimension}`]);
      return;
    } else {
      const found = ends.map((end) => checkNumber(end, dimension)).find(Boolean);
      if (found) {
        report(where, found);
        return;
      }
    }
    if ((ends[0] as number) > (ends.at(-1) as number)) report(where, ["range", "from is higher than to"]);
  }

  function checkValue(value: unknown, spec: Field, where: string): void {
    const dimension = dimensionOf(spec);
    if (typeof value === "object" && value !== null && !Object.hasOwn(value, "level")) {
      checkRange(value, spec, where);
      return;
    }
    const { values = [], scale: defaultScale = "" } = typeof spec === "string" ? {} as Partial<FieldObject> : spec;
    if (dimension === "label") {
      if (typeof value !== "string") report(where, ["type", `must be text, not ${show(value)}`]);
      else if (!values.includes(value)) report(where, ["unknown_label", `${show(value)} is not one of: ${values.join(", ")}`]);
    } else if (dimension === "level") {
      const { scale: scaleId, level } = typeof value === "object" ? value as { scale: string; level: unknown } : { scale: defaultScale, level: value };
      if (typeof level !== "string") {
        report(where, ["type", `a level must be quoted text, not ${show(level)}`]);
        return;
      }
      const scale = lookup("scales", scaleId, where);
      if (scale && !scale.levels.includes(level)) report(where, ["unknown_level", `${show(level)} is not a level of ${scaleId}`]);
    } else {
      report(where, checkNumber(value, dimension));
    }
  }

  function checkEntry(entry: Entry | PlanEntry, where: string): void {
    if ("group" in entry) {
      entry.group.forEach((inner, i) => checkEntry(inner, `${where}.group.${i}`));
      return;
    }
    checkSets(entry.exercise, entry.sets.map((performed, i) => [`${where}.sets.${i}`, performed]), where);
  }

  function checkSets(exerciseId: string, sets: [string, object][], where: string): void {
    const exercise = lookup("exercises", exerciseId, `${where}.exercise`);
    if (!exercise) return;
    for (const [setWhere, performed] of sets) {
      for (const [field, value] of Object.entries(performed) as [string, unknown][]) {
        const at = `${setWhere}.${field}`;
        if (field === "end") report(at, checkTime(value as string));
        if (field === "rest" && typeof value === "object") checkRange(value as Range<number>, "time", at);
        if (RESERVED_FIELDS.has(field)) continue;
        const spec = get(exercise.fields, field);
        if (spec === undefined) report(at, ["unknown_field", `${exerciseId} has no field ${show(field)}`]);
        else checkValue(value, spec, at);
      }
    }
  }

  function checkIds(what: "session" | "goal", items: { id: string }[]): void {
    const ids = new Set<string>();
    items.forEach(({ id }, i) => {
      if (ids.has(id)) report(`${what}s.${i}.id`, [`duplicate_${what}`, `${show(id)} is used by an earlier ${what}`]);
      ids.add(id);
    });
  }

  return { problems, report, lookup, checkValue, checkRange, checkEntry, checkSets, checkIds };
}

function checkLog(log: Log, available: Packs): Problem[] {
  const { problems, report, lookup, checkEntry, checkIds } = sessionChecks(log, available);

  log.measurements?.forEach((m, i) => {
    report(`measurements.${i}.at`, checkTime(m.at));
    report(`measurements.${i}.value`, checkNumber(m.value, m.dimension));
  });

  const meanings = new Map<string, string>();
  for (const [alias, exercise] of entries(log.aliases)) {
    lookup("exercises", exercise, `aliases.${alias}`);
    const other = meanings.get(spoken(alias)) ?? exercise;
    meanings.set(spoken(alias), other);
    if (other !== exercise) report(`aliases.${alias}`, ["ambiguous_name", `${show(spoken(alias))} also means ${other}`]);
  }

  checkIds("session", log.sessions ?? []);
  log.sessions?.forEach((session, i) => {
    const where = `sessions.${i}`;
    report(`${where}.start`, checkTime(session.start));
    session.sensors?.forEach((sensor, j) => {
      const at = `${where}.sensors.${j}`;
      for (const key of ["average", "max"] as const) {
        if (sensor[key] !== undefined) report(`${at}.${key}`, checkNumber(sensor[key], sensor.dimension));
      }
      if (sensor.average !== undefined && sensor.max !== undefined && sensor.average > sensor.max) {
        report(at, ["range", "the average is higher than the max"]);
      }
    });
    session.entries?.forEach((entry, j) => checkEntry(entry, `${where}.entries.${j}`));
  });
  return problems;
}

// --- Plans ------------------------------------------------------------------

function checkPlan(plan: Plan, available: Packs): Problem[] {
  const { problems, report, checkValue, checkRange, checkEntry, checkSets, checkIds } = sessionChecks(plan, available);
  const checkDate = ({ date }: { date?: string }, where: string) => {
    if (date === undefined) return;
    report(`${where}.date`, checkTime(date));
    if (date < (plan.start ?? "")) report(`${where}.date`, ["range", `${date} is before the plan starts`]);
  };

  if (plan.start !== undefined) report("start", checkTime(plan.start));
  const { end } = plan;
  if (typeof end === "string") {
    report("end", checkTime(end));
    if (end < (plan.start ?? "")) report("end", ["range", "the plan ends before it starts"]);
  }
  if (plan.blocks?.includes(plan.plan)) report("blocks", ["own_block", "a plan cannot be a block of itself"]);
  checkIds("goal", plan.goals ?? []);
  plan.goals?.forEach((goal, i) => {
    const where = `goals.${i}`;
    checkDate(goal, where);
    if (goal.exercise !== undefined) checkSets(goal.exercise, [[`${where}.target`, goal.target]], where);
    else checkValue(goal.target, goal.dimension, `${where}.target`);
  });
  checkIds("session", plan.sessions ?? []);
  plan.sessions?.forEach((session, i) => {
    const where = `sessions.${i}`;
    checkDate(session, where);
    session.except?.forEach((skipped, j) => {
      const at = `${where}.except.${j}`;
      if (typeof skipped === "string") {
        report(at, checkTime(skipped));
        return;
      }
      report(`${at}.from`, checkTime(skipped.from));
      report(`${at}.to`, checkTime(skipped.to));
      if (skipped.from > skipped.to) report(at, ["range", "from is later than to"]);
    });
    const { days = [], every } = session;
    if (every !== undefined && new Set(days.map((day) => day % every)).size < days.length) {
      report(`${where}.days`, ["range", `two of the days fall together when repeated every ${every} days`]);
    }
    if (typeof end === "number" && Math.max(0, ...days) > end) report(`${where}.days`, ["range", `the plan ends on day ${end}`]);
    if (typeof end === "string" && (session.date ?? "") > end) report(`${where}.date`, ["range", `the plan ends on ${end}`]);
    if (typeof session.duration === "object") checkRange(session.duration, "time", `${where}.duration`);
    session.entries?.forEach((entry, j) => checkEntry(entry, `${where}.entries.${j}`));
  });
  return problems;
}

// --- Analytics --------------------------------------------------------------

function checkAnalytics(analytics: Analytics, available: Packs): Problem[] {
  const problems: Problem[] = [];
  const report = (code: string, where: string, message: string) => problems.push({ code, where, message });

  for (const [scaleId, points] of entries(analytics.points)) {
    const scales = available.find("scales", scaleId);
    if (!scales.length) {
      report("unknown_scale", `points.${scaleId}`, `unknown scale ${scaleId}`);
      continue;
    }
    for (const level of Object.keys(points)) {
      if (!scales.some((scale) => scale.levels.includes(level))) {
        report("unknown_level", `points.${scaleId}.${level}`, `${show(level)} is not a level of ${scaleId}`);
      }
    }
  }

  for (const exercise of Object.keys(analytics.bodyweight ?? {})) {
    if (!available.find("exercises", exercise).length) {
      report("unknown_exercise", `bodyweight.${exercise}`, `unknown exercise ${exercise}`);
    }
  }

  for (const [name, metric] of entries(analytics.metrics)) {
    const where = `metrics.${name}`;
    const exercises = available.find("exercises", metric.exercise);
    if (!exercises.length) {
      report("unknown_exercise", `${where}.exercise`, `unknown exercise ${metric.exercise}`);
      continue;
    }
    const fields = new Map(exercises.flatMap((exercise) => entries(exercise.fields)));
    const used = new Set<string>();
    for (const field of Object.keys(metric.weights)) {
      const spec = fields.get(field);
      if (spec === undefined) {
        report("unknown_field", `${where}.weights.${field}`, `${metric.exercise} has no field ${show(field)}`);
        continue;
      }
      used.add(dimensionOf(spec));
      if (dimensionOf(spec) === "label") {
        report("mixed_dimensions", `${where}.weights.${field}`, "a label has no size, so it cannot be weighted");
      }
    }
    if (used.size > 1 && Object.values(metric.weights).some((weight) => typeof weight === "string")) {
      report("mixed_dimensions", `${where}.weights`, `adding ${[...used].sort().join(", ")} together needs a number for every weight`);
    }
  }

  analytics.same_exercise?.forEach((group, i) => {
    for (const exercise of group) {
      if (!available.find("exercises", exercise).length) {
        report("unknown_exercise", `same_exercise.${i}`, `unknown exercise ${exercise}`);
      }
    }
  });
  return problems;
}

/**
 * The load of one set in kilograms, or null if it is not known. `bodyweight` is the
 * exercise's share in the analytics file, if it has one. `bodyMass` is the latest
 * reading at or before the start of the session.
 */
export function loadOf(
  exercise: Exercise, performed: PerformedSet, { bodyweight, bodyMass }: { bodyweight?: number | null; bodyMass?: number | null } = {},
): number | null {
  const mass = (field: string) => (typeof performed[field] === "number" ? performed[field] : null);
  const share = bodyweight ?? null;
  const weight = Object.hasOwn(exercise.fields, "load") ? mass("load") : share === null ? null : mass("added_load") ?? 0;
  if (share === null || weight === null) return weight;
  return bodyMass === undefined || bodyMass === null ? null : bodyMass * share + weight;
}

// --- Putting it together ----------------------------------------------------

/**
 * Validate files, given as name to YAML text. `packTexts` holds further packs to
 * look things up in: usually `packs`, plus the user's own.
 *
 * Returns the problems by file name. Every name in `texts` is there, with an empty
 * list if it is valid. Names from `packTexts` are there only if they have problems.
 */
export function validate(texts: Dict<string>, packTexts: Dict<string> = {}): Dict<Problem[]> {
  const available = new Packs();
  const loaded: [name: string, kind: Kind, data: unknown][] = [];
  const results = new Map<string, Problem[]>();
  for (const [name, text] of Object.entries({ ...packTexts, ...texts })) {
    let { data, problems } = load(text);
    const kind = kindOf(data);
    if (!problems.length) {
      problems = kind ? checkStructure(kind, data)
        : [{ code: "structure", where: "", message: "cannot tell whether this is a pack, a log, a plan or analytics" }];
    }
    if (!problems.length && kind === "pack") problems = available.add(data as Pack);
    if (!problems.length) loaded.push([name, kind!, data]);
    results.set(name, problems);
  }
  for (const [name, kind, data] of loaded) {
    results.set(name,
      kind === "pack" ? [...checkPack(data as Pack, available), ...checkAddOnly(data as Pack, available)]
      : kind === "log" ? checkLog(data as Log, available)
      : kind === "plan" ? checkPlan(data as Plan, available)
      : checkAnalytics(data as Analytics, available));
  }
  return Object.fromEntries([...results].filter(([name, problems]) => problems.length || Object.hasOwn(texts, name)));
}
