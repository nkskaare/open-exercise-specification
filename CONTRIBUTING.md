# Contributing

Changes to `main` go through a pull request, and the tests must pass.

## Packs: open to everyone

A new sport, a missing exercise or a better description is welcome.

1. Add the pack as `packs/<name>/<version>.yaml`, such as `packs/rowing/0.1.yaml`. Use [an existing one](packs/climbing/0.1.yaml) as a model.
2. Follow "Adding an exercise" in [`AGENTS.md`](AGENTS.md).
3. Check it with `python validator/validate.py packs/<name>/<version>.yaml`. The [README](README.md#check-your-files) says what to install.
4. Open a pull request.

If you disagree with how a pack defines something, you don't have to change it: define your own version in your own pack.

The core pack is shared by every sport, so changes to it need approval from a [code owner](.github/CODEOWNERS).

## The format: discuss first

Everything else needs a code owner's approval, because it affects every log. That includes `SPEC.md`, the schemas, dimensions, body parts and validators. Open an issue before you write any code, and describe what you wanted to log and couldn't.

## Privacy

This repo is public. Never include real training data, in files, issues or pull requests. Make up an example instead.

By contributing, you agree that your work is licensed under the [MIT License](LICENSE).
