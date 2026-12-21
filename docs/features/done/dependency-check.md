# Check dependencies

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟠 | finished | former `ToDo.md` ("check that all dependencies exist, in both directions"), suggestion 2026-12-14 | – |

Related: [dependency-detection.md](dependency-detection.md) (finds references in the sources that are missing in `dependency.json`).


# Current situation

`dependency.json` (`general.dependency-list`) is maintained by hand: in the dependency editor ([OBISourceDependency.ts](../../../src/webview/controller/OBISourceDependency.ts)) or as JSON. Nothing checks that its names are real sources:

* The JSON schema ([dependency.schema.json](../../../asserts/schemas/dependency.schema.json)) only checks the shape.
* [DependencyGraph](../../../src/extension/obi/compile_list/modules/dependency_graph.ts) skips dependents without a source file (`exists`) without a message. Entries in a list that aren't sources are ignored.
* A cycle stops *Preview build* with `DependencyCycleError`, but only the first cycle is reported.

A rename or delete inside VS Code updates the file (rename sync, [source-delete.md](../../bugfix/done/source-delete.md)). A `git mv`, a delete in a terminal, a merge or a typo leaves stale entries that nobody sees. Then an object that depends on a changed source isn't rebuilt, and the build list looks fine.


# New feature

As a user I want to see wrong entries in `dependency.json` in the Problems view, with a quick fix where one is obvious.

## Findings

A pure function (no `vscode` import, unit-tested), e.g. `check_dependencies(depends_on, sources, supported_types)` in `src/extension/obi/compile_list/modules/dependency_check.ts`:

| Code | Severity | Finding |
|---|---|---|
| `missing-object` | Error | A key isn't a source in the source folder |
| `missing-dependency` | Error | An entry of a list isn't a source in the source folder |
| `case` | Warning | A key or entry only differs in upper/lower case from an existing source (IBM i names are case-insensitive, Linux file systems aren't) |
| `self` | Warning | A source depends on itself |
| `duplicate` | Warning | The same entry appears twice in one list |
| `unsupported-type` | Warning | A key or entry whose type isn't in `supported-object-types` |
| `cycle` | Error | Every cycle, not only the first (strongly connected components) |

"Both directions" (ToDo.md): `dependency.json` only stores *depends on*; the other direction is derived from it. Checking every key and every entry covers both.

## Problems view

* Own `DiagnosticCollection` (`obi-dependencies`) on `dependency.json`, with the range of the key or entry (the JSON text is searched for the quoted name; no new package).
* Quick fixes (`CodeActionProvider` for `dependency.json`):
  * *Remove entry* (`missing-dependency`, `self`, `duplicate`) and *Remove source and its list* (`missing-object`)
  * *Replace with `<name>`* for `case`, and for `missing-*` when exactly one source has the same file name in another folder (e.g. after a `git mv` to another library)
* Changes go through the same writer as the dependency editor, under the operation lock, and reload `DependencyList`.

## When it runs

* Command `obi.dependency.check` (*OBI: Check dependencies*): Command Palette, and a button next to *Dependency list* in the toolbar of the OBI Build view.
* When `dependency.json` changes (the existing `FILE_CALLBACKS` entry, debounced) and when a source is created, renamed or deleted (watchdog).
* After *Preview build*: if there are errors, a warning that isn't modal with *Show problems*. The build itself isn't blocked, so the backend and the extension still behave the same.


# Decisions (2026-12-14)

The open questions:

* *Run build* doesn't ask when `dependency.json` has errors. The Problems view shows them all the time, and *Preview build* warns (not modal) with *Show problems*.
* A check for CI belongs in the backend (`main.py -a check_deps`), because CI has Python but not this extension. Not part of this feature; see [pr-build-preview.md](pr-build-preview.md).

Changes against the spec above:

* **`case` is an error**, not a warning. The build compares names exactly (`DependencyGraph`, and the changed sources come with their real names), so on every file system a changed source wouldn't find an entry with another case.
* **Quick fixes edit the open document** (`WorkspaceEdit`, with undo) instead of writing the file under the operation lock. A quick fix only exists in an open editor, which may have unsaved changes, and writing the file under it would conflict with them. Saving it triggers the watcher, which reloads `DependencyList`. The document is written as the dependency editor writes the file (`JSON.stringify(…, null, 2)`).
* **The check also reads unsaved changes** of an open `dependency.json`, so a quick fix or an edit shows its result before saving.
* **It runs on more occasions**: also at the start (after the first walk of the source folder) and when the configuration changes (`supported-object-types`, `dependency-list`).
* **Replace with** replaces the name everywhere in the file (keys and entries; lists of the same key are joined).
* **Extra quick fix**: *Remove all … sources that don't exist*, offered when more than one source is missing.
* **Cycles**: one error per group of sources that depend on each other (strongly connected components, Tarjan, iterative), on the key of its first member, with the shortest path back as message and the other members as related information.
* **Positions**: a small scanner for the shape of `dependency.json` (`locate_dependency_json`) finds the ranges; no new package.

Implementation: [dependency_check.ts](../../../src/extension/obi/compile_list/modules/dependency_check.ts) (findings, cycles, positions, fixes; no `vscode`), [DependencyCheck.ts](../../../src/extension/obi/DependencyCheck.ts) (Problems view, quick fixes, command), `LocalSourceList.on_loaded` / `get_source_files`. Tests: [DependencyCheck.test.ts](../../../src/test/unit/DependencyCheck.test.ts) (unit), [DependencyCheck.test.ts](../../../src/test/suite/DependencyCheck.test.ts) (integration).


# Tests

* Unit: every finding code, several cycles, case-insensitive matching, empty and broken file.
* Integration: delete a source file on disk → error on its entry in `dependency.json`; the quick fix removes it; a `git mv`-style move offers *Replace with*.


# Definition of done

* Findings in the Problems view, updated when `dependency.json` or the source folder changes
* Quick fixes as listed
* `obi.dependency.check` in `package.json`, `package.nls*.json`; texts in `l10n/bundle.l10n*.json`
* User docs: [dependencies.md](../../../asserts/docs/dependencies.md); CHANGELOG entry
* The item in `ToDo.md` is removed (the file was deleted on 2026-12-21)
