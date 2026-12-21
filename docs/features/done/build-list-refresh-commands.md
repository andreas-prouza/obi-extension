# Update the commands of a build list from the configuration

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟠 | finished | Suggestion 2026-12-14 | OBI backend 7: new action `refresh_cmds` (phase 2) |

Related: [build-from-start.md](build-from-start.md) (building a list again, e.g. on another profile, where the commands must match that profile).


# Current situation

The commands of a build list are generated once, when *Preview build* creates it: from the merged configuration (`app-config.toml` and the user file of the active profile), the extended source processing (ESP) rules, `source-config.toml` and `source-infos.json` (descriptions for `TEXT`). Each source gets its `cmds` and `variables`.

When the configuration changes afterwards (compile options, `TGTRLS`, a library, an ESP rule, another profile), the build list keeps the old commands. Users find out when the build runs with the old settings. The only ways out are:

* *Preview build* again. That creates a new list from the hashes: it loses the checkboxes and edited commands, and after a partly successful build it no longer contains the sources that already succeeded.
* Editing each command by hand in the build summary.

How the code works today:

* Generating the commands of one source: `getSourceBuildCmds` and `getSourceVariables` (TypeScript port, [build_cmds.ts](../../../src/extension/obi/compile_list/modules/build_cmds.ts)). [add_sources.ts](../../../src/extension/obi/compile_list/modules/add_sources.ts) already uses them to add sources to an existing list.
* Creating a list again isn't an option. `createBuildList` and the backend's `create` delete the build output folder, which contains the current `compile-list.json`.
* Branch builds: only the Python backend generates their commands (the ticket libraries, `build_context`). The TypeScript port refuses branch builds.
* An edited command has an entry `{ type: 'cmd-change', original, user, timestamp }` in its `change-history` ([BuildSummary.ts](../../../src/webview/show_changes/BuildSummary.ts), `edit_cmd`). Editing resets the source and its successful dependents (`resetDependentStatuses`).
* `ignore_sources_cmd` identifies an unchecked command by its text.


# New feature

As a user I want to update the commands of the current build list after I change the configuration, without losing which sources it contains, what was already built, my checkboxes or my edits.

## What is updated

The commands and variables of **the sources already in the list**. Which sources are in it, and their levels, stay the same: that depends on hashes and `dependency.json` and is the job of *Preview build*.

For each source:

| Case | Result |
|---|---|
| The command at the same position has the same text | Kept as it is: status, output, `ignore`, `change-history` |
| The text is different, or the command is new | New entry with `status = 'new'`, without output. Its `ignore` is dropped, because it was set for the old command; the report names it |
| The source had a command that changed | `status` of the source removed; its successful dependents in the list are reset (`resetDependentStatuses`, as for an edited command) |
| A command has an edit (`change-history` with `cmd-change`) | The source is **not** updated by default. The report lists it, and the confirmation offers *Also update edited commands*. If chosen, the edit is replaced and an entry `{ type: 'cmd-refresh', original }` is added to `change-history` |
| The source no longer gets any command (e.g. its type was removed from the steps) | Left as it is, with a warning in the report |
| The source file no longer exists | Left as it is, with a warning in the report |

`variables` are always replaced with the new ones. Placeholders that can't be resolved are reported as in *Preview build* (`take_unresolved_report`).

## Engine

The same engine as *Preview build*, so the update gives the same commands as creating a new list:

* **Phase 1, TypeScript port** (no local OBI): `getSourceBuildCmds` / `getSourceVariables` per source, in memory. A branch build list is refused with a message that it needs phase 2.
* **Phase 2, local Python OBI** (and every branch build list): a new backend action `main.py -a refresh_cmds -p <project> [-c <dir>] [--branch <branch>]`. It reads the existing list, generates `cmds` and `variables` for its sources (with the `build_context` of the branch) and writes the result to a separate file. The extension then applies the merge rules above, so they exist only once. It requires a backend version bump; with an older local OBI the error has the *Update* button, as for build packages.

## Knowing that the list is out of date

* When a list is created (both engines, in `record_created_list`) the extension stores `config_stamp`: MD5 of a canonical JSON of the merged configuration without secrets (`config_without_secrets`, [Redact.ts](../../../src/shared/Redact.ts)), the active ESP rules, `source-config.toml`, `source-infos.json` and the profile name. `dependency.json` is not part of it (it changes the sources, not the commands).
* The build summary compares it with the current stamp. If they differ: a banner *The configuration changed since this build list was created.* with **Update commands**. Lists without `config_stamp` (older lists, history) show nothing.
* After *Save* on the configuration page, when a current list that isn't complete exists and its stamp differs: one notification *Update the commands of the build list?* (**Update** / **Not now**), at most once per stamp.

## Before a build

Setting `obi.build.refreshCommands`: `ask` (default), `always`, `never`. When *Run build*, *Continue build* or *Rerun build* runs a list whose stamp differs:

* `ask`: *The configuration changed since this build list was created.* **Update and build** / **Build as it is** / **Cancel**
* `always`: update, then build; the report goes to the build output
* `never`: build as it is

## Applying

Command `obi.refresh_build_commands` (*OBI: Update build commands from the configuration*): Command Palette, the toolbar of the build summary (`$(sync)`) and the banner. It works on the list the summary shows (current or from the history) and runs under the operation lock.

1. Compute the new list in memory
2. Nothing changed: *The commands are up to date*, and only `config_stamp` is updated
3. Otherwise a modal: *12 commands of 8 sources change; 3 successful sources must be built again.* **Update** / **Show changes** / **Cancel**, plus *Also update edited commands* when there are some. *Show changes* opens a diff (`vscode.diff` of two read-only text documents: per source, its commands old → new)
4. Write the list (shown path, and the default path for a history list, as `update_compile_list` does), update `config_stamp`, re-render the summary


# Decisions (2026-12-14)

The open questions:

* **Engine**: the same as *Preview build*. With a local OBI (`local-obi-dir` set) the backend action `refresh_cmds` (OBI backend version 7), otherwise the TypeScript port. So the update gives the same commands a new list would get. A branch build list needs the local OBI (`BranchBuild.check_local_backend`, as for *Preview build*); an older local OBI is refused with the *Update* button.
* **Dependents**: reset, as editing a command does (successful dependents in the list get `new` again; their hashes stay).
* **Matching by position**: kept. A command counts as unchanged if its text equals the new one; for an edited command the text before the first edit since the last update is compared (edit baseline), so an edit alone doesn't count as a change of the configuration.

Changes against the spec above:

* The command, the banner and the offer after saving work on the **current** build list only. A list from the history isn't rewritten; when *Rerun build* builds it, the update (per `obi.build.refreshCommands`) is applied in memory to the list that is built.
* The offer *The configuration changed. Update the commands of the build list?* comes from the file watcher (`file_callbacks.ts`) when `app-config.toml`, the user config, `source-config.toml`, `source-infos.json`, an ESP config or the active profile change, whether saved from the configuration page or the editor. Once per stamp, and only for a list that isn't complete.
* The confirmation has the buttons **Update** (hidden when only edited commands would change), **Update, also edited commands** (when there are some) and **Show changes**. After *Show changes* the question is asked again without being modal, so the diff can be read.
* Before a build with `ask`: **Update and build** / **Build as it is**; closing the question cancels the build. Edited commands are never replaced there; a warning names the sources. With `always` the report goes to the log.
* `config_stamp` is written after *Preview build* (`RefreshCommands.stamp_current_list`, both engines) and after each update.

Implementation: [refresh_cmds.ts](../../../src/extension/obi/compile_list/modules/refresh_cmds.ts) (merge, stamp, diff text; no `vscode`), [RefreshCommands.ts](../../../src/extension/obi/RefreshCommands.ts), `OBICommands.do_rerun_build`, backend `refresh_cmds` in `../obi/main.py` and `module/compile_list.py`. Tests: [RefreshCmds.test.ts](../../../src/test/unit/RefreshCmds.test.ts), [RefreshCommands.test.ts](../../../src/test/suite/RefreshCommands.test.ts), `../obi-unit-tests` (`TestRefreshCmds`, `test_refresh_cmds*` in `test_main.py`).


# Tests

* Unit, the merge (pure function): the same text keeps status and output; changed text → `new`, without output, `ignore` dropped; source status removed and successful dependents reset; edited source skipped, or updated with `cmd-refresh` when chosen; deleted source and source without commands left as they are; input unchanged.
* Unit: `config_stamp` changes with a compile option, an ESP rule, `source-config.toml`, the profile; not with `dependency.json` or a `secret*` variable.
* Integration: change `TGTRLS` in the project config → banner; *Update commands* → the commands have the new value, the checkboxes are kept; `obi.build.refreshCommands = ask` asks before *Run build*; a branch build list without a local OBI is refused with the message.
* Backend (phase 2): `refresh_cmds` on a fixture list with and without `--branch`.


# Definition of done

* Phase 1: stamp, banner, notification after saving, command, setting and confirmation as described, with the TypeScript port
* Phase 2: backend action `refresh_cmds` (with its CHANGELOG in `../obi`) and its use by the extension, also for branch build lists
* `obi.refresh_build_commands` and `obi.build.refreshCommands` in `package.json`, `package.nls*.json`; texts in `l10n/bundle.l10n*.json`
* `config_stamp` in [compile-list.schema.json](../../../asserts/schemas/compile-list.schema.json) (optional)
* User docs: [building.md](../../../asserts/docs/building.md) and [configuration.md](../../../asserts/docs/configuration.md); CHANGELOG entry
