# Build summary: why a source is in the build list

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | finished | Suggestion 2026-12-14 | – |

Related: [v2.2.3 F3](../../improvements/v2.2.3/README.md#f3--build-summary-filter-and-compare-builds) (filter in the build summary).


# Current situation

The build summary shows three tiles (new, changed, dependent sources) and the build list by level ([index.html](../../../asserts/templates/show_changes/index.html)). For a dependent source it doesn't say which changed source pulled it in. In a list with hundreds of objects, "why is this program here?" can only be answered by reading `dependency.json`.

The information mostly exists:

* `changed-object-list.json` and `dependend-object-list.json` in `.obi/tmp` (written by [OBITools.ts](../../../src/extension/utilities/OBITools.ts), also copied into every build history folder by `write_build_history`).
* [ignore_sources.ts](../../../src/extension/obi/compile_list/modules/ignore_sources.ts) already works out which sources are only in the list because of one source, but only when a source is unchecked.
* `compile-list.json` has no reason field, from either implementation.


# New feature

As a user I want to see, for each source in the build list, why it is built.

## Label per source row

| Reason | Label | Tooltip |
|---|---|---|
| Changed | `changed` | – |
| New | `new` | – |
| Package or single source | `package` / `selected` | Name of the package |
| Dependent | `← utils.rpgle.srvpgm` (the source in the build that pulled it in directly) | Whole chain to the changed source: `order.pgm ← utils.srvpgm ← utils_h.cpy (changed)` |
| Copybook (level 0, `ALWAYS_TRANSFER_RELATED_COPYBOOKS`) | `copybook` | The built objects that include it |

Clicking the label of a dependent source scrolls to the source it names.

## Computation

* In the extension when the page is rendered, not stored in `compile-list.json`, so it also works for build lists created by the Python backend.
* A new method of [DependencyGraph](../../../src/extension/obi/compile_list/modules/dependency_graph.ts): `reasons(roots, in_build) → Map<source, parent>`. A breadth-first search from the changed and new sources (or the package sources) along the dependents, limited to the sources of the build list. The first parent found is kept, so the chain is a shortest one. It runs in O(objects + dependencies), like `affected_by`.
* For a build from the history: the lists of its folder and the current `dependency.json`. If the current file no longer has a path, the label is just `dependent`, without a chain.


# Decisions (2026-12-14)

* **Filter** *only the sources pulled in by X*: not part of this feature; it belongs to F3 (filter).
* **Single-source builds** (`selected`): not labelled. Nothing in `compile-list.json` or `changed-object-list.json` tells a single-source build from a normal one (forced sources are classified new/changed, `classify_forced_sources`), and adding a marker to the list would need both engines. They show `new` or `changed`.
* **More labels** than the table above: `added` (in the list, but neither new, changed nor a dependent, e.g. *Add source*; its dependents get a chain ending in `(added)`), and `dependent` without a chain when `dependend-object-list.json` names the source but the current `dependency.json` no longer leads to it.
* **Roots of the search**: new and changed sources, in the order of the list; with a package, they are labelled `package`. Sources that nothing explains and that depend on no other source of the list are roots too, so what they pulled in still gets a chain.
* **Level 0** (copybooks) is not part of the search: those copybooks pull nothing in. Their tooltip lists the built objects that depend on them (also indirectly), at most 10.
* **Jump**: the label is a button; it opens the level of the target if it is folded, scrolls to the row and highlights it briefly (no animation with *reduced motion*).
* `dependency.json` is read synchronously while the page renders (`DependencyList.get_dependencies_now`, the cache or the file).

Implementation: `DependencyGraph.reasons`, [build_reasons.ts](../../../src/extension/obi/compile_list/modules/build_reasons.ts) (no `vscode`), `BuildSummary.reasons` / `reason_view`, the template and page script of the build summary. Tests: [BuildReasons.test.ts](../../../src/test/unit/BuildReasons.test.ts), [BuildSummaryPage.test.ts](../../../src/test/suite/BuildSummaryPage.test.ts) (labels, chain, link, history build); the golden scenario isn't used, the page test has its own list.


# Tests

* Unit: `reasons` with a chain, two paths of different length (the shorter one wins), a source outside the build list on the path (not used), a package build.
* Integration (BuildSummaryPage): the labels of the golden scenario ([BuildListGolden.test.ts](../../../src/test/suite/BuildListGolden.test.ts)).


# Definition of done

* Label and tooltip per source row, for current and history builds
* Texts in `l10n/bundle.l10n*.json`
* User docs: [building.md → Build summary](../../../asserts/docs/building.md#build-summary); CHANGELOG entry
