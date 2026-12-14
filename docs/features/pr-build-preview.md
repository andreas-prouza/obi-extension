# Build preview as a pull request comment

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | draft (open: where it lives, see below) | Suggestion 2026-12-14 | OBI backend (`main.py -a create --package`) |

Related: [dependency-check.md](dependency-check.md) (its findings belong in the comment).


# Current situation

OBI projects are git repositories, and many teams review changes as pull requests. A reviewer can't see which objects a pull request rebuilds: that is only visible in VS Code after *Preview build*, on the developer's machine.

Constraints for CI:

* `object-builds.json` (which hashes are built) is in `.gitignore` ([ProjectGitignore.ts](../../src/extension/obi/ProjectGitignore.ts)): CI doesn't know what is built on the IBM i. The base of the comparison must be the base branch of the pull request instead.
* The TypeScript port ([createBuildList.ts](../../src/extension/obi/compile_list/createBuildList.ts)) imports `vscode` (through `Workspace`, `DirTool`, `Logger`) and can't run in plain Node.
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


# Open questions

* **Where it lives:** a reusable workflow or action in the backend repository (`../obi`), with an optional workflow file that *Initialize* can add to a new project (`obi-media/`)? Proposal: the backend repository, because the logic is there; the extension only offers the template.
* The dependency check for the comment needs to be in the backend ([dependency-check.md](dependency-check.md#open-questions)).
* Other hosts (GitLab, Azure DevOps): not part of this spec. The script that writes the Markdown should be separate from the posting, so they can be added later.


# Tests

* Backend: a fixture repository with a base and a head commit → expected Markdown.
* Workflow: a test repository with a pull request (manual, once per change of the workflow).


# Definition of done

* Workflow and script as described, documented in the backend README
* Optional template for new projects, documented in [getting-started.md](../../asserts/docs/getting-started.md)
* CHANGELOG entries in both repositories
