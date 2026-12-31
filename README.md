# Open Exercise Specification

An open format for defining and logging any kind of training: climbing, football, strength, or a sport you made up. Plain YAML files that people, programs and AI can all read.

Status: draft 0.1. The name and details may still change.

## Why

Training apps tend to be too narrow, or too fiddly to log in. This format is meant for saying what you did and having it stored precisely:

> "Leg extensions, 35 kilos, 10 reps, 2 sets"

```yaml
version: "0.1"
packs: [core@0.1]
sessions:
  - id: "2026-12-28-strength"
    start: "2026-12-28T17:00:00+01:00"
    sport: strength
    entries:
      - exercise: core/leg_extension
        heard: "leg extensions, 35 kilos, 10 reps, 2 sets"
        sets: [{reps: 10, load: 35}, {reps: 10, load: 35}]
```

An AI can turn speech into this. Checking it takes no AI: a validator either accepts the file or says what is wrong.

## How it fits together

| Part | Holds | Example |
|---|---|---|
| **Pack** | Definitions of exercises and scales | [`packs/climbing/0.1.yaml`](packs/climbing/0.1.yaml) |
| **Log** | What you did. Facts only | [`examples/log.yaml`](examples/log.yaml) |
| **Plan** | What you intend to do. Goals, and sessions like those in a log, but with ranges such as 8 to 12 reps | [`examples/plan.yaml`](examples/plan.yaml), and one made of [smaller plans](examples/program.yaml) |
| **Analytics** | What you make of it: weights, points, merged duplicates | [`examples/analytics.yaml`](examples/analytics.yaml) |

- **Any sport.** The format knows no sports. It fixes only what can be measured (`mass`, `time`, `heart_rate` and so on) and which body parts can be trained. Packs define the rest.
- **Your history stays put.** Each log names the pack versions it uses, and a published version never changes. To upgrade a pack, start a new log.
- **Your own definitions.** Put them in a pack called `my`, such as your gym's colours: [`examples/my.yaml`](examples/my.yaml).

## Define an exercise

```yaml
pack: my
version: "0.1"
exercises:
  box_jump:
    description: Jump with both feet onto a box.
    say: {words: [box jumps]}
    fields: {reps: count, box_height: {dimension: length, show_as: cm}}
    trains: {primary: [quads, glutes], secondary: [calves]}
```

Only `fields` is required. It says what can be measured, and in which dimension.

## Check your files

Needs Python 3.11 or later.

```bash
pip install -r validator/requirements.txt
```

```bash
python validator/validate.py examples/*.yaml
```

The packs in this repo are always available. List your own pack among the files, or use `--packs` to look elsewhere.

### In TypeScript or JavaScript

The same validator, with types and the packs included. It works in Node 20 or later, and in browsers.

```bash
npm install github:nkskaare/open-exercise-specification
```

npm 12 blocks installs from GitHub unless your project's `.npmrc` says `allow-git=root`.

```ts
import { validate, packs } from "open-exercise-specification";

const { log } = validate({ log: text }, { ...packs, my: myPackText });
for (const { where, message } of log) console.log(`${where}: ${message}`);
```

`validate` takes YAML text by name and returns the problems by name, with an empty list for a valid file. Also exported: `load`, which parses a file, `vocabulary`, which has the units and conversion factors, `spoken`, which normalises a spoken name for comparison, `loadOf`, which works out the [load](SPEC.md#load) of a set, and types such as `Log`, `Plan` and `Pack`.

To write YAML that always passes the [quoting rules](SPEC.md#yaml-rules), use the `yaml` package like this:

```ts
stringify(data, { defaultStringType: "QUOTE_DOUBLE", aliasDuplicateObjects: false });
```

## For AI: turning speech into a log

Read [`SPEC.md`](SPEC.md) and the packs the log uses. Then:

1. Find each exercise in the log's `aliases`. If it is not there, look for its ID or `say.words`, going through `packs` in order. The first pack with a match wins.
2. Write its full ID, such as `core/pull_up`. Never invent an exercise, field, level or label value. If nothing matches, ask, and save the answer in `aliases`.
3. Convert every number to the stored unit: kilograms, metres, seconds. A 20 mm edge is `0.02`, and 27:30 is `1650`.
4. Put rest on the set it follows, in seconds. "90 seconds between sets" goes on every set but the last. Only add `end` if the set was logged right as it was finished.
5. Turn how hard the session felt overall into its `effort`, on the [1 to 5 scale](SPEC.md#dimensions): "tough" is 4. Leave it out if it was not mentioned, and never work it out from heart rate. A remark about one exercise goes in that entry's `notes`.
6. Keep the original words in `heard`. Remarks that fit no field, such as "my knee hurt", go in `notes`.
7. Leave out what was not said. Every field in a set is optional, so do not guess. If the time of day is unknown, `start` is only the date. For "a few" or "some", ask how many.
8. Quote `version`, timestamps and levels such as `"5"`.
9. Run the validator, and fix what it reports.

To read a log, look up each exercise in the pack version its log names. Values are always in the stored unit. Check [which dimensions add up](SPEC.md#dimensions) before summing.

## What is in this repo

| | |
|---|---|
| [`SPEC.md`](SPEC.md) | The full specification, with open questions |
| [`schemas/`](schemas) | JSON Schemas, and the fixed vocabulary with unit conversions |
| [`packs/`](packs) | Core strength exercises, climbing, running, cross-country skiing, football |
| [`examples/`](examples) | A log, a user's own pack, a plan, and analytics |
| [`validator/`](validator) | The validator, in Python and in TypeScript |
| [`tests/`](tests) | Tests, with a failing file for each kind of mistake |
| [`AGENTS.md`](AGENTS.md) | Instructions for AI agents, and other contributors, changing this repo |

## Contributing

New packs are welcome from anyone. See [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Licence

[MIT](LICENSE)
