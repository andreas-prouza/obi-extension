# Build statistics from the build history

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | finished (step 1; the estimate, step 2, is not started) | Suggestion 2026-12-14 | OBI backend: start time per command (below) |


# Current situation

The build history (`.obi/build-history/<timestamp>/`) holds every build list with the status of each source and command ([HistoryIndex.ts](../../../src/webview/build_history/HistoryIndex.ts), cached by [BuildIndex.ts](../../../src/webview/build_history/BuildIndex.ts)). Nothing summarises it: which objects fail most often, which take the longest, how long builds take.

Durations are missing:

* The backend sets `cmd['updated']` when a command starts and overwrites it when it ends ([run_cmds.py](../../../../obi/module/run_cmds.py), `run_source_cmds`). Only the end time is kept. Sources of one level run in parallel, so the duration can't be derived from neighbouring end times.
* The extension measures the phases of a build (transfer, build, download; [ResultDownload.ts](../../../src/extension/obi/ResultDownload.ts)) but only writes them to the log.


# New feature

As a user I want to see which objects fail often or take long, and how long a build will take.

## Data

1. **Backend** (`../obi`): keep the start time of each command in a new field `started` (ISO time, set together with `status = 'in process'`). `updated` stays as it is. Schema: add `started` to [compile-list.schema.json](../../../asserts/schemas/compile-list.schema.json) as optional.
2. **Extension**: write the phase durations to `timing.json` in the history folder (`{ "transfer_ms": …, "build_ms": …, "download_ms": … }`).
3. `SourceResult` gets `duration_ms?` (sum of `updated − started` of its commands that ran). Builds without `started` (older backend, older history) have no durations; everything else works with them.

## Page

Command `obi.build-history.statistics` (*OBI: Build statistics*), a button in the toolbar of the Build history view. A webview page, filter by period (7 / 30 / 90 days, all), build package and branch:

| Section | Content | Needs `started` |
|---|---|---|
| Builds | Builds per day, share of failed builds (bars as plain SVG or CSS, no chart library) | no |
| Most failed | Top 20 sources by number of failed builds, with the last failure (opens its build summary) | no |
| Slowest | Top 20 sources by median duration, with the number of builds | yes |
| Build duration | Median and maximum per phase (transfer, build, download) | `timing.json` |

## Estimate before a build (second step)

In the confirmation of *Run build* (`obi.build.confirmRun`) and the build summary: *≈ 6 min*. Per level, the slowest median of its sources (sources of a level run in parallel, up to `max-threads`), summed over the levels, plus the median transfer and download. Only shown if at least 80 % of the sources have a median.


# Decisions (2026-12-16)

* **Backend**: field `started`, set together with `updated` when a command starts; `updated` is overwritten at the end as before. Also in the event `cmd_finished`. The backend version stays: `started` is optional for clients, and builds without it just have no durations ([run_cmds.py](../../../../obi/module/run_cmds.py), backend CHANGELOG, `docs/files.md`, tests in `../obi-unit-tests/tests/test_run_cmds.py`). `CompileListReset` already removed `started` when a list is reset.
* **Duration of a source** (`source_duration_ms` in [HistoryIndex.ts](../../../src/webview/build_history/HistoryIndex.ts)): sum of `updated − started` of its commands that ran (`success` / `failed`, not ignored). If one of them has no valid `started`, the source has no duration: a partial sum would look too fast.
* **`timing.json`** (`Constants.BUILD_TIMING_FILE`): `upload_ms`, `build_list_ms`, `run_ms`, `download_ms`, `total_ms` from the `PhaseTimer` of *Run build*, written after the download (a failed build that ends with an error before the download has none). Not committed, like the rest of the history.
* **Builds**: a build counts as failed if a source failed or wasn't reached (as in the status bar). Per day up to about three months (every day, also without builds), per month above.
* **Most failed** counts only `failed`, not sources that weren't reached because an earlier level failed: those aren't their fault.
* **Git branch** of a build from `git.branch` of its build list (`BuildEntry.branch`). The choices of the package and branch filters come from all builds; the page accepts only those.
* **Links** open only builds of the index and existing sources of the source folder.
* **Estimate** (step 2): not done. Open: is it useful enough to show by default, given that compile times on a shared IBM i vary a lot? With the durations collected now, it can be judged on real data.

Implementation: [BuildStatistics.ts](../../../src/webview/build_history/BuildStatistics.ts) (pure), [BuildStatisticsView.ts](../../../src/webview/build_history/BuildStatisticsView.ts), [index.html](../../../asserts/templates/build_statistics/index.html), [build_statistics.ts](../../../src/webview/build_history/javascript/build_statistics.ts), messages in [BuildStatisticsMessages.ts](../../../src/shared/messages/BuildStatisticsMessages.ts).


# Tests

* Unit ([BuildStatistics.test.ts](../../../src/test/unit/BuildStatistics.test.ts)): `duration_ms` with and without `started`, ignored commands not counted; branch; median and format; `timing.json` parsing and phases; filters; buckets per day and month; top lists. `PhaseTimer.durations` in ResultDownload.test.ts. The estimate: with step 2.
* Integration ([BuildStatistics.test.ts](../../../src/test/suite/BuildStatistics.test.ts)): history with a new-backend build and an old one → expected numbers, top lists and phases; filters (unknown choices ignored); a build without `started` → no *Slowest* rows and the hint; links only to known builds and existing sources; rejected messages; empty history; `timing.json` written.


# Definition of done

* Backend writes `started` (separate change in `../obi`, with its CHANGELOG)
* `timing.json` per build; statistics page as described
* Command in `package.json`, `package.nls*.json`; texts in `l10n/bundle.l10n*.json`
* User docs: [building.md → Build history](../../../asserts/docs/building.md); CHANGELOG entry
