# Build state of sources in the Explorer

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | draft (open: questions below) | Suggestion 2026-12-14 | – |


# Current situation

Which sources would be built, and which failed in their last build, is only visible after *Preview build* or in the build history. The data is there:

* Current hashes: [CurrentSourceHashes](../../src/extension/utilities/CurrentSourceHashes.ts) with the cache `.obi/cache/source-hashes.json`; built hashes in `object-builds.json`; compared by `compare_hashes` ([source_hashes.ts](../../src/extension/obi/compile_list/modules/source_hashes.ts)).
* Result of each source per build: [BuildIndex](../../src/webview/build_history/BuildIndex.ts) / `BuildEntry.sources` ([HistoryIndex.ts](../../src/webview/build_history/HistoryIndex.ts)), already used by the Timeline.

Compile errors already reach the Problems view ([CompileDiagnostics](../../src/extension/source/CompileDiagnostics.ts)), and VS Code then colours those files in the Explorer. A failed build without compile messages (a CL error, a failed `CHGATR`, a missing object) is not shown.


# New feature

As a user I want to see in the Explorer which sources will be built and which failed in their last build.

## Decorations

A `FileDecorationProvider` for files in `source-dir` with a type in `supported-object-types`:

| State | Badge | Colour | Tooltip |
|---|---|---|---|
| Changed or new since the last successful build | `B` | `obi.decoration.toBuild` (default: like `gitDecoration.modifiedResourceForeground`, but its own colour so themes can change it) | *OBI: changed since the last build* / *OBI: new, not built yet* |
| Last build of this source failed | `!` | `obi.decoration.failed` (default: `list.errorForeground`) | *OBI: last build failed (10:42)* |

* "Failed" wins over "changed". A later successful build of the source clears it.
* `propagate: false`, so folders aren't coloured; git decorations stay readable.
* The Source filters tree gets the same decorations where its items have a `resourceUri`.
* Colours in `contributes.colors`, with descriptions in `package.nls*.json`.

## Updates

* Changed state: on activation from the hash cache (no full hashing at startup; files not in the cache stay undecorated until the first *Preview build* or save). On save of a source: hash that one file, compare, fire `onDidChangeFileDecorations` for it. After a build: for the sources of the build.
* Failed state: the newest build containing the source (`BuildIndex.list`, newest first, first hit per source). Recomputed when the history changes (`BuildIndex` listeners).

## Setting

`obi.decorations.enabled` (boolean, default `true`), in `contributes.configuration` and `package.nls*.json`. Off: the provider fires a change for all decorated files and returns nothing.


# Open questions

* Badge letters: `B` may be unclear and must not look like git's `M`/`U`. Alternatives: `●` or a codicon is not possible (badges are text, at most 2 characters).
* Should dependents of a changed source (they would be built too) also get a badge? It is useful, but it needs the dependency graph on every change and can mark half the project after a copybook change.


# Tests

* Unit: the state function `decoration_state(current_hash, built_hash, last_result)` for every combination.
* Integration: change a source and save → `B`; a build with a failed command for it → `!`; a successful build → no decoration; setting off → no decorations.


# Definition of done

* Decorations, colours and setting as described, in the Explorer and the Source filters tree
* No full hashing at startup
* User docs: [sources.md](../../asserts/docs/sources.md); CHANGELOG entry
