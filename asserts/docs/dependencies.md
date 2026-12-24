[← Back to README](../../README.md)

# Dependencies

- [Why dependencies](#why-dependencies)
- [Storage](#storage)
- [How dependencies affect the build](#how-dependencies-affect-the-build)
- [Maintaining dependencies](#maintaining-dependencies)
- [Dependency graph](#dependency-graph)
- [Checking dependencies](#checking-dependencies)
- [Detecting dependencies](#detecting-dependencies)
- [Copybooks](#copybooks)


## Why dependencies

Without dependencies, OBI only builds the sources you changed.
With dependencies, OBI also rebuilds every object that uses a changed source, and it does so in the correct order.

Example: when a table changes, all programs using that table are recompiled after the table has been created.


## Storage

Dependencies are stored in `.obi/etc/dependency.json` (setting *dependency-list*). Commit this file to git.

Each key is a source; its value lists the sources it **depends on**.
All names are paths relative to the source directory (`src`):

```json
{
  "mylib/qrpglesrc/order.sqlrpgle.pgm": [
    "mylib/qddssrc/orderscr.dspf.file",
    "mylib/qsqlsrc/orders.sqltable.file",
    "mylib/qrpglesrc/utils.rpgle.srvpgm"
  ],
  "mylib/qrpglesrc/utils.rpgle.srvpgm": [
    "mylib/qrpglesrc/utils_h.rpgle.cpy"
  ]
}
```

Read: *order.sqlrpgle.pgm depends on orderscr.dspf.file, orders.sqltable.file and utils.rpgle.srvpgm.*


## How dependencies affect the build

With the example above:

| Changed source | Built (level) |
|---|---|
| `orders.sqltable.file` | 1: `orders.sqltable.file` → 2: `order.sqlrpgle.pgm` |
| `utils_h.rpgle.cpy` | 1: `utils_h.rpgle.cpy` → 2: `utils.rpgle.srvpgm` → 3: `order.sqlrpgle.pgm` |
| `order.sqlrpgle.pgm` | 1: `order.sqlrpgle.pgm` only |

* Dependencies are resolved **recursively**.
* An object that is reached several ways is built only once, on its highest level.
* Within a level, files (`*.file`) are built first.
* Dependent sources that do not exist locally are skipped.
* Circular dependencies are detected and reported as an error.


## Maintaining dependencies

Open the dependency editor for a source:

* In the **Source filters** tree, via the icon on a member (the third one)

  ![Dependency in source filter](../img/ext/dependency-1.png)

* Via the context menu of the explorer or the editor tab: **OBI** → **Maintain source dependencies**
* With a click on *Depends on* above the first line of the source (see [Sources](sources.md#dependencies-and-last-build-in-the-editor))

The editor shows both directions. Add or remove entries; each change is saved right away:

* **\<source\> depends on**: sources this source needs
* **Sources depending on \<source\>**: sources that need this source

**Show graph** opens the [dependency graph](#dependency-graph) of the source.

![Dependency editor](../img/ext/dependency-2.png)

To see or edit the whole list as JSON, use **Dependency list** in the toolbar of the OBI Build view.

When you rename a source, its dependency entries are updated automatically (see [Sources](sources.md#create-rename-and-delete-sources)).


## Dependency graph

**OBI: Show dependency graph** shows one source with everything it needs and everything that needs it. Open it from the OBI menu of a source (Explorer, editor tab), the context menu of a member in the **Source filters**, *Show graph* in the dependency editor, a click on *Used by* above the first line of a source, or the Command Palette (for the source of the active editor).

![Dependency graph](../img/ext/dependency-graph.png)

* The source is in the middle. To the left what it needs, to the right what is built again when it changes, in the order of the build levels. Arrows point from what is needed to what needs it.
* A node shows library and member (`prouzalib/logger.sqltable.file`); the tooltip has the whole path. Sources that changed since their last successful build are marked `B`, sources whose last build failed `!`, as in the Explorer.
* Click a source to open it; double-click it (or `Shift+Enter`) to put it in the middle.
* **Depth** shows 1, 2 or all steps on each side. **Types** hides sources of a type, e.g. copybooks; arrows that went through hidden sources connect the shown ones directly.
* Large graphs show at most 300 sources; the rest of a column is a *… more* node. Click it to show all.
* **Copy as Mermaid** puts the shown graph as Mermaid text in the clipboard, e.g. for a README or a wiki. **Edit dependencies** opens the dependency editor.

The graph follows `dependency.json` and the build history when they change. A view of the whole project isn't offered: it would be too large to read. Cycles are reported by the check below.


## Checking dependencies

A rename in VS Code keeps `dependency.json` up to date, but a `git mv`, a merge, a delete in a terminal or a typo doesn't. A wrong name means that an object which depends on a changed source isn't built again, while the build list looks fine.

OBI therefore checks every key and every entry of `dependency.json` against the sources in the source folder and shows what's wrong in the **Problems** view, on the line of the entry:

| Problem | Severity |
|---|---|
| A source (key) or an entry doesn't exist in the source folder | Error |
| Upper/lower case differs from the source (the build compares names exactly) | Error |
| Sources that depend on each other in a cycle (every cycle, the other members as related information) | Error |
| A source depends on itself | Warning |
| An entry appears twice in the same list | Warning |
| The type of a source isn't in `supported-object-types` | Warning |

The check runs when VS Code starts, when `dependency.json` changes (also while you type, before saving), when sources are created, renamed or deleted, and when the configuration changes. **OBI: Check dependencies** (also the checklist button in the toolbar of the OBI Build view) reads the source folder again and opens the Problems view. After **Preview build**, a warning tells you if `dependency.json` has errors; the build itself isn't blocked.

**Quick fixes** (the light bulb, or `Ctrl+.` on the entry):

* **Replace … with …**: for a case difference, and for a missing source if exactly one source with the same file name exists in another folder (e.g. after a `git mv` to another library). The name is replaced everywhere in the file.
* **Remove … from this list**: for a missing entry, a source that depends on itself, or a duplicate.
* **Remove … and every reference to it**: for a missing source (key).
* **Remove all … sources that don't exist**: when several are missing.

A quick fix changes the open file like an edit (with undo); save it to apply it. The file is written in the same format as the dependency editor writes it.

To hide the findings, uncheck **Dependency check** in [Filter diagnostics](building.md#filter-diagnostics). The check still runs: its messages then say that the problems are hidden, with a button that opens the filter.


## Detecting dependencies

OBI reads the copybooks that RPG sources include and proposes the entries that `dependency.json` lacks. It looks at `/COPY`, `/INCLUDE` and `EXEC SQL INCLUDE` in `*.rpgle.*` and `*.sqlrpgle.*` sources (fixed form, free form and `**FREE`; comments are skipped). Copybooks that include other copybooks are read too.

How a name is found in the source folder:

| Written as | Looked for |
|---|---|
| `LIB/FILE,MBR` | `lib/file/mbr.*` (copybooks `*.cpy` first) |
| `FILE,MBR` or `MBR` | the library of the source first, then the other libraries; without a file in `qrpglesrc` (for `EXEC SQL INCLUDE`: the file of the source) |
| a path, e.g. `'qcpysrc/date_h.rpgle.cpy'` | like the compiler: the folder of the source, the folders of `INCDIR_RPGLE` / `INCDIR_SQLRPGLE` inside the source folder, then the source folder |

Upper and lower case don't matter. System copybooks (a library `Q…` such as `QSYSINC`, or an absolute path such as `/QIBM/…`) are left out.

**In the editor**, an RPG source shows an information on a copybook that isn't in its dependencies, with the quick fixes **Add … to dependency.json** and **Don't propose … for this source again**. When the name matches several sources, there is one *Add* per source. A copybook that OBI can't find in the source folder gets a hint (dotted underline), not a problem. To hide both, uncheck **Dependency detection** in [Filter diagnostics](building.md#filter-diagnostics).

**For many sources**: **OBI: Detect dependencies** in the Command Palette (the current source or all sources), in the context menu of a folder in the Explorer, in the OBI menu of an RPG source, and in the context menu of a library, file or member in the **Source filters** view. OBI reads the sources, then shows a list grouped by source:

* copybooks to add (plus icon); checked if exactly one source matches
* copybooks in `dependency.json` that the source doesn't include (any more) (minus icon); never checked, because OBI might miss an include that is built by the preprocessor

Pick the changes and press `Enter`. The eye button of an entry rejects it for good.

**Rejected proposals** are kept in `.obi/etc/dependency-detect.toml`. Commit it, so the team shares it. You can also exclude sources from the detection:

```toml
ignore = [
  "mylib/qrpglesrc/order.rpgle.pgm -> mylib/qrpglesrc/tmp_h.rpgle.cpy",
]
exclude-sources = [ "legacy/**" ]
```

`exclude-sources` are globs relative to the source folder. OBI rewrites the file when you reject a proposal, so comments in it are lost.


## Copybooks

Copybooks (`*.cpy`) are not compiled, but they must exist in the IFS for the programs that include them.
They are transferred when they appear in the build list, e.g. because they changed.

If you set `ALWAYS_TRANSFER_RELATED_COPYBOOKS = true` in the [compile settings](configuration.md#compile-settings),
OBI adds all copybooks the built objects depend on as level `0` to every build. This keeps the copybooks in the IFS in sync even when only a program changed.
A copybook in the build list is transferred with every build, also when no [build steps](configuration.md#commands-and-steps) are defined for its type (it has nothing to build then). With build steps (the default configuration has them for `rpgle.cpy` and `sqlrpgle.cpy`), it is transferred until its steps succeeded.
