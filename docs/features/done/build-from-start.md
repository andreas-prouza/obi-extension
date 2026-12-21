# Run the build list again from the start

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟠 | finished (Unreleased; decisions 2026-12-14 below) | Suggestion 2026-12-14 | – |

Related: [build-list-refresh-commands.md](build-list-refresh-commands.md). Building a list again on another profile needs the commands of that profile; that spec asks before the build when the configuration changed.


# Current situation

A build list can only be **continued**:

* *Run build* in the build summary (`run_build` → `OBICommands.rerun_build` → `do_rerun_build`) only builds sources with a command that isn't `success` ([OBITools.get_sources_2_build_from_compile_list](../../../src/extension/utilities/OBITools.ts)). The backend skips them too (`all_cmds_succeeded` in [run_cmds.py](../../../../obi/module/run_cmds.py)).
* When every command succeeded, the button is hidden (`is_compile_list_completed` in [index.html](../../../asserts/templates/show_changes/index.html)). The list can't be built again.
* *Preview build* doesn't help: the successful sources now have their hash in `object-builds.json`, so the new list doesn't contain them.

Only a build opened from the **build history** starts from the beginning: `update_compile_list` sets every command back to `new` when the shown list isn't the default one (`force_rebuild`). This happens implicitly, and it keeps `stdout`, `stderr`, `joblog`, `exit-code` and `updated` of the old run. Commands that aren't reached (e.g. after a failure in level 1) then still show the logs of the old run.

Cases where users need a restart:

* Objects were deleted, a library was cleared or restored on the IBM i
* The same build list should be built on another system (switch profile: test → production)
* Something outside the list was fixed (e.g. a service program rebuilt by hand), and the earlier levels must run again
* A failure in a later level was caused by an object of an earlier level that "succeeded"


# New feature

As a user I want to run the whole build list again from the first command, also when it is already complete.

## Reset

A pure function (no `vscode` import, unit-tested), e.g. `reset_for_rebuild(compile_list)` in [src/shared/CompileListLogs.ts](../../../src/shared/CompileListLogs.ts) or a new `src/shared/CompileListReset.ts`. It returns a copy and doesn't change its input:

| Part | Reset |
|---|---|
| Source | `status` removed |
| Command | `status = 'new'`; `exit-code`, `updated`, the log fields (`CMD_LOG_FIELDS`) and `started` ([build-statistics.md](build-statistics.md), if present) removed |
| Kept | `ignore` of sources and commands, edited commands, `variables`, `hash`, `git`, package, branch and the other `custom_data` |
| i-Releaser | The deployment record in `custom_data` is removed: the deployment belongs to the previous run, which stays in the build history |
| Branch build | `build_context.error` removed; the rest of `build_context` is kept |

The previous run is not lost: every build already writes its build list to the build history (`write_build_history`).

The history rebuild uses the same function instead of `force_rebuild`. This fixes the stale logs there too (CHANGELOG: bugfix).

## Build summary

* A new button **Rerun build** (`$(debug-restart)`), shown as soon as any command of the list has a status other than `new`, also when the list is complete.
* When some commands already succeeded, the existing button is labelled **Continue build**, with the tooltip *Commands that succeeded are skipped*. Otherwise it stays *Run build*.
* Message: `run_build` gets `from_start: is_boolean` in [BuildSummaryMessages.ts](../../../src/shared/messages/BuildSummaryMessages.ts); the page always sends it.

## Command

`obi.rerun_build` (*OBI: Rerun build*): Command Palette (with an OBI project and a valid configuration), the status bar menu (`obi.status-bar.menu`) and the toolbar of the build summary. It works on the build list the summary shows, like the button.

## Confirmation

The restart runs commands again that already succeeded, e.g. SQL scripts (`CREATE OR REPLACE TABLE`, `INSERT`), which can change data. So it always asks with a modal dialog, whatever `obi.build.confirmRun` says:

> Rerun the build of 14 objects on **prod** (`user@host`)? 9 commands that already succeeded run again, including SQL scripts.
> *(3 sources changed since this build list was created; they're built with their current content. For a new build list, use Preview build.)*

* The SQL note is shown only if the list has a source whose type runs SQL (`sql*` attributes).
* The note on changed sources compares `hash` of the list with the current hashes (`CurrentSourceHashes`, cache only).

## Flow

In `OperationLock.run('Run build', …)`, as `do_rerun_build` does today:

1. `BranchBuild.check_run` (the list must belong to the current branch)
2. Confirmation
3. `reset_for_rebuild`, then the checkboxes of the page (`update_compile_list`), written to the shown and the default path
4. `run_build_process` with all sources that aren't ignored
5. As today: `object-builds.json`, build history, Problems view, status bar


# Decisions (2026-12-14)

* A build of the history keeps starting from the beginning; its summary only shows *Rerun build*, and it asks like the button. The history entry itself is no longer rewritten by the rebuild (before, it was set to `new`).
* The i-Releaser deployment record is removed on restart.
* *Rerun build* is a secondary button next to *Continue build* and next to *Start i-Releaser workflow*; in the summary of a history build it is the main button.
* An unreadable build list is never replaced by an empty one: `update_compile_list` stops with an error.

Implementation: [CompileListReset.ts](../../../src/shared/CompileListReset.ts), `OBITools.update_compile_list`, `OBICommands.run_build_from_start` / `confirm_build_from_start`. Tests: [CompileListReset.test.ts](../../../src/test/unit/CompileListReset.test.ts), [BuildFromStart.test.ts](../../../src/test/suite/BuildFromStart.test.ts), [BuildSummaryPage.test.ts](../../../src/test/suite/BuildSummaryPage.test.ts).


# Tests

* Unit: `reset_for_rebuild` (statuses, log fields and `exit-code`/`updated` removed; `ignore`, edited commands, `git` and package kept; deployment record and `build_context.error` removed; input unchanged).
* Integration (BuildSummaryPage): complete list → only *Rerun build* is shown; partly built list → *Continue build* and *Rerun build*; new list → *Run build* only.
* Integration (with `run_build_process` stubbed): `from_start` passes every source that isn't ignored; without it, only those not built; a history build has no logs of the old run left; cancelling the confirmation changes nothing.


# Definition of done

* Reset function, button, label, command and confirmation as described
* History rebuild uses the reset function (stale logs fixed)
* `obi.rerun_build` in `package.json`, `package.nls*.json`; texts in `l10n/bundle.l10n*.json`
* User docs: [building.md](../../../asserts/docs/building.md) (continue vs. from the start); CHANGELOG entries (feature and bugfix)
