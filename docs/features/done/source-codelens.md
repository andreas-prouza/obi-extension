# Dependencies and last build at the top of a source (CodeLens)

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | finished | Suggestion 2026-12-14 | – |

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
| *Used by n* | Objects that depend on it, transitively (`DependencyGraph.affected_by([source])`); the tooltip names the direct ones | Dependency graph of the source ([dependency-graph-view.md](dependency-graph-view.md)) |
| *Depends on n* | Its entries in `dependency.json` | Dependency editor |
| *Built …* / *Failed …* / *Not built yet* | Newest build containing the source ([BuildIndex](../../../src/webview/build_history/BuildIndex.ts)) | Build summary of that build |
| *Preview build* | – | `obi.show_single_changes` for the source |

* Document selector: `{ scheme: 'file', pattern: <workspace>/<source-dir>/**/*.{<supported-object-types>} }`. The sources usually have no language ID of their own (`.pgm`, `.file`), so the selector uses the path pattern.
* `onDidChangeCodeLenses` fires when `dependency.json` changes, after a build and when the history changes.
* Cost: the graph is cached by `DependencyList`; `affected_by` is O(objects + dependencies). No file system access while the lenses are computed.

## Setting

`obi.codeLens.enabled` (boolean, default `true`), in `contributes.configuration` and `package.nls*.json`.


# Decisions (2026-12-14)

* **On by default**: more discoverable; `obi.codeLens.enabled` (and VS Code's `editor.codeLens`) turn it off.
* **Used by**: the direct count, and in brackets the count with the indirect ones when it is larger (`Used by 4 (212)`). The tooltip names the direct ones (at most 15) and says how many sources a change builds again.
* **Click on *Used by***: the dependency editor until the dependency graph view existed; since then the graph (`obi.dependency.show-graph`).
* **Last build**: the newest build in the history where the source wasn't ignored; besides *Built* and *Failed* also *Not reached* (the build stopped before its commands). The time is relative (`Intl.RelativeTimeFormat` in the display language of VS Code, so no texts per unit). *Not built yet* isn't clickable.
* **Document selector**: all `file` documents; the provider keeps only files in the source folder with a type of `supported-object-types`, so a change of the configuration needs no new registration.
* **Cost**: `dependency.json` from the cache of `DependencyList` (the graph is built again only when the file was reloaded), the last builds once per change of the history. No file system access per lens.
* The provider is in the webview layer (`src/webview/codelens`), because it reads the build history index.

Implementation: [SourceLensModel.ts](../../../src/webview/codelens/SourceLensModel.ts) (no `vscode`), [SourceCodeLens.ts](../../../src/webview/codelens/SourceCodeLens.ts). Tests: [SourceLens.test.ts](../../../src/test/unit/SourceLens.test.ts), [SourceCodeLens.test.ts](../../../src/test/suite/SourceCodeLens.test.ts).


# Tests

* Unit: lens texts for a source with and without dependencies, with and without a build.
* Integration: open a source of the test project → the lenses with the expected counts; change `dependency.json` → counts change; setting off → no lenses.


# Definition of done

* Lenses and setting as described
* Texts in `l10n/bundle.l10n*.json`
* User docs: [sources.md](../../../asserts/docs/sources.md); CHANGELOG entry
