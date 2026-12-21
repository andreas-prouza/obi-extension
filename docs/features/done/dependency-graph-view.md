# Dependency graph of a source

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | finished | Suggestion 2026-12-14 | – |

Not to be confused with [dependency-graph.md](dependency-graph.md) (the performance work that introduced `DependencyGraph`).


# Current situation

The dependency editor ([maintain-source-dependency.html](../../../asserts/templates/source_list/maintain-source-dependency.html)) lists the direct dependencies of one source in both directions. What a change affects further down, or how a program reaches a table through a service program, can't be seen. The graph is already in memory ([dependency_graph.ts](../../../src/extension/obi/compile_list/modules/dependency_graph.ts)) and has no cycles once *Preview build* succeeds.


# New feature

As a user I want to see the dependencies of a source as a graph: what it needs, and what is rebuilt when it changes.

## Page

Command `obi.dependency.show-graph` (*OBI: Show dependency graph*): in the submenu *OBI* (`obi.source`) of the Explorer, the editor tab and the Source filters, from the dependency editor, and from *Used by* of [source-codelens.md](source-codelens.md).

* The source in the middle; to the left what it depends on (by depth), to the right what depends on it (by build level, as in the build list).
* Nodes: library and member (`prouzalib/logger.sqltable.file`, without the source file), type icon (codicon); changed or failed sources marked like in [explorer-build-decorations.md](explorer-build-decorations.md).
* Click: open the source. Double click: put that node in the middle.
* Toolbar: depth (1, 2, all), filter by type, *Copy as Mermaid* (text to the clipboard, for documentation).
* Large graphs: at most 300 nodes; above that, collapsed nodes *n more* per column.

## Rendering

* Proposal: own SVG with a layered layout. The layers are the levels the graph already computes. Order within a layer: one barycenter pass to reduce crossing edges. No new package.
* Alternative: a graph library (`mermaid`, `elkjs`, `cytoscape`). Each one needs the package review of [architecture.md](../../architecture.md#reviewed-packages) and adds a large vendored script.
* Webview rules: Nunjucks template with `tools/csp.html`, page script in `src/webview/dependency_graph/javascript/`, messages in `src/shared/messages/DependencyGraphMessages.ts` (`open_file`, `recenter`, `copy_mermaid`), checked with `MessageGuard`.


# Decisions

* **Own layout, no package** ([GraphLayout.ts](../../../src/webview/dependency_graph/GraphLayout.ts), pure, unit-tested): HTML buttons for the nodes over one SVG for the edges (cubic curves, arrow marker). It can be replaced later without changing the command or the messages.
* **Columns**: each side is selected breadth first within the depth, then every source goes to the column of its longest path from the center (Kahn), so all edges point away from the center like the build levels. A source on both sides (a cycle) stays on the right; sources in a cycle keep their breadth-first distance.
* **Order in a column**: one barycenter pass outward from the center (mean row of the neighbours nearer to the center), ties by name.
* **Node limit**: 300 by default. Above it every column shows the same number (at least 5), the rest is a *n more* node; clicking it shows all.
* **Type filter**: the center always stays. Edges through hidden sources connect the shown ones directly (hiding modules keeps a program connected to its service program). The type list offers all types in reach, also hidden ones.
* **Node labels**: library and member, the whole path in the tooltip (user request during the implementation). The Mermaid text uses the same labels.
* **Marks**: `BuildDecorations.state_of` (same state and hashing as the Explorer badges `B` / `!`).
* **Clicks**: single click opens the file after 250 ms (so a double click doesn't open it); double click or `Shift+Enter` recenters. `recenter` only accepts sources of the shown graph; `open_file` only sources inside the source folder that exist (the message guard already refuses paths with `..`).
* **One panel**: a second call reuses it with the new center. It follows `dependency.json` (file callback) and the build history (`BuildIndex.on_changed`).
* **Entry points**: OBI submenu, Source filters member context menu, Command Palette (active editor), *Show graph* in the dependency editor (message `show_graph`), *Used by* CodeLens.
* A view of the whole project (all sources, all cycles) is not part of this spec: it is too large to be readable. The cycles are reported by [dependency-check.md](dependency-check.md).


# Tests

* Unit ([GraphLayout.test.ts](../../../src/test/unit/GraphLayout.test.ts)): columns by longest path, depth, type filter with edges through hidden sources, barycenter order, positions, node limit, cycles and wrong entries, labels, Mermaid text.
* Integration ([DependencyGraphView.test.ts](../../../src/test/suite/DependencyGraphView.test.ts)): page for a source with the expected nodes and labels, panel reuse, `recenter` / depth / types / `open_file` / Mermaid, rejected messages, refresh after a change of `dependency.json`; the command is registered.


# Definition of done

* Command, page and toolbar as described
* Command in `package.json`, `package.nls*.json`; texts in `l10n/bundle.l10n*.json`
* `check:repo` passes (CSP, layers, l10n)
* User docs: [dependencies.md](../../../asserts/docs/dependencies.md); CHANGELOG entry
