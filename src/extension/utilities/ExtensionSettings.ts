import * as vscode from 'vscode';
import { current_folder } from './ObiFolder';


export type RevealMode = 'onStart' | 'onError' | 'never';


/**
 * The VS Code settings of OBI (contributes.configuration). They hold personal preferences:
 * what the Python OBI or the team needs belongs into the OBI configuration files.
 */
export class ExtensionSettings {

  /** Fires when a setting of OBI changes */
  public static on_did_change(listener: () => void): vscode.Disposable {
    return vscode.workspace.onDidChangeConfiguration(event => {
      if (event.affectsConfiguration('obi'))
        listener();
    });
  }


  private static resource(): vscode.Uri | undefined {
    return current_folder()?.uri;
  }


  public static log_write_files(): boolean {
    return vscode.workspace.getConfiguration('obi').get<boolean>('log.writeFiles', true);
  }


  public static log_max_file_size_mb(): number {
    return Math.max(1, vscode.workspace.getConfiguration('obi').get<number>('log.maxFileSizeMB', 5));
  }


  public static build_reveal_output(): RevealMode {
    const mode = vscode.workspace.getConfiguration('obi').get<string>('build.revealOutput', 'onError');
    return mode === 'onStart' || mode === 'never' ? mode : 'onError';
  }


  public static build_confirm_run(): boolean {
    return vscode.workspace.getConfiguration('obi', ExtensionSettings.resource()).get<boolean>('build.confirmRun', true);
  }


  /** Before a build of a list whose configuration changed: update its commands (docs/features/done/build-list-refresh-commands.md) */
  public static build_refresh_commands(): 'ask' | 'always' | 'never' {
    const mode = vscode.workspace.getConfiguration('obi', ExtensionSettings.resource()).get<string>('build.refreshCommands', 'ask');
    return mode === 'always' || mode === 'never' ? mode : 'ask';
  }


  /** git pull of the local OBI backend (local-obi-dir) when VS Code starts */
  public static backend_auto_update_local(): boolean {
    return vscode.workspace.getConfiguration('obi').get<boolean>('backend.autoUpdateLocal', true);
  }


  /** git pull of the OBI backend on the IBM i (remote-obi-dir), once per session before its first use */
  public static backend_auto_update_remote(): boolean {
    return vscode.workspace.getConfiguration('obi').get<boolean>('backend.autoUpdateRemote', false);
  }


  /** Build state of the sources in the Explorer and the Source filters (docs/features/done/explorer-build-decorations.md) */
  public static decorations_enabled(): boolean {
    return vscode.workspace.getConfiguration('obi').get<boolean>('decorations.enabled', true);
  }


  /** Dependencies and last build on line 1 of a source (docs/features/done/source-codelens.md) */
  public static code_lens_enabled(): boolean {
    return vscode.workspace.getConfiguration('obi').get<boolean>('codeLens.enabled', true);
  }


  /** OBI tools for AI assistants (docs/features/done/language-model-tools.md) */
  public static ai_tools_enabled(): boolean {
    return vscode.workspace.getConfiguration('obi').get<boolean>('ai.tools.enabled', true);
  }


  public static status_bar_enabled(): boolean {
    return vscode.workspace.getConfiguration('obi').get<boolean>('statusBar.enabled', true);
  }


  /** Base branch of "Add sources changed on this branch" (build packages); '' = detect it */
  public static build_packages_base_branch(): string {
    return (vscode.workspace.getConfiguration('obi', ExtensionSettings.resource()).get<string>('buildPackages.baseBranch', '') ?? '').trim();
  }


  public static build_history_max_builds(): number {
    return vscode.workspace.getConfiguration('obi', ExtensionSettings.resource()).get<number>('buildHistory.maxBuilds', 100);
  }


  public static build_history_max_age_days(): number {
    return vscode.workspace.getConfiguration('obi', ExtensionSettings.resource()).get<number>('buildHistory.maxAgeDays', 0);
  }


  /** True if the user set a limit for the build history (the default alone doesn't delete anything without asking) */
  public static build_history_limit_configured(): boolean {
    const config = vscode.workspace.getConfiguration('obi', ExtensionSettings.resource());
    return ['buildHistory.maxBuilds', 'buildHistory.maxAgeDays'].some(key => {
      const values = config.inspect(key);
      return values?.globalValue !== undefined || values?.workspaceValue !== undefined || values?.workspaceFolderValue !== undefined;
    });
  }
}
