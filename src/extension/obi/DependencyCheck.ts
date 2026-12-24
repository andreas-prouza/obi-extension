// Wrong entries of dependency.json in the Problems view, with quick fixes (docs/features/done/dependency-check.md)

import * as vscode from 'vscode';
import * as fs from 'fs';
import * as path from 'path';
import { AppConfig } from '../config/AppConfig';
import { Workspace } from '../utilities/Workspace';
import { LocalSourceList } from '../utilities/LocalSourceList';
import { logger } from '../utilities/Logger';
import { debounce } from '../../shared/Debounce';
import { ExtensionSettings } from '../utilities/ExtensionSettings';
import {
  DependencyFinding, KeyLocation, TextRange, check_dependencies, finding_range, locate_dependency_json,
  missing_names, remove_entry, remove_sources, replace_source
} from './compile_list/modules/dependency_check';


type DependencyMap = Record<string, unknown>;


/** dependency.json as an object; undefined if it isn't one (JSON errors are shown by VS Code's JSON support) */
function parse(text: string): DependencyMap | undefined {
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed as DependencyMap : undefined;
  }
  catch {
    return undefined;
  }
}


/** Offset → position, without an open document */
function position_finder(text: string): (offset: number) => vscode.Position {
  const line_starts = [0];
  for (let i = 0; i < text.length; i++)
    if (text[i] === '\n')
      line_starts.push(i + 1);
  return offset => {
    let low = 0, high = line_starts.length - 1;
    while (low < high) {
      const mid = (low + high + 1) >> 1;
      if (line_starts[mid] <= offset) low = mid; else high = mid - 1;
    }
    return new vscode.Position(low, offset - line_starts[low]);
  };
}


export class DependencyCheck {

  /** `source` of the diagnostics */
  public static readonly SOURCE = 'OBI';

  private static collection: vscode.DiagnosticCollection | undefined;
  /** Findings of the last check, also when they are hidden (Filter diagnostics) */
  private static found = 0;
  private static readonly scheduled = debounce(() => {
    DependencyCheck.run().catch((e: unknown) => logger.warn(`Dependency check failed: ${e}`));
  }, 300);


  public static init(context: vscode.ExtensionContext): void {
    const collection = DependencyCheck.get_collection();
    context.subscriptions.push(
      collection,
      { dispose: () => { DependencyCheck.scheduled.cancel(); DependencyCheck.collection = undefined; } },
      // Sources created, renamed or deleted; also the first walk after the start
      LocalSourceList.on_loaded(() => DependencyCheck.schedule()),
      // Unsaved changes too, so a quick fix shows its result right away
      vscode.workspace.onDidChangeTextDocument(event => { if (DependencyCheck.is_dependency_file(event.document.uri)) DependencyCheck.schedule(); }),
      vscode.workspace.onDidCloseTextDocument(document => { if (DependencyCheck.is_dependency_file(document.uri)) DependencyCheck.schedule(); }),
      vscode.languages.registerCodeActionsProvider({ scheme: 'file', pattern: '**/*.json' }, new DependencyFixes(), { providedCodeActionKinds: [vscode.CodeActionKind.QuickFix] }),
      vscode.workspace.onDidChangeConfiguration(event => { if (event.affectsConfiguration(ExtensionSettings.DIAGNOSTICS_SHOW)) DependencyCheck.schedule(); }),
    );
  }


  /** Findings of the last check, also the hidden ones */
  public static found_count(): number {
    return DependencyCheck.found;
  }


  private static get_collection(): vscode.DiagnosticCollection {
    DependencyCheck.collection ??= vscode.languages.createDiagnosticCollection('obi-dependencies');
    return DependencyCheck.collection;
  }


  public static schedule(): void {
    DependencyCheck.scheduled();
  }


  /** Absolute path of dependency.json (setting dependency-list); undefined without a readable configuration */
  public static dependency_file(): string | undefined {
    try {
      const name = AppConfig.get_app_config().general['dependency-list'];
      return name ? path.resolve(Workspace.get_workspace(), name) : undefined;
    }
    catch {
      return undefined;
    }
  }


  public static is_dependency_file(uri: vscode.Uri): boolean {
    const file = DependencyCheck.dependency_file();
    return uri.scheme === 'file' && file !== undefined && path.resolve(uri.fsPath) === file;
  }


  /** The open document with unsaved changes, otherwise the file (a saved document may not have reloaded it yet); undefined if there is none */
  private static read_text(file: string): string | undefined {
    const document = vscode.workspace.textDocuments.find(doc => !doc.isClosed && doc.isDirty && DependencyCheck.is_dependency_file(doc.uri));
    if (document)
      return document.getText();
    try {
      return fs.readFileSync(file, 'utf8');
    }
    catch {
      return undefined;
    }
  }


  private static supported_types(): string[] {
    return AppConfig.get_app_config().general['supported-object-types'] ?? [];
  }


  /** Checks dependency.json and shows the findings in the Problems view */
  public static async run(): Promise<DependencyFinding[]> {
    const files = await LocalSourceList.get_source_files();
    const collection = DependencyCheck.get_collection();
    collection.clear();
    DependencyCheck.found = 0;

    const file = DependencyCheck.dependency_file();
    const text = file ? DependencyCheck.read_text(file) : undefined;
    const depends_on = text !== undefined ? parse(text) : undefined;
    if (!file || text === undefined || !depends_on)
      return [];

    const findings = check_dependencies(depends_on, files, DependencyCheck.supported_types());
    DependencyCheck.found = findings.length;
    // Hidden with Filter diagnostics: checked anyway (the count, the result of OBI: Check dependencies)
    if (DependencyCheck.hidden())
      return findings;
    const locations = locate_dependency_json(text) ?? [];
    const position = position_finder(text);
    const uri = vscode.Uri.file(file);
    const to_range = (range: TextRange | undefined) => range ? new vscode.Range(position(range.start), position(range.end)) : new vscode.Range(0, 0, 0, 1);

    collection.set(uri, findings.map(finding => {
      const diagnostic = new vscode.Diagnostic(to_range(finding_range(locations, finding)), DependencyCheck.message(finding),
        finding.severity === 'error' ? vscode.DiagnosticSeverity.Error : vscode.DiagnosticSeverity.Warning);
      diagnostic.source = DependencyCheck.SOURCE;
      diagnostic.code = finding.code;
      if (finding.cycle) {
        diagnostic.relatedInformation = [...new Set(finding.cycle.slice(1, -1))].flatMap(member => {
          const location = DependencyCheck.key_location(locations, member);
          return location ? [new vscode.DiagnosticRelatedInformation(new vscode.Location(uri, to_range(location.range)), vscode.l10n.t('Part of the cycle: {0}', member))] : [];
        });
      }
      return diagnostic;
    }));
    return findings;
  }


  private static key_location(locations: KeyLocation[], key: string): KeyLocation | undefined {
    return [...locations].reverse().find(location => location.key === key);
  }


  public static message(finding: DependencyFinding): string {
    switch (finding.code) {
      case 'missing-object':
      case 'missing-dependency':
        return finding.replacements.length === 1
          ? vscode.l10n.t('There is no source {0} in the source folder. Moved to {1}?', finding.name, finding.replacements[0])
          : vscode.l10n.t('There is no source {0} in the source folder.', finding.name);
      case 'case':
        return vscode.l10n.t('Upper/lower case differs from the source {0}: a change of the source would not find this entry.', finding.replacements.join(', '));
      case 'self':
        return vscode.l10n.t('{0} depends on itself.', finding.name);
      case 'duplicate':
        return vscode.l10n.t('{0} is listed more than once.', finding.name);
      case 'unsupported-type':
        return vscode.l10n.t('The type {0} is not in supported-object-types: OBI doesn\'t build this source.', finding.name.split('.').pop() ?? '');
      case 'cycle':
        return vscode.l10n.t('Dependency cycle: {0}', (finding.cycle ?? []).join(' → '));
    }
  }


  /** Command *OBI: Check dependencies*: walks the source folder again and shows the result */
  public static async check_command(): Promise<void> {
    await LocalSourceList.load_source_list();
    const findings = await DependencyCheck.run();
    const file = DependencyCheck.dependency_file();
    const name = file ? path.relative(Workspace.get_workspace(), file) : 'dependency.json';
    if (findings.length === 0) {
      vscode.window.showInformationMessage(vscode.l10n.t('{0} has no problems.', name));
      return;
    }
    if (DependencyCheck.hidden()) {
      await DependencyCheck.warn_hidden(vscode.l10n.t('{0} problems in {1}.', findings.length, name));
      return;
    }
    await vscode.commands.executeCommand('workbench.actions.view.problems');
    vscode.window.showWarningMessage(vscode.l10n.t('{0} problems in {1}: see the Problems view.', findings.length, name));
  }


  /** Hidden with Filter diagnostics: the Problems view doesn't have the findings */
  private static hidden(): boolean {
    return !ExtensionSettings.diagnostics_shown().has('dependencyCheck');
  }


  /** A warning about hidden findings: says so, and its button opens the filter instead of an empty Problems view */
  private static async warn_hidden(text: string): Promise<void> {
    const filter = vscode.l10n.t('Filter diagnostics');
    const choice = await vscode.window.showWarningMessage(`${text} ${vscode.l10n.t('The problems are hidden with Filter diagnostics.')}`, filter);
    if (choice === filter)
      await vscode.commands.executeCommand('obi.filterDiagnostics');
  }


  /** After Preview build: errors in dependency.json mean that dependents may be missing from the build list */
  public static async after_preview(): Promise<void> {
    const errors = (await DependencyCheck.run()).filter(finding => finding.severity === 'error');
    if (errors.length === 0)
      return;
    const file = DependencyCheck.dependency_file();
    const text = vscode.l10n.t('{0} has {1} errors: sources that depend on a changed source may be missing from the build list.', file ? path.relative(Workspace.get_workspace(), file) : 'dependency.json', errors.length);
    if (DependencyCheck.hidden()) {
      await DependencyCheck.warn_hidden(text);
      return;
    }
    const show = vscode.l10n.t('Show problems');
    const choice = await vscode.window.showWarningMessage(text, show);
    if (choice === show)
      await vscode.commands.executeCommand('workbench.actions.view.problems');
  }
}



/** Quick fixes for the findings in dependency.json: they change the document (with undo), saving is up to the user */
export class DependencyFixes implements vscode.CodeActionProvider {

  public async provideCodeActions(document: vscode.TextDocument, _range: vscode.Range, context: vscode.CodeActionContext): Promise<vscode.CodeAction[]> {

    const ours = context.diagnostics.filter(diagnostic => diagnostic.source === DependencyCheck.SOURCE && typeof diagnostic.code === 'string');
    if (ours.length === 0 || !DependencyCheck.is_dependency_file(document.uri))
      return [];

    const text = document.getText();
    const depends_on = parse(text);
    const locations = locate_dependency_json(text);
    if (!depends_on || !locations)
      return [];

    const findings = check_dependencies(depends_on, await LocalSourceList.get_source_files(), AppConfig.get_app_config().general['supported-object-types'] ?? []);
    const actions: vscode.CodeAction[] = [];
    const titles = new Set<string>();

    const add = (title: string, diagnostic: vscode.Diagnostic, fixed: DependencyMap, preferred = false) => {
      if (titles.has(title))
        return;
      titles.add(title);
      const action = new vscode.CodeAction(title, vscode.CodeActionKind.QuickFix);
      action.diagnostics = [diagnostic];
      action.isPreferred = preferred;
      action.edit = new vscode.WorkspaceEdit();
      // The same format as the dependency editor writes
      action.edit.replace(document.uri, new vscode.Range(document.positionAt(0), document.positionAt(text.length)),
        JSON.stringify(fixed, null, 2) + (text.endsWith('\n') ? '\n' : ''));
      actions.push(action);
    };

    for (const diagnostic of ours) {
      const finding = findings.find(f => {
        const range = finding_range(locations, f);
        return f.code === diagnostic.code && range !== undefined && diagnostic.range.isEqual(new vscode.Range(document.positionAt(range.start), document.positionAt(range.end)));
      });
      if (!finding)
        continue;

      for (const replacement of finding.replacements)
        add(vscode.l10n.t('Replace {0} with {1}', finding.name, replacement), diagnostic, replace_source(depends_on, finding.name, replacement), finding.replacements.length === 1);

      if (finding.code === 'missing-object')
        add(vscode.l10n.t('Remove {0} and every reference to it', finding.name), diagnostic, remove_sources(depends_on, [finding.name]));
      if (finding.index !== undefined && (finding.code === 'missing-dependency' || finding.code === 'self' || finding.code === 'duplicate'))
        add(vscode.l10n.t('Remove {0} from this list', finding.name), diagnostic, remove_entry(depends_on, finding.key, finding.index), finding.code !== 'missing-dependency');

      const missing = missing_names(findings);
      if ((finding.code === 'missing-object' || finding.code === 'missing-dependency') && missing.length > 1)
        add(vscode.l10n.t('Remove all {0} sources that don\'t exist', missing.length), diagnostic, remove_sources(depends_on, missing));
    }
    return actions;
  }
}
