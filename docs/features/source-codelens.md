# Dependencies and last build at the top of a source (CodeLens)

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | draft (open: questions below) | Suggestion 2026-12-14 | – |

Related: [explorer-build-decorations.md](explorer-build-decorations.md) (same data for the last build), [dependency-graph-view.md](dependency-graph-view.md) (target of *Used by*).


# Current situation

To know how many objects a change of the open source rebuilds, or whether its last build failed, the user has to run *Preview build* for it, open the dependency editor or look in the Timeline. Nothing in the editor shows it.


# New feature

As a user I want to see, at the top of a source, what depends on it, what it depends on and how its last build went, with one click to each.

## CodeLens on line 1

```
$(references) Used by 12 · $(type-hierarchy-sub) Depends on 3 · $(check) Built 2 h ago · $(run) Preview build
```

| Lens | Value | Click |
|---|---|---|
| *Used by n* | Objects that depend on it, transitively (`DependencyGraph.affected_by([source])`); the tooltip names the direct ones | Dependency graph of the source ([dependency-graph-view.md](dependency-graph-view.md)); until it exists: the dependency editor |
| *Depends on n* | Its entries in `dependency.json` | Dependency editor |
| *Built …* / *Failed …* / *Not built yet* | Newest build containing the source ([BuildIndex](../../src/webview/build_history/BuildIndex.ts)) | Build summary of that build |
| *Preview build* | – | `obi.show_single_changes` for the source |

* Document selector: `{ scheme: 'file', pattern: <workspace>/<source-dir>/**/*.{<supported-object-types>} }`. The sources usually have no language ID of their own (`.pgm`, `.file`), so the selector uses the path pattern.
* `onDidChangeCodeLenses` fires when `dependency.json` changes, after a build and when the history changes.
* Cost: the graph is cached by `DependencyList`; `affected_by` is O(objects + dependencies). No file system access while the lenses are computed.

## Setting

`obi.codeLens.enabled` (boolean, default `true`), in `contributes.configuration` and `package.nls*.json`.


# Open questions

* Default on or off? CodeLens takes a line in every source; on is more discoverable, off is less intrusive.
* For a copybook, *Used by* can be in the hundreds. Show the direct count and the transitive one (`Used by 4 (212)`)?


# Tests

* Unit: lens texts for a source with and without dependencies, with and without a build.
* Integration: open a source of the test project → the lenses with the expected counts; change `dependency.json` → counts change; setting off → no lenses.


# Definition of done

* Lenses and setting as described
* Texts in `l10n/bundle.l10n*.json`
* User docs: [sources.md](../../asserts/docs/sources.md); CHANGELOG entry
