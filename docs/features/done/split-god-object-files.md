**Status:** finished (Unreleased)

# Current situation

`src/extension/utilities/OBITools.ts` and `src/extension/obi/OBICommands.ts` each mix multiple
responsibilities in one file: config access, compile-list read/write/merge, SSH orchestration
triggers, and UI/command handling all live side by side. This makes both files large and hard to
navigate, and encourages duplicate implementations (see
[command-injection-hardening.md](command-injection-hardening.md) for the duplicated
`run_system_cmd`).

# New feature

## Split large multi-responsibility files

### Definition of done
* Extract compile-list read/write/merge helpers out of `OBITools.ts` into
  `extension/obi/compile_list/modules/` alongside the existing modules (`dependency.ts`,
  `add_sources.ts`, ...)
* Extract SSH/remote-transfer triggering out of `OBICommands.ts` into a dedicated module
* Keep `OBICommands.ts` focused on registering and wiring `vscode.commands` handlers, delegating
  actual logic to the extracted modules
* No behavior change intended — this is a pure refactor, verify via existing/expanded tests
  (see [test-coverage.md](test-coverage.md))


## Status

The methods moved without a change of their code; nothing is left behind as a forwarder. All modules are in [src/extension/obi](../../../src/extension/obi):

| Module | What it does | From |
|---|---|---|
| `LocalObi` | where the local OBI is, and how it is called | both |
| `RemoteProject` | checks on the IBM i before a build, transfer of the project | `OBITools` |
| `BuildListFile` | reads and writes `compile-list.json` | `OBITools` |
| `CompiledObjectList` | hashes of the built sources, changed sources | both |
| `ProjectSetup` | project template, self check, migration | `OBITools` |
| `PreviewBuild` | creates the build list | both |
| `RemoteBuild` | runs the build on the IBM i, downloads the results, writes the build history | `OBICommands` |

* `OBICommands` has only the commands (lock, question, order of the steps) and `OBITools` the extension context and what every page gets.
* The build list helpers are in `src/extension/obi`, not in `compile_list/modules`: these modules mirror the Python OBI and read no settings of the workspace.
* The views are registered with `RegisteredViews` ([BuildViews.ts](../../../src/extension/obi/BuildViews.ts)), because three modules need them. `RefreshCommands` uses it and `LocalObi` instead of callbacks of its own.
