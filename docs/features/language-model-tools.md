# OBI tools for AI assistants

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | draft (open: questions below) | Suggestion 2026-12-14 | – |


# Current situation

AI assistants in VS Code (GitHub Copilot agent mode, other chat extensions) can read the sources, but they know nothing about OBI: not the dependencies, not the build list, not the compile errors of the IBM i build, not the build history. They guess from file names, or the user copies joblogs into the chat.

Constraints:

* `engines.vscode` is `^1.90.0` and `@types/vscode` is pinned to 1.90. The Language Model Tools API (`vscode.lm.registerTool`, `contributes.languageModelTools`) is newer. As with the Timeline ([TimelineApi.ts](../../src/webview/timeline/TimelineApi.ts)), the API must be declared locally and used only when the running VS Code is new enough. Check the exact minimum version (stable API) before implementing.
* *Preview build* writes files (`compile-list.json`, `.obi/tmp/*`) that the build summary shows. A tool must not replace the user's current build list.


# New feature

As a user I want an AI assistant in VS Code to be able to ask OBI about dependencies, build lists, compile errors and builds, so it can answer and fix problems with real data.

## Tools (read-only, phase 1)

| Tool | Input | Output |
|---|---|---|
| `obi_dependencies` | `source`, `direction` (`depends_on` / `used_by`), `transitive` | Source names, with depth |
| `obi_preview_build` | `source?` or `package?` (none: all changes) | Build list as text: levels, sources, reason ([build-reason.md](build-reason.md) if available). No commands, no variables. Created in a temporary folder (Python OBI: `--compile-list-dir`; TypeScript port: in memory), never in place of the user's build list |
| `obi_compile_errors` | `source?` | Messages from [CompileDiagnostics](../../src/extension/source/CompileDiagnostics.ts): file, line, severity, message ID, text |
| `obi_build_history` | `source?`, `limit` (default 10) | Recent builds: time, status, failed sources, package, branch |
| `obi_build_log` | `source`, `build?` (default newest) | Joblog or error output of the failed command, redacted ([Redact.ts](../../src/shared/Redact.ts), as for the history) and cut to a fixed size |

## Rules

* Output never contains secrets: no `secret*` variables, no passwords, no resolved commands (they can contain variables), no user config values.
* Output is data: the tool descriptions say so, and text from joblogs is returned as quoted output.
* Only in a trusted workspace (the extension doesn't run in untrusted ones anyway) and with an OBI project.
* Setting `obi.ai.tools.enabled` (boolean, default `true`); off: the tools aren't registered.

## Phase 2 (only after a decision)

* `obi_run_build` (`source?` / `package?`): always with a confirmation (`prepareInvocation` with `confirmationMessages`), and the same checks as the command: operation lock, `obi.build.confirmRun`, branch and deployment rules.


# Open questions

* Should phase 2 exist at all? Running a build changes objects on the IBM i. The confirmation is required, but the user may confirm by habit.
* An MCP server in addition, for assistants outside VS Code (e.g. Claude Code in a terminal)? It would run as its own process and needs the logic without `vscode` imports (see [module-structure.md](module-structure.md)); VS Code can register it via an MCP server definition provider. Proposal: later, once phase 1 shows which tools are used.
* Minimum VS Code version for the tools API (check), and whether to raise `engines.vscode` instead of the runtime check.


# Tests

* Unit: output formatting of each tool, redaction, size limit, that no `cmd` or variable reaches the output.
* Integration (on a VS Code version with the API): the tools are registered; `obi_preview_build` doesn't change `compile-list.json`; setting off → not registered. On 1.90: activation works without the API.


# Definition of done

* Phase 1 tools as described, registered only when supported and enabled
* `contributes.languageModelTools` and the setting in `package.json`, `package.nls*.json`
* User docs: a new section in [building.md](../../asserts/docs/building.md) or its own page; CHANGELOG entry
