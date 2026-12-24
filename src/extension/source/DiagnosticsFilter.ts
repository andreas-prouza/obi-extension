// obi.filterDiagnostics: what OBI shows in the Problems view and the editor, as a checkbox list (setting obi.diagnostics.show)

import * as vscode from 'vscode';
import { CompileDiagnostics } from './CompileDiagnostics';
import { DependencyCheck } from '../obi/DependencyCheck';
import { DependencyDetection } from '../obi/DependencyDetection';
import { ExtensionSettings } from '../utilities/ExtensionSettings';
import { DiagnosticKind, SEVERITY_LEVELS, SeverityLevel } from '../../shared/DiagnosticFilter';


type Item = vscode.QuickPickItem & { diagnostic?: DiagnosticKind };


/** The compile messages by severity and the dependency findings, each with the number found (also the hidden ones) */
export async function choose_diagnostics(): Promise<void> {
  const shown = ExtensionSettings.diagnostics_shown();
  const loaded = CompileDiagnostics.loaded_counts();

  const severities: Record<SeverityLevel, [string, string]> = {
    information: [vscode.l10n.t('Information'), '00–09'],
    warning: [vscode.l10n.t('Warning'), '10–19'],
    error: [vscode.l10n.t('Error'), '20–29'],
    severe: [vscode.l10n.t('Severe error'), '30–39'],
    terminal: [vscode.l10n.t('Terminal error'), '40–99'],
  };
  const items: Item[] = [
    { label: vscode.l10n.t('Compile messages'), kind: vscode.QuickPickItemKind.Separator },
    ...SEVERITY_LEVELS.map(level => ({
      diagnostic: level,
      label: severities[level][0],
      description: vscode.l10n.t('Severity {0} · {1} loaded', severities[level][1], loaded.get(level) ?? 0),
      picked: shown.has(level),
    })),
    { label: vscode.l10n.t('Dependencies'), kind: vscode.QuickPickItemKind.Separator },
    {
      diagnostic: 'dependencyDetection',
      label: vscode.l10n.t('Dependency detection'),
      description: vscode.l10n.t('Copybooks of open sources missing in dependency.json · {0} found', DependencyDetection.found_count()),
      picked: shown.has('dependencyDetection'),
    },
    {
      diagnostic: 'dependencyCheck',
      label: vscode.l10n.t('Dependency check'),
      description: vscode.l10n.t('Wrong entries in dependency.json · {0} found', DependencyCheck.found_count()),
      picked: shown.has('dependencyCheck'),
    },
  ];

  const picked = await vscode.window.showQuickPick(items, {
    canPickMany: true,
    title: vscode.l10n.t('Diagnostics to show'),
    placeHolder: vscode.l10n.t('Check what is shown in the Problems view and in the editor'),
  });
  if (!picked)
    return;
  await ExtensionSettings.set_diagnostics_shown(new Set(picked.flatMap(item => item.diagnostic ? [item.diagnostic] : [])));
  // The listeners of the setting do the same; the compile messages follow at once
  CompileDiagnostics.show_all();
  DependencyCheck.schedule();
  DependencyDetection.refresh_open();
}
