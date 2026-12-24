// OBI tools for AI assistants in VS Code (docs/features/done/language-model-tools.md): read-only, plain text.
// In the webview layer because they read the build history index, like the decorations and the CodeLens.

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { AppConfig } from '../../extension/config/AppConfig';
import { DependencyList } from '../../extension/obi/Dependency';
import { BuildPackageStore } from '../../extension/obi/BuildPackageStore';
import { ALL_CHANGES, BuildScope, ChangedSources, classify_forced_sources, package_scope, single_source_scope } from '../../extension/obi/compile_list/BuildScope';
import { build_reasons } from '../../extension/obi/compile_list/modules/build_reasons';
import { create_dependency_graph } from '../../extension/obi/compile_list/modules/dependency';
import { BuildLevel, DependencyCycleError } from '../../extension/obi/compile_list/modules/dependency_graph';
import { compare_hashes } from '../../extension/obi/compile_list/modules/source_hashes';
import { CompileDiagnostics } from '../../extension/source/CompileDiagnostics';
import { CurrentSourceHashes } from '../../extension/utilities/CurrentSourceHashes';
import { DirTool } from '../../extension/utilities/DirTool';
import { ExtensionSettings } from '../../extension/utilities/ExtensionSettings';
import { LocalSourceList } from '../../extension/utilities/LocalSourceList';
import { logger } from '../../extension/utilities/Logger';
import { Workspace } from '../../extension/utilities/Workspace';
import { Constants } from '../../shared/Constants';
import { secret_values } from '../../shared/Redact';
import { BuildIndex } from '../build_history/BuildIndex';
import { LanguageModelToolsApi, language_model_tools_api } from './LanguageModelApi';
import {
  CompileMessage, build_history_text, build_log_text, compile_errors_text, dependencies_text, lookup_problem, pick_command_log, preview_text, resolve_source,
} from './ToolText';


export const TOOL_NAMES = ['obi_dependencies', 'obi_preview_build', 'obi_compile_errors', 'obi_build_history', 'obi_build_log'] as const;
export type ToolName = typeof TOOL_NAMES[number];

type Input = Record<string, unknown>;

const string_of = (input: Input, key: string): string | undefined => typeof input[key] === 'string' && (input[key] as string).trim() !== '' ? (input[key] as string).trim() : undefined;


export class LanguageModelTools {

  private static registrations: vscode.Disposable[] = [];
  private static registered_names: string[] = [];


  public static init(context: vscode.ExtensionContext): void {
    LanguageModelTools.update();
    context.subscriptions.push(
      vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('obi.ai.tools.enabled')) LanguageModelTools.update(); }),
      { dispose: () => LanguageModelTools.unregister() },
    );
  }


  /** Registers the tools if the API exists (VS Code 1.95+) and the setting is on; otherwise removes them. `null`: no API (tests) */
  public static update(api: LanguageModelToolsApi | null = language_model_tools_api() ?? null): void {
    LanguageModelTools.unregister();
    if (!api || !ExtensionSettings.ai_tools_enabled())
      return;
    for (const name of TOOL_NAMES) {
      try {
        LanguageModelTools.registrations.push(api.registerTool(name, {
          invoke: async (options, token) => api.text_result(await LanguageModelTools.run(name, options.input, token)),
        }));
        LanguageModelTools.registered_names.push(name);
      }
      catch (e: unknown) {
        logger.warn(`Language model tool ${name} not registered: ${e}`);
      }
    }
  }


  /** Names of the registered tools, for tests */
  public static get registered(): readonly string[] {
    return LanguageModelTools.registered_names;
  }


  private static unregister(): void {
    while (LanguageModelTools.registrations.length)
      LanguageModelTools.registrations.pop()?.dispose();
    LanguageModelTools.registered_names = [];
  }


  /** Output of a tool; errors become text for the assistant (details only in the log) */
  public static async run(name: ToolName, raw_input: unknown, token?: vscode.CancellationToken): Promise<string> {
    if (!Workspace.contains_obi_project())
      return 'There is no OBI project in this workspace.';
    const input: Input = typeof raw_input === 'object' && raw_input !== null && !Array.isArray(raw_input) ? raw_input as Input : {};
    try {
      switch (name) {
        case 'obi_dependencies': return await LanguageModelTools.dependencies(input);
        case 'obi_preview_build': return await LanguageModelTools.preview_build(input, token);
        case 'obi_compile_errors': return await LanguageModelTools.compile_errors(input);
        case 'obi_build_history': return await LanguageModelTools.build_history(input);
        case 'obi_build_log': return await LanguageModelTools.build_log(input);
      }
    }
    catch (e: unknown) {
      logger.error(`Language model tool ${name}: ${e}`);
      return `The OBI tool ${name} failed. Details are in the OBI log of VS Code.`;
    }
  }


  /** Sources of the project: files of the source folder and every name of dependency.json */
  private static async known_sources(): Promise<Set<string>> {
    const known = new Set(await LocalSourceList.get_source_files());
    for (const [source, list] of Object.entries(DependencyList.get_dependencies_now())) {
      known.add(source);
      for (const entry of Array.isArray(list) ? list : [])
        if (typeof entry === 'string')
          known.add(entry);
    }
    return known;
  }


  /** The source the input names; a text for the assistant if there is none or several */
  private static async source(input: Input, required: boolean): Promise<{ source?: string; problem?: string }> {
    const wanted = string_of(input, 'source');
    if (!wanted)
      return required ? { problem: 'The input needs "source": a source name, e.g. "mylib/qrpglesrc/order.rpgle.pgm".' } : {};
    const lookup = resolve_source(wanted, await LanguageModelTools.known_sources());
    return lookup.kind === 'found' ? { source: lookup.source } : { problem: lookup_problem(wanted, lookup) };
  }


  private static async dependencies(input: Input): Promise<string> {
    const { source, problem } = await LanguageModelTools.source(input, true);
    if (!source)
      return problem ?? '';
    const direction = input.direction === 'used_by' ? 'used_by' : 'depends_on';
    return dependencies_text(source, DependencyList.get_dependencies_now(), direction, input.transitive === true);
  }


  private static async preview_build(input: Input, token?: vscode.CancellationToken): Promise<string> {
    const config = AppConfig.get_app_config();
    let scope: BuildScope = ALL_CHANGES;
    let label = 'all new and changed sources';

    const package_name = string_of(input, 'package');
    if (package_name) {
      const store = new BuildPackageStore(Workspace.get_workspace());
      const name = store.names().find(existing => existing.toLowerCase() === package_name.toLowerCase());
      const pkg = name ? store.read(name) : undefined;
      if (!pkg)
        return `No build package "${package_name}". Build packages: ${store.names().join(', ') || 'none'}.`;
      scope = package_scope(pkg);
      label = `the build package ${pkg.name}`;
    }
    else if (string_of(input, 'source')) {
      const { source, problem } = await LanguageModelTools.source(input, true);
      if (!source)
        return problem ?? '';
      scope = single_source_scope(source);
      label = source;
    }

    // As createBuildList, but in memory: the user's build list and the files of .obi/tmp stay as they are
    const built: Record<string, unknown> = DirTool.get_json<Record<string, unknown>>(path.join(Workspace.get_workspace(), config.general['compiled-object-list']), false) || {};
    let changed: ChangedSources;
    if (scope.kind === 'sources')
      changed = classify_forced_sources(scope.sources, built);
    else
      // Not cancelled from here: the scan is shared with a Preview build the user may run at the same time
      changed = compare_hashes(await CurrentSourceHashes.retrieve(), built);
    if (token?.isCancellationRequested)
      return 'Cancelled.';

    const depends_on = await DependencyList.get_dependencies();
    const graph = create_dependency_graph(depends_on);
    const targets = [...changed['new-objects'], ...changed['changed-sources']];
    let levels: BuildLevel[];
    try {
      levels = graph.build_levels(targets);
    }
    catch (e: unknown) {
      if (e instanceof DependencyCycleError)
        return `No build list: dependency.json has a cycle: ${e.cycle.join(' → ')}. Fix dependency.json first.`;
      throw e;
    }
    // Copybooks that are transferred with the build (as in getBuildPlan)
    if (config.global?.settings?.general?.ALWAYS_TRANSFER_RELATED_COPYBOOKS) {
      const in_build = new Set(levels.flatMap(level => level.sources));
      const copybooks = graph.dependencies_of([...in_build]).filter(dep => dep.toLowerCase().endsWith('.cpy') && !in_build.has(dep));
      if (copybooks.length > 0)
        levels = [{ level: 0, sources: copybooks }, ...levels];
    }

    const compile_list = {
      compiles: levels.map(level => ({ level: level.level, sources: level.sources.map(source => ({ source })) })),
      package: scope.kind === 'sources' && scope.package ? { name: scope.package.name } : undefined,
    };
    const reasons = build_reasons(compile_list, {
      new_objects: changed['new-objects'], changed_sources: changed['changed-sources'], dependents: graph.affected_by(targets),
    }, depends_on);
    return preview_text(label, levels, reasons);
  }


  private static async compile_errors(input: Input): Promise<string> {
    const { source, problem } = await LanguageModelTools.source(input, false);
    if (problem)
      return problem;
    const severity = (value: vscode.DiagnosticSeverity): CompileMessage['severity'] =>
      value === vscode.DiagnosticSeverity.Error ? 'error' : value === vscode.DiagnosticSeverity.Warning ? 'warning' : 'info';
    const name_of = (file: string) => DirTool.to_obi_source(file) ?? DirTool.to_workspace_relative(file) ?? path.basename(file);
    const messages: CompileMessage[] = [];
    for (const [uri, diagnostics] of CompileDiagnostics.all()) {
      const name = name_of(uri.fsPath);
      if (source && name !== source)
        continue;
      for (const diagnostic of diagnostics)
        messages.push({
          source: name,
          line: diagnostic.range.start.line + 1,
          severity: severity(diagnostic.severity),
          id: typeof diagnostic.code === 'string' || typeof diagnostic.code === 'number' ? String(diagnostic.code) : '',
          text: diagnostic.message,
        });
    }
    const hidden = [...CompileDiagnostics.hidden_counts()].filter(([file]) => !source || name_of(file) === source).reduce((sum, [, count]) => sum + count, 0);
    return compile_errors_text(messages, source, hidden);
  }


  private static history(): ReturnType<typeof BuildIndex.list> {
    return BuildIndex.list(path.join(Workspace.get_workspace(), Constants.BUILD_HISTORY_DIR));
  }


  private static async build_history(input: Input): Promise<string> {
    const { source, problem } = await LanguageModelTools.source(input, false);
    if (problem)
      return problem;
    const limit = typeof input.limit === 'number' && Number.isInteger(input.limit) ? Math.min(50, Math.max(1, input.limit)) : 10;
    return build_history_text(LanguageModelTools.history(), source, limit);
  }


  private static async build_log(input: Input): Promise<string> {
    const { source, problem } = await LanguageModelTools.source(input, true);
    if (!source)
      return problem ?? '';
    const entries = LanguageModelTools.history();
    const wanted_build = string_of(input, 'build');
    let entry;
    if (wanted_build) {
      // Only builds of the index: the input never becomes a path of its own
      entry = entries.find(candidate => candidate.dir === wanted_build);
      if (!entry)
        return `No build "${wanted_build}" in the build history. Use a build name from obi_build_history.`;
      if (!entry.sources.has(source))
        return `Build ${entry.dir} doesn't contain ${source}.`;
    }
    else {
      // The newest build in which the source ran
      entry = entries.find(candidate => ['success', 'failed'].includes(candidate.sources.get(source)?.status ?? ''));
      if (!entry)
        return `No build in the build history ran ${source}.`;
    }

    const file = path.join(Workspace.get_workspace(), Constants.BUILD_HISTORY_DIR, entry.dir, 'compile-list.json');
    const compile_list: unknown = JSON.parse(await fs.promises.readFile(file, 'utf8'));
    const levels = typeof compile_list === 'object' && compile_list !== null ? (compile_list as { compiles?: unknown }).compiles : undefined;
    let cmds: unknown;
    for (const level of Array.isArray(levels) ? levels : [])
      for (const item of Array.isArray(level?.sources) ? level.sources : [])
        if (item?.source === source)
          cmds = item.cmds;
    const secrets = secret_values(AppConfig.get_app_config().global?.variables);
    return build_log_text(source, entry, pick_command_log(cmds), secrets);
  }
}
