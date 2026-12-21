// Page with the dependency graph of one source (docs/features/done/dependency-graph-view.md)

import * as vscode from 'vscode';
import * as path from 'path';
import { getUri } from '../../extension/utilities/getUri';
import { DirTool } from '../../extension/utilities/DirTool';
import { OBITools } from '../../extension/utilities/OBITools';
import { logger } from '../../extension/utilities/Logger';
import { DependencyList } from '../../extension/obi/Dependency';
import { DEPENDENCY_GRAPH_REQUESTS } from '../../shared/messages/DependencyGraphMessages';
import { parse_message } from '../../shared/messages/MessageGuard';
import { source_attr_and_type } from '../../shared/SourceName';
import { render_template } from '../Templates';
import { BuildDecorations } from '../decorations/BuildDecorations';
import { BuildIndex } from '../build_history/BuildIndex';
import { GraphLayout, NODE_HEIGHT, NODE_WIDTH, display_name, layout_graph, mermaid_text, type_of } from './GraphLayout';
import { with_obi_icon } from '../PanelIcon';


export type GraphDepth = '1' | '2' | 'all';

/** Codicon per type of a source */
const TYPE_ICONS: Record<string, string> = {
  pgm: 'symbol-method', srvpgm: 'package', module: 'symbol-module', file: 'database', cpy: 'symbol-file', obj: 'symbol-misc',
};


export class DependencyGraphView {

  private static current: DependencyGraphView | undefined;

  private center: string;
  private depth: GraphDepth = 'all';
  private hidden_types = new Set<string>();
  private show_all = false;
  private layout: GraphLayout | undefined;
  private readonly disposables: vscode.Disposable[] = [];


  private constructor(private readonly panel: vscode.WebviewPanel, private readonly extension_uri: vscode.Uri, center: string) {
    this.center = center;
    panel.onDidDispose(() => this.dispose(), null, this.disposables);
    panel.webview.onDidReceiveMessage(message => this.on_message(message), null, this.disposables);
    // Marks of the last build
    this.disposables.push(BuildIndex.on_changed(() => { this.update().catch((e: unknown) => logger.error(`Dependency graph: ${String(e)}`)); }));
  }


  /** Opens the page for `source` (or shows the open page with it in the middle) */
  public static async show(extension_uri: vscode.Uri, source: string): Promise<void> {
    if (DependencyGraphView.current) {
      DependencyGraphView.current.center = source;
      DependencyGraphView.current.show_all = false;
      DependencyGraphView.current.panel.reveal();
      await DependencyGraphView.current.update();
      return;
    }
    const panel = vscode.window.createWebviewPanel('obi_dependency_graph', vscode.l10n.t('Dependency graph'), vscode.ViewColumn.Active, {
      enableScripts: true,
      enableFindWidget: true,
      localResourceRoots: [vscode.Uri.joinPath(extension_uri, 'out'), vscode.Uri.joinPath(extension_uri, 'asserts')],
      retainContextWhenHidden: true,
    });
    with_obi_icon(panel);
    DependencyGraphView.current = new DependencyGraphView(panel, extension_uri, source);
    await DependencyGraphView.current.update();
  }


  /** dependency.json changed: the open page follows */
  public static async refresh(): Promise<void> {
    await DependencyGraphView.current?.update();
  }


  /** The open page, for tests */
  public static get open_page(): { center: string; layout: GraphLayout | undefined; html: string } | undefined {
    const view = DependencyGraphView.current;
    return view ? { center: view.center, layout: view.layout, html: view.panel.webview.html } : undefined;
  }


  public static async handle(message: unknown): Promise<void> {
    await DependencyGraphView.current?.on_message(message);
  }


  private async update(): Promise<void> {
    const depends_on = DependencyList.get_dependencies_now();
    const layout = layout_graph(this.center, depends_on, {
      depth: this.depth === 'all' ? undefined : Number(this.depth),
      hidden_types: this.hidden_types,
      max_nodes: this.show_all ? Number.MAX_SAFE_INTEGER : undefined,
    });
    this.layout = layout;
    this.panel.title = vscode.l10n.t('Dependency graph: {0}', path.posix.basename(this.center));

    const states = await Promise.all(layout.nodes.map(node => BuildDecorations.state_of(DirTool.get_file_URI(path.join(DirTool.get_local_source_dir(), node.source)))));
    const webview = this.panel.webview;
    const nodes = layout.nodes.map((node, i) => {
      // Library and member, as the object is called; the tooltip has the whole path
      const parts = display_name(node.source).split('/');
      const state = states[i];
      return {
        ...node,
        name: parts[parts.length - 1],
        library: parts.length > 1 ? parts[0] : '',
        icon: TYPE_ICONS[type_of(node.source)] ?? 'file-code',
        state: state?.kind,
        state_text: state?.kind === 'failed' ? vscode.l10n.t('Last build failed')
          : state?.kind === 'changed' ? vscode.l10n.t('Changed since the last build') : undefined,
        language: source_attr_and_type(node.source).attr ?? '',
      };
    });

    webview.html = render_template('dependency_graph/index.html', {
      global_stuff: OBITools.get_global_stuff(webview, this.extension_uri),
      main_java_script: getUri(webview, this.extension_uri, ['out', 'webview', 'dependency_graph.js']),
      center: this.center,
      layout,
      nodes,
      node_width: NODE_WIDTH,
      node_height: NODE_HEIGHT,
      depth: this.depth,
      hidden_types: [...this.hidden_types],
      left_count: layout.nodes.filter(node => node.column < 0).length,
      right_count: layout.nodes.filter(node => node.column > 0).length,
      collapsed_count: layout.collapsed.reduce((sum, c) => sum + c.count, 0),
    });
  }


  private async on_message(raw: unknown): Promise<void> {
    const message = parse_message('Dependency graph', raw, DEPENDENCY_GRAPH_REQUESTS, text => logger.warn(text));
    if (!message)
      return;

    switch (message.command) {
      case 'open_file': {
        const file = path.join(DirTool.get_local_source_dir(), message.source);
        if (DirTool.to_obi_source(file) !== message.source || !DirTool.file_exists(file)) {
          vscode.window.showWarningMessage(vscode.l10n.t('Source {0} not found in the OBI project', message.source));
          return;
        }
        await vscode.commands.executeCommand('vscode.open', vscode.Uri.file(file));
        return;
      }
      case 'recenter':
        // Only sources of the shown graph
        if (this.layout?.nodes.some(node => node.source === message.source)) {
          this.center = message.source;
          this.show_all = false;
          await this.update();
        }
        return;
      case 'set_depth':
        this.depth = message.depth;
        await this.update();
        return;
      case 'set_hidden_types':
        this.hidden_types = new Set(message.types.filter(type => this.layout?.types.includes(type) || this.hidden_types.has(type)));
        await this.update();
        return;
      case 'show_all':
        this.show_all = true;
        await this.update();
        return;
      case 'copy_mermaid':
        if (this.layout) {
          await vscode.env.clipboard.writeText(mermaid_text(this.layout));
          vscode.window.showInformationMessage(vscode.l10n.t('The graph is in the clipboard as Mermaid text.'));
        }
        return;
      case 'open_dependency_editor':
        await vscode.commands.executeCommand('obi.source.maintain-source-dependency', vscode.Uri.file(path.join(DirTool.get_local_source_dir(), this.center)));
        return;
    }
  }


  private dispose(): void {
    DependencyGraphView.current = undefined;
    this.panel.dispose();
    while (this.disposables.length)
      this.disposables.pop()?.dispose();
  }
}
