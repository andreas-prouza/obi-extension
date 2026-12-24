// Copybooks a source includes that dependency.json lacks (docs/features/done/dependency-detection.md, phase 1)

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { minimatch } from 'minimatch';
import { AppConfig } from '../config/AppConfig';
import { Workspace } from '../utilities/Workspace';
import { DirTool } from '../utilities/DirTool';
import { LocalSourceList } from '../utilities/LocalSourceList';
import { OperationLock } from '../utilities/OperationLock';
import { logger } from '../utilities/Logger';
import { show_error } from '../utilities/Notify';
import { Constants } from '../../shared/Constants';
import { debounce, Debounced } from '../../shared/Debounce';
import { source_attr_and_type } from '../../shared/SourceName';
import { Dependencies, DependencyList } from './Dependency';
import { getSourceProperties } from './compile_list/modules/properties';
import { ExtensionSettings } from '../utilities/ExtensionSettings';
import {
  CopybookReference, DetectionSettings, SourceIndex, SourceProposals, detection_settings, ignore_key, incdir_folders,
  is_scanned, propose, resolve_copybook, scan_copybooks
} from './dependency_scan/copybooks';


/** `[source, dependency]` */
export type DependencyPair = [string, string];

/** Arguments of the internal command obi.dependency.apply-detected (quick fixes) */
export interface DetectedChanges {
  add?: DependencyPair[];
  remove?: DependencyPair[];
  ignore?: DependencyPair[];
}

const CODE_MISSING = 'not-in-dependencies';
const CODE_UNRESOLVED = 'copybook-not-found';
/** How many sources are read at the same time */
const READ_CONCURRENCY = 16;

interface PickItem extends vscode.QuickPickItem {
  change?: { kind: 'add' | 'remove'; pair: DependencyPair };
}


function is_pairs(value: unknown): value is DependencyPair[] {
  return Array.isArray(value) && value.every(pair => Array.isArray(pair) && pair.length === 2 && pair.every(part => typeof part === 'string' && part.length > 0));
}


export class DependencyDetection {

  public static readonly SOURCE = 'OBI';

  private static collection: vscode.DiagnosticCollection | undefined;
  private static readonly pending = new Map<string, Debounced>();
  /** Proposals of the last check of each open document, for its quick fixes */
  private static readonly shown = new Map<string, SourceProposals>();
  private static index: { files: ReadonlySet<string>; index: SourceIndex } | undefined;


  public static init(context: vscode.ExtensionContext): void {
    const collection = DependencyDetection.get_collection();
    context.subscriptions.push(
      collection,
      { dispose: () => {
        DependencyDetection.pending.forEach(run => run.cancel());
        DependencyDetection.pending.clear();
        DependencyDetection.shown.clear();
        DependencyDetection.collection = undefined;
      } },
      vscode.workspace.onDidOpenTextDocument(document => DependencyDetection.schedule(document)),
      vscode.workspace.onDidChangeTextDocument(event => DependencyDetection.schedule(event.document)),
      vscode.workspace.onDidCloseTextDocument(document => {
        DependencyDetection.pending.get(document.uri.toString())?.cancel();
        DependencyDetection.pending.delete(document.uri.toString());
        DependencyDetection.shown.delete(document.uri.toString());
        DependencyDetection.get_collection().delete(document.uri);
      }),
      // Sources created or deleted change what a reference stands for
      LocalSourceList.on_loaded(() => DependencyDetection.refresh_open()),
      vscode.languages.registerCodeActionsProvider({ scheme: 'file' }, new DetectionFixes(), { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
      vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration(ExtensionSettings.DIAGNOSTICS_SHOW)) DependencyDetection.refresh_open(); }),
    );
  }


  /** Findings in the open sources, also the hidden ones (Filter diagnostics) */
  public static found_count(): number {
    let found = 0;
    for (const proposals of DependencyDetection.shown.values())
      found += proposals.additions.length + proposals.unresolved.length;
    return found;
  }


  private static get_collection(): vscode.DiagnosticCollection {
    DependencyDetection.collection ??= vscode.languages.createDiagnosticCollection('obi-dependency-detection');
    return DependencyDetection.collection;
  }


  /** The open sources again, e.g. after dependency.json or dependency-detect.toml changed */
  public static refresh_open(): void {
    for (const document of vscode.workspace.textDocuments)
      DependencyDetection.schedule(document);
  }


  private static schedule(document: vscode.TextDocument): void {
    if (document.uri.scheme !== 'file' || document.isClosed)
      return;
    const key = document.uri.toString();
    let run = DependencyDetection.pending.get(key);
    if (!run) {
      run = debounce(() => {
        DependencyDetection.pending.delete(key);
        DependencyDetection.check_document(document).catch((e: unknown) => logger.debug(`Dependency detection of ${document.uri.fsPath}: ${e}`));
      }, 500);
      DependencyDetection.pending.set(key, run);
    }
    run();
  }


  /** The source of a file, if it's one that is scanned; undefined without a valid project */
  private static scanned_source(uri: vscode.Uri): string | undefined {
    try {
      const source = DirTool.to_obi_source(uri.fsPath);
      return source && is_scanned(source) ? source : undefined;
    }
    catch {
      return undefined;
    }
  }


  public static settings(): DetectionSettings {
    const file = path.join(Workspace.get_workspace(), Constants.DEPENDENCY_DETECT_FILE);
    return detection_settings(DirTool.file_exists(file) ? DirTool.get_toml(file) : undefined);
  }


  private static excluded(source: string, settings: DetectionSettings): boolean {
    return settings.exclude_sources.some(glob => minimatch(source, glob, { nocase: true, dot: true }));
  }


  private static async source_index(): Promise<SourceIndex> {
    const files = await LocalSourceList.get_source_files();
    if (DependencyDetection.index?.files !== files)
      DependencyDetection.index = { files, index: new SourceIndex(files) };
    return DependencyDetection.index.index;
  }


  /** INCDIR of the source (INCDIR_RPGLE or INCDIR_SQLRPGLE, with the settings of the source), as folders of the source folder */
  private static include_folders(source: string): string[] {
    try {
      const properties = getSourceProperties(AppConfig.get_app_config(), source) as Record<string, unknown>;
      const variable = source_attr_and_type(source).attr === 'sqlrpgle' ? 'INCDIR_SQLRPGLE' : 'INCDIR_RPGLE';
      return incdir_folders(properties[variable], DirTool.get_local_source_dir_relative());
    }
    catch (e: unknown) {
      logger.debug(`INCDIR of ${source}: ${e}`);
      return [];
    }
  }


  private static proposals(source: string, text: string, index: SourceIndex, dependencies: Dependencies, settings: DetectionSettings): SourceProposals {
    const folders = DependencyDetection.include_folders(source);
    const list = Array.isArray(dependencies[source]) ? dependencies[source].filter(entry => typeof entry === 'string') : [];
    return propose(source, scan_copybooks(text), reference => resolve_copybook(reference, source, index, folders), list, settings.ignore);
  }


  /** Diagnostics of an open source: references whose copybook isn't in its dependencies */
  public static async check_document(document: vscode.TextDocument): Promise<void> {
    const source = DependencyDetection.scanned_source(document.uri);
    const collection = DependencyDetection.get_collection();
    const key = document.uri.toString();
    const settings = source ? DependencyDetection.settings() : undefined;
    if (!source || !settings || DependencyDetection.excluded(source, settings)) {
      collection.delete(document.uri);
      DependencyDetection.shown.delete(key);
      return;
    }

    const proposals = DependencyDetection.proposals(source, document.getText(), await DependencyDetection.source_index(), await DependencyList.get_dependencies(), settings);
    if (document.isClosed)
      return;
    DependencyDetection.shown.set(key, proposals);

    const range = (reference: CopybookReference) => new vscode.Range(reference.line, reference.column, reference.line, reference.column + reference.length);
    const diagnostics = proposals.additions.map(addition => {
      const message = addition.candidates.length === 1
        ? vscode.l10n.t('{0} is not in the dependencies of this source (dependency.json): a change of it doesn\'t build this source again.', addition.candidates[0])
        : vscode.l10n.t('{0} is one of {1}, and none of them is in the dependencies of this source (dependency.json).', addition.reference.name, addition.candidates.join(', '));
      const diagnostic = new vscode.Diagnostic(range(addition.reference), message, vscode.DiagnosticSeverity.Information);
      diagnostic.source = DependencyDetection.SOURCE;
      diagnostic.code = CODE_MISSING;
      return diagnostic;
    });
    for (const reference of proposals.unresolved) {
      const diagnostic = new vscode.Diagnostic(range(reference), vscode.l10n.t('OBI finds no source for {0} in the source folder.', reference.name), vscode.DiagnosticSeverity.Hint);
      diagnostic.source = DependencyDetection.SOURCE;
      diagnostic.code = CODE_UNRESOLVED;
      diagnostics.push(diagnostic);
    }
    // Hidden with Filter diagnostics: still counted, without quick fixes (they belong to the diagnostics)
    collection.set(document.uri, ExtensionSettings.diagnostics_shown().has('dependencyDetection') ? diagnostics : []);
  }


  /** Quick fixes of an open source */
  public static fixes(document: vscode.TextDocument, diagnostics: readonly vscode.Diagnostic[]): vscode.CodeAction[] {
    const proposals = DependencyDetection.shown.get(document.uri.toString());
    if (!proposals)
      return [];
    const actions: vscode.CodeAction[] = [];
    for (const diagnostic of diagnostics) {
      if (diagnostic.source !== DependencyDetection.SOURCE || diagnostic.code !== CODE_MISSING)
        continue;
      const addition = proposals.additions.find(a => a.reference.line === diagnostic.range.start.line && a.reference.column === diagnostic.range.start.character);
      if (!addition)
        continue;
      const action = (title: string, changes: DetectedChanges, preferred = false) => {
        const fix = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
        fix.diagnostics = [diagnostic];
        fix.isPreferred = preferred;
        fix.command = { command: 'obi.dependency.apply-detected', title, arguments: [changes] };
        actions.push(fix);
      };
      for (const candidate of addition.candidates)
        action(vscode.l10n.t('Add {0} to dependency.json', candidate), { add: [[proposals.source, candidate]] }, addition.candidates.length === 1);
      action(vscode.l10n.t('Don\'t propose {0} for this source again', addition.reference.name),
        { ignore: addition.candidates.map((candidate): DependencyPair => [proposals.source, candidate]) });
    }
    return actions;
  }


  /** Writes the picked changes: dependency.json and the rejected proposals in dependency-detect.toml */
  public static async apply(changes: DetectedChanges): Promise<boolean> {
    const add = is_pairs(changes?.add) ? changes.add : [];
    const remove = is_pairs(changes?.remove) ? changes.remove : [];
    const ignore = is_pairs(changes?.ignore) ? changes.ignore : [];

    const done = await OperationLock.run('Update dependencies', async () => {
      try {
        if (add.length > 0 || remove.length > 0) {
          const file = path.join(Workspace.get_workspace(), AppConfig.get_app_config().general['dependency-list']);
          const current: unknown = DirTool.file_exists(file) ? DirTool.read_json_strict(file) : {};
          const updated: Dependencies = {};
          for (const [key, list] of Object.entries(typeof current === 'object' && current !== null ? current : {}))
            updated[key] = Array.isArray(list) ? [...list] : list;
          for (const [source, dependency] of add) {
            updated[source] ??= [];
            if (!updated[source].includes(dependency))
              updated[source].push(dependency);
          }
          for (const [source, dependency] of remove) {
            if (Array.isArray(updated[source]))
              updated[source] = updated[source].filter(entry => entry !== dependency);
          }
          if (!DirTool.file_exists(file))
            DirTool.write_json(file, {});
          DependencyList.save_dependency_list(updated);
        }

        if (ignore.length > 0) {
          const file = path.join(Workspace.get_workspace(), Constants.DEPENDENCY_DETECT_FILE);
          const toml = (DirTool.file_exists(file) ? DirTool.read_toml_strict(file) : {}) as Record<string, unknown>;
          const entries = Array.isArray(toml['ignore']) ? toml['ignore'].filter((entry): entry is string => typeof entry === 'string') : [];
          for (const [source, dependency] of ignore) {
            if (!entries.includes(ignore_key(source, dependency)))
              entries.push(ignore_key(source, dependency));
          }
          DirTool.write_toml(file, { ...toml, ignore: entries });
        }
        return true;
      }
      catch (e: unknown) {
        DirTool.show_save_error(e);
        return false;
      }
    });
    DependencyDetection.refresh_open();
    return done === true;
  }


  /**
   * Command *OBI: Detect dependencies*. `scopes`: sources or folders relative to the source folder ('' = all);
   * undefined: the source of the active editor or all, as the user picks.
   */
  public static async detect_command(scopes?: string[]): Promise<void> {

    if (scopes === undefined) {
      const active = vscode.window.activeTextEditor?.document.uri;
      const source = active ? DependencyDetection.scanned_source(active) : undefined;
      scopes = [''];
      if (source) {
        const this_source = vscode.l10n.t('This source: {0}', source);
        const choice = await vscode.window.showQuickPick([this_source, vscode.l10n.t('All sources')], { placeHolder: vscode.l10n.t('Detect dependencies in') });
        if (choice === undefined)
          return;
        scopes = choice === this_source ? [source] : [''];
      }
    }

    const settings = DependencyDetection.settings();
    const in_scope = (file: string) => scopes.some(scope => scope === '' || file === scope || file.startsWith(`${scope}/`));
    const sources = [...await LocalSourceList.get_source_files()]
      .filter(file => is_scanned(file) && in_scope(file) && !DependencyDetection.excluded(file, settings))
      .sort();
    if (sources.length === 0) {
      vscode.window.showInformationMessage(vscode.l10n.t('There are no RPG sources to check here.'));
      return;
    }

    const found = await OperationLock.run('Detect dependencies', async token => await vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t('Detecting dependencies…'), cancellable: true },
      (progress, progress_token) => DependencyDetection.scan(sources, settings, progress, [token, progress_token])));
    if (found === undefined)
      return;

    const with_changes = found.filter(p => p.additions.length > 0 || p.not_found.length > 0);
    if (with_changes.length === 0) {
      vscode.window.showInformationMessage(vscode.l10n.t('{0} sources checked: dependency.json has every copybook they include.', sources.length));
      return;
    }
    await DependencyDetection.pick(with_changes, sources.length);
  }


  private static async scan(sources: string[], settings: DetectionSettings, progress: vscode.Progress<{ message?: string; increment?: number }>,
    tokens: vscode.CancellationToken[]): Promise<SourceProposals[] | undefined> {

    const index = await DependencyDetection.source_index();
    const dependencies = await DependencyList.get_dependencies();
    const source_dir = DirTool.get_local_source_dir();
    const open = new Map(vscode.workspace.textDocuments.filter(doc => doc.isDirty).map(doc => [path.resolve(doc.uri.fsPath), doc.getText()]));
    const results: SourceProposals[] = [];
    let next = 0;
    let done = 0;

    const worker = async () => {
      while (next < sources.length && !tokens.some(token => token.isCancellationRequested)) {
        const source = sources[next++];
        const file = path.resolve(source_dir, source);
        try {
          const text = open.get(file) ?? await fs.promises.readFile(file, 'utf8');
          results.push(DependencyDetection.proposals(source, text, index, dependencies, settings));
        }
        catch (e: unknown) {
          logger.warn(`Dependency detection: ${source} not read: ${e}`);
        }
        done++;
        progress.report({ message: `${done}/${sources.length}`, increment: 100 / sources.length });
      }
    };
    await Promise.all(Array.from({ length: Math.min(READ_CONCURRENCY, sources.length) }, worker));
    if (tokens.some(token => token.isCancellationRequested))
      return undefined;
    return results.sort((a, b) => a.source.localeCompare(b.source));
  }


  /** The proposals as a list to pick from, grouped by source; Apply writes the picked ones */
  private static async pick(proposals: SourceProposals[], checked: number): Promise<void> {

    const ignore_button: vscode.QuickInputButton = { iconPath: new vscode.ThemeIcon('eye-closed'), tooltip: vscode.l10n.t('Don\'t propose this again') };
    const items: PickItem[] = [];
    for (const proposal of proposals) {
      items.push({ label: proposal.source, kind: vscode.QuickPickItemKind.Separator });
      for (const addition of proposal.additions) {
        const line = vscode.l10n.t('line {0}: {1}', addition.reference.line + 1, addition.reference.text);
        for (const candidate of addition.candidates) {
          items.push({
            label: `$(add) ${candidate}`,
            description: addition.candidates.length === 1 ? line : vscode.l10n.t('one of {0} matches, {1}', addition.candidates.length, line),
            picked: addition.candidates.length === 1,
            buttons: [ignore_button],
            change: { kind: 'add', pair: [proposal.source, candidate] },
          });
        }
      }
      for (const dependency of proposal.not_found) {
        items.push({
          label: `$(remove) ${dependency}`,
          description: vscode.l10n.t('in dependency.json, not found in the source'),
          picked: false,
          buttons: [ignore_button],
          change: { kind: 'remove', pair: [proposal.source, dependency] },
        });
      }
    }

    const quick_pick = vscode.window.createQuickPick<PickItem>();
    quick_pick.title = vscode.l10n.t('Dependencies found in {0} sources', checked);
    quick_pick.placeholder = vscode.l10n.t('Pick the changes for dependency.json');
    quick_pick.canSelectMany = true;
    quick_pick.matchOnDescription = true;
    quick_pick.ignoreFocusOut = true;
    quick_pick.items = items;
    quick_pick.selectedItems = items.filter(item => item.picked);

    const accepted = await new Promise<readonly PickItem[] | undefined>(resolve => {
      quick_pick.onDidTriggerItemButton(async event => {
        const change = event.item.change;
        if (!change)
          return;
        const selected = quick_pick.selectedItems;
        if (await DependencyDetection.apply({ ignore: [change.pair] })) {
          quick_pick.items = quick_pick.items.filter(item => item !== event.item);
          quick_pick.selectedItems = selected.filter(item => item !== event.item);
        }
      });
      quick_pick.onDidAccept(() => { resolve(quick_pick.selectedItems); quick_pick.hide(); });
      quick_pick.onDidHide(() => resolve(undefined));
      quick_pick.show();
    });
    quick_pick.dispose();
    if (!accepted || accepted.length === 0)
      return;

    const add = accepted.flatMap(item => item.change?.kind === 'add' ? [item.change.pair] : []);
    const remove = accepted.flatMap(item => item.change?.kind === 'remove' ? [item.change.pair] : []);
    if (await DependencyDetection.apply({ add, remove }))
      vscode.window.showInformationMessage(vscode.l10n.t('dependency.json: {0} added, {1} removed.', add.length, remove.length));
  }
}



class DetectionFixes implements vscode.CodeActionProvider {
  public provideCodeActions(document: vscode.TextDocument, _range: vscode.Range, context: vscode.CodeActionContext): vscode.CodeAction[] {
    try {
      return DependencyDetection.fixes(document, context.diagnostics);
    }
    catch (e: unknown) {
      show_error(vscode.l10n.t('Detecting dependencies failed'), e);
      return [];
    }
  }
}
