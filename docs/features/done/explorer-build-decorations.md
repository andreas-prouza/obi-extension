# Build state of sources in the Explorer

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | finished | Suggestion 2026-12-14 | – |


# Current situation

Which sources would be built, and which failed in their last build, is only visible after *Preview build* or in the build history. The data is there:

* Current hashes: [CurrentSourceHashes](../../../src/extension/utilities/CurrentSourceHashes.ts) with the cache `.obi/cache/source-hashes.json`; built hashes in `object-builds.json`; compared by `compare_hashes` ([source_hashes.ts](../../../src/extension/obi/compile_list/modules/source_hashes.ts)).
* Result of each source per build: [BuildIndex](../../../src/webview/build_history/BuildIndex.ts) / `BuildEntry.sources` ([HistoryIndex.ts](../../../src/webview/build_history/HistoryIndex.ts)), already used by the Timeline.

Compile errors already reach the Problems view ([CompileDiagnostics](../../../src/extension/source/CompileDiagnostics.ts)), and VS Code then colours those files in the Explorer. A failed build without compile messages (a CL error, a failed `CHGATR`, a missing object) is not shown.


# New feature

As a user I want to see in the Explorer which sources will be built and which failed in their last build.

## Decorations

A `FileDecorationProvider` for files in `source-dir` with a type in `supported-object-types`:

| State | Badge | Colour | Tooltip |
|---|---|---|---|
| Changed since the last successful build | `B` | `obi.decoration.toBuild` (default: like `gitDecoration.modifiedResourceForeground`, but its own colour so themes can change it) | *OBI: changed since the last build* |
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


# Decisions (2026-12-14)

* **Badges**: `B` and `!` as proposed. Badges are text; letters render the same in every font, unlike symbols such as `●`, and the tooltip (*OBI: …*) says what they mean. `B` isn't one of git's letters.
* **Never built sources get no badge** (changed 2026-12-16, user feedback): after a clone almost every source has no entry in `object-builds.json`, because nobody builds the whole repository; a `B` on all of them hid the ones that really changed. *Preview build* still lists them as new. Such sources aren't hashed for the decoration at all.
* **Dependents** of a changed source get no badge: it would need the dependency graph on every change and can mark half the project after a copybook change. The build summary shows them ([build-reason.md](build-reason.md)).
* **Lazy instead of "from the hash cache at activation"**: VS Code asks the provider only for the files it shows. The provider hashes such a file unless its size and modification time match its memory or `.obi/cache/source-hashes.json`. So there is no hashing at startup, and files outside the cache are still decorated.
* **Updates**: a file watcher on the source folder (also changes by git, batched 300 ms), saving, `object-builds.json` (file callback), the history (`BuildIndex.on_changed`), the configuration and the setting.
* **"Last result"**: the newest build in the history where the source succeeded or failed; builds where it was ignored or not reached (`not-run`) don't count.
* **Colours** default to the theme colours `gitDecoration.modifiedResourceForeground` and `list.errorForeground` (references, so they follow the theme).
* **Source filters**: member items get their file as `resourceUri` (only if it exists), so they show the build state and the git decorations.
* The provider is in the webview layer (`src/webview/decorations`), because it reads the build history index of the history view.

Implementation: [BuildDecoration.ts](../../../src/shared/BuildDecoration.ts) (state), `last_results` in [HistoryIndex.ts](../../../src/webview/build_history/HistoryIndex.ts), [BuildDecorations.ts](../../../src/webview/decorations/BuildDecorations.ts). Tests: [BuildDecoration.test.ts](../../../src/test/unit/BuildDecoration.test.ts), [BuildDecorations.test.ts](../../../src/test/suite/BuildDecorations.test.ts).


# Tests

* Unit: the state function `decoration_state(current_hash, built_hash, last_result)` for every combination.
* Integration: change a source and save → `B`; a build with a failed command for it → `!`; a successful build → no decoration; setting off → no decorations.


# Definition of done

* Decorations, colours and setting as described, in the Explorer and the Source filters tree
* No full hashing at startup
* User docs: [sources.md](../../../asserts/docs/sources.md); CHANGELOG entry
