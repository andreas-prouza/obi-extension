# Dependency graph of a source

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | draft (open: questions below) | Suggestion 2026-12-14 | – |

Not to be confused with [dependency-graph.md](dependency-graph.md) (the performance work that introduced `DependencyGraph`).


# Current situation

The dependency editor ([maintain-source-dependency.html](../../asserts/templates/source_list/maintain-source-dependency.html)) lists the direct dependencies of one source in both directions. What a change affects further down, or how a program reaches a table through a service program, can't be seen. The graph is already in memory ([dependency_graph.ts](../../src/extension/obi/compile_list/modules/dependency_graph.ts)) and has no cycles once *Preview build* succeeds.


# New feature

As a user I want to see the dependencies of a source as a graph: what it needs, and what is rebuilt when it changes.

## Page

Command `obi.dependency.show-graph` (*OBI: Show dependency graph*): in the submenu *OBI* (`obi.source`) of the Explorer, the editor tab and the Source filters, from the dependency editor, and from *Used by* of [source-codelens.md](source-codelens.md).

* The source in the middle; to the left what it depends on (by depth), to the right what depends on it (by build level, as in the build list).
* Nodes: object name, type icon (codicon), library as a small prefix; changed or failed sources marked like in [explorer-build-decorations.md](explorer-build-decorations.md).
* Click: open the source. Double click: put that node in the middle.
* Toolbar: depth (1, 2, all), filter by type, *Copy as Mermaid* (text to the clipboard, for documentation).
* Large graphs: at most 300 nodes; above that, collapsed nodes *n more* per column.

## Rendering

* Proposal: own SVG with a layered layout. The layers are the levels the graph already computes. Order within a layer: one barycenter pass to reduce crossing edges. No new package.
* Alternative: a graph library (`mermaid`, `elkjs`, `cytoscape`). Each one needs the package review of [architecture.md](../architecture.md#reviewed-packages) and adds a large vendored script.
* Webview rules: Nunjucks template with `tools/csp.html`, page script in `src/webview/dependency_graph/javascript/`, messages in `src/shared/messages/DependencyGraphMessages.ts` (`open_file`, `recenter`, `copy_mermaid`), checked with `MessageGuard`.


# Open questions

* Own layout or a library (above)? Recommendation: own layout; it can be replaced later without changing the command.
* A view of the whole project (all sources, all cycles) is not part of this spec: it is too large to be readable. The cycles are reported by [dependency-check.md](dependency-check.md).


# Tests

* Unit: layout (layers, order, node limit), Mermaid text.
* Integration: the command opens the page for a source of the golden scenario with the expected nodes; `open_file` opens the file; an unknown message is rejected.


# Definition of done

* Command, page and toolbar as described
* Command in `package.json`, `package.nls*.json`; texts in `l10n/bundle.l10n*.json`
* `check:repo` passes (CSP, layers, l10n)
* User docs: [dependencies.md](../../asserts/docs/dependencies.md); CHANGELOG entry
