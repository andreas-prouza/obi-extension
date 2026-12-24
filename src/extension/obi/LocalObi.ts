import * as vscode from 'vscode';
import * as path from 'path';
import { UserCancelledError } from '../../shared/Errors';
import { assert_valid_source_path } from '../../shared/ShellQuote';
import { AppConfig } from '../config/AppConfig';
import { DirTool } from '../utilities/DirTool';
import { logger } from '../utilities/Logger';
import { require_trust } from '../utilities/Trust';


/** The local OBI (Python backend) of `local-obi-dir`: where it is and how it is called */
export class LocalObi {

  /** Checks local-obi-dir and shows what is wrong; returns the message ('' if everything is fine) */
  public static check_local_obi(): string {

    const config = AppConfig.get_app_config();
    let error_messages: string = '';

    if (config.general['local-obi-dir'] && !DirTool.dir_exists(config.general['local-obi-dir']))
      error_messages = vscode.l10n.t('Config error: local OBI location \'{0}\' does not exist', config.general['local-obi-dir']);

    if (config.general['local-obi-dir'] && DirTool.dir_exists(config.general['local-obi-dir']) && !LocalObi.get_local_obi_python_path())
      error_messages = vscode.l10n.t('Local OBI error: the virtual environment is missing in \'{0}\'. Have you run the setup script?', config.general['local-obi-dir']);

    if (error_messages.length > 0)
      vscode.window.showErrorMessage(error_messages);

    return error_messages;
  }


  public static without_local_obi(): boolean {
    return LocalObi.get_local_obi_python_path() == undefined;
  }


  /**
   * local-obi-dir with environment variables resolved (e.g. %UserProfile%, $HOME).
   * Local programs run without a shell, so nothing else would expand them.
   */
  public static get_local_obi_dir(): string | undefined {

    const config = AppConfig.get_app_config();

    if (!config.general['local-obi-dir'])
      return undefined;

    return DirTool.resolve_env_in_path(config.general['local-obi-dir']);
  }


  public static get_local_obi_python_path(): string | undefined {

    const local_obi_dir = LocalObi.get_local_obi_dir();

    if (!local_obi_dir)
      return undefined;

    let venv_bin = path.join('venv', 'bin', 'python');
    if (process.platform == 'win32')
      venv_bin = path.join('venv', 'Scripts', 'python.exe');

    const local_obi_python: string = path.join(local_obi_dir, venv_bin);

    logger.info(`Check OBI path ${local_obi_python}: ${DirTool.file_exists(local_obi_python)}`);
    if (!DirTool.file_exists(local_obi_python))
      return undefined;

    return local_obi_python;
  }


  /** Python of the local OBI (venv) */
  public static local_obi_python(): string {
    // local-obi-dir comes from the (committed) project configuration: a program from the workspace
    if (!require_trust(vscode.l10n.t('Running the local OBI')))
      throw new UserCancelledError('Workspace not trusted');
    const python = LocalObi.get_local_obi_python_path();
    if (!python)
      throw new Error('Local OBI not found (local-obi-dir with venv)');
    return python;
  }


  /** Arguments for the local OBI's main.py. Passed without a shell; the source is still validated. */
  public static local_obi_args(config: AppConfig, action: string, source?: string, extra: string[] = []): string[] {
    const local_obi_dir = config.general['local-obi-dir'] ? DirTool.resolve_env_in_path(config.general['local-obi-dir']) : '';
    const args = ['-X', 'utf8', path.join(local_obi_dir, 'main.py'), '-a', action, '-p', '.'];
    if (source) {
      assert_valid_source_path(source);
      args.push(`--source=${source}`);
    }
    return [...args, ...extra];
  }
}
