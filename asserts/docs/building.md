[← Back to README](../../README.md)

# Building

- [The OBI Build view](#the-obi-build-view)
- [Preview build](#preview-build)
- [Build summary](#build-summary)
- [Run build](#run-build)
- [Build packages](#build-packages)
- [Branch builds](#branch-builds)
- [Compile errors](#compile-errors)
- [Build history](#build-history)
- [Other actions](#other-actions)
- [Build output files](#build-output-files)


## The OBI Build view

<img src="../img/ext/controller-1.png" alt="OBI Build view" width="300">

| Element | Meaning |
|---|---|
| *Using profile* | Active user profile, highlighted if it isn't the default one; ➕ copies it into a new profile, 🗑 deletes it (see [Profiles](configuration.md#profiles)) |
| **Name of the current source** / **All changes** | Build only the source in the active editor (`*CURRENT`; the tooltip shows its full name), or all changes in the project (`*ALL`) |
| **Preview** | [Preview build](#preview-build): create the build list and open the build summary |
| **Run** | [Run build](#run-build): preview build, then build |
| *Last build* | Time and result of the current build list; **Open** opens its build summary |

The view needs little space: when it gets small, it switches to a compact layout, so everything stays visible without scrolling.

While an operation runs (also one started elsewhere), the buttons are replaced by its name, the elapsed time and **Cancel**.

Toolbar buttons (left to right):

| Button | Action |
|---|---|
| Reset compiled object list | Mark all current sources as built (see [below](#reset-compiled-object-list)) |
| Check dependencies | Check `dependency.json` for missing sources, cycles and duplicates (see [Checking dependencies](dependencies.md#checking-dependencies)) |
| Dependency list | Open `.obi/etc/dependency.json` |
| Deployment config, Open i-Releaser | Open the [i-Releaser](#i-releaser-deployment) deployment config, or i-Releaser in the browser. Without a URL in `.obi/etc/deployment.toml`, **Open i-Releaser** offers the deployment config |
| Branch libraries | Only with [branch builds](#branch-builds) on: the libraries of the ticket branches |
| Configuration | Open the configuration |

When a source (`.pgm`, `.srvpgm`, `.module`, `.file`) is open in the editor, the editor title bar also offers **Preview build for the current source**, **Run build for the current source**, **Clear diagnostics** and **Filter diagnostics** for that source.

### Status bar

The status bar shows the active profile and the result of the last build (a check mark with its time, or the number of failed sources), or the running operation, with the elapsed time in the tooltip. Click it for a menu: run build (all changes or the current source), preview build, open build summary, switch profile, cancel the running operation, show build output or log. Turn it off with the setting `obi.statusBar.enabled`.


## Preview build

**Preview build** creates the build list and opens the build summary. Nothing is executed on IBM i.

1. **Change detection**: OBI computes a hash of every source and compares it with the hashes of the last successful build (`.obi/etc/object-builds.json`).
   * Source not in the list → **new**
   * Different hash → **changed**
2. **Dependencies**: all objects depending on a new or changed source are added, recursively (see [Dependencies](dependencies.md)).
3. **Levels**: changed sources are placed on level 1, their dependent objects on higher levels. Within a level, files (`*.file`) come first.
   An object that appears several times is only built once, on its highest level.
4. **Commands**: for each source the build steps are resolved and all [variables](configuration.md#variables) are substituted.

The result is written to `.obi/build-output/compile-list.json`.

With the current source (`*CURRENT`, or **Preview build for the current source** in the editor), only the active source and its dependent objects are considered. The active source is always included, even if it has not changed.

> If a *local OBI path* is configured and contains a Python virtual environment, the local OBI backend generates the build list instead of the extension. This is optional.


## Build summary

![Build summary](../img/ext/build-summary.png)

**Header**
* The result as labels: how many sources failed, were built, are still to build
* Creation time, user and host, the user profile (the active one; for a build from the history the one it was built with), IFS path, and the git branch and commit of the build
* **Run build**: shown as long as not all commands succeeded
* **Add source**: add further sources (multi-select, searchable by name and description). Their dependent objects are added too.
  An added source that is already in the list gets new build commands. Dependent objects that were already built successfully are reset so they are built again (their commands and output are kept). With `ALWAYS_TRANSFER_RELATED_COPYBOOKS`, the copybooks they use are added on level 0. The levels of the whole list are calculated again, so a source can move to a higher level. This is the same with and without a local OBI.
* **Add to build package**: adds the sources of this build list to a [build package](#build-packages) (see there).
* **Start i-Releaser workflow**: shown when all commands succeeded and an [i-Releaser](#i-releaser-deployment) is configured. After the start, the [deployment card](#i-releaser-deployment) shows it.
* `{}` opens the compile list (JSON), the log icon the OBI log (`.obi/log/main.log`)

**While a build runs**, a box at the top shows it: what the build does now, the elapsed time and the latest output line of the IBM i, with **Show build output** and **Cancel**. It stays in view when you scroll. Until the build ends, the buttons and checkboxes that would change the build list are disabled. The results of the sources appear when the build has finished.

**New sources / Changed sources / Dependent objects**: the number of each, with the first sources as links; **+ … more** shows the others. A click on **Sources** collapses the section; its head still shows the three numbers, and the page keeps it collapsed until you open it again.

**Build list**: all levels, each with its number of objects and the result (✓ built, ✗ failed, ○ open); click a level to fold it. For each source:
* **Checkbox**: exclude the source from the build, whatever its status. The choice is saved in the compile list at once (`ignore`), so it stays after the page is updated or reopened. An unchecked source is shown greyed out.
  When you uncheck a source, OBI asks whether to uncheck also the sources that are in the list only because of it: sources depending on it (also indirectly) that are neither new nor changed themselves and that no other checked source of the list needs. *Uncheck dependents too* unchecks them, *Only this source* only the source, *Cancel* nothing. Without `changed-object-list.json` of the build (e.g. older history entries), OBI doesn't ask.
* **Source name** (library and source file in grey): opens the source and loads its [compile errors](#compile-errors)
* **Why it is built**, next to the name (hover for details):

  | Label | Meaning |
  |---|---|
  | `new` / `changed` | The source is new or changed since its last build |
  | `package` | A source of the [build package](#build-packages) (its name in the tooltip) |
  | `← utils.rpgle.srvpgm` | Built because it depends on this source of the list. The tooltip shows the whole chain to the source that started it, e.g. `order.rpgle.pgm ← utils.rpgle.srvpgm ← utils_h.rpgle.cpy (changed)`. Click the label to jump to that source. |
  | `dependent` | Built because of a dependency, but `dependency.json` has changed since and no longer says which |
  | `copybook` | Level 0 (`ALWAYS_TRANSFER_RELATED_COPYBOOKS`): a copybook of the built objects, named in the tooltip |
  | `added` | None of the above, e.g. added with **Add source** |

  The labels are worked out when the page is shown, from `changed-object-list.json` of the build (for a build from the history: of its folder) and the current `dependency.json`. When several paths lead to a source, the shortest is shown.
* **Status**: `new`, `success`, `failed`, ...
* **Commands**: click to show them below the source; the commands of a failed source are shown at first. Each command with
  * a checkbox to exclude this single command (saved at once, like the checkbox of the source)
  * its status icon, time (or *not run*) and the command; click it for the full command, one part per line, with a copy button. A failed command is marked red and shown in full
  * ✏️ **Edit**: change the command for this build. The original command is kept in the compile list (`change-history`). A successful command is reset to `new` and dependent objects are reset as well.
  * **Joblog**, **Spool** and **Error**: open the output of the command in a read-only editor

> The checkboxes are only respected by the **Run build** button inside the build summary.
> **Run** in the OBI Build view always creates a new build list first.

### i-Releaser deployment

[i-Releaser](https://github.com/andreas-prouza/i-releaser) (3.1.0 or newer) deploys the objects of a build. To start a deployment from the build summary:

1. Run **OBI: Deployment config** from the Command Palette and enter the URL of i-Releaser and an API token. The URL goes into `.obi/etc/deployment.toml`, which is committed with the project:

   ```toml
   [i-releaser]
   url = "https://ireleaser.example.com"
   default-workflow = "Deploy OBI Build"
   # Optional: only offer these workflows (and the default-workflow)
   workflows = ["Deploy OBI Build", "Deploy OBI Build Test"]
   # Optional: the project in i-Releaser (default: the projects of these workflows)
   project = "erp"
   # Optional: stages that may be run from VS Code (default: all, as far as the token's user may)
   run-stages = ["START", "TEST"]
   ```

   The token is stored in VS Code's secret storage, separately for each i-Releaser URL. If a project uses another URL, the token is not sent there.
2. When all commands succeeded, click **Start i-Releaser workflow** and pick the workflow. The `default-workflow` comes first. Without `workflows`, the list shows all workflows the token may read. With `workflows`, it shows those in their order. On the config page, enter them one per line. A listed name that i-Releaser doesn't know is reported in a warning; check the spelling and the token's permissions.

   If the build list already has a deployment that is neither finished nor canceled, OBI warns first: finish or cancel that one (in the [i-Releaser view](#i-releaser-view) or with **Open in i-Releaser**), or choose **Start anyway**. Then both are open, and the build summary shows only the new one.

**Deployment rules:** before anything is sent to i-Releaser, OBI checks the build list. Each rule applies only when its configuration exists:

* `main-branch` in `deployment.toml` (e.g. `main-branch = "main"`): the build list was created on that branch, and its commit is already on `origin/<main-branch>` (OBI fetches first). A build list without git information is refused.
* With [branch builds](#branch-builds) also: it builds into the main libraries, it is a build package build, and the source folder had no uncommitted changes when the build list was created.

Without `main-branch` and without branch builds, every build list can be deployed, as before. The git information of a build list is the one of its creation; editing the build list later (checkboxes, commands) doesn't change it.

The build list goes to i-Releaser as the deployment's custom data, without joblogs, spool files and errors. i-Releaser accepts at most 64 KB. The deployment (id, workflow, project, version) is stored in the build list and in its copy in the build history as `custom_data.i-releaser`, and **i-Releaser deployment** opens it in the browser.

**Status of the deployment:** while the build summary shows a build list with a deployment, a card below the buttons shows it:

* **Header:** deployment, workflow, version, its status, when it was read last, and **Open in i-Releaser** (browser).
* **Stages:** a bar with the share of finished stages, and every stage with its status: ✓ finished, ✗ failed, a turning icon while it runs, ▷ ready to run, otherwise its number. A stage that waits for parallel stages (`after_stages_finished` of the workflow) says for which: *waits for TEST*. On a narrow editor the stages continue in a second row.
* **A stage that waits** gets a bar below the stages, with the same actions as in the [i-Releaser view](#i-releaser-view):
  * failed: *Stage TEST failed in step run tests.* **Show log** (of the failed step), **Continue** (from the step that didn't finish), **Run stage again** (all steps);
  * ready: *Stage PROD is ready to run.* **Run stage**.

  **Run stage** and **Continue** ask first until you choose *Run stage, don't ask again* (see [i-Releaser view](#i-releaser-view)). A stage that isn't in `run-stages` of `deployment.toml` has no run buttons; the bar says to run it in i-Releaser.
* The card updates live while i-Releaser runs the stages, the same way the i-Releaser web app refreshes itself.
* When a stage finishes or fails, a notification appears, with **Open** for the deployment in the browser. You get these notifications for deployments shown in the build summary and for deployments started in this window, even after the build summary was closed, until the deployment is finished or canceled.
* If i-Releaser can't be reached, the card shows the error and the last known status, and OBI tries again.

The status column of the build list uses the same coloured labels (`new`, `success`, `failed`), in the colours of your theme.
* The build history and the [Timeline](#timeline) show `i-Releaser 123` next to builds that were deployed.

Requires a trusted workspace. The token is sent in the `Authorization` header; use an `https` URL, otherwise it travels unencrypted.

### i-Releaser view

When `deployment.toml` has an i-Releaser URL, the OBI sidebar has an **i-Releaser** view (collapsed at first). It shows the deployments of the project, newest first, 20 at a time (**Show more…** for the next ones):

```
42 · Deploy OBI Build         failed · build 2026-11-04 10:00:00
├─ START                      finished
│  └─ save objects            finished
├─ TEST                       failed
│  └─ run tests               failed · CALL PGM(TEST)
└─ PROD                       new
41 · Deploy OBI Build         finished
```

* **Project:** the `project` of `deployment.toml`. Without it, the projects of the configured workflows; without those, the projects of all workflows the token may read. With several projects, each one is a node.
* `build …` marks deployments that were started for a build in your [build history](#build-history).
* A deployment you expand follows its run live (at most 5 at a time). Everything else is read again with the **Refresh** button of the view, and when the view becomes visible after a minute or more.

Actions (context menu, or the buttons on the right of an item):

| Item | Action |
|---|---|
| Deployment | **Open in i-Releaser** (browser), **Open build summary** (if the build is in your history), **Cancel deployment** (while it isn't finished or canceled; a stage that is already running is not stopped) |
| Stage `ready` | **Run stage** (not while it waits for parallel stages: the stage then shows *waits for …*) |
| Stage `failed` | **Continue stage** (from the step that didn't finish), **Run stage again (all steps)**, **Show log of the failed step** |
| Step | **Show log** (also by clicking it): the latest run of the step with its output and errors, in a read-only editor |

* Every run and every cancellation asks first, in a dialog that names the stage, the deployment and the i-Releaser URL. For **Run stage** and **Continue stage**, *Run stage, don't ask again* turns the question off (setting `obi.deployment.confirmRunStage`). **Run stage again (all steps)** and **Cancel deployment** always ask.
* With `run-stages` in `deployment.toml`, only these stages can be run from VS Code (case doesn't matter). On the config page, enter them one per line. The tooltip of other stages says so; run them in i-Releaser.
* i-Releaser checks the permissions of the token's user for every action. Its message is shown if one is missing.
* If i-Releaser runs stages with its processing service and that service isn't running, OBI tells you that the stage waits in the queue.
* After a start, you get the notifications of the deployment as described above.

### Custom content

You can add your own HTML (and JavaScript) to the build summary, e.g. a form to record a ticket number with each build.
See [Custom build summary template](configuration.md#custom-build-summary-template).
The template is code from your project (Nunjucks templates can run JavaScript in VS Code): it is only used in a trusted workspace. Only use templates you trust.


## Run build

**Run** in the OBI Build view first runs *Preview build*, then builds. **Run build** in the build summary builds the list as shown, including your changes.

In an editor, `Ctrl+Alt+Shift+B` builds the current source and `Ctrl+Alt+Shift+C` previews its build (macOS: `Cmd` instead of `Ctrl`).

Steps:

1. **Confirm** the number of sources to build (*Build, don't ask again* or the setting `obi.build.confirmRun` turns the question off).
2. **Check the remote system**: home directory and `.bashrc` (offers to create them), project folder, configuration and OBI backend.
   If the project is missing on IBM i, OBI transfers the minimum (`.obi/etc` and `.obi/build-output`) without asking; the sources follow in the next step (see [Transfer all](#transfer-all)).
3. **Upload** the configuration (project config, your active user profile, `constants.py`, `logger_config.py`), the sources to build and the build list (`compile-list.json` and the files directly in `.obi/tmp`, e.g. the lists of changed and dependent objects).
4. **Run** the OBI backend on IBM i in the remote project folder:
   ```sh
   <remote OBI path>/venv/bin/python -X utf8 <remote OBI path>/main.py -a run -p .
   ```
   Levels are built one after the other. With `max-parallel-builds` (see [General settings](configuration.md#general-settings)) the backend builds several sources of a level at the same time; their lines are then mixed in **OBI Build**. After a failed command no further source is started, sources that are already running are finished.
5. **Download** the results of this build. The build summary now shows the result of every command.
   * the files directly in `.obi/build-output` (compile list, status, object list, `compiled-object-list.md`) and in `.obi/tmp`
   * `.obi/log` (cleared before each run)
   * for each built source: its command outputs in `build-output-dir` (`<lib>/<member>/command-<n>.*`) and its compile messages in `evfevent-output-dir`

   Outputs of earlier builds that are still on the IBM i are not downloaded again. The OBI log lists the duration of each step (`Build timings: upload sources 0:02 · build list 0:01 · remote run 2:31 · download results 0:04 · total 2:38`).
6. **History**: a snapshot of the build (compile list with git branch/commit, and the configuration without `secret*` variables in `config.json`) is stored in `.obi/build-history` (see [Build history](#build-history)).
7. **Hashes**: only sources that were built **successfully** get their hash updated in `.obi/etc/object-builds.json`. Failed sources show up again on the next **Preview build**.

Only sources that still have commands that are not `success` are built. So after fixing an error you can simply **Continue build** in the build summary (it says **Run build** as long as nothing succeeded), and only the remaining commands run.

### Rerun build

**Rerun build** in the build summary (also *OBI: Rerun build* in the Command Palette and the status bar menu) runs every command of the build list again, also those that succeeded, and also when the list is complete. Use it when objects were deleted or a library was restored on the IBM i, or to build the same list on another system (switch the profile first).

* Every command is reset to `new`, without the output of the previous run. Unchecked sources and commands and edited commands stay as they are. The previous run stays in the [build history](#build-history).
* It always asks first, also with `obi.build.confirmRun` off, and names the profile and host. The question says how many commands that already succeeded run again, warns when SQL scripts (`RUNSQLSTM`, `RUNSQL`) are among them, and tells you if sources changed since the build list was created: they are built with their current content. For a new build list, use **Preview build**.
* A link to an i-Releaser deployment of the previous run is removed from the build list.

### Update build commands

The commands of a build list are generated when *Preview build* creates it. When you change the configuration afterwards (compile options, `TGTRLS`, a library, an extended source processing rule, `source-config.toml`, the descriptions in `source-infos.json` or the profile), the list keeps its old commands. **Update commands** generates them again for the sources of the list, without losing what the list contains:

* The build summary shows *The configuration changed since this build list was created.* with **Update commands**; the toolbar of the build summary has the same action (`$(sync)`), and so does *OBI: Update build commands from the configuration* in the Command Palette. When you change the configuration while a build list isn't complete, OBI also offers the update once.
* Commands whose text stays the same are kept with their status and output. A changed or new command gets `new`, and a source with a changed command is built again, together with the sources in the list that depend on it and were already built. Which sources are in the list doesn't change: that is the job of *Preview build*.
* Checkboxes stay, except on a command that changes (it is checked again). Commands you edited are only replaced if you choose **Update, also edited commands**. **Show changes** opens a diff of the commands before you decide.
* Sources that no longer exist, or for which the configuration has no commands any more, keep their commands.
* The commands come from the same place as for *Preview build*: the local OBI if one is configured (it needs OBI backend version 7; otherwise OBI offers to update it), otherwise the extension. Branch build lists need the local OBI.

**Before a build** (*Run build*, *Continue build*, *Rerun build*) of a list whose configuration changed, the setting `obi.build.refreshCommands` decides: `ask` (default) asks **Update and build** or **Build as it is**, `always` updates without asking, `never` builds the list as it is. Commands you edited are never replaced there. A list from the build history is updated only for the build; its history entry stays as it was. Build lists created before this version have no record of their configuration and never count as changed.

**Live output:** the output of the OBI backend appears in the output panel **OBI Build** while the build runs (also for *Preview build* with a local OBI). The progress notification shows the elapsed time and the latest line. Open it any time with **OBI: Show build output**. The setting `obi.build.revealOutput` decides when the panel opens by itself: `onError` (default), `onStart` or `never`.

**Cancel** (in the notification, the OBI Build view or the build summary) stops the build:
* before the build runs on IBM i, it stops after the current step (no further upload or build);
* while the build runs on IBM i, the OBI backend is stopped (`kill -TERM`). IBM i commands that are already running (e.g. a compile, or several with `max-parallel-builds`) finish first; the build summary shows the results up to the cancel.

If the OBI backend on IBM i is too old, the extension notifies you after the build.


## Build packages

A **build package** is a named list of sources that belong together, e.g. the sources of a ticket. Building a package always builds **all its sources**, also the unchanged ones, and the objects that depend on them.

Packages are files in `.obi/build-packages`, committed with the project: your team sees and builds the same packages, e.g. on the branch of the ticket. A branch can have several packages, and they stay in the project after the branch is merged.

The **Build packages** view lists them:

* ➕ in the view title (**New build package…**) creates a package. The name is suggested from the current git branch (`feature/ABC-123` → `feature-ABC-123`; if that exists, `feature-ABC-123-2`). Allowed are letters, digits, `.`, `_` and `-`, starting with a letter or digit. The description is optional.
* On a **package**: ▶ **Run build of build package**, **Show build list of build package** and ➕ **Add sources to build package…**. The context menu also has **Add changed sources to build package…**, **Rename build package…**, **Edit build package description…**, **Open build package as JSON** and **Delete build package** (asks first).
  * **Add sources**: all sources that aren't in the package yet, searchable by name and description.
  * **Add changed sources**: the sources that are new or changed since your last build, all selected.
  * **Add sources changed on this branch**: the sources changed since the current git branch left its base branch: committed, not yet committed and new files, all selected. Unlike *Add changed sources*, this is the same for everybody on the branch. The base branch is the default branch of `origin` (otherwise `main` or `master`); set another one with the setting `obi.buildPackages.baseBranch`.
  * **Show builds of build package**: the [build history](#build-history) filtered by the package.
  * **Open last build summary of build package**: the build summary of the last build of the package (also a link in the tooltip of the package).
  * **Archive build package**: for a package that is done (e.g. merged). Archived packages are hidden; the view title shows how many. They can still be built. **Restore archived build package** brings one back.
* On a **source**: a click opens it; 🗑 removes it from the package (also several selected sources). A source whose file doesn't exist has a warning icon.
* A file that isn't a valid package is shown with an error icon. Open it as JSON to fix it.
* View title: **Filter build packages…** shows only packages whose name, description or one of whose sources contains the text (the filter icon removes it again); **Show archived build packages** / **Hide archived build packages**.
* **Drag and drop**: drag sources from the **Source filters** view (several with `Ctrl`/`Shift`), files from the **Explorer** or sources of another package onto a package (or onto one of its sources) to add them.

**Add sources of the build to build package…** takes the sources of a build: from the button **Add to build package** in the [build summary](#build-summary), from the context menu of a build in the [build history](#build-history), or in the Command Palette for the current build list. First a list of all sources of the build shows up (like for **Add source**), also the dependent objects, but not the related copybooks of level 0 (`ALWAYS_TRANSFER_RELATED_COPYBOOKS`): as a source of the package, a copybook would pull in every object that uses it, and the build of the package transfers them anyway. They are selected, except the sources unchecked in the build list: uncheck the ones you want to skip. Then choose the package or create a new one. Sources already in the package stay as they are.

**Add to build package…** is in the submenu **OBI** of the Explorer (also for several selected files), of an editor tab and of a member in the Source filters view. Choose a package or create a new one.

All commands are in the Command Palette too (*OBI: …*). Without a package selected in the view, they ask for one.

**Build list of a package:** as with [Preview build](#preview-build), but with the sources of the package instead of the changed ones.

* All sources of the package are built, also those whose hash didn't change, plus all objects depending on them.
* A source that doesn't exist, or whose type isn't in *supported object types*, stops the build: nothing is built, and the message offers **Remove from package**.
* The build summary shows the package next to the git branch, and the build history next to the time of the build. i-Releaser gets it with the build list (`package`).
* With a [local OBI](#preview-build), the local OBI creates the build list (`main.py -a create --package <name>`). It needs an up-to-date OBI backend (backend version 5). If the local OBI is older, the error offers **Update** (`git pull` in `local-obi-dir`).

**Last build:** after a build of a package, the package shows its result and time: ✓ all sources built, ✗ a source failed, ○ not all sources were built (cancelled); the package icon has the colour of the result. The tooltip says how many sources failed and links to the build summary. A build summary opened from the history and built again counts too, unless a newer build of the package exists.
The last build is personal (your builds on your IBM i): it is stored in `.obi/cache/build-packages-last-build.json`, not in the package file. Once the build was deleted from the [build history](#build-history-size), the result is still shown, but without a build summary.

Renaming a source in the Source filters view or in the Explorer also renames it in all packages.

The package file, e.g. `.obi/build-packages/ABC-123.json`:

```json
{
  "description": "Order entry rework",
  "sources": [
    "mylib/qddssrc/orders.pf.file",
    "mylib/qrpglesrc/order.sqlrpgle.pgm"
  ]
}
```

The sources are written sorted, one per line, so changes from different branches merge easily. Other keys in the file are kept. An archived package has `"archived": true`.

> Rename, delete and archive change the file in your working copy. Commit the change, so your team gets it too.


## Branch builds

With a `[branch-build]` section in the configuration ([configuration](configuration.md#branch-build)), a build on a branch with a ticket number in its name goes into libraries of that ticket, e.g. `#aa_337` instead of `#aaobj`. The OBI backend decides the ticket and the libraries; without the section nothing changes.

* **The local OBI is needed**, in backend version 6 or newer. Without it, OBI refuses *Preview build*, *Run build* and *Add source*: the fallback can't evaluate the ticket pattern and would build into the main libraries. An older local OBI is refused with a hint to update it (`git pull` in `local-obi-dir`). The OBI on the IBM i needs version 6 too, because it creates the branch libraries before the first source. If it is older, OBI updates it first (`git pull` in `remote-obi-dir`, also without the setting `obi.backend.autoUpdateRemote`). If the update fails (e.g. the IBM i can't reach the git server) or doesn't bring version 6, the build is refused with the reason.
* OBI passes the current git branch to the backend (`--branch`). On a detached HEAD or without git, the backend builds into the main libraries and says so in a warning.
* **A build list belongs to its branch.** After switching the branch, *Run build* of the old list is refused ("The build list was created on branch …"), with a button to create a new one. The status bar shows a warning then.
* **Status bar:** the ticket and its libraries (`#337 → #aa_337, #bb_337`) or `main libraries`.
* **Build summary:** a box with ticket, branch and libraries, and an `ADDLIBLE … POSITION(*FIRST)` per library to copy for testing. Warnings of the backend and a library that couldn't be created are shown there too.
* **Build packages:** before a package build on a branch, OBI compares the package with the sources changed on the branch (base: setting `obi.buildPackages.baseBranch`, or `main`/`master`). Missing sources can be added with **Add and build**. After a branch build of changed or single sources, OBI offers once to create a build package named after the branch: only package builds can be deployed.
* **Deployment:** only from package builds on the main branch, see [i-Releaser deployment](#i-releaser-deployment).
* **Build history:** a branch build shows its ticket (`#337`), the tooltip its libraries.
* **OBI: Branch libraries** (Command Palette, and the library button of the OBI Build view): lists the branch libraries on the IBM i, one line per ticket with the state of its branch: *merged* (in the main branch, or deleted on origin after the merge), *no branch*, *active* (also a branch that was never pushed) or *branch unknown*. OBI fetches with `--prune` first. Merged tickets and tickets without a branch are preselected. After a confirmation the picked libraries are deleted; this can't be undone, but the next build of the ticket creates them again (empty). Then OBI offers to archive the build packages of these tickets. The main branch is `main-branch` of `deployment.toml`, otherwise the default branch of the repository. When an i-Releaser deployment that OBI watches has finished, OBI asks whether to open *Branch libraries*.

Details of the backend (configuration, library list, variables): [Branch build](https://github.com/andreas-prouza/obi/blob/main/docs/branch-build.md).


## Compile errors

The default compile commands use `OPTION(*EVENTF)` and export the event file into the folder `evfevent-output-dir` (default `.obi/tmp/evfevent`), which is downloaded after the build.

After every build, the compiler messages of **all** built sources appear in the **Problems** view, each in the file it belongs to: messages in a copybook are shown in the copybook, at the right line and column
(severity < 10 → information, < 20 → warning, otherwise error). Messages of files outside the project (e.g. a QSYS member) are shown on line 1 of the source, with the member and line in the text.
A source whose commands ran in the build loses its old messages, also when the build failed before the compile (e.g. at `CHGATR`). A source the build didn't reach keeps the messages of its last compile. Opening a build from the history shows the messages of that build.

Opening a source of the build list reads its messages again. After a window reload or a restart of VS Code, the first source you open (or the editors that were open) loads the messages of the whole current build list again, copybooks included.

**Clear diagnostics** (editor title bar) removes them again. They come back with the next build or when you open a build summary.

### Filter diagnostics

To hide messages of a severity, click **Filter diagnostics** (filter icon in the editor title bar, or *OBI: Filter diagnostics…* in the Command Palette) and uncheck it in the list; each entry shows how many are loaded or found. The choice is saved in the setting **Obi › Diagnostics: Show** (`obi.diagnostics.show`), which can also be changed in *File → Preferences → Settings* (search for `obi.diagnostics`).

**Compile messages:**

| Checkbox | IBM i severity | Shown as |
|---|---|---|
| `information` | 00–09 | Information |
| `warning` | 10–19 | Warning |
| `error` | 20–29 | Error |
| `severe` | 30–39 | Error |
| `terminal` | 40 and up (e.g. the compile was stopped) | Error |

**Dependencies:**

| Checkbox | What |
|---|---|
| `dependencyDetection` | In an RPG source: copybooks that aren't in its dependencies, and copybooks OBI can't find ([Detecting dependencies](dependencies.md#detecting-dependencies)). Counted for the open sources |
| `dependencyCheck` | In `dependency.json`: wrong entries ([Checking dependencies](dependencies.md#checking-dependencies)). Hidden, *OBI: Check dependencies* and *Preview build* still check, and their messages open this filter instead of the Problems view |

All are checked by default. A change applies at once to what is already shown; hidden entries come back when you check them again. Quick fixes belong to the shown entries, so a hidden one has none. The OBI tools for [AI assistants](ai-assistants.md) get the shown compile messages only.


## Build history

The **Build history** view lists all builds stored in `.obi/build-history`.

* **Date view** (default): date → time → sources
* **Source view**: source → date → time  
  Switch between both views with the button in the view title.
* **Filter** (🔍): select one or more sources to see only builds containing them. To remove the filter, confirm the selection with nothing selected.
* **Filter by build package** (package icon): only the builds of a [build package](#build-packages). *All builds* removes the filter. Both filters can be combined.
* Click a **build** to open its build summary, including joblogs, spool files and compile errors of that build.
  **Rerun build** in the summary of a build of the history builds that list again (see [Rerun build](#rerun-build)); the build in the history stays as it was recorded.
* Click a **source** to open it.
* 🗑 on a **build** deletes that build, 🗑 on a **date** all builds of that date, and **Delete entire build history** in the view title all builds. Each asks first.

History entries are only stored locally. Add `.obi/build-history` to `.gitignore` (see [Configuration](configuration.md#files-in-the-obi-folder)).

### Build statistics

**OBI: Build statistics** (the graph button in the title of the Build history view, or the Command Palette) summarises the build history:

![Build statistics](../img/ext/build-statistics.png)

| Section | Shows |
|---|---|
| **Builds** | Builds per day (per month for long periods) and how many of them had failed sources (red) |
| **Most failed** | The 20 sources that failed in the most builds, how often they were built, and their last failure (click to open that build summary). Sources that weren't reached because an earlier level failed don't count |
| **Slowest sources** | The 20 sources with the longest median build time (all their commands), with the maximum |
| **Build duration** | Median and maximum of the phases of a build: upload sources, build list, run on IBM i, download results, total |

Filter by period (7, 30 or 90 days, or all builds), [build package](#build-packages) and git branch. The page follows new builds.

Durations come from builds with a current OBI backend, which records when each command starts; older builds are counted, but have no durations. The phase durations are written by the extension to `timing.json` in each history folder, from the first build with this version on.

### Build history size

The view title shows the number of builds and their size (e.g. `87 builds · 412 MB`).
After each build and when the workspace opens, older builds are deleted (folders whose name is no timestamp are never deleted):

* `obi.buildHistory.maxBuilds` (default `100`): keep the newest n builds, `0` = unlimited
* `obi.buildHistory.maxAgeDays` (default `0`): delete builds older than n days, `0` = unlimited

As long as neither setting is set, OBI asks once per workspace before it deletes existing builds (*Delete old builds* / *Keep all*). *Keep all* turns the automatic deletion off until you set one of the settings.

### Timeline

*Requires VS Code 1.145 or newer. With older versions OBI works as before, just without these entries.*

The **Timeline** view (Explorer, below the files) shows the OBI builds next to the git commits and local saves:

* **Source** open in the editor: every build that contained it, newest first, e.g. *Build failed · failed at command 2 of 3*. *current version* means the source hasn't changed since that build.
* **Folder** of sources selected in the Explorer: one entry per build with sources of that folder (*Build failed (1 of 5) · 5 sources in this folder*).
* **Workspace timeline** (no file selected): one entry per build.

Hover over an entry for the commands or the sources of the build. Click an entry to open its build summary, with joblogs and spool files. The context menu offers:

* **Show compile messages of this build**: loads the compile messages of that build for this source into the Problems view.
* **Reveal in build history**: selects the build in the Build history view.
* **Delete build**: deletes the build after a confirmation.

To hide the builds, untick **OBI builds** in the filter menu of the Timeline view.


## Other actions

### Reset compiled object list

Stores the current hash of **every** source in `.obi/etc/object-builds.json`, which means "everything is built".
Use it after migrating existing sources, or when you know that IBM i is in sync with your local sources.

### Hash of a single source

For one source, right-click it in the **Source list**, in the **Explorer** or on its editor tab and open the submenu **OBI** (or run the command from the Command Palette with the source open in the editor):

* **Mark source as built (store current hash)** stores the current hash of the source in `.obi/etc/object-builds.json`. *Preview build* no longer lists it as new or changed (sources depending on it are only built if something else needs them). Use it when the object on IBM i is already up to date, e.g. after a change of comments only.
* **Mark source as changed (remove hash)** removes its hash. The next *Preview build* lists it as a new source, so it is built again together with its dependents.

Other entries of the file are kept. If the file is not valid JSON, nothing is written and the error shows where it is.

### Transfer all

Command Palette: **OBI: Transfer all to remote**. Copies the project to the IFS folder configured as *remote ifs path*:

* **Only minimum**: `.obi/etc` and `.obi/build-output`
* **Transfer all**: the whole project folder (without `.git`, `.vscode`, `.gitignore`, `*.pyc`, ...)

> ⚠️ Both options **delete the remote project folder first**. A second dialog shows the folder and asks for confirmation.

When a build finds no project on IBM i, OBI transfers only the minimum (`.obi/etc` and `.obi/build-output`) without asking and without deleting anything; the sources follow with the build.

### Get last build results from IBM i

Command Palette: **OBI: Get last build results from IBM i**. Downloads the build output of the last build from IBM i again, updates the build history and the hashes, and refreshes the build summary.
Useful if the connection was lost during a build.


## Build output files

| File | Content |
|---|---|
| `.obi/build-output/compile-list.json` | The current build list: `timestamp`, `compiles` (levels → sources → commands with status, joblog, spool, errors), `git` (`branch`, `commit`), `custom_data` |
| `.obi/build-output/object-list.txt` | One line per object: `level\|library\|target library\|object\|type\|attribute\|source`. Useful for deployment scripts |
| `.obi/tmp/changed-object-list.json` | New and changed sources |
| `.obi/tmp/dependend-object-list.json` | Dependent objects |
| `.obi/tmp/evfevent/` | Compiler event files |
| `.obi/log/main.log` | Log of the OBI backend |
