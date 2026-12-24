**Status:** finished (Unreleased)

# Current situation

`tsconfig.json` has `"strict": false` and all additional strict checks
(`noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedParameters`) are commented out.

`any` is used 150+ times across the codebase (`OBITools.ts`, `OBICommands.ts`,
`dependency.ts`, `add_sources.ts`, `BuildSummary.ts`, `AppConfig.ts`, ...),
including on public function return types (e.g. `get_compile_list(): any | undefined`).

This contradicts [CLAUDE.md](../../../CLAUDE.md), which states "TypeScript strict mode, no `any`".

# New feature

## Enable strict mode incrementally

### Definition of done
* Enable `"strict": true` in `tsconfig.json`
* Fix resulting compile errors file by file (start with `shared/` since it defines core types)
* Replace `any` with proper interfaces/types where the shape is known (e.g. compile-list, source config)
* Where the shape is genuinely dynamic, use `unknown` + narrowing instead of `any`
* Add `noImplicitReturns` and `noFallthroughCasesInSwitch` once strict mode is clean
* Update `CLAUDE.md` if any exemptions remain (e.g. webview glue code), so the doc matches reality


## Status

* Finished: `"strict": true`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, without exemptions. Casts are only where data from outside gets its type: files, checked messages of the pages and the result of `override_dict` in `AppConfig.load_configs`.
* Finished: no `any` left, and ESLint reports a new one as an error (`no-explicit-any`). The build list has the types of [CompileList.ts](../../../src/shared/CompileList.ts), generated from its schema ([json-schemas.md](../json-schemas.md), step 4); the configuration as the build list reads it is in [BuildConfig.ts](../../../src/shared/BuildConfig.ts).
* `DirTool.get_json<T>` and `get_toml<T>` return what the caller expects; the content isn't checked. Without `T` the result is `unknown` (JSON) or a table of `unknown` (TOML).
* `noUnusedLocals` is on as well.
