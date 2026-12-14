# Build statistics from the build history

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | draft (open: questions below) | Suggestion 2026-12-14 | OBI backend: start time per command (below) |


# Current situation

The build history (`.obi/build-history/<timestamp>/`) holds every build list with the status of each source and command ([HistoryIndex.ts](../../src/webview/build_history/HistoryIndex.ts), cached by [BuildIndex.ts](../../src/webview/build_history/BuildIndex.ts)). Nothing summarises it: which objects fail most often, which take the longest, how long builds take.

Durations are missing:

* The backend sets `cmd['updated']` when a command starts and overwrites it when it ends ([run_cmds.py](../../../obi/module/run_cmds.py), `run_source_cmds`). Only the end time is kept. Sources of one level run in parallel, so the duration can't be derived from neighbouring end times.
* The extension measures the phases of a build (transfer, build, download; [ResultDownload.ts](../../src/extension/obi/ResultDownload.ts)) but only writes them to the log.


# New feature

As a user I want to see which objects fail often or take long, and how long a build will take.

## Data

1. **Backend** (`../obi`): keep the start time of each command in a new field `started` (ISO time, set together with `status = 'in process'`). `updated` stays as it is. Schema: add `started` to [compile-list.schema.json](../../asserts/schemas/compile-list.schema.json) as optional.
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


# Open questions

* Backend change: agree on the field name `started` with `../obi` and on whether the backend version has to be raised.
* Is the estimate useful enough to show by default, given that compile times on a shared IBM i vary a lot?


# Tests

* Unit: `duration_ms` with and without `started`, ignored commands not counted; aggregations (top lists, medians, period filter); the estimate per level.
* Integration: a history with three builds of the test project → page shows the expected top lists; a history without `started` → no *Slowest* section, the rest is shown.


# Definition of done

* Backend writes `started` (separate change in `../obi`, with its CHANGELOG)
* `timing.json` per build; statistics page as described
* Command in `package.json`, `package.nls*.json`; texts in `l10n/bundle.l10n*.json`
* User docs: [building.md → Build history](../../asserts/docs/building.md); CHANGELOG entry
