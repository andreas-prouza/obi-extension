# Detect dependencies in the sources

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟠 | finished (phase 1; phases 2–4 not started) | Suggestion 2026-12-14 | [dependency-check.md](dependency-check.md) (same Problems view and quick fixes) |


# Current situation

The build is only as correct as `dependency.json`. It is maintained by hand ([dependencies.md](../../../asserts/docs/dependencies.md#maintaining-dependencies)). When a developer adds a `/COPY` or a `DCL-F` and forgets the entry, the program isn't rebuilt when the copybook or the file changes. The build list gives no hint of that. Nothing reads the sources to find their references.

The backend only reads `dependency.json` ([../obi/module/dependency.py](../../../../obi/module/dependency.py)). This feature doesn't change that: the file stays the only input of the build, and detection only proposes changes to it.


# New feature

As a user I want OBI to find the references in my sources and propose the entries of `dependency.json` that are missing, so I don't have to maintain them by hand.

## Scanner

A module without `vscode` imports (`src/extension/obi/dependency_scan/`), unit-tested. Input: source name and text. Output: references `{ kind, name, line, column }`. Fixed and free-form RPG, case-insensitive, comments skipped.

| Phase | Language | Reference | Kind |
|---|---|---|---|
| 1 | RPG, SQLRPG | `/COPY`, `/INCLUDE` (also in fixed form, column 7) | copybook |
| 2 | RPG, SQLRPG | `DCL-F name`, F-spec (columns 7–16), `EXTDESC('X')` (takes precedence) | file |
| 2 | DDS (`pf`, `lf`, `dspf`, `prtf`) | `REF(name)`, `REFFLD(... name)`, `PFILE(name)`, `JFILE(a b)` | file |
| 2 | CL (`clle`, `clp`) | `DCLF FILE(lib/name)` | file |
| 2 | SQL, SQLRPG | `FROM`, `JOIN`, `INTO`, `UPDATE`, `DELETE FROM`, `REFERENCES` followed by `[lib. or lib/]name` (not host variables `:x`, not names of common table expressions) | file |
| 3 | RPG, SQLRPG | `EXTPGM('X')`, fixed `CALL 'X'` | program |
| 3 | CL | `CALL PGM(lib/name)` | program |
| 4 | RPG | `EXTPROC('X')` or a prototype without `EXTPGM` → the service program that exports `X` (index of `DCL-PROC … EXPORT` / `P … B EXPORT` in the `*.srvpgm` sources) | procedure |

The phases can ship one after the other. Phase 1 alone covers the most common case and is nearly free of false positives.

## Name → source

* **Copybooks with a path** (`/INCLUDE 'lib/qrpglesrc/x.rpgle.cpy'`, unquoted with `/`): searched like the compiler, first in the folder of the source, then in the `INCDIR` folders of the source (the resolved `INCDIR_*` variable from its build list variables), then in `source-dir`.
* **Copybooks as a member** (`LIB/FILE,MBR`, `FILE,MBR`, `MBR`): `<lib>/<file>/<mbr>.*.cpy`. Without a library: the library of the source first, then all libraries. Without a file: `QRPGLESRC`.
* **Objects** (file, program, service program): sources whose `object_name` ([SourceName.ts](../../../src/shared/SourceName.ts)) and type match, case-insensitive. The library of the source first. If several sources match, the reference is *ambiguous* and the user picks one.
* **Not found**: system objects (`Q*`, `QSYS2.*`, `SYSIBM.*`) are ignored. Other names are reported as *unresolved* (information), because they may be objects that aren't in the repository.

## Using the results

1. **In the editor**, for the open source: a diagnostic on the line of a reference whose source isn't in the dependencies of this source (*`utils_h.rpgle.cpy` isn't in dependency.json*), with the quick fix *Add to dependency.json*. Information level by default, so it never looks like a compile error.
2. **For many sources**: command `obi.dependency.detect` (*OBI: Detect dependencies*), for the current source, a folder (Explorer and Source filters context menu) or the whole source folder. The result is a multi-select quick pick, grouped by source:
   * additions (checked if unambiguous, unchecked if ambiguous; picking one asks for the source)
   * entries in `dependency.json` that the scanner didn't find (unchecked by default, labelled *not found in the source*: the scanner can miss dynamic calls, so it never removes anything on its own)

   *Apply* writes the picked changes through the writer of the dependency editor, under the operation lock.
3. **Dependency editor**: a section *Found in the source* with the additions for this source and an *Add* button each.

## Rejected proposals

A proposal the user rejects must not come back with every run. Proposal: `.obi/etc/dependency-detect.toml`, committed, so the team shares it:

```toml
# references the scanner finds but that are no dependency
ignore = [
  "mylib/qrpglesrc/order.sqlrpgle.pgm -> mylib/qsqlsrc/tmp_orders.sqltable.file",
]
exclude-sources = [ "legacy/**" ]
```

## Performance

* Scan on demand only. The editor diagnostic scans the open document after a short debounce.
* The whole project: asynchronous with `max-threads` concurrency, cancellable (operation lock, progress). Results are cached by MD5 in `.obi/cache/dependency-scan.json`; the hashes come from `CurrentSourceHashes` (same cache as *Preview build*).


# Open questions (phases 2–4)

* Phase 4 needs an index of exported procedures. Is a binder source (`*.bnd`) the better source of truth where one exists?
* Should the backend get the same scanner later (for CI, [pr-build-preview.md](pr-build-preview.md))? Then the expected results should be shared test fixtures, like the open step of [json-schemas.md](../json-schemas.md).


# Decisions for phase 1 (2026-12-14)

* **Rejected proposals**: `.obi/etc/dependency-detect.toml` with `ignore` (`source -> dependency`) and `exclude-sources` (globs relative to the source folder, case-insensitive), as proposed. Written by *Don't propose again* (quick fix and the eye button in the list); rewriting it loses comments, as for the other TOML files.
* **Also scanned**: `EXEC SQL INCLUDE` (without a file: the file of the source; `SQLCA`/`SQLDA` left out) and copybooks themselves (`*.rpgle.cpy`), so nested copybooks are proposed for the copybook that includes them.
* **Member names**: `*LIBL`/`*CURLIB` count as no library. Copybooks (`*.cpy`) are preferred; without one, any source with that object name in the folder.
* **System copybooks**: a library `Q…` or a member `Q…` without library that isn't in the source folder, and absolute paths. Not proposed, no message.
* **Unresolved** references are a *hint* in the editor (dotted underline, not in the Problems view), so copybooks that live only on the IBM i don't fill the Problems view.
* **Removals**: only entries of type `cpy` (the kind this phase detects); never checked by default.
* **No cache** of scan results: phase 1 reads one line pattern per line, the walk of the source folder is reused (`LocalSourceList`). A cache by hash can come with the heavier phases 2–4.
* **Dependency editor** section *Found in the source*: not done in phase 1; the editor diagnostic and the command cover it.
* **Writes** go through `DependencyList.save_dependency_list` under the operation lock; the quick fixes in a source call the internal command `obi.dependency.apply-detected` (hidden from the Command Palette, arguments validated).

Implementation: [copybooks.ts](../../../src/extension/obi/dependency_scan/copybooks.ts) (scanner, resolution, proposals; no `vscode`), [DependencyDetection.ts](../../../src/extension/obi/DependencyDetection.ts). Tests: [CopybookScan.test.ts](../../../src/test/unit/CopybookScan.test.ts), [DependencyDetection.test.ts](../../../src/test/suite/DependencyDetection.test.ts).


# Tests

* Unit: a fixture per row of the scanner table, fixed and free form, comments, continuation lines, `EXTDESC` taking precedence; name resolution with one match, several matches (ambiguous) and none (unresolved); system objects ignored.
* Integration: editor diagnostic and quick fix for a `/COPY` that is missing; `obi.dependency.detect` on a folder applies the picked additions only; ignored proposals don't come back.


# Definition of done (phase 1)

* Copybook references found and resolved as described, with the editor diagnostic, the quick fix and the command
* Rejected proposals are kept
* Commands in `package.json`, `package.nls*.json`; texts in `l10n/bundle.l10n*.json`
* User docs: [dependencies.md](../../../asserts/docs/dependencies.md); CHANGELOG entry
* Phases 2–4 each with their own CHANGELOG entry when they ship
