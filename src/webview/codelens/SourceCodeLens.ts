// Dependencies and last build on line 1 of a source (docs/features/done/source-codelens.md)

import * as vscode from 'vscode';
import * as path from 'path';
import { AppConfig } from '../../extension/config/AppConfig';
import { Workspace } from '../../extension/utilities/Workspace';
import { DirTool } from '../../extension/utilities/DirTool';
import { ExtensionSettings } from '../../extension/utilities/ExtensionSettings';
import { logger } from '../../extension/utilities/Logger';
import { Constants } from '../../shared/Constants';
import { DependencyList } from '../../extension/obi/Dependency';
import { DependencyGraph } from '../../extension/obi/compile_list/modules/dependency_graph';
import { has_extension } from '../../extension/obi/compile_list/modules/source_hashes';
import { BuildIndex } from '../build_history/BuildIndex';
import { LastBuild, SourceLens, last_builds, relative_time, source_lens, used_by_count } from './SourceLensModel';


/** At most this many names in a tooltip */
const MAX_NAMES = 15;


export class SourceCodeLens implements vscode.CodeLensProvider {

  private static instance: SourceCodeLens | undefined;

  private readonly emitter = new vscode.EventEmitter<void>();
  public readonly onDidChangeCodeLenses = this.emitter.event;
  private graph: { depends_on: Record<string, string[]>; graph: DependencyGraph } | undefined;
  private builds: Map<string, LastBuild> | undefined;


  public static init(context: vscode.ExtensionContext): void {
    const provider = new SourceCodeLens();
    SourceCodeLens.instance = provider;
    context.subscriptions.push(
      // The sources usually have no language of their own (.pgm, .file): every file, filtered in provideCodeLenses
      vscode.languages.registerCodeLensProvider({ scheme: 'file' }, provider),
      provider.emitter,
      BuildIndex.on_changed(() => SourceCodeLens.refresh()),
      vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration('obi.codeLens.enabled')) SourceCodeLens.refresh(); }),
      { dispose: () => { SourceCodeLens.instance = undefined; } },
    );
  }


  /** dependency.json, the history or the configuration changed */
  public static refresh(): void {
    const provider = SourceCodeLens.instance;
    if (!provider)
      return;
    provider.builds = undefined;
    provider.emitter.fire();
  }


  private dependency_graph(): { depends_on: Record<string, string[]>; graph: DependencyGraph } {
    // The cache of DependencyList is replaced when the file changes
    const depends_on = DependencyList.get_dependencies_now();
    if (this.graph?.depends_on !== depends_on)
      this.graph = { depends_on, graph: new DependencyGraph(depends_on, () => true) };
    return this.graph;
  }


  private last_builds(): Map<string, LastBuild> {
    this.builds ??= last_builds(BuildIndex.list(path.join(Workspace.get_workspace(), Constants.BUILD_HISTORY_DIR)));
    return this.builds;
  }


  private static source_of(uri: vscode.Uri): string | undefined {
    if (uri.scheme !== 'file')
      return undefined;
    try {
      const source = DirTool.to_obi_source(uri.fsPath);
      return source && has_extension(source, AppConfig.get_app_config().general['supported-object-types'] ?? []) ? source : undefined;
    }
    catch {
      return undefined;   // no (valid) project
    }
  }


  public provideCodeLenses(document: vscode.TextDocument): vscode.CodeLens[] {
    if (!ExtensionSettings.code_lens_enabled())
      return [];
    const source = SourceCodeLens.source_of(document.uri);
    if (!source)
      return [];
    try {
      const { depends_on, graph } = this.dependency_graph();
      return SourceCodeLens.lenses(document.uri, source_lens(source, depends_on, graph, this.last_builds()), new Date());
    }
    catch (e: unknown) {
      logger.debug(`CodeLens of ${source}: ${e}`);
      return [];
    }
  }


  private static names(sources: string[]): string {
    const shown = sources.slice(0, MAX_NAMES).join('\n');
    return sources.length > MAX_NAMES ? `${shown}\n${vscode.l10n.t('… and {0} more', sources.length - MAX_NAMES)}` : shown;
  }


  /** The four lenses of line 1 */
  public static lenses(uri: vscode.Uri, lens: SourceLens, now: Date): vscode.CodeLens[] {
    const range = new vscode.Range(0, 0, 0, 0);
    const editor = { title: '', command: 'obi.source.maintain-source-dependency', arguments: [uri] };
    const graph = { title: '', command: 'obi.dependency.show-graph', arguments: [uri] };

    const used_by_tooltip = lens.used_by_direct.length === 0
      ? vscode.l10n.t('No source depends on this one (dependency.json)')
      : vscode.l10n.t('Depend on it directly:') + '\n' + SourceCodeLens.names(lens.used_by_direct)
        + (lens.used_by_total > lens.used_by_direct.length ? '\n' + vscode.l10n.t('With the indirect ones, a change builds {0} sources again.', lens.used_by_total) : '');
    const depends_tooltip = lens.depends_on.length === 0
      ? vscode.l10n.t('Depends on no other source (dependency.json)')
      : SourceCodeLens.names(lens.depends_on);

    const lenses = [
      new vscode.CodeLens(range, { ...graph, title: `$(references) ${vscode.l10n.t('Used by {0}', used_by_count(lens))}`, tooltip: used_by_tooltip }),
      new vscode.CodeLens(range, { ...editor, title: `$(type-hierarchy-sub) ${vscode.l10n.t('Depends on {0}', lens.depends_on.length)}`, tooltip: depends_tooltip }),
    ];

    const build = lens.last_build;
    if (build) {
      const { value, unit } = relative_time(build.time, now);
      const ago = new Intl.RelativeTimeFormat(vscode.env.language, { numeric: 'auto' }).format(value, unit);
      const title = build.status === 'success' ? `$(check) ${vscode.l10n.t('Built {0}', ago)}`
        : build.status === 'failed' ? `$(error) ${vscode.l10n.t('Failed {0}', ago)}`
        : `$(circle-slash) ${vscode.l10n.t('Not reached {0}', ago)}`;
      lenses.push(new vscode.CodeLens(range, {
        title,
        tooltip: vscode.l10n.t('Last build with this source: {0}. Click to open its build summary.', build.time.toLocaleString()),
        command: 'obi.open_build_summary',
        arguments: [path.posix.join(Constants.BUILD_HISTORY_DIR, build.dir)],
      }));
    }
    else
      lenses.push(new vscode.CodeLens(range, { title: `$(circle-large-outline) ${vscode.l10n.t('Not built yet')}`, tooltip: vscode.l10n.t('The build history has no build with this source'), command: '' }));

    lenses.push(new vscode.CodeLens(range, { title: `$(checklist) ${vscode.l10n.t('Preview build')}`, tooltip: vscode.l10n.t('Build list for this source and the sources that depend on it'), command: 'obi.show_single_changes' }));
    return lenses;
  }
}
