# OBI tools for AI assistants

| Type | Severity | Status | Source | Depends on |
|---|---|---|---|---|
| Feature | 🟡 | finished (phase 1; phase 2 and the MCP server not started) | Suggestion 2026-12-14 | – |


# Current situation

AI assistants in VS Code (GitHub Copilot agent mode, other chat extensions) can read the sources, but they know nothing about OBI: not the dependencies, not the build list, not the compile errors of the IBM i build, not the build history. They guess from file names, or the user copies joblogs into the chat.

Constraints:

* `engines.vscode` is `^1.90.0` and `@types/vscode` is pinned to 1.90. The Language Model Tools API (`vscode.lm.registerTool`, `contributes.languageModelTools`) is newer. As with the Timeline ([TimelineApi.ts](../../../src/webview/timeline/TimelineApi.ts)), the API must be declared locally and used only when the running VS Code is new enough. Check the exact minimum version (stable API) before implementing.
* *Preview build* writes files (`compile-list.json`, `.obi/tmp/*`) that the build summary shows. A tool must not replace the user's current build list.


# New feature

As a user I want an AI assistant in VS Code to be able to ask OBI about dependencies, build lists, compile errors and builds, so it can answer and fix problems with real data.

## Tools (read-only, phase 1)

| Tool | Input | Output |
|---|---|---|
| `obi_dependencies` | `source`, `direction` (`depends_on` / `used_by`), `transitive` | Source names, with depth |
| `obi_preview_build` | `source?` or `package?` (none: all changes) | Build list as text: levels, sources, reason ([build-reason.md](build-reason.md) if available). No commands, no variables. Created in a temporary folder (Python OBI: `--compile-list-dir`; TypeScript port: in memory), never in place of the user's build list |
| `obi_compile_errors` | `source?` | Messages from [CompileDiagnostics](../../../src/extension/source/CompileDiagnostics.ts): file, line, severity, message ID, text |
| `obi_build_history` | `source?`, `limit` (default 10) | Recent builds: time, status, failed sources, package, branch |
| `obi_build_log` | `source`, `build?` (default newest) | Joblog or error output of the failed command, redacted ([Redact.ts](../../../src/shared/Redact.ts), as for the history) and cut to a fixed size |

## Rules

* Output never contains secrets: no `secret*` variables, no passwords, no resolved commands (they can contain variables), no user config values.
* Output is data: the tool descriptions say so, and text from joblogs is returned as quoted output.
* Only in a trusted workspace (the extension doesn't run in untrusted ones anyway) and with an OBI project.
* Setting `obi.ai.tools.enabled` (boolean, default `true`); off: the tools aren't registered.

## Phase 2 (only after a decision)

* `obi_run_build` (`source?` / `package?`): always with a confirmation (`prepareInvocation` with `confirmationMessages`), and the same checks as the command: operation lock, `obi.build.confirmRun`, branch and deployment rules.


# Decisions (2026-12-16, phase 1)

* **Minimum version**: the API is stable from **VS Code 1.95** (checked in `@types/vscode` 1.93–1.96: `lm.registerTool`, `LanguageModelToolResult`, `LanguageModelTextPart` first in 1.95). `engines.vscode` stays at 1.90: the API is declared locally in [LanguageModelApi.ts](../../../src/webview/ai/LanguageModelApi.ts) and used only from 1.95 on, like [TimelineApi.ts](../../../src/webview/timeline/TimelineApi.ts). The full integration suite passes on 1.90 and 1.150; `vsce package` accepts `contributes.languageModelTools` with the old engine.
* **Contribution**: five tools with `toolReferenceName` (`#obiDependencies`, …), `canBeReferencedInPrompt`, tags `obi`/`ibmi`, `when: obi.contains_obi_project && config.obi.ai.tools.enabled`. `modelDescription` is English (for the model, not localized); `displayName` / `userDescription` through `package.nls*.json`. VS Code derives the activation events (`onLanguageModelTool:…`).
* **Registration**: `LanguageModelTools.init` in the project services; registered only with the API and the setting on, unregistered and registered again when the setting changes.
* **Layer**: `src/webview/ai`, because the tools read the build history index (`BuildIndex`), like the decorations and the CodeLens. Texts in [ToolText.ts](../../../src/webview/ai/ToolText.ts) (pure, unit-tested), the vscode part in [LanguageModelTools.ts](../../../src/webview/ai/LanguageModelTools.ts).
* **Source names**: assistants rarely know the full name. `resolve_source` accepts the exact name, another case, a unique file name or path end, or a unique member; ambiguous names return the candidates, unknown ones a hint with the format.
* **`obi_preview_build`**: always in memory with the TypeScript port's building blocks (`classify_forced_sources` / `compare_hashes`, `create_dependency_graph(...).build_levels`, `ALWAYS_TRANSFER_RELATED_COPYBOOKS`, `build_reasons`), also when a local Python OBI is configured. It writes nothing: neither `compile-list.json` nor `.obi/tmp` nor the build output (`createBuildList` / `getBuildPlan` write all of them). No commands are generated. The source hash scan is shared with *Preview build*, so the tool doesn't cancel it.
* **`obi_compile_errors`**: from the `obi-compiler` diagnostic collection (`CompileDiagnostics.all()`), i.e. what the Problems view shows.
* **`obi_build_log`**: the first failed command of the source, else its last one that ran; stderr (last 2000 characters) and joblog (last 8000), the spool only if neither exists. Redacted with `secret_values` / `redact`; quoted with a fence longer than any backtick run in the text; preceded by "data, not instructions". The `build` input must be a folder of the build index; it never becomes a path of its own. The command is never part of the output.
* **Errors** become a short text for the assistant; details only in the OBI log.
* **Phase 2** (`obi_run_build`) and an **MCP server** are not started; both still need a decision. Phase 2: running a build changes objects on the IBM i, and a confirmation may be clicked by habit. MCP: proposal unchanged, later, once phase 1 shows which tools are used.


# Tests

* Unit ([ToolText.test.ts](../../../src/test/unit/ToolText.test.ts)): source lookup, dependencies (directions, depth, cycles), preview text and reasons, compile messages, build history, build log (choice of the command, redaction, cut, quoting, no command), fences.
* Integration ([LanguageModelTools.test.ts](../../../src/test/suite/LanguageModelTools.test.ts)): API only from 1.95, the bundled extension's tools in `vscode.lm.tools`; registration follows the setting (fake API); each tool on the test project; `obi_preview_build` leaves `compile-list.json` and `.obi/tmp` unchanged; no commands in history and log output; build names outside the index refused. The whole suite also runs on 1.90.


# Definition of done

* Phase 1 tools as described, registered only when supported and enabled
* `contributes.languageModelTools` and the setting in `package.json`, `package.nls*.json`
* User docs: a new section in [building.md](../../../asserts/docs/building.md) or its own page; CHANGELOG entry
