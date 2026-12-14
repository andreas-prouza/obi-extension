[← Back to README](../../README.md)

# Dependencies

- [Why dependencies](#why-dependencies)
- [Storage](#storage)
- [How dependencies affect the build](#how-dependencies-affect-the-build)
- [Maintaining dependencies](#maintaining-dependencies)
- [Checking dependencies](#checking-dependencies)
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

* In the **Source filters** tree, via the icon on a member

  ![Dependency in source filter](../img/ext/dependency-1.png)

* Via the context menu of the explorer or the editor tab: **OBI** → **Maintain source dependencies**

  ![Context menu](../img/ext/context-1.png)

The editor shows both directions. Add or remove entries; each change is saved right away:

* **\<source\> depends on**: sources this source needs
* **Sources depending on \<source\>**: sources that need this source

![Dependency editor](../img/ext/dependency-2.png)

To see or edit the whole list as JSON, use **Dependency list** in the toolbar of the OBI Build view.

When you rename a source, its dependency entries are updated automatically (see [Sources](sources.md#create-rename-and-delete-sources)).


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


## Copybooks

Copybooks (`*.cpy`) are not compiled, but they must exist in the IFS for the programs that include them.
They are transferred when they appear in the build list, e.g. because they changed.

If you set `ALWAYS_TRANSFER_RELATED_COPYBOOKS = true` in the [compile settings](configuration.md#compile-settings),
OBI adds all copybooks the built objects depend on as level `0` to every build. This keeps the copybooks in the IFS in sync even when only a program changed.
A copybook is only transferred if [build steps](configuration.md#commands-and-steps) are defined for its type. The default configuration has steps for `rpgle.cpy` and `sqlrpgle.cpy`.
