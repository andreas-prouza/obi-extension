## [2.5.3]

### Changes
* **Build summary shows a running build**: a box at the top says what the build does now, with the elapsed time, the latest output line, *Show build output* and *Cancel*. It stays in view when you scroll. Buttons and checkboxes that would change the build list are disabled until the build ends ([docs](asserts/docs/building.md#build-summary))
* **Start i-Releaser workflow: warning when a deployment is still open**: if the build list already has a deployment that is neither finished nor canceled, OBI shows its status and advises to finish or cancel it first. *Open in i-Releaser* opens it, *Start anyway* starts another one ([docs](asserts/docs/building.md#i-releaser-deployment))
* **Command titles**: the commands of the build history, the timeline and the diagnostics are written like the others (*Update build history* instead of *Update Build History*)
* **German texts**: *Source-Filter* is written the same everywhere (before also *Source Filter* and *Quellfilter*)

### Bugfixes
* **Transfer all to remote → Only minimum** failed in a project without `.obi/build-output` (e.g. a fresh clone), after the folder on the IBM i was already deleted. Now only `.obi/etc` is uploaded then
* **Renaming several sources in one step** (a to b and b to c, or swapped names) keeps the settings, description and hash of each. Before, the entries of one of them were lost
* **OBI: Get last build results from IBM i** shows *Download results* as its progress title instead of *Run build*


## [2.5.2]

### Security
* **Configuration page**: the path of *Local OBI path* is shown as text in the error message. Before, HTML in it (from the configuration of a cloned project) became part of the page; scripts were already blocked
* **minimatch 11**: the glob library of the extension (source filters, file watchers, transfer excludes) had two advisories in version 10 (denial of service through brace patterns, wrong `escape()`). The development tools get fixed versions of `glob`, `minimatch`, `diff` and `serialize-javascript` through `overrides`; `npm audit` reports nothing ([architecture.md](docs/architecture.md#reviewed-packages))

### Features
* **Turn off the question before a run**: the questions before a build and before *Run stage* / *Continue stage* (i-Releaser) have a second button, *Build, don't ask again* / *Run stage, don't ask again*. Turn them on again with the checkboxes `obi.build.confirmRun` and `obi.deployment.confirmRunStage` (new) in the VS Code settings. *Rerun build*, *Run stage again (all steps)* and *Cancel deployment* always ask
* **Filter diagnostics**: choose what OBI shows in the Problems view and in the editor. The new setting `obi.diagnostics.show` has a checkbox for each IBM i severity class of compile messages (information 00–09, warning 10–19, error 20–29, severe error 30–39, terminal error 40 and up) and for the findings of the dependency detection (in the source) and of the dependency check (in `dependency.json`). **Filter diagnostics** (filter icon in the editor title bar next to *Clear diagnostics*, *OBI: Filter Diagnostics…*) opens them as a checkbox list, with the number loaded or found of each. A change applies at once, without a new build ([docs](asserts/docs/building.md#filter-diagnostics))

### Changes
* **✓ Saved instead of *Configuration reloaded***: the configuration pages show *✓ Saved* in the header bar after a save, until you change something (*Unsaved changes*). Before, a box said *Configuration reloaded* every time a page opened, and saving also showed notifications (*Configuration saved*, twice on the configuration page)
* **OBI Build view**: *Using profile* is at the top, so it stays visible when the view is small, and is highlighted while another profile than *Default User Config* is selected. The buttons *Preview* (now the primary one) and *Run* are next to each other and have shorter names (before: *Run build* above *Preview build*). The switch shows the name of the current source instead of *Current source* with the name below it. When the view gets small, it switches to a compact layout, so everything stays visible without scrolling
* **Documentation**: new screenshots of the current UI (Build view, build summary, preview build, source filters, dependency editor, configuration) and new ones of the dependency graph, the build statistics and the CodeLens with the Explorer badges. The README lists the features added since 2.0 (build packages, branch builds, i-Releaser, dependency graph, check and detection, CodeLens, statistics, pull request preview, AI tools). Corrected: the default *supported object types* (without `module`), deleting a source filter asks first, the first transfer to a new IBM i project doesn't ask; added the missing toolbar buttons and source actions ([README](README.md))
* **Intro video**: shows the UI of 2.5: *Preview build* instead of *Show changes*, *Using profile*, the new toolbar of the OBI Build view, the views *Build packages* and the new buttons of *Build history*, the OBI icon in the activity bar and on the build summary tab, CodeLens and Explorer badges on the source, and in the build summary the profile, the *Sources* section, why each source is built, *Continue build* / *Rerun build* / *Add to build package*; *Test connection* on the configuration page. New in the part *Made for everyday IBM i work*: build packages, the dependency graph and the build statistics (the video is now 1:49). The README shows its thumbnail with a link to the video on prouza.at instead of the video of November ([scripts/video](scripts/video/README.md#show-it-in-the-main-readme))
* **Same names and icons for preview and run**: the buttons in the editor title bar are now called *Preview build for the current source* and *Run build for the current source* (before: *Show single change*, *Run single build*). Preview has the checklist icon and run the play icon there and in the OBI Build view; the status bar menu and the CodeLens use the same icon for the preview
* **Project template**: `*.sqlfunc.file` sources open as SQL, like the other SQL types. In an existing project, add `"*.sqlfunc.file": "sql"` to `files.associations` in `.vscode/settings.json`
* **German texts** use the same names everywhere: *Build starten*, *Source*, *Build-Zusammenfassung*, *Build-Ausgabe*, *auf der IBM i*
* **Command titles**: *OBI: Deployment config*, *OBI: Open i-Releaser* and *OBI: Refresh i-Releaser deployments* start with a capital letter like the other commands
* **Configuration page**: the examples in the empty *Local OBI path* and *Remote OBI path* fields are neutral paths (`/home/myuser/obi`, `/apps/obi`)
* **Libraries of the pages with tables and source search** updated: bootstrap 5.3.9, bootstrap-table 1.28.0, tom-select 2.7.0

### Bugfixes
* **Configuration page: input lost when adding or deleting an entry**: adding or deleting a rule or step (*Extended compile*) or a source config, and removing the stored password, dropped everything that wasn't saved yet; the other add and delete buttons dropped the changes of the other scope (Project / User). Now all unsaved changes are saved first. If that fails, the entry isn't added and the page keeps your input. Switching between the project value and your own value now also shows *Unsaved changes*
* **Configuration page and source config page: text in the rows for a new entry was lost**: what you typed there (new variable, command, compile command, step or language) was dropped by *Save*, and by adding or deleting another entry. Now it is saved too. A value without a name isn't saved: the page says so and goes to the field. Adding a language that already exists keeps its settings (before, they were removed)
* **Configuration page: *Add language*** did nothing when the configuration had no individual language settings yet, e.g. in a new user configuration
* **Configuration page: invalid JSON in a rule** (*Conditions*, *Properties*) was saved as empty without a message. Now nothing is saved, and the page shows the field
* **Source filter config: input lost when adding or deleting a filter**: both dropped the changes in the other rows, and a row that was changed before couldn't be deleted. Now everything on the page is saved together, also what you typed in the row for a new filter. If saving fails, the page keeps your input
* **i-Releaser config: input lost when deleting the token**: deleting the stored token dropped everything that wasn't saved yet. Now the page is saved first. If that fails, the token stays and the page keeps your input
* **Dependency editor: suggestions of the source search were cut off** below the field, so you couldn't choose a source from the list
* **Tables of a source filter and of the source infos**: the columns for the member and the description are sorted by what they show. Before, members were sorted by the path of the source, and descriptions on the edit page by the name of the source
* **Dependency editor**: works with the current `dependency.json`, so a change made just before (e.g. by a git pull) is no longer overwritten. A source is added only once, and after a failed save the editor no longer shows an entry that isn't in the file. The same applies to deleting and renaming sources
* **Check dependencies with hidden problems**: when *Dependency check* is unchecked in *Filter diagnostics*, *Show problems* opened a Problems view without them. Now the message says that they are hidden and opens the filter
* **AI tool for compile errors**: says how many messages are hidden with *Filter diagnostics*. Before, it could answer *No compile messages* although there were hidden errors
* **Configuration page and source config page**: when saving fails (e.g. a config file with a syntax error), the page keeps what you entered, so you can save again after fixing the file. On the source config page, *Unsaved changes* disappears after *Save*
* **i-Releaser config: *Save* without a reaction**: saving wrote `deployment.toml`, but the page showed nothing and kept *Unsaved changes* (it only reloaded after a new token). Now it shows *✓ Saved*, like the configuration page
* **Source filter config: *Save***: shows *✓ Saved*. When saving fails (e.g. the filter file isn't valid JSON), the page is no longer reloaded, so what you entered stays and can be saved again after the file is fixed
* **Copybooks without build steps** are transferred with every build. Before, a copybook was only transferred when its type had build steps: the related copybooks (`ALWAYS_TRANSFER_RELATED_COPYBOOKS`) and changed copybooks without steps never reached the IFS, so the programs were compiled with the old version ([docs](asserts/docs/dependencies.md#copybooks))
* **Copy profile** also copies the user extended source processing config of the profile
* **Renaming a folder** (library or source file) in the VS Code Explorer updates its sources in `source-config.toml`, `dependency.json`, `object-builds.json`, `source-infos.json` and the build packages, like renaming a single source ([docs](asserts/docs/sources.md#create-rename-and-delete-sources)). Every file is written only once, also for a folder with many sources
* **i-Releaser: start without an answer**: when i-Releaser closed the connection or didn't answer within 60 seconds after *Start i-Releaser workflow*, the message said it wasn't reachable. Now it says that the deployment may have been created and should be checked in i-Releaser before starting again (with *Open i-Releaser*)


## [2.5.1]

### Changes
* **First transfer without a question**: when a build finds no OBI project on the IBM i, OBI now transfers only the minimum (`.obi/etc`, `.obi/build-output`) without asking and deletes nothing on the IBM i. Before, it asked *Only minimum* / *Transfer all* and deleted the remote folder first. *OBI: Transfer all to remote* still asks ([docs](asserts/docs/getting-started.md#5-first-build))

### Bugfixes
* **Config page: *Branch build on* couldn't be unchecked**: without a `[branch-build]` section in `app-config.toml` the checkbox showed the feature as on (it is off then), and unchecking it changed nothing. Now it shows the real state; checking it without ticket pattern and library name shows what is missing


## [2.5.0]

### Changes
* **Build preview on pull requests** (GitHub): *OBI: Add pull request build preview (GitHub)* writes a workflow file that comments every pull request with the objects it builds again, by level, and the `dependency.json` entries pointing to missing sources. Read-only, nothing runs on the IBM i; the logic is a reusable workflow of the OBI backend ([docs](asserts/docs/getting-started.md#optional-build-preview-on-pull-requests-github), [spec](docs/features/done/pr-build-preview.md))
* **OBI tools for AI assistants** (VS Code 1.95+, e.g. Copilot agent mode): the assistant can ask OBI for the dependencies of a source, a build preview (which sources, which level, why; the user's build list stays as it is), the compile errors of the last build, the build history and the joblog of a failed build. Read-only; no commands, variables or configuration values in the output, secret values masked. Setting `obi.ai.tools.enabled` ([docs](asserts/docs/ai-assistants.md))
* **OBI logo as icon**: the OBI view in the activity bar shows the OBI logo (in the colour of the theme) instead of a generic code icon, and the OBI pages (build summary, configuration, dependency graph, build statistics, …) show it in their editor tab
* **Build statistics** (*OBI: Build statistics*, graph button in the Build history view): builds per day (or month) with the share of builds with failed sources, the sources that failed most often (with a link to their last failed build), the slowest sources (median and maximum) and the duration of the build phases (upload, build list, run, download). Filter by period (7, 30, 90 days, all), build package and branch. Durations of sources need the next OBI backend (it records when each command starts); phase durations are recorded from the next build on (`timing.json` in the history folder)


## [2.4.0]

### Changes
* **Rerun build**: a build list can be run again from its first command, also when it is complete (before, the build summary had no build button then). Use it after objects were deleted on the IBM i, or to build the same list on another profile. Button in the build summary, *OBI: Rerun build* in the Command Palette and the status bar menu. It always asks first and names the commands that already succeeded and run again, with a warning for SQL scripts. When part of the list already succeeded, the build summary now says **Continue build** instead of *Run build* ([docs](asserts/docs/building.md#rerun-build), [spec](docs/features/done/build-from-start.md))
* **Update build commands**: after a change of the configuration (compile options, libraries, extended source processing, `source-config.toml`, profile), the commands of the build list can be generated again without losing its sources, what was already built, the checkboxes or edited commands. Only sources whose commands changed are built again, with their dependents. The build summary shows when the configuration changed since the list was created (*Update commands*, also in its toolbar and as *OBI: Update build commands from the configuration*); OBI offers it once after a change. New setting `obi.build.refreshCommands` (`ask`, `always`, `never`) for builds of such a list. With a local OBI this needs OBI backend 7 ([docs](asserts/docs/building.md#update-build-commands), [spec](docs/features/done/build-list-refresh-commands.md))
* **Check dependencies**: wrong entries in `dependency.json` are shown in the Problems view: sources that don't exist (e.g. after a `git mv`, a merge or a typo), a different upper/lower case, every dependency cycle, a source that depends on itself, duplicates and types that aren't in `supported-object-types`. Quick fixes replace a moved source or remove wrong entries. The check runs when `dependency.json`, the sources or the configuration change, and as *OBI: Check dependencies* (also in the toolbar of the OBI Build view). After *Preview build*, a warning says if `dependency.json` has errors ([docs](asserts/docs/dependencies.md#checking-dependencies), [spec](docs/features/done/dependency-check.md))
* **Detect dependencies** (copybooks): OBI reads `/COPY`, `/INCLUDE` and `EXEC SQL INCLUDE` of RPG sources and proposes the copybooks that `dependency.json` lacks. In the editor as an information with the quick fixes *Add to dependency.json* and *Don't propose again*; for a source, a folder or all sources with *OBI: Detect dependencies* (Command Palette, Explorer, Source filters), as a list to pick from that also names listed copybooks a source doesn't include. Rejected proposals and excluded sources are kept in `.obi/etc/dependency-detect.toml` ([docs](asserts/docs/dependencies.md#detecting-dependencies), [spec](docs/features/done/dependency-detection.md))
* **Build summary: why a source is built**: each source of the build list has a label: `new`, `changed`, `package`, `copybook`, `added`, or for a dependent the source that pulled it in (`← utils.rpgle.srvpgm`). The tooltip shows the whole chain to the changed source; a click on the label jumps to that source. Also for builds from the history ([docs](asserts/docs/building.md#build-summary), [spec](docs/features/done/build-reason.md))
* **Build state in the Explorer**: sources that changed since their last successful build get the badge `B` (sources that were never built get none: after a clone that is most of them), sources whose last build failed `!` (also for failures without compile messages), in the Explorer and the Source filters view. Only the files shown are hashed, nothing at startup. Setting `obi.decorations.enabled`; colours `obi.decoration.toBuild` and `obi.decoration.failed` ([docs](asserts/docs/sources.md#build-state-in-the-explorer), [spec](docs/features/done/explorer-build-decorations.md))
* **CodeLens on sources**: the first line of a source shows how many sources depend on it (directly, and with the indirect ones what a change builds again), what it depends on, and its last build (*Built 2 hours ago*, *Failed …*), with *Preview build* for it. Clicks open the dependency editor and the build summary of that build. Setting `obi.codeLens.enabled` ([docs](asserts/docs/sources.md#dependencies-and-last-build-in-the-editor), [spec](docs/features/done/source-codelens.md))

* **Dependency graph** (*OBI: Show dependency graph*): one source in the middle, to the left what it needs, to the right what is built again when it changes, in build order. Nodes show library and member and the build state (`B`, `!`); click opens a source, double-click puts it in the middle. Depth (1, 2, all), a filter by type, *Copy as Mermaid* for documentation, at most 300 sources with *… more* nodes. From the OBI menu of a source, the Source filters, the dependency editor (*Show graph*) and the *Used by* CodeLens

### Bugfixes
* **Building a list of the build history again kept the output of the old run**: commands that weren't reached still showed the joblogs of the earlier build, and the history entry itself was rewritten with all commands set to `new`. Now the build starts without old output, and the history entry stays as it was recorded


## [2.3.0]

### Changes
* **Branch builds** (with a `[branch-build]` section, OBI backend 6): builds on a branch with a ticket number go into libraries of the ticket. The extension passes the branch to the backend, refuses branch builds without a local OBI or with an older local backend, updates an older OBI on IBM i before a branch build (`git pull`, also without `obi.backend.autoUpdateRemote`; if that fails, the build is refused), refuses to run a build list of another branch, shows ticket and libraries in the status bar and the build summary (with `ADDLIBLE` to copy), checks build packages against the sources changed on the branch and offers a package named after the branch. The build history shows the ticket of a branch build. **OBI: Branch libraries** lists the branch libraries on the IBM i by ticket with the state of the branch (merged, active, no branch) and deletes the picked ones; OBI offers it when a watched deployment has finished. The configuration page has fields for `[branch-build]` (project tab). Without the section nothing changes ([docs](asserts/docs/building.md#branch-builds))
* **Deployment rules: `main-branch` of `deployment.toml` is now enforced.** If it is set, a workflow is only started for a build list created on that branch whose commit is on `origin/<main-branch>`. With branch builds also: main libraries, build package build, no uncommitted changes. Projects that already set `main-branch` get the first rule with this version ([docs](asserts/docs/building.md#i-releaser-deployment))
* **OBI: Switch project folder**: in a multi-root workspace with several OBI projects, pick the one OBI works with (Command Palette, status bar menu, or the message about several projects). The choice is kept for the workspace; the window is reloaded ([docs](asserts/docs/configuration.md))


### Bugfixes
* **Saving the user configuration on the configuration page kept only connection, general and global settings**: other sections of the file (e.g. `[branch-build]`) were deleted. They are kept now
* **Configuration page: list and table fields** (e.g. `LIBL`, `TARGET_LIB_MAPPING`) no longer fail to save when they start with an empty line or have a line without `=`. Such lines are skipped; a value may contain `=`
* **The git branch and commit of a build list are the ones of its creation.** Before, every later change of the build list (checkboxes, edited command, custom data) replaced them with the current ones


## [2.2.4]

### Changes
* **Test connection** in the connection settings of the configuration page, and the command *OBI: Test connection*: checks login and host key, the home directory with `.bashrc` and `PATH`, the project folder and the OBI backend on the IBM i (venv Python 3.12 or newer, backend version), without a build and without changing anything ([docs](asserts/docs/ssh.md#test-connection))
* **The Command Palette only offers the OBI commands that fit the workspace**: commands for an OBI project appear only in a folder with an OBI project and a valid configuration. Before, the conditions were in the wrong place in `package.json` and had no effect. *OBI: Show Errors*, *OBI: Show tools* and *OBI: Get remote compiled object list* are removed: they did nothing ("command not found")
* **Build summary: a new status of the i-Releaser deployment only updates the deployment card**, not the whole page. Before, every status event rendered and reloaded the page with the whole build list ([docs](asserts/docs/building.md#i-releaser-deployment))
* **The build summary loads faster: the old webview toolkit is only loaded for a custom build summary template that uses its components** (`<vscode-button>`, …). Its script is 7.9 KB instead of 382 KB. The toolkit components in custom templates are **deprecated** and will be removed in a later version; use plain HTML elements ([docs](asserts/docs/configuration.md#custom-build-summary-template))
* **The submenu *OBI* in the context menu of the explorer and the editor tab is only shown for sources of a supported object type** (last file extension in `supported-object-types`, e.g. `.pgm`, `.file`). Before, it was offered for every file of the project, e.g. `README.md` or `app-config.toml` ([docs](asserts/docs/sources.md#source-actions))
* **The build summary shows the user profile** next to user and host: the active profile, for a build from the history the profile it was built with (stored as `profile` in its `compile-list.json`; not shown for older history entries) ([docs](asserts/docs/building.md#build-summary))

### Bugfixes
* ***Preview build* computes the variables and steps of a source like the OBI backend** ([docs](asserts/docs/configuration.md#variables)):
  * `$(SOURCE_DESCRIPTION)` and `$(OBJ_TEXT)` are available (they were left unresolved in the preview), and `TEXT('')` is removed without a description
  * `$(OBJ_NAME)` keeps the dots of the name (`a.b.rpgle.pgm` → `a.b`, before `a`); `$(SRC_ATTR)` and `$(SRC_TYPE)` are in lower case
  * `[global.steps]`: a key with the source name or a pattern (`"mylib/*"`) applies; a key `pgm` no longer applies to `x.rpgle.pgm`, only to `x.pgm`. The language settings of `x.pgm` are found again
* **A project without the folder `.obi/source-list` gets the source filter *All sources* again** when the folder is created. Before, the folder was created empty. An existing folder is left alone, so a deleted filter doesn't come back. Without `source-infos` in the configuration, `source-infos.json` is created in `.obi/etc` (where it is read), no longer in the project folder
* **Deleting a source in the Source filters tree asks first and moves the file to the trash.** Before, it was deleted at once. The question names the build packages that contain the source and the sources that use it. The source is also removed from `source-config.toml`, `dependency.json`, `object-builds.json`, the build packages and `source-infos.json`, as a rename already updates them ([docs](asserts/docs/sources.md#create-rename-and-delete-sources))
* **A host or user typed in at the prompt is only asked for once.** Before, if `remote-host` or `ssh-user` wasn't in the configuration, every SSH call opened a new connection and asked for them again. Now they are kept until VS Code is closed, another profile is selected or the connection fails. With `ssh-user` in the configuration, the backend update no longer asks for the user before the first connection ([docs](asserts/docs/ssh.md))
* ***Preview build* applies extended source processing rules like the OBI backend.** Before, it only knew the condition name `SOURCE_FILE_NAMES`, which the backend doesn't know, so rules created on the configuration page (`SOURCE_FILE_NAME`) and most hand-written ones never matched in the preview ([docs](asserts/docs/configuration.md#extended-source-processing)):
  * Any variable can be a condition; a text is compared with its value, a list with the source name
  * Patterns match the whole value, and `*` also matches `/` (`all_*.pgm` matches `all_lib/qrpglesrc/x.rpgle.pgm`)
  * The user file of the active profile replaces the project file instead of being added to it
  * A step given only by name (`steps = ["global.cmds.x"]`) is used again (without default steps)
  * An invalid regular expression gives an error naming the condition and the expression

  Rules with the old name `SOURCE_FILE_NAMES` no longer match in the preview either (they never did in the backend). Use any other name, e.g. `SOURCE`. Rules with `use_script` or `use_shell` are still checked by their conditions only.
* **Deleting a profile asks first, and the default profile can no longer be deleted.** Before, one click on 🗑 deleted the file of the active profile without a question, also `.user-app-config.toml` of the default profile. Now the profile's user extended source processing file and its stored password and key passphrase are removed with it ([docs](asserts/docs/configuration.md#profiles))


## [2.2.3]

### Changes
* **Build summary: the section with the new, changed and dependent sources can be collapsed.** Collapsed, its head still shows the three numbers; the state is kept when the page is updated ([docs](asserts/docs/building.md#build-summary))

### Bugfixes
* ***Add source* (build summary) and *Add sources* (build packages) offer all sources of the source folder again.** After `source-infos.json` changed (e.g. a description was edited), only sources with a description were offered until the source folder was read again


## [2.2.2]

### Changes
* **"Show changes" is now called "Preview build"** (German: *Build-Vorschau*): it shows what would be built, also for the current source and build packages. The command ID `obi.show_changes` stays, so keybindings keep working ([docs](asserts/docs/building.md#preview-build))
* **The local OBI backend is updated when VS Code starts by default:** `obi.backend.autoUpdateLocal` is now on, also for existing installations that never changed it. Set it to `false` to keep updating by hand ([docs](asserts/docs/configuration.md#updating-the-obi-backend))
* **Local OBI too old for build packages:** the error has an **Update** button (`git pull` in `local-obi-dir`) and shows the resolved folder ([docs](asserts/docs/building.md#build-packages))

### Bugfixes
* **Build packages: *Add sources of the build* no longer adds the related copybooks** (level 0, `ALWAYS_TRANSFER_RELATED_COPYBOOKS`). As sources of the package they pulled in every object using them, so the build of the package was much larger than the build it came from. Remove such copybooks from existing packages ([docs](asserts/docs/building.md#build-packages))


## [2.2.1]

### Changes
* **i-Releaser: a stage that waits for parallel stages says for which** (*waits for TEST*) in the deployment card of the build summary and in the i-Releaser view, and it isn't offered to run before. Needs i-Releaser with `waiting_for` ([docs](asserts/docs/building.md#i-releaser-view), [spec](docs/features/done/i-releaser-waiting-stages.md))


## [2.2.0]

### Features
* **Build packages:** a named list of sources that is always built completely, with the objects depending on it, e.g. for a ticket. Packages are files in `.obi/build-packages`, shared with the team via git. The new view *Build packages* creates, renames and deletes them, adds and removes sources, shows their build list and builds them; *Add to build package…* is in the submenu *OBI* of the Explorer, the editor tab and the source filters. The build summary and the build history show the package of a build. With a local OBI, it needs backend version 5 (`create --package`) ([docs](asserts/docs/building.md#build-packages), [spec](docs/features/done/build-packages.md))

* **Build packages: more ways to fill and find them.** *Add sources changed on this branch* (git, compared with the base branch, setting `obi.buildPackages.baseBranch`), drag and drop from the Source filters, the Explorer and other packages, a text filter and archiving in the view, and the build history filtered by package ([docs](asserts/docs/building.md#build-packages))

* **Build packages: add the sources of a build.** *Add to build package* in the build summary, *Add sources of the build to build package…* on a build in the build history: all sources of the build list to choose from; the ones unchecked in the build list are unchecked ([docs](asserts/docs/building.md#build-packages))
* **Build packages: the last build.** A package shows the result and time of its last build (✓ built, ✗ failed, ○ cancelled) and links to its build summary. Stored per person in `.obi/cache` ([docs](asserts/docs/building.md#build-packages))

### Changes
* **Source filters view: several members can be selected** (e.g. to drag them onto a build package). The commands of a member still act on the member they were started on
* **Show changes with a local OBI:** if the OBI backend reports an error, the previous build list is no longer shown or built ([spec](docs/features/done/build-packages.md))
* *Current source:* `changed-object-list.json` lists the source as new if it was never built (before: always as changed)


## [2.1.1]

### Features
* **Store or remove the hash of a single source** in the compiled object list (`.obi/etc/object-builds.json`): *Mark source as built (store current hash)* and *Mark source as changed (remove hash)* in the context menu of the source list, the Explorer and the editor tab (submenu *OBI*), and in the Command Palette for the active editor ([docs](asserts/docs/building.md#hash-of-a-single-source), [spec](docs/features/done/source-hash-commands.md))


### Changes
* **One submenu *OBI* in the context menu of a source** (source list, Explorer, editor tab) with all source actions: individual build settings, source description, dependencies, and storing or removing the hash. Before, the actions were single entries of the context menu; in the source list they were only icons. In the Explorer, the submenu isn't offered on folders. In the Command Palette the commands keep their names (*OBI: …*)


## [2.1.0]

### Features
* **Build summary: unchecking a source asks about its dependents.** Unchecking a source offers to uncheck also the sources that are in the build list only because of it (dependents that are neither new nor changed and that no other checked source needs) ([docs](asserts/docs/building.md#build-summary), [spec](docs/features/done/build-summary.md#uncheck-sources))

### Changes
* **Build summary: the checkboxes of sources and commands are saved in the compile list at once**, for any status (also `success`), and an unchecked source or command is greyed out. Before, they were only saved by *Run build* and got lost when the page was updated


## [2.0.1]

### Bugfixes
* **Run build failed with "Error: Failure"** when several sources went into a folder that didn't exist on the IBM i yet (e.g. a new library or source file). The parallel uploads each created the folder, and the IBM i refused all but the first. The folders are now created before the upload, with one command ([spec](docs/bugfix/done/parallel-upload-mkdir.md))


## [2.0.0]

### Features
* **Build summary: the i-Releaser deployment as a card.** A header with workflow, version, status and *Open in i-Releaser*; the stages as a stepper with a progress bar; for a failed stage the failed step with *Show log*, *Continue* and *Run stage again*, for a ready stage *Run stage*. The actions are the ones of the i-Releaser view: they ask first, and `run-stages` applies ([docs](asserts/docs/building.md#i-releaser-deployment), [spec](docs/features/done/i-releaser-status-card.md))

### Changes
* **Build summary: new layout.** A header with the result (failed, built, to build), the build's host, IFS path and git commit, and the actions; the new, changed and dependent sources as tiles; the build list with a result per level, the commands of a source below it, a failed command marked and shown in full with a copy button. The statuses are coloured labels in the colours of the theme ([docs](asserts/docs/building.md#build-summary), [spec](docs/features/done/ui-refresh-build-pages.md))
* **OBI Build view: new layout.** *Current source* / *All changes* as a switch (with the name of the current source), *Run build* and *Show changes* with labels, while something runs its name, the elapsed time and *Cancel*, and the result of the last build with *Open* ([docs](asserts/docs/building.md#the-obi-build-view), [spec](docs/features/done/ui-refresh-build-pages.md))
* Both pages use plain HTML elements in the colours of the theme instead of the deprecated `@vscode/webview-ui-toolkit` components, and VS Code's font size
* **Configuration page: new layout.** A switch for the scope (project, user with its profile, sources), *Save* and *Unsaved changes* always at the top, the sections in a list on the left instead of a second row of tabs. Each value with its label on top and its explanation below (before a tooltip), required values marked; a banner names missing values and jumps to them. In the user scope, values from the project are marked *from project*, overridden ones *overridden* with a blue marker. The command, step and variable tables are aligned rows ([docs](asserts/docs/configuration.md#opening-the-configuration), [spec](docs/features/done/ui-refresh-config-page.md))
* **The other pages in the same style:** individual build settings of a source, deployment config, source filter config, source dependencies, source infos and the source filter table: a fixed top bar with *Save* and *Unsaved changes* where the page has one, aligned rows for settings, commands and filters. The tables (bootstrap-table) use the colours of the theme. No page uses the components of the deprecated webview toolkit any more; the build summary still loads it for custom templates ([spec](docs/features/done/ui-refresh-other-pages.md))
* **Welcome and "invalid configuration" views:** VS Code's own welcome content instead of webviews. Without a folder: *Open Folder*, *Open Recent*; in a folder without a project: *Initialize OBI Project*; both link the walkthrough and the getting started guide. The "invalid configuration" view says why OBI can't use the configuration and opens it ([spec](docs/features/done/native-welcome-views.md))

### Bugfixes
* **Source filter config:** *Empty folder* of a new filter was ignored (the field had another id than the script read)
* **Source filter table and source infos:** the buttons of the table (columns, clear filters) were empty; they use the icons of VS Code now
* **Source filter table and source infos:** a text filter also searched the hidden parts of a cell, e.g. the file path behind a source's link: "test" showed every source of a project in a folder named like that. The filters compare the visible text now
* **Source dependencies:** the *Save* button did nothing (changes are saved right away); it is removed
* **Configuration page:** in the user scope, *Add* of the global commands, compile commands, compile steps and languages didn't work (each of these buttons and its fields existed twice on the page)
* **Configuration page:** the section *Extended compile* is remembered like the others
* **OBI Build view: the Content-Security-Policy applies again.** A missing quote in the page turned its CSP into an attribute text, so the view had none ([spec](docs/bugfix/done/controller-view-csp.md))


## [1.7.1]

### Features
* **Build summary: live status of the i-Releaser deployment.** The deployment's status and its stages update while i-Releaser runs them. A notification appears when a stage finishes or fails ([docs](asserts/docs/building.md#i-releaser-deployment), [spec](docs/features/done/i-releaser-deployment-status.md))
* **Build history and Timeline:** builds with an i-Releaser deployment show its id
* **i-Releaser view** in the OBI sidebar (when `deployment.toml` has a URL): the deployments of the project with their stages and steps, live for expanded deployments; *Open in i-Releaser*, *Open build summary* ([docs](asserts/docs/building.md#i-releaser-view), [spec](docs/features/done/i-releaser-deployments-view.md))
* **i-Releaser actions:** run a stage, continue a failed stage or run it again, cancel a deployment, show the log of a step. Each asks first. `run-stages` in `deployment.toml` limits which stages can be run from VS Code ([docs](asserts/docs/building.md#i-releaser-view), [spec](docs/features/done/i-releaser-deployment-actions.md))
* **Deployment config:** new fields *Project in i-Releaser* and *Stages that may be run from VS Code*

### Changes
* The hidden i-Releaser webview view was replaced by the i-Releaser tree view

### Bugfixes
* **Start i-Releaser workflow:** the deployment is also stored in the build's copy in the build history. The build list keeps the git branch and commit of the build; before, they were replaced by the current ones


## [1.6.1]

### Features
* **Builds in the Timeline view** (VS Code 1.145 or newer) ([docs](asserts/docs/building.md#timeline))

### Bugfixes
* **Problems view:** compile messages update after each build and when a source is opened, also after a restart ([docs](asserts/docs/building.md#compile-errors))

### Changes
* **Build history:** faster tree


## [1.5.5]

### Features
* **SSH compression:** the SSH connection is compressed (zlib), so builds download their results faster: a `compile-list.json` with joblogs shrinks to about a tenth. Turn it off with `ssh-compression = false` (config page: *Compress the SSH connection*), e.g. on a fast LAN. The OBI log shows what the server agreed to (`SSH compression: C->S zlib@openssh.com, S->C zlib@openssh.com`) ([docs](asserts/docs/configuration.md#connection), [spec](docs/features/compile-list-logs.md))
* **Rebuilds upload the build list without the joblogs and spool files of the earlier run.** The local build summary keeps them until the next build ([spec](docs/features/compile-list-logs.md))


## [1.5.4]

### Features
* **OBI Build view:** the i-Releaser icons **OBI: deployment config** (🚀) and **OBI: open i-Releaser** (🌐) are always shown, also without `.obi/etc/deployment.toml`. Without an i-Releaser URL, **OBI: open i-Releaser** offers to open the deployment config; saving it creates `deployment.toml` ([docs](asserts/docs/building.md))


## [1.5.3]

### Features
* **OBI Build view:** when `deployment.toml` has an i-Releaser URL, the view title shows **OBI: deployment config** (🚀) and **OBI: open i-Releaser** (🌐, opens i-Releaser in the browser, also in the Command Palette). **Transfer all to remote** and **Get last build results from IBM i** were removed from the view title; they are still in the Command Palette ([docs](asserts/docs/building.md))


## [1.5.2]

### Features
* **i-Releaser: a list of workflows to choose from.** `workflows = [...]` in `.obi/etc/deployment.toml` limits the workflows that **Start i-Releaser workflow** offers, in this order and with the `default-workflow` first. On the config page, enter one per line. Without the list, all workflows the token may read are offered. Listed names that i-Releaser doesn't know (a typo, or no permission) are shown in a warning ([docs](asserts/docs/building.md#i-releaser-deployment))

### Bugfixes
* **Start i-Releaser workflow:** when i-Releaser ignores the token (versions older than 3.1.0 read it only from the URL), the error says that 3.1.0 or newer is needed; before, it only said "You are not logged in". Each step and each stop is also written to the OBI log


## [1.5.1]

**After updating:** older versions wrote `false` for every checkbox of the user configuration (`ssh-agent`, *Always transfer related copybooks*, *Activate extended source processing*), and the user configuration could contain default paths such as `source-dir = "src"`. These values now show as overridden in the user tab: click ↺ and save to use the project value again.

### Features
* **User configuration: override per value.** Each value of the user tab is either taken from the project configuration (greyed out, not saved) or overridden (✎). ↺ removes the value from the user configuration, so the project value applies again ([spec](docs/features/done/user-config-override.md))
* **Start an i-Releaser workflow from the build summary:**
  * The button is shown when all commands succeeded. It sends the build list without joblogs to i-Releaser and links to the new deployment.
  * The URL is in `.obi/etc/deployment.toml`. The token goes into VS Code's secret storage, one per URL, and is sent in the `Authorization` header (i-Releaser 3.1.0 or newer).
  * The command **OBI: deployment config** is available again.
  * This replaces custom build summary templates that called i-Releaser themselves; since 1.4.1 they can't reach the server.
  * [docs](asserts/docs/building.md#i-releaser-deployment), [spec](docs/features/done/i-releaser-deployment.md)
* **Update the OBI backend automatically** with `git pull`: settings `obi.backend.autoUpdateLocal` (local backend, when VS Code starts) and `obi.backend.autoUpdateRemote` (backend on IBM i, once per session before the first build). Only fast-forward updates; a message says when the backend's `requirements.txt` changed and its setup script has to run again ([docs](asserts/docs/configuration.md#updating-the-obi-backend), [spec](docs/features/done/backend-auto-update.md))

### Bugfixes
* Saving the configuration page no longer writes unchecked checkboxes as `false` into the user configuration, where they overrode the project configuration
* Clearing a value in the user tab removes it from the user configuration; before, the old value stayed
* A user configuration without `[general]` no longer overrides project values (e.g. `source-dir`) with defaults
* *Activate extended source processing* is shown checked when it isn't set (it is on by default), so saving the project configuration no longer turns it off
* **Update** (shown after a run of an older OBI backend) also updates the backend on IBM i, which runs every build. Before, it only pulled the local backend, and without `local-obi-dir` it ran `git pull` in the wrong folder
* Webviews: no more CSP error for the source maps of bootstrap and tom-select when the developer tools are open


## [1.4.2]

### Bugfixes
* Windows: the local OBI could not be started (`spawn … ENOENT`) when `local-obi-dir` contains environment variables such as `%UserProfile%`. Since local commands run without a shell (1.4.1), the extension resolves them itself.


## [1.4.1]


**Requires VS Code 1.90 or newer** (before: 1.66).

**After updating:** run *Transfer all* once to remove personal files that older versions uploaded to the IBM i. Empty sources built with an older version show up as changed once. Custom build summary templates need `nonce="{{ global_stuff['nonce'] }}"` on inline scripts, and inline `on…=` handlers no longer work.

### Features
* **Live build output and cancel**: output panel **OBI Build** while a build runs; cancel from the notification or the view; command **OBI: Show build output**, setting `obi.build.revealOutput` ([spec](docs/features/done/remote-build-output-and-cancel.md))
* **Compile errors** of all built sources in the Problems view, in the right file (copybooks too) and column ([spec](docs/features/done/compile-diagnostics.md))
* **Status bar item**: profile, running operation, last build result, quick menu; setting `obi.statusBar.enabled` ([spec](docs/features/done/status-bar.md))
* **Build history clean-up**: settings `obi.buildHistory.maxBuilds` (100) and `obi.buildHistory.maxAgeDays`, size in the view title, *Delete entire build history*; asks once before deleting existing builds ([spec](docs/features/done/build-history-retention.md))
* **SSH login options**: keys with passphrase, `ssh-agent` (Pageant on Windows), `ssh-port`, `~`/`$HOME` in `ssh-key`, prompted passwords can be saved, clearer login errors ([spec](docs/features/done/ssh-authentication-options.md))
* **No window reloads** after *Initialize* or config changes; the OBI views update in place ([spec](docs/features/done/reload-free-config-changes.md))
* Webview panels keep their editor group, scroll position and opened sections ([spec](docs/features/done/webview-state-updates.md))
* **Walkthrough** under *Help → Get Started*, command **OBI: Initialize project in this folder** ([spec](docs/features/done/settings-walkthrough-keybindings.md))
* **Keybindings** `Ctrl+Alt+Shift+B` (build current source) and `Ctrl+Alt+Shift+C` (show its changes); setting `obi.build.confirmRun`
* **JSON schemas** for `dependency.json`, `source-infos.json`, source filters and `compile-list.json` ([spec](docs/features/json-schemas.md))
* Multi-root workspaces: OBI uses the first folder with an OBI project ([spec](docs/features/done/multi-root-workspace.md))
* The configuration pages say that saving drops comments in the TOML file ([spec](docs/features/toml-format-preserving-save.md))
* `max-parallel-builds` (*System settings*): sources of one level the OBI backend builds at the same time on IBM i. Needs the OBI backend from November 2026; default 1
* Extended source processing: a step can be a **Command** instead of a step (new column on the configuration page). It runs once, the default steps only with *Add default steps*, as in the OBI backend

### Security
* Remote commands are quoted correctly, and source names are validated; before, `;`, `$()` or spaces in paths and names reached the IBM i shell ([spec](docs/bugfix/done/remote-command-quoting.md))
* Deleting the remote project folder is guarded: no system folders, no home directory, confirmation with the absolute path ([spec](docs/bugfix/done/remote-delete-guard.md))
* Local OBI commands run without a shell ([spec](docs/features/done/command-injection-hardening.md))
* Webview messages are validated ([spec](docs/features/done/webview-message-protocol.md)); all webviews have a Content-Security-Policy ([spec](docs/features/done/webview-csp.md))
* SSH host keys are verified (fingerprint on first connect, `~/.ssh/known_hosts`, command **OBI: Forget stored SSH host key**) ([spec](docs/features/done/ssh-host-key-verification.md))
* OBI is disabled in untrusted and virtual workspaces ([spec](docs/features/done/workspace-trust.md))
* Secrets stay secret:
  * no `secret*` values in the log ([spec](docs/features/done/log-level-and-rotation.md)), the build history ([spec](docs/features/done/compile-list-size.md)) or the webview console ([spec](docs/features/done/replace-console-log-with-logger.md))
  * stored passwords and tokens are no longer sent to webviews ([spec](docs/bugfix/done/secrets-in-webview-html.md))
  * personal and generated files are no longer uploaded; the user config goes up with mode `600` ([spec](docs/bugfix/done/sensitive-files-upload.md))
  * new projects get a `.gitignore` for personal files ([spec](docs/features/done/project-template-gitignore.md))
* Log rotation (5 MB, 3 files), log level via *Developer: Set Log Level… → OBI*, settings `obi.log.writeFiles` and `obi.log.maxFileSizeMB`
* Source descriptions can't inject script ([spec](docs/bugfix/done/source-description-xss.md)); profile names are validated ([spec](docs/bugfix/done/profile-name-validation.md))

### Bugfixes
* Config files:
  * a fresh clone no longer rewrites `app-config.toml`; the schema version is in `.obi/etc/obi-project.json` (commit it) ([spec](docs/bugfix/done/config-migration-on-fresh-clone.md))
  * a save after a syntax error no longer wipes the file ([spec](docs/bugfix/done/config-overwrite-on-parse-error.md)); writes are atomic and failures reported ([spec](docs/bugfix/done/swallowed-write-errors.md))
  * new projects get valid `source-infos.json`, `dependency.json`, `object-builds.json` (bugs.md #18)
  * user config changes are picked up reliably ([spec](docs/features/done/config-cache-invalidation.md))
* Operations:
  * only one OBI operation runs at a time ([spec](docs/bugfix/done/operation-lock.md))
  * *Cancel* stops local OBI processes with their children; they also stop on reload ([spec](docs/bugfix/done/system-cmd-exit-handling.md))
  * Escape in a prompt no longer shows an error ([spec](docs/bugfix/done/input-cancel-shows-error.md)); a cancelled transfer stops the build
  * incomplete transfers are reported; a missing `compile-list.json` fails the build ([spec](docs/bugfix/done/partial-transfer-failures.md))
  * error messages name the cause, are shown once and offer *Show log* ([spec](docs/features/done/error-messages.md))
* SSH: keepalive every 60 s instead of 3.6 s ([spec](docs/bugfix/done/ssh-keepalive-interval.md)); `~` is the real home directory ([spec](docs/bugfix/done/remote-home-directory.md)); `ssh-concurrency` is used (bugs.md #12)
* Build list:
  * self-referencing variables no longer crash *Show changes* ([spec](docs/bugfix/done/self-referencing-variable.md)); unresolved placeholders are reported ([spec](docs/bugfix/done/unresolved-cmd-parameters.md))
  * `LIBL` as a string no longer adds one library per character (the Python OBI still has this bug in `get_set_libl_cmd`)
  * *Activate extended source processing* (`USE_ESP`) works (bugs.md #24)
  * stable source order within a level; empty sources no longer always shown as changed (bugs.md #15); `dependency.json` changes are picked up
  * same as the OBI backend: the settings of a source win over language settings and global variables (bugs.md #14); `TARGET_LIB_MAPPING` also maps an explicit `TARGET_LIB`; new variable `$(TARGET_LIB_ORIG)` (before the mapping)
  * extended source processing: `add_default_steps = false` and `allow_multiple_matches = false` were ignored
  * `ALWAYS_TRANSFER_RELATED_COPYBOOKS` is optional
* *Add source* without local OBI works like `add_source` of the OBI backend: the added source always gets new commands, dependents that were built keep their commands and output and are reset, related copybooks are added on level 0, and the levels of the whole list are calculated again
* Build history: builds without local OBI were missing, *Delete by date* around midnight, sort order ([spec](docs/bugfix/done/build-history-timestamps.md)); the delete button of a build shows, deleting asks first (bugs.md #3, #6)
* Source filters: *show empty folders*, invalid regular expressions, duplicates and the filter icon ([spec](docs/features/done/source-filter-tree-performance.md))
* Paths: Windows source names, `local-base-dir` everywhere ([spec](docs/bugfix/done/windows-source-path.md)); file links in remote workspaces, `cloud-ws-ssh-remote-host` no longer needed ([spec](docs/bugfix/done/remote-workspace-uris.md)); *Open file* and *Source quick search* open the right file
* Views: missing or broken files no longer break them ([spec](docs/bugfix/done/missing-files-break-views.md)); OBI Build view keeps its busy state ([spec](docs/bugfix/done/controller-view-retain-context.md)); native tree icons ([spec](docs/features/done/native-tree-icons.md))
* Configuration page: several save and tab errors fixed; the selected tab is no longer stored in the OS keychain ([spec](docs/bugfix/done/secret-storage-ui-state.md))
* Clean shutdown: SSH closed, all commands and listeners disposed ([spec](docs/bugfix/done/disposables-and-deactivate.md))
* Profile switch no longer rewrites unchanged `workspace-settings.json` ([spec](docs/features/done/file-watcher-debounce.md))
* Complete German texts ([spec](docs/features/done/localisation.md))
* Removed the never-working remote source check ([spec](docs/bugfix/done/old-sources-cleanup.md))

### Performance
* *Show changes* hashes each source at most once, with a cache ([spec](docs/features/done/source-hashing.md)); config read once per run ([spec](docs/features/done/build-list-config-caching.md)); build order on a dependency graph, cycles reported with their path ([spec](docs/features/done/dependency-graph.md))
* `compile-list.json` about 75 % smaller ([spec](docs/features/done/compile-list-size.md))
* Builds download only their own results, over one SFTP channel; build step timings in the log ([spec](docs/features/done/ssh-transfer-optimization.md))
* Config cached until a file changes ([spec](docs/features/done/config-cache-invalidation.md)); file watchers focused and debounced ([spec](docs/features/done/file-watcher-debounce.md)); source filter tree reads the sources once ([spec](docs/features/done/source-filter-tree-performance.md))
* OBI only starts in OBI workspaces ([spec](docs/features/done/activation-events.md))
* Package: about 120 files / 3 MB instead of 5,500 files / 20 MB ([spec](docs/features/done/vsix-package-size.md)); webview scripts 211 KB instead of about 2.3 MB ([spec](docs/features/done/webview-bundling.md))

### Development
* Tests: `npm test` works again ([spec](docs/bugfix/done/test-setup.md)), `npm run test:unit`, `npm run test:coverage` with thresholds ([spec](docs/features/done/test-coverage.md)), golden test for the build list, no-project check
* CI on Linux and Windows and with VS Code 1.90: type check, lint baseline (256), `check:repo`, tests, `npm audit`, VSIX size; Dependabot ([spec](docs/features/done/continuous-integration.md))
* TypeScript `strict` mode ([spec](docs/features/done/strict-typescript.md)); typed errors ([spec](docs/features/done/typed-error-handling.md)) and webview messages
* Module structure: `shared/` is pure, import cycles are counted ([spec](docs/features/module-structure.md)); commands via `register_command`
* Dependencies: front-end libraries from npm ([spec](docs/features/dependency-hygiene.md)), pinned versions ([spec](docs/features/done/pin-dependency-versions.md)), `wildcard-match` replaced by `minimatch`, unused packages removed
* Localisation via `vscode.l10n` ([spec](docs/features/done/localisation.md)); minimum VS Code 1.90 ([spec](docs/features/done/vscode-engine-bump.md))
* Dead code removed ([spec](docs/features/done/remove-dead-code.md)); `CONTRIBUTING.md`, package check table in `docs/technik.md` ([spec](docs/features/done/repository-hygiene.md))

## [1.3.3]

* Docu
* npm update


## [1.3.2]

* Add git info to compile-list


## [1.3.1]

### Build summary
* Add source
* Modify build command

### Build history
* Switch tree view: based on source or timestamp
* Search objects in builds


## [1.2.23]

* Update config when doing a rename. Also support renames in vscode explorer view
* Bugfix for Windows
* npm updates


## [1.2.22]

* Bugfix directory listener (Windows)
* npm updates


## [1.2.21]

* Remove property path for command list


## [1.2.20]

* Don't add variables starting with `secret` into the source properties
* Ignore if custom html template for build summary does not exist
* Build summary: `save_custom_data` can be called in custom html template to store individual data to compile list
* Add step properties if exist


## [1.2.19]

* Windows bugfix


## [1.2.18]

* Add source variables in compile list
* bugfix


## [1.2.17]

* Define individual global variables
* Support for individual webview integration
* bugfix


## [1.2.16]

* Add variables for compile commands


## [1.2.15]

* Add object compile level to `build-output/object-list.txt`


## [1.2.14]

* npm updates


## [1.2.13]

* npm updates


## [1.2.12]

* npm updates


## [1.2.11]

* Automatically focus source in source-filter
* npm updates
* remove unsecure npm packages


## [1.2.10]

* Bugfix
* npm updates


## [1.2.9]

* npm updates


## [1.2.8]

* Icon color
* Bugfixes
* npm updates


## [1.2.7]

* npm updates
* Bugfix in welcome view


## [1.2.6]

* Quick-search: check if source exist
* Add button in editor for run/show build
* npm updates


## [1.2.5]

* Toggle sources in build summary
* Several improvements
* Style
* Docu


## [1.2.4]

* toggle levels in build-list
* don't notify all missing json files


## [1.2.3]

* npm update
* workspace check on startup


## [1.2.2]

* Bugfixes
* Some improvements


## [1.2.1]

* Bugfix load dependency list


## [1.2.0]

* Maintain extended source processing config
* OBI is now watching several files
* Some restructures


## [1.1.0]

* Accept individual config parameters
* Show error, when json parse failed


## [1.0.4]

* Check dependency recursion


## [1.0.3]

* Add clear diagnostic button
* Bugfixes


## [1.0.2]

* Bugfixes


## [1.0.1]

* Bugfix for windows


## [1.0.0]

* Integration of EVFEVENT files
* Config enhancements. Added useable variables
* npm updates


## [0.6.20]

* npm updates


## [0.6.19]

* Compile output: use virtual files
* Bugfixes
* npm updates


## [0.6.18]

* Bugfixes
* npm updates
* Change view for individual settings


## [0.6.17]

* Bugfixes
* Quick search improved
* npm updates


## [0.6.16]

* npm update


## [0.6.15]

* New feature: Quick search
* Build history bugfixes (because of Windows filesystem)
* npm (securitiy) updates


## [0.6.14]

* Build history enhancements
* npm updates


## [0.6.13]

* Bugfix
* Design


## [0.6.12]

* Improve design in build summary (button, timestamp)
* Bugfix


## [0.6.11]

* Win bugfix


## [0.6.10]

* Add build history


## [0.6.9]

* Support for special characters in ADDLIBLE command (liblist -a)


## [0.6.8]

* Add constant attribute
* Replace constant.py after extension update


## [0.6.7]

* Config
  * keep not yes supported attributes
  * New option to transfer always copybooks
* npm update


## [0.6.6]

* Bugfix


## [0.6.5]

* Use same icons for dark and light mode


## [0.6.4]

* npm update


## [0.6.3]

* Performance improvements
* Docu
* Bugfixes
* GUI


## [0.6.2]

* Delete/copy profiles


## [0.6.1]

* Introduce config profiles
* Keep state of webviews getting to background
* Activation of source extended processing
* npm update


## [0.5.5]

* Now you can set single cmds to get ignored
* npm update


## [0.5.4]

* Bugfix
* npm update


## [0.5.3]

* Another windows path cleanup


## [0.5.2]

* Add docu


## [0.5.1]

* Generate build list without OBI python client
* Build summary design
* Bugfixes


## [0.4.22]

* Bugfixes


## [0.4.21]

* Bugfixes


## [0.4.20]

* Automatically refresh environment on changes


## [0.4.19]

* Bugfixes with Windows path


## [0.4.16]

* Bugfixes with Windows path


## [0.4.15]

* Some improvements


## [0.4.14]

* Update obi config template


## [0.4.13]

* Bugfixes


## [0.4.12]

* Update OBI backend


## [0.4.11]

* npm updates


## [0.4.10]

* Copy dummy source on init
* Bugfix


## [0.4.9]

* List not supported file extensions
* Keep source descriptions after rename
* Bugfixes


## [0.4.8]

* Bugfix: Reset object list


## [0.4.7]

* Added tooltips in configurations
* Automatically open config if not valid/completed
* Bugfix: Windows path


## [0.4.6]

* Redeploy because of errors in MS Marketplace


## [0.4.5]

* Refresh source list in background


## [0.4.4]

* Bugfix: Windows FS


## [0.4.3]

* New context menu for sources (rename, delete)


## [0.4.2]

* Bugfix when using it under Windows OS
* Improve performance for source drop down in dependency maintainance


## [0.4.1]

* Add dependency maintainance
* Add alerts for changes (e.g. save) in webview
* Now you can also add new source members


## [0.3.34]

* Add save notification


## [0.3.33]

* Difference between Windows and other OS


## [0.3.32]

* Support special characters in source name


## [0.3.31]

* Fix SSH NPM problems


## [0.3.30]

* Change package creation (without dev stuff)


## [0.3.29]

* Add maintain of source description in source filters
* Add function to create new source in source filters
* Update npm


## [0.3.28]

* Add list type in source config


## [0.3.27]

* npm update
* Remove test folder from ssh2 package


## [0.3.26]

* Prints error message from OBI
* npm update


## [0.3.25]

* more checks after extension update
* npm update


## [0.3.24]

* Also transfer `logger_config.py`
* npm update


## [0.3.23]

* Added support for `~` and `$USER` in path
* Generate `~/.bashrc` if missing


## [0.3.22]

* Change `~` to `/home/$USER` for compatibility


## [0.3.21]

* Create home directory if missing
* Use bash if not set
* npm update


## [0.3.20]

* npm update


## [0.3.19]

* Scipt support in ESP
  

## [0.3.17]

* npm update


## [0.3.16]

* Added TARGET_LIB in config panel


## [0.3.15]

* npm update


## [0.3.14]

* Log output if local OBI failed
* Now you can just transfer a minimum setup to remote IBM i, when if remote IFS directory doesn't exist yet


## [0.3.13]

* Bugfix when save config


## [0.3.12]

* Remove support for Theia due to security vulnerbilities


## [0.3.11]

* New button to cancel process "show changes" or "run build"
* Support system env variables in path


## [0.3.10]

* npm update


## [0.3.9]

* Changed error handling for choosing Root in a configs path


## [0.3.8]

* npm update


## [0.3.7]

* Improve style in summary list


## [0.3.6]

* Maintain of source infos will be saved automatically
* Fixed problem with bootstrap tables


## [0.3.5]

* Bugfixes
* Improvements


## [0.3.4]

* Separate source view


## [0.3.3]

* Changed default config for new projects
* Source filter config: Now you can choose to use regex or not


## [0.3.2]

* Bugfix if no workspace available


## [0.3.1]

* SQL target lib replacement (`$(SOURCE_FILE_NAME)`)
* Documentation in config menu


## [0.3.0]

* Finalize source maintenance


## [0.2.26]

* Bugfixes
* Extend compile-list
* Skip update to compiled object list on IBM i (performance)
* Download of compiled object list not necessary anymore


## [0.2.25]

* Bugfixes
* Support for individual source config (Beta)


## [0.2.24]

* Rerun build button in summary


## [0.2.23]

* Bugfixes


## [0.2.22]

* Better maintain of compile commands
* Remember config window position
* Bugfixes
* Remove uneccessary icons in controller view
* NPM fixes

## [0.2.21]

* On object list reset: transfer it also to IBM i
* Checks for duplicate processing


## [0.2.20]

* Clean up logs on IBM i


## [0.2.19]

* Change object list from TOML to JSON due to performance issues


## [0.2.18]

* Improve logging
* Buttons for single source processing


## [0.2.17]

* Windows bugfix


## [0.2.16]

* Run build & show changes for a single source
* Bugfixes
* NPM updates


## [0.2.15]

### Bugfix

* Windows file system


## [0.2.14]

### Added

* Support for remote workspaces


## [0.2.13]

### Changed

* Improved source filters


## [0.2.12]

### Changed

* Improved json structure of source infos


## [0.2.10]

### Changed

* Bugfix in self check


## [0.2.9]

### Added

* Self check
* Creation support for further SQL objects
  
### Changed

* Better support for local OBI if exist
* Optimized some SSH commands


## [0.2.8]

### Changed

* Relative log path


## [0.2.7]

### Added

* Rename of feature `source-list` to `source-filter`


## [0.2.6]

### Added

* English support for code-oss


## [0.2.5]

### Added

* Multilanguage support


## [0.2.4]

* Updated some NPM packages


## [0.2.3]

### Changed
* Find funktion in logs
* Maintain source infos (description text)


## [0.2.2]

### Changed
* Improve performance


## [0.2.1]

### Added
* Delete button for source list filters


## [0.2.0]

### Added
* Config for source list filters

### Changed
* Extend documentation


## [0.1.8]

- Initial release
