# Build preview as a pull request comment

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | finished (manual test on GitHub open) | Suggestion 2026-12-14 | OBI backend (`main.py -a create --package`) |

Related: [dependency-check.md](dependency-check.md) (its findings belong in the comment).


# Current situation

OBI projects are git repositories, and many teams review changes as pull requests. A reviewer can't see which objects a pull request rebuilds: that is only visible in VS Code after *Preview build*, on the developer's machine.

Constraints for CI:

* `object-builds.json` (which hashes are built) is in `.gitignore` ([ProjectGitignore.ts](../../../src/extension/obi/ProjectGitignore.ts)): CI doesn't know what is built on the IBM i. The base of the comparison must be the base branch of the pull request instead.
* The TypeScript port ([createBuildList.ts](../../../src/extension/obi/compile_list/createBuildList.ts)) imports `vscode` (through `Workspace`, `DirTool`, `Logger`) and can't run in plain Node.
* The Python backend creates build lists on any machine (the extension uses it locally for *Preview build*). `-a create --package` builds a list of sources and all their dependents, whatever the hashes.
* The user configuration isn't in the repository. CI only has the project configuration, which is enough for the list of sources and levels.


# New feature

As a reviewer I want a comment on the pull request that lists the objects the change rebuilds, by level.

## Flow

1. Check out the pull request with full history and the OBI backend (pinned version).
2. Changed sources: `git diff --name-only <base>...<head>` in `source-dir`, with a type in `supported-object-types`. Deleted sources are listed separately.
3. Write a temporary build package with these sources and run `main.py -a create --package <file> -p . -c <temp dir>`.
4. Post one comment, updated on every push (found by a hidden marker `<!-- obi-build-preview -->`):

```markdown
### OBI build preview
3 changed sources → 14 objects on 4 levels

| Level | Objects |
|---|---|
| 1 | `mylib/qsqlsrc/orders.sqltable.file` (changed) |
| 2 | `mylib/qrpglesrc/utils.rpgle.srvpgm` |
| … | … |

⚠️ dependency.json: 1 entry points to a missing source (`mylib/qrpglesrc/old.rpgle.pgm`)
```

* Only source names and levels, never commands or variables.
* More than 100 objects: the first 100, the rest in a collapsed `<details>` block, and the counts per level.

## Delivery

A GitHub Actions workflow (`pull_request`, permissions `contents: read`, `pull-requests: write`, the `GITHUB_TOKEN`), pinned actions, no third-party action for posting (the `gh` CLI).


# Decisions (2026-12-16)

* **Where it lives**: in the backend repository (`../obi`), because the build list comes from there: [module/pr_preview.py](https://github.com/andreas-prouza/obi/blob/main/module/pr_preview.py) (changed sources, findings, Markdown; pure, unit-tested), the CLI `pr_preview.py` (temporary build package, `main.py -a create --package`, writes the Markdown) and the reusable workflow `.github/workflows/pr-build-preview.yml` (`workflow_call`). The Markdown is written separately from the posting, so other hosts (GitLab, Azure DevOps) only need their own posting step.
* **Template**: not in `obi-media/` (*Initialize* copies that folder wholesale into every new project, also those not on GitHub, and the project folder isn't always the git root). Instead the command **OBI: Add pull request build preview (GitHub)** (`obi.add-pr-build-preview`) writes `.github/workflows/obi-build-preview.yml` at the root of the git repository (`git rev-parse --show-toplevel`), with `project-dir` when the OBI project is in a subfolder; paths with characters other than letters, digits, `._ /-` are refused. An existing file is only replaced after a confirmation. The YAML comes from [PrPreviewWorkflow.ts](../../../src/shared/PrPreviewWorkflow.ts) (pure).
* **Version**: the template uses `@main` for `uses` and `obi-ref`, with a comment to pin both to a release tag or commit (the reusable workflow is not in a release yet).
* **Changed sources**: `git diff --relative --name-status -z --find-renames <base>...<head>`. Renamed: old deleted, new added; deleted and added again: changed. Refs are checked before they reach git.
* **Comment**: one row per object (`| Level | Object |`), `(new)` / `(changed)` for the sources of the pull request; copybooks as level `0 (copybooks)`; more than 100 rows in a `<details>` block with the counts per level. Found and updated by the marker `<!-- obi-build-preview -->`.
* **Dependency findings**: minimal in the backend (entries that point to missing sources, a source that depends on itself); the full check ([dependency-check.md](dependency-check.md)) stays in the extension.
* **Security**: pinned actions (commit SHAs), `permissions: contents: read, pull-requests: write`, every `${{ }}` value through `env`, posting with `gh api` (no third-party action). Pull requests from forks: job summary only (their token can't write; no `pull_request_target`). Nothing runs on the IBM i; only source names and levels in the comment.
* **Errors**: the script always exits 0; an error (e.g. invalid configuration) becomes part of the comment (last 20 lines), so the pull request shows it instead of a red check without explanation.


# Tests

* Backend (`../obi-unit-tests/tests/test_pr_preview.py`): changed sources from `git diff` (renames, deletions, other folders and types), Markdown (levels, marks, more than 100 rows, findings, error), the script on a temporary repository with a base and a head commit.
* Extension: unit ([PrPreviewWorkflow.test.ts](../../../src/test/unit/PrPreviewWorkflow.test.ts), `git_toplevel` in [GitChanges.test.ts](../../../src/test/unit/GitChanges.test.ts)): project folder in the repository, refused paths, YAML; integration ([PrPreviewWorkflow.test.ts](../../../src/test/suite/PrPreviewWorkflow.test.ts)): file written and opened, an existing one only replaced when confirmed.
* Workflow: a test repository with a pull request (manual, once per change of the workflow). **Not done yet.**


# Definition of done

* Workflow and script as described, documented in the backend README
* Optional template for new projects, documented in [getting-started.md](../../../asserts/docs/getting-started.md)
* CHANGELOG entries in both repositories
