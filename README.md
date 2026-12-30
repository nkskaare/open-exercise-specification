# Open Exercise Specification

An open, YAML-based format for defining and logging any kind of training: climbing, football, strength, or a sport someone made up. Draft 0.1.

```yaml
- exercise: core/leg_extension
  heard: "leg extensions, 35 kilos, 10 reps, 2 sets"
  sets: [{reps: 10, load: 35}, {reps: 10, load: 35}]
```

| | |
|---|---|
| [`SPEC.md`](SPEC.md) | The specification, with open questions at the end |
| [`schemas/`](schemas) | JSON Schemas, and the fixed vocabulary with unit conversions |
| [`packs/`](packs) | Core strength exercises, climbing, running, European football |
| [`examples/`](examples) | A log, a user's own pack, and analytics |
| [`validator/`](validator) | Checks files against the specification |
| [`tests/`](tests) | Valid files, and one failing file for each kind of mistake |

## Validate your files

Needs Python 3.11 or later.

```bash
pip install -r validator/requirements.txt
```

```bash
python validator/validate.py examples/*.yaml
```

The packs in `packs/` are always available. List your own pack among the files, or use `--packs` to look elsewhere.

## Run the tests

```bash
pip install pytest
```

```bash
python -m pytest
```
