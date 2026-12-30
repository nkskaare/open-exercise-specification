# Working in this repo

This repo defines a file format. `SPEC.md` is the authority: if the schemas, validator or packs disagree with it, that is a bug. To write or read a log rather than change the format, see "For AI" in `README.md`.

## Commands

```bash
pip install -r validator/requirements.txt pytest
```

```bash
npm install
```

```bash
python -m pytest
```

```bash
npm test
```

```bash
python validator/validate.py examples/*.yaml
```

Run both test suites before every commit. `npm test` builds the TypeScript validator first.

## Rules that are easy to break

- **Never edit a published pack version.** `packs/<name>/<version>.yaml` is what old logs point to. Copy it to a new version and change that. During draft 0.1 nothing is published yet, so the `0.1` files may still be edited.
- **New versions are add-only.** `SPEC.md` lists what may change. A changed meaning gets a new ID.
- **No inheritance.** Write each exercise out in full, even when it repeats another. `family` is only a link.
- **No sports in the spec, schemas or validator.** Anything about a particular sport belongs in a pack.
- **Facts in the log, intentions in the plan, opinions in analytics.** Do not add derived values such as pace or volume to a log.
- **Dimensions and body parts are fixed.** Do not add one to make an exercise fit. Propose it to the maintainer first.
- **No personal training data.** This repo is public. Examples must be made up.

## Changing something

| Change | Also update |
|---|---|
| A dimension, unit or body part | `schemas/vocabulary.yaml`, `schemas/common.schema.json`, the tables in `SPEC.md` |
| The structure of a file | The schema, `validator/types.ts`, `SPEC.md`, the examples, and `README.md` if it shows it |
| A validation rule | `validator/validate.py` and `validator/validate.ts`, the list in `SPEC.md`, and a new file in `tests/invalid/` |

Structure belongs in the JSON Schemas. Only what they cannot express, such as references between files, belongs in the validators.

The Python and TypeScript validators must accept and reject the same files, with the same error codes. Both test suites run the files in `tests/`, so put new cases there rather than in one suite's code. `validator/embedded.ts` and `dist/` are generated; do not edit or commit them.

A file in `tests/invalid/` contains exactly one mistake. Its first two lines give the expected error code and part of the message:

    # expect: unknown_field
    # says: has no field 'load'

## Adding an exercise

- Follow "New field or new exercise?" in `SPEC.md`, and use the field names recommended there.
- `description` says what the movement is, for someone who has never seen it, and what `load` includes.
- Use `added_load` when the person lifts their own body, as in a pull-up, and `load` otherwise. Standing leg exercises use `load`, without body weight.
- Put no weights, points or other opinions on an exercise. They belong in analytics.
- `link` is optional. Read the page first: it must show the same movement, not just share the name. [wger](https://wger.de) and [free-exercise-db](https://github.com/yuhonas/free-exercise-db) are good sources.
- `say.words` holds names people really say. The ID with spaces already works, so leave it out.
- Set `say.in` when a word is ambiguous outside the sport, such as "problem" in climbing.

## Undecided

Parts of `SPEC.md` marked **Provisional**, and its open questions, are for the maintainer to settle. Do not settle them in passing.
