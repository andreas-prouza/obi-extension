# Review tasks

What to do in every review of this repository, by people and by AI assistants. Add a task as a new line `- [ ] …` in the section where it fits.

The general rules are in [docs/architecture.md](docs/architecture.md) and [CONTRIBUTING.md](CONTRIBUTING.md). `npm run check:repo`, `npm run lint:ci`, `npm run typecheck` and the tests run in CI, so what they check doesn't need a task here.

## Code

- [ ] No secrets in logs, files or webview pages; values for the remote shell are quoted with `sh_quote`
- [ ] Check for npm updates and vulnerabilities

## User interface

- [ ] German and English texts say the same and use the same names as the buttons and commands

## Tests

- [ ] New behaviour and fixed bugs have a test

## Documentation

- [ ] User-visible changes are in `CHANGELOG.md` under `[Unreleased]` and in `asserts/docs`
- [ ] Update all documentations
- [ ] Update pictures/screenshots/videos if outdated

## Bugs and improvements

- [ ] Check for bugs
- [ ] Come up with improvements
  - [ ] What can be done in a better way
  - [ ] What is maybe missing
  - [ ] What is done in a wrong way
  - [ ] Also suggestions for architecture changes are welcome
  - [ ] Check for possible new features