# Open Exercise Specification

Version 0.1, draft. The name is a working name.

An open, YAML-based format for defining and logging any kind of training: climbing, football, strength, or a sport someone made up.

Parts marked **Provisional** are implemented as described but not yet confirmed. [Open questions](#open-questions) lists what is undecided.

## Principles

1. **Exercises are atomic.** Each is written out in full and readable on its own.
2. **Link, never inherit.** `family` is the only connection between exercises. It copies nothing. There is no extend, merge or override.
3. **The spec never defines a sport.** "Football" is just a word. Installed packs give it meaning.
4. **Anyone can define anything.** Duplicates are sorted out in analytics, never in the log.
5. **The log holds facts, the plan holds intentions, analytics holds opinions.** Changing a plan, weight or formula never changes the log.
6. **Two fixed vocabularies, everything else user-defined:** dimensions (what is measured) and body parts (what is trained).

## Files

| Part | Holds | Recognised by the key |
|---|---|---|
| Pack | Exercises and scales | `pack` |
| Log | Sessions and measurements: what was done | `sessions`, `measurements` or `packs` |
| Plan | Sessions to do | `plan` |
| Analytics | Weights, formulas, points, merged duplicates | `points`, `bodyweight`, `metrics` or `same_exercise` |

In a pack, `version` is the pack's own version. In a log, plan or analytics file, it is the version of this specification.

IDs of packs, plans, planned sessions, goals, exercises, scales, fields and metrics use lowercase letters, digits and underscores, and start with a letter. A full ID is `pack/name`.

### YAML rules

Files must mean the same to every YAML parser, so:

- Quote `version` (`0.10` becomes `0.1`), grades and other levels (`5` becomes a number), and timestamps.
- Quote words that some parsers read as true or false: `yes`, `no`, `on`, `off`, `y`, `n`.
- Write numbers as plain decimals. `27:30`, `1e3`, `010`, `-.5` and `1_000` are rejected. Some parsers silently read `27:30` as 1650.
- Quote a lone `=`, which has a special meaning to some parsers.
- Quote text that contains a tab. Inside brackets, also quote text that contains `?` or starts with `:`.
- Control characters other than tabs and line breaks are not allowed.
- A key may appear only once in a mapping.
- Anchors, aliases and merge keys (`&`, `*`, `<<`) are not allowed. They would bring inheritance back.

## Dimensions

Defined by the spec, not by packs, so sports stay comparable.

| Dimension | Stored as | Adds up across sets? | Other accepted input units |
|---|---|---|---|
| `time` | seconds, how long something lasts | yes | min, h |
| `distance` | metres moved | yes | km, mi, yd, ft |
| `elevation` | metres moved vertically, up or down | yes | ft |
| `length` | metres, size of something (edge depth, box height) | no | cm, mm, in, ft |
| `mass` | kilograms | no | g, lb, st |
| `power` | watts | no | kW |
| `frequency` | times per minute (cadence, stroke rate) | no | Hz |
| `speed` | metres per second | no | km/h, mph, kn |
| `force` | newtons | no | kN, kgf, lbf |
| `energy` | joules | yes | kJ, kcal |
| `angle` | degrees | no | |
| `temperature` | degrees Celsius, surroundings (air, water, sauna) | no | F |
| `count` | number | yes | |
| `effort` | 1 to 5, see below | no | |
| `level` | position on an ordered scale | no | |
| `label` | one of a list of values | no | |

`effort` is a feeling, not a measurement, as a whole number:

| Effort | Meaning |
|---|---|
| 1 | Active rest, such as mobility work or mindfulness |
| 2 | Easy |
| 3 | Medium |
| 4 | Hard |
| 5 | Max |

There are only five steps so that the same feeling gets the same number every time. To convert a 1 to 10 rating, such as Garmin's, halve it and round up. If someone says "between 3 and 4", ask which.

Biomarkers are dimensions too. They describe the state of the body, not what the person does:

| Dimension | Stored as | Adds up across sets? | Other accepted input units |
|---|---|---|---|
| `heart_rate` | beats per minute | no | |
| `heart_rate_variability` | milliseconds (RMSSD) | no | |
| `lactate` | mmol/L, blood | no | |
| `glucose` | mmol/L | no | mg/dL |
| `oxygen_saturation` | percent | no | |
| `body_temperature` | degrees Celsius | no | F |
| `body_mass` | kilograms | no | g, lb, st |

The choice of biomarkers is **provisional**.

[`schemas/vocabulary.yaml`](schemas/vocabulary.yaml) holds the same tables for programs, with exact conversion factors.

A dimension is a unit plus a meaning the engine needs:

- `distance` and `length` share a unit but not a meaning: two 20 mm hangs do not make 40 mm.
- `time` is always an amount of time, never a time of day.
- `elevation` is the vertical part of movement. A static height, such as a box, is a `length`.
- `heart_rate` is physically a frequency, but it is how the body responds, not what the person does. `temperature` and `body_temperature`, and `mass` and `body_mass`, are split for the same reason.
- `speed` is for values read directly, such as a treadmill setting or top speed.
- Stored units are SI except where nobody uses it.

Only `mass`, `angle`, `temperature` and `body_temperature` may be negative.

Pace, average speed and volume are derived in analytics and never logged. Average pace is total time divided by total distance, not the mean of paces.

## Body parts

- Upper body: `neck`, `traps`, `upper_back`, `lats`, `chest`, `front_shoulders`, `side_shoulders`, `rear_shoulders`, `rotator_cuff`, `biceps`, `triceps`, `forearms`
- Core: `lower_back`, `abs`, `obliques`, `hip_flexors`
- Legs: `glutes`, `adductors`, `abductors`, `quads`, `hamstrings`, `calves`, `shins`
- Not a muscle: `finger_tendons` (includes pulleys)

Only `primary` and `secondary`, no percentages: those would be false precision. Cardio load depends on intensity, not on the exercise, so it is worked out from heart rate and duration and never tagged on an exercise.

## Packs

```yaml
pack: climbing
version: "0.1"
scales:
  french_boulder:
    levels: ["4", "5", "5+", "6A", "6A+"]   # and so on
exercises:
  finger_pull_up:
    description: Pull-up holding a small edge with the fingers.
    say: {words: [finger pull-up], in: [climbing]}
    family: core/pull_up
    fields:
      reps: count
      added_load: mass
      edge_depth: {dimension: length, show_as: mm}
    trains: {primary: [lats, finger_tendons], secondary: [forearms, biceps, upper_back]}
  boulder:
    say: {words: [boulder, problem], in: [climbing]}
    fields:
      grade: {dimension: level, scale: climbing/french_boulder}
      attempts: count
      result: {dimension: label, values: [flash, send, fail]}
    trains: {primary: [forearms, finger_tendons], secondary: [lats, upper_back, abs]}
```

A pack has `pack` (its ID), `version`, and optionally `description`, `scales` and `exercises`. The user's own pack is called `my`.

The complete packs are in [`packs/`](packs), one file per version. Each pack has its own version number: adding an exercise never needs a new spec version.

### Versions are add-only

A published version never changes. Any change is a new version in a new file, and the old file stays, because old logs point to it.

A new version keeps everything the one before it defined. A changed meaning gets a new ID.

| May change | Must stay |
|---|---|
| New exercises, scales and fields | Every existing exercise, scale and field |
| New levels, anywhere on a scale | Existing levels and their order |
| New `values` on a label | Existing `values` |
| `roughly` or `trains` where there was none, and new levels in `roughly` | Existing `roughly` ranges and `trains` |
| `description`, `link`, `say` and `show_as` | A field's dimension and default scale, and `family` |

`description` may be made clearer, but must not come to mean something else. No program can check that.

Versions are compared number by number, so `0.10` comes after `0.9`.

### Exercises

| Property | Required | Meaning |
|---|---|---|
| ID (the key) | yes | Unique within its pack |
| `fields` | yes | What can be measured. Each maps to a dimension |
| `description` | no | What the exercise is, for people and AI |
| `link` | no | Web page that explains the exercise, starting with `https://`. The `description` must make sense without it |
| `say.words` | no | Extra spoken names. The ID with spaces always works |
| `say.in` | no | Sports where the names, the ID included, apply. Left out means any |
| `family` | no | Full ID of a base exercise, which has no family itself |
| `trains` | no | `primary` and optional `secondary` body parts |

An exercise says what it is and what can be measured, never how much something counts. Such numbers are opinions, and belong in [analytics](#analytics).

`say` only helps interpret speech. It never restricts what can be logged where.

A field is a dimension name, or an object:

| Key | When | Meaning |
|---|---|---|
| `dimension` | always | One of the dimensions |
| `scale` | required for `level`, otherwise not allowed | Full ID of the default scale |
| `values` | required for `label`, otherwise not allowed | The allowed values |
| `show_as` | optional | Unit to display, one of the dimension's units. Storage is unaffected |

### New field or new exercise?

- The difference is a number (added load, edge depth): a field.
- The movement changes (wide grip, one arm): a new exercise with `family`.
- You want to track something extra, or disagree with the muscles: your own exercise with `family`.

### Field names

Any name is allowed except `side`, `rest` and `end`, which are [reserved for sets](#log). Packs in this repo use these names, so that they measure alike. Using them is recommended, not required.

| Name | Dimension | Meaning |
|---|---|---|
| `reps` | `count` | Repetitions |
| `load` | `mass` | The weight being moved. Say in `description` what it includes |
| `added_load` | `mass` | On top of body weight. Negative when assisted |
| `duration` | `time` | How long it took |
| `distance` | `distance` | How far |
| `ascent` | `elevation` | Metres climbed |
| `descent` | `elevation` | Metres descended, as a positive number |
| `cadence` | `frequency` | Steps, strokes or turns per minute |
| `attempts` | `count` | Tries, including the last |

### Scales

```yaml
scales:
  my_gym:
    levels: [green, blue, red, black]
    roughly:
      scale: climbing/french_boulder
      map: {green: ["4", "5"], blue: ["5+", "6A+"]}
```

- `levels` run from easiest to hardest.
- `roughly` is optional. It maps a level to a range, `[easiest, hardest]` with both included, since a colour covers several grades. Levels may be left out.

## Log

```yaml
version: "0.1"
packs: [my@0.1, climbing@0.1, core@0.1]
measurements:
  - {at: "2026-12-30T06:30:00+01:00", dimension: heart_rate_variability, value: 62, source: watch}
sessions:
  - id: "2026-12-29-climb"
    start: "2026-12-29T17:30:00+01:00"
    sport: climbing
    place: my gym
    effort: 4
    notes: Slept badly.
    sensors:
      - {dimension: heart_rate, source: garmin, file: session.fit}
    entries:
      - exercise: climbing/boulder
        heard: "blue boulder, third try"
        sets: [{grade: {scale: my/my_gym, level: blue}, attempts: 3, result: send}]
      - group:
          - exercise: climbing/finger_pull_up
            sets: [{reps: 5, edge_depth: 0.02}]
          - exercise: core/pull_up
            tags: [warmup]
            sets: [{reps: 8, added_load: 0}]
```

See [`examples/log.yaml`](examples/log.yaml) for a longer one.

**Packs.** `packs` pins the packs the log uses, as `pack@version`. It is required when there are `sessions`, which are always read with those versions. Entries store full IDs. The order matters when [resolving a spoken name](#resolving-a-spoken-name).

Once a log has sessions, the versions it pins never change. To use a new version of a pack, start a new log. Packs may be added to a log, since that changes nothing already in it.

**Aliases (provisional).** `aliases` holds the user's own names for exercises, each with a full ID: `{pec deck: my/chest_fly}`. They only help interpret speech, so they may change at any time. This is where a remembered answer goes.

**Several logs.** A person may have any number of logs, and they may overlap in time. Together they are one history: measurements in one log also match sessions in another.

**Session.** `id` (unique in the log) and `start` are required. `sport`, `place`, `duration`, `planned`, `effort`, `notes`, `sensors` and `entries` are optional.

- **Provisional:** `start` may be only a date, `"2026-12-30"`, when the time is not known. Never make up a time. Measurements then match the session by day, and sessions on the same day are in the order they are listed.
- `effort` is how hard the session felt overall. A match with some all-out sprints can be a 5, although nobody is at max throughout. How hard the body worked along the way comes from biomarkers such as heart rate, in `sensors` and `measurements`. Analytics should keep the two apart: a session that felt harder than the heart rate suggests is useful to know. To track more detail, give your own exercise a field for it, such as reps left in the tank as a `count`.
- **Provisional:** `planned` names the [planned](#plan) session this was, as `plan/session`. What was done may differ from what was planned.
- **Provisional:** `duration` is the whole session in seconds, breaks included. It is separate from the `duration` of a set, and the two are never added together.

**Entry.** Either an `exercise` with at least one set and optional `heard`, `tags` and `notes`, or a `group` of entries. Groups hold supersets and circuits and can nest. Warm-up is a tag, not an exercise.

**Notes.** `notes` is free text on a session or an entry, for what has no place of its own: "my knee hurt", "new shoes". `heard` holds the words an entry was made from, so a remark belongs in `notes` instead. Anything the format can hold as a value goes there, not in a note.

The log has no way to say "a handful" or "some". Ask for a number, and an estimate is fine.

**Set.** All fields are optional, and one left out is unknown, not zero, except `added_load` when working out [load](#load). "Played football for an hour" is a valid log, and so is `{}`.

- Values are always in the stored unit of their dimension. Input is converted first, and the original phrase stays in `heard`. A range, such as 4 to 5 metres, becomes its midpoint (**provisional**).
- **Provisional:** a `level` value is a level of the field's default scale, or `{scale: ..., level: ...}` to use any other scale. Whether two scales can be compared is a question for analytics.
- **Provisional:** `side` is optional on any set: `left`, `right` or `both`. With `both`, the numbers apply to each side: 10 reps with 12 kg means 10 left and 10 right, with 12 kg on each side.
- `rest` is optional on any set: the rest after it, in seconds. It also suits intervals, where each interval is a set. "90 seconds between sets" goes on every set but the last.
- `end` is optional on any set: when it was finished, as a timestamp with a UTC offset. It is for sets logged as they are done, so that readings such as heart rate can be matched to them. Leave it out when a session is logged afterwards: the time of writing is not the time of the set. If a set has no `rest`, analytics may work it out from `end` and the next set's `end` and `duration`, but a logged `rest` wins.

**Sensors.** Continuous recordings for a session, of any numeric dimension. `file` is the recording, relative to the log. **Provisional:** `average` and `max` are for when the watch showed them but there is no file, as in "average pulse 150". At least one of the three is needed. If there is a file, it wins.

**Measurements (provisional).** Single readings of any numeric dimension, with a timestamp. They sit outside sessions, so a morning reading fits, and are matched to sessions by time.

Body weight is a measurement of `body_mass`. Each session uses the latest reading at or before its start, from any of the person's logs. If `start` is only a date, that is the latest reading on or before that day.

Except for a `start` with only a date, timestamps are ISO 8601 with a UTC offset: `"2026-12-30T06:30:00+01:00"`.

### Resolving a spoken name

Case, hyphens and underscores do not matter when comparing names.

1. If the words are one of the log's `aliases`, use that.
2. Go through the log's `packs` in order. The first pack with a match wins.
3. An exercise matches if the words equal its ID or one of `say.words`, and `say.in` includes the session's sport or is left out.
4. If two exercises in that pack match, the one that names the sport wins.
5. If no pack has a match, ask, and add the answer to `aliases`.

So list packs from most to least personal: `my` first, then the sports, then `core`. With both `football` and `american_football` installed, the first one listed decides what a "game" of football is.

`place` helps choose between scales, such as "blue" at different gyms.

## Plan

**Provisional.** A plan looks like a log, but says what to do instead of what was done.

```yaml
plan: winter_base
version: "0.1"
packs: [climbing@0.1, core@0.1]
start: "2027-01-04"
end: 84
goals:
  - {id: ten_pull_ups, day: 42, exercise: core/pull_up, target: {reps: {from: 10}}}
sessions:
  - id: strength
    weekdays: [monday, thursday]
    effort: 4
    entries:
      - exercise: core/leg_extension
        sets: [{reps: {from: 8, to: 12}, load: 35, rest: 90}, {reps: {from: 8, to: 12}, load: 35}]
  - id: bouldering
    weekdays: [saturday]
    entries:
      - exercise: climbing/boulder
        sets: [{grade: {from: "5+", to: "6A+"}}]
```

See [`examples/plan.yaml`](examples/plan.yaml) for a longer one.

**File.** `plan` (its ID), `version`, `packs`, and either `sessions` or `blocks` are required. `packs` pins packs as in a log. `description`, `start`, `end` and `goals` are optional.

**Start and end.** Day 1 is the first day of the plan, and `start` is its date. A plan without `start` can be started at any time. `end` is the last day, as a day number or a date: `end: 84` or `end: "2027-03-28"`. Without `end`, the plan goes on until the user stops it.

**When to do a session.** Each session has its own schedule, in one of these forms:

| Written as | Means |
|---|---|
| `weekdays: [monday, thursday]` | Every Monday and Thursday, such as a class |
| `days: [1, 4]` | Once on day 1 and once on day 4 |
| `days: [1], every: 3` | Every third day: 1, 4, 7 and so on |
| `days: [1, 4], every: 7` | Days 1, 4, 8, 11 and so on |
| `days: [15], every: 14` | Every other week, from day 15 |
| `date: "2027-03-28"` | Once on a fixed date, such as a race |
| None of these | No fixed day. Sessions like this are done in turn |

Moving `start` moves everything planned with `days`. Weekdays and dates stay put. A `date` cannot be before `start`. Weekdays are written in full, in lowercase English.

**Exceptions.** `except` lists dates when a repeating session is skipped, one by one or as a range with both ends included:

    weekdays: [monday]
    except: ["2027-05-17", {from: "2027-07-01", to: "2027-08-15"}]

- It is only for sessions with `weekdays` or `every`.
- Exceptions are dates, so they stay put when `start` moves. A date the session would not be on anyway does nothing.
- Skipping a time does not push the others back. If it is moved to another day, add a session with that `date`.
- It is for what is known beforehand. A session that was simply missed is not an exception: the plan stays as it was, and the log shows nothing.

**Several plans at once.** Plans may overlap, such as one for climbing and one for running. Neither knows about the other, so whoever schedules the week must look at all of them.

**Session.** Only `id` is required. `sport`, `place`, `duration`, `effort`, `notes` and `entries` mean the same as in a log. `effort` is how hard the session should feel overall.

**Entry and set.** As in a log, but without `heard` and `end`, which only make sense for something done.

**Targets.** Any number or level in a set, and a session's `duration`, is either exact or a range: `{from: 8, to: 12}`, both included. `{from: 8}` is at least 8, and `{to: 8}` is at most 8. A range of levels may name another scale: `{scale: my/my_gym, from: blue}`. Labels and `effort` cannot be ranges.

**Goals.** Each has an `id`, a `target`, and optionally a `description` and the `day` or `date` to reach it by. The target must be measurable. If someone wants to "get in better shape", ask what would show it, and keep their own words in the `description`.

- With an `exercise`, `target` is written like a planned set, without `rest`. The goal is reached when one logged set meets the whole target: 10 km in at most 40 minutes is `{distance: {from: 10000}, duration: {to: 2400}}`.
- With a `dimension`, `target` is a number or a range, and one measurement must meet it: `{dimension: body_mass, target: {to: 76}}`.
- Use a range unless only the exact number will do. `{reps: 10}` is not met by 11.
- An intermediate goal is a goal with an earlier `day` or `date`. Whether a goal is reached is worked out from the log, never written in the plan.

**Blocks.** A plan can be made of smaller plans, listed in order:

```yaml
plan: sub_40
version: "0.1"
packs: [running@0.1]
start: "2027-01-04"
goals:
  - {id: ten_k_under_40, date: "2027-03-28", exercise: running/run, target: {distance: {from: 10000}, duration: {to: 2400}}}
blocks: [winter_base, speed, race_week]
```

- Each block is a plan in its own file, with its own sessions and goals. A block cannot have blocks.
- A block gets its `start` when it begins, normally when the one before has reached its `end` or its goals are reached. When to move on is up to the user.
- `day` in a goal counts from the start of the plan the goal is in.
- After an injury, change the list: end the block early, and put another, such as `knee_rehab`, in its place. A block can be used in several plans, or twice in one.
- The same rule as for logs applies: a plan is valid even if its blocks are not available.

**Compared with the log.** A log session says which planned session it was with `planned: winter_base/strength`. How well the two match is for analytics. A plan may change or disappear at any time, so a log never needs its plan to be valid.

## Analytics

```yaml
version: "0.1"
points:
  climbing/french_boulder: {"5": 1, "6A": 3, "6B": 5}
bodyweight: {core/pull_up: 1.0, core/push_up: 0.65}
metrics:
  football_impact:
    exercise: football/match
    weights: {goals: 3, assists: 2, goals_against: -1}
    better: higher
same_exercise:
  - [core/bench_press, my/bench_press]
```

- `points` gives levels a value.
- `bodyweight` gives exercises a share of body weight. See [Load](#load).
- `weights` suit counts. A weight is a number, or `higher` (+1), `lower` (-1) or `neutral` (0). Numbers may be negative, as for goals against you.
- Weights that span several dimensions must all be numbers. Labels cannot be weighted.
- `same_exercise` is the user's own statement that definitions are one. It is reversible and leaves the log alone.
- Two packs defining the same exercise only splits progress history and records. Muscle load and totals still work.

All numbers here are placeholders.

### Load

Load is derived, never logged. `bodyweight` gives the share of body weight that an exercise lifts, above 0 and up to 1. Together with a measured `body_mass`, it makes bodyweight and weighted exercises comparable:

    load = body_mass * bodyweight + added_load

- A missing `added_load` counts as 0. A negative one is assistance.
- For someone weighing 80 kg, a pull-up with share 1.0 is 80, with 10 kg added 90, and with 20 kg of assistance 60. A push-up with share 0.65 is 52.
- An exercise with a field called `load` uses that instead of `added_load`. It rarely needs a share: a squat with 60 kg is 60, unless you choose to count body weight too. If its `load` was not logged, the result is unknown.
- An exercise with neither a share nor a `load` field has no load.
- If no `body_mass` is known, the load of an exercise with a share is unknown. Say so, and do not guess. The reps still count.

The shares are estimates, and each user's own choice. Leave out exercises where one number means little, such as climbing or running.

Similar load does not mean the same exercise. Analytics may compare the loads of a pull-up and a lat pulldown, and add up their volume per body part, but must not merge their history or records. Cable machines differ, and a pull-up needs more stabilising.

## Validation

JSON Schemas in [`schemas/`](schemas) cover the structure. References between parts need code, which is in [`validator/`](validator), in Python and in TypeScript. A validator must reject:

- Anything that breaks the [YAML rules](#yaml-rules)
- Unknown properties, exercises, fields, scales, levels, label values, dimensions, units or body parts
- Wrong value types, values that are not finite, and negative values except where allowed
- An `effort` that is not a whole number from 1 to 5, and timestamps that are not real times
- A `family` that is missing, points to itself, or points to an exercise that has a family
- A body part listed as both primary and secondary
- A field called `side`, `rest` or `end`
- A `bodyweight` share that is not above 0 and at most 1
- Within one pack, a spoken name that means two things in the same sport. A name that applies in a stated sport and one that applies anywhere do not clash, because the first wins
- A `roughly` range that runs backwards or maps a scale to itself
- A log or plan that uses a pack it does not pin, pins one twice, or pins a version that is not available
- A pack version that is not add-only compared with the version before it, when both are available
- An alias for an unknown exercise, or two aliases that sound the same but differ in meaning
- A sensor with no file, average or max, or an average above its max
- A range in a plan with neither `from` nor `to`, or that runs backwards
- In a plan, a `date` before `start`, an `end` before `start`, and a session's day or date after `end`
- More than one of `days`, `weekdays` and `date` on a session, `every` without `days`, and `days` that fall together when repeated
- `except` on a session that does not repeat, or a range in it that lacks an end or runs backwards
- Both `day` and `date` on a goal
- A goal without a measurable target, and a plan that has itself as a block
- Two sessions in a log or plan, or two goals in a plan, with the same `id`

## Open questions

1. **Spec version in packs.** A pack does not say which spec version it follows, since its `version` is its own.
2. Final name. Domains, package names and trademarks are unchecked.
3. Further dimensions. Adding one only needs a minor spec version. Renaming or splitting one breaks old logs.
4. Formula syntax for derived metrics, and sample rate for sensor data.
5. Rest days. A day without a session may be rest, or simply not logged. The log cannot tell the two apart.
6. Goals that add up over a period, such as "run 100 km in January" or "train three times a week".
7. More in plans: loads as a share of the best lift, targets for heart rate, and rules for progression such as "add 2.5 kg a week". For now, write them in `notes`.
8. The export: contents and layout. It must bundle the definitions it uses and explain how each number was calculated.

## Prior art

Read on 30 December 2026.

| | [PWF](https://github.com/bcarlson/pwf) | [OpenSet](https://github.com/getdiby/openset) | [wger](https://github.com/wger-project/wger) |
|---|---|---|---|
| Kind | YAML plans and history, MIT | JSON workouts and logs, MIT | Self-hosted app with an API, AGPL |
| Sports | Closed list | Not a field; exercises have a category | Not a field on its workout log |
| What a set can measure | Fixed field names | Closed list when prescribing, any name when logging | Fixed fields with a unit per row |
| Units | In the field name (`weight_kg`) | On each value | On each row |
| Ordered scales such as grades | None found | None found | None found |

None of them lets a user define a sport from scratch on fixed dimensions. Two choices here have precedent: PWF keeps body measurements in a list outside workouts, like `measurements`, and OpenSet counts duration per side, like `side: both`.

## Licence

[MIT](LICENSE), for the specification, schemas, packs and validator.
