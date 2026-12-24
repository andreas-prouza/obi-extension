[← Back to README](../../README.md)

# AI assistants

*Requires VS Code 1.95 or newer. With older versions OBI works as before, just without these tools.*

AI assistants in VS Code that use tools, e.g. GitHub Copilot in agent mode, can ask OBI about your project instead of guessing from file names. OBI offers five tools. They only read: none of them builds, changes a file or connects to the IBM i.

| Tool | Reference in the chat | Answers |
|---|---|---|
| **OBI dependencies** | `#obiDependencies` | What a source needs, or what needs it (directly, or with the indirect ones), from `dependency.json` |
| **OBI build preview** | `#obiPreviewBuild` | Which sources OBI would build for one source, a [build package](building.md#build-packages) or all changes, in which level and why. Your build list and the build summary stay as they are |
| **OBI compile errors** | `#obiCompileErrors` | The compile messages of the last build, as in the Problems view (line, message ID, text). For messages you hide with [Filter diagnostics](building.md#filter-diagnostics), the assistant only gets their number |
| **OBI build history** | `#obiBuildHistory` | Recent builds from the [build history](building.md#build-history): time, failed sources, build package, branch |
| **OBI build log** | `#obiBuildLog` | Joblog and error output of the build of a source: its failed command, from its newest build or a build the assistant names |

The assistant decides itself when to use a tool; with the reference (e.g. `#obiBuildLog`) you can ask for one. Sources can be named as in OBI (`mylib/qrpglesrc/order.rpgle.pgm`), by file name or by member, as long as the name is unique.

Example questions:

* *Why does my build of order.rpgle.pgm fail?* (build log and compile errors)
* *What is built again if I change date_h.rpgle.cpy?* (dependencies, build preview)
* *Which builds failed this week?* (build history)

## What the tools return

* No build commands and no variables: commands can contain values from your configuration. The build preview shows sources and levels only.
* No configuration values, no passwords. In joblogs and error output, the values of `secret*` variables are replaced by `***`, as in the OBI log.
* Joblogs are cut to their last 8000 characters (error output to 2000), where the final messages are.
* Output of the IBM i is marked as data for the assistant, not as instructions.

What the assistant does with the answers (and where it sends them) is up to the assistant and its settings.

## Turning the tools off

Setting `obi.ai.tools.enabled` (default `true`). Off, OBI doesn't register the tools. You can also turn single tools off in the tool picker of the chat.
