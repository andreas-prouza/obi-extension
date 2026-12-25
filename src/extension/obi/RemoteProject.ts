import * as vscode from 'vscode';
import * as path from 'path';
import { Constants } from '../../shared/Constants';
import { get_error_message, UserCancelledError } from '../../shared/Errors';
import { AppConfig } from '../config/AppConfig';
import { DirTool } from '../utilities/DirTool';
import { logger } from '../utilities/Logger';
import { show_error } from '../utilities/Notify';
import { OperationLock } from '../utilities/OperationLock';
import { SSH_Tasks } from '../utilities/SSH_Tasks';
import { Workspace } from '../utilities/Workspace';


/** The project folder and the OBI on the IBM i: checks before a build, and the transfer of the project */
export class RemoteProject {

  public static async get_remote_obi_python_path(): Promise<string | undefined> {

    const config = AppConfig.get_app_config();

    if (!config.general['remote-obi-dir'])
      return undefined;

    return `${await SSH_Tasks.get_remote_obi_dir()}/${Constants.REMOTE_OBI_PYTHON_PATH}`;
  }


  public static async check_remote(): Promise<boolean> {

    if (! await RemoteProject.check_remote_basics()) {
      // First transfer: never asks, only the minimum (sources follow with each build), nothing is deleted.
      // Without a successful transfer the build can't run on the IBM i
      return await RemoteProject.transfer_minimum_first();
    }

    return true;
  }


  public static async check_remote_pase(): Promise<boolean> {

    let check: boolean;

    check = await RemoteProject.check_remote_home_dir();
    if (!check)
      return false;

    const bashrc = `${await SSH_Tasks.get_remote_home()}/.bashrc`;
    check = await SSH_Tasks.check_remote_paths([bashrc]);
    if (check)
      return true;

    const create = vscode.l10n.t('Create');
    const answer = await vscode.window.showWarningMessage(vscode.l10n.t('Missing {0}. Create it with the PATH to the open source packages (/QOpenSys/pkgs/bin)?', bashrc), { modal: true }, create);
    if (answer === create) {
      try {
        await SSH_Tasks.executeCommand(`echo 'export PATH="/QOpenSys/pkgs/bin:$PATH"' >> "$HOME/.bashrc"`);
      }
      catch (e: unknown) {
        show_error(vscode.l10n.t('Creating {0} failed', bashrc), e);
        return false;
      }
      vscode.window.showInformationMessage(vscode.l10n.t('{0} created.', bashrc));
      return true;
    }

    return false;

  }


  public static async check_remote_home_dir(): Promise<boolean> {

    let check: boolean;

    const home = await SSH_Tasks.get_remote_home();
    check = await SSH_Tasks.check_remote_paths([home]);
    if (check)
      return true;

    const create = vscode.l10n.t('Create');
    const answer = await vscode.window.showWarningMessage(vscode.l10n.t('Missing home directory {0}. Create it?', home), { modal: true }, create);
    if (answer === create) {
      try {
        await SSH_Tasks.executeCommand(`mkdir -p "$HOME/.ssh" && chmod 755 "$HOME" && chmod 700 "$HOME/.ssh" && echo 'export PATH="/QOpenSys/pkgs/bin:$PATH"' >> "$HOME/.bashrc"`);
      }
      catch (e: unknown) {
        if (!get_error_message(e).includes('No such file or directory')) {
          show_error(vscode.l10n.t('Creating the home directory failed'), e);
          return false;
        }
        logger.warn(get_error_message(e));
      }
      vscode.window.showInformationMessage(vscode.l10n.t('Home directory created.'));
      return true;
    }

    return false;
  }


  public static async check_remote_basics(): Promise<boolean> {

    const config = AppConfig.get_app_config();
    const remote_base_dir: string | undefined = config.general['remote-base-dir'];
    const remote_obi_dir: string | undefined = config.general['remote-obi-dir'];
    const remote_obi_python: string = `${config.general['remote-obi-dir']}/${Constants.REMOTE_OBI_PYTHON_PATH}`;

    let check: boolean;

    if (!remote_base_dir || !remote_obi_dir)
      throw Error(`Missing 'remote_base_dir' or 'remote_obi_dir'`);

    if (!config.general['source-dir'])
      return false;

    check = await SSH_Tasks.check_remote_paths([
      `${remote_base_dir}/${config.general['source-dir']}`,
      `${remote_base_dir}/${Constants.OBI_APP_CONFIG_FILE}`,
      remote_obi_python
    ]);
    if (!check)
      return false;

    return true;

  }


  /** Transfers the project to the IBM i (after confirmation). Returns true if the transfer was done successfully. */
  public static async transfer_project_folder(silent: boolean | undefined): Promise<boolean> {
    return (await OperationLock.run('Transfer', () => RemoteProject.do_transfer_project_folder(silent))) ?? false;
  }


  /** Without lock: also used during a build (check_remote). */
  public static async do_transfer_project_folder(silent: boolean | undefined): Promise<boolean> {

    try {
      return await RemoteProject.process_transfer_project_folder(silent);
    }
    catch (e: unknown) {
      show_error(vscode.l10n.t('Transfer to the IBM i failed'), e);
      return false;
    }
  }


  public static async process_transfer_project_folder(silent: boolean | undefined): Promise<boolean> {

    const config = AppConfig.get_app_config();

    if (!config.general['remote-base-dir'])
      throw Error(`Config attribute 'config.general.remote_base_dir' missing`);

    const local_dir: string = Workspace.get_workspace();
    const remote_dir: string = config.general['remote-base-dir'];

    if (!silent) {
      const minimum = vscode.l10n.t('Only minimum');
      const all = vscode.l10n.t('Transfer all');
      const answer = await vscode.window.showWarningMessage(
        vscode.l10n.t('Transfer the project to the IBM i?'),
        { modal: true, detail: vscode.l10n.t('The remote folder \'{0}\' will be deleted and uploaded again.\n\n"{1}" uploads the configuration only, "{2}" the whole project (this can take several minutes).', remote_dir, minimum, all) },
        minimum, all);

      switch (answer) {

        case undefined:
          throw new UserCancelledError('Transfer cancelled by user');

        case minimum:
          //Transfer minimum setup;
          await RemoteProject.transfer_minimum_now(local_dir, remote_dir);
          return true;

        case all:
          await RemoteProject.transfer_all_now(local_dir, remote_dir);
          return true;
      }
    }

    return false;
  }


  /**
   * First transfer during a build (no OBI project on the IBM i): uploads `.obi/etc` and the build output folder,
   * without a question and without deleting the remote folder. Returns true if it worked.
   */
  public static async transfer_minimum_first(): Promise<boolean> {
    try {
      const config = AppConfig.get_app_config();
      if (!config.general['remote-base-dir'])
        throw Error(`Config attribute 'config.general.remote_base_dir' missing`);
      const local_dir = Workspace.get_workspace();
      const remote_dir = config.general['remote-base-dir'];

      vscode.window.showInformationMessage(vscode.l10n.t('No OBI project on the IBM i yet: the configuration is transferred first.'));
      logger.info(`First transfer of ${local_dir}/.obi/etc and ${Constants.BUILD_OUTPUT_DIR} to ${remote_dir}`);
      await RemoteProject.transfer_minimum(local_dir, remote_dir);
      return true;
    }
    catch (e: unknown) {
      show_error(vscode.l10n.t('Transfer to the IBM i failed'), e);
      return false;
    }
  }


  private static async transfer_all_now(local_dir: string, remote_dir: string) {
    vscode.window.showInformationMessage(vscode.l10n.t('Start transfer'));

    // cleanup_directory shows the reason itself
    if (!await SSH_Tasks.cleanup_directory())
      throw Error('Cleanup of remote directory failed!');

    logger.info(`Transfer local dir ${local_dir} to ${remote_dir}`);
    await SSH_Tasks.transfer_dir(local_dir, remote_dir);
  }


  private static async transfer_minimum_now(local_dir: string, remote_dir: string) {
    vscode.window.showInformationMessage(vscode.l10n.t('Start transfer'));

    // cleanup_directory shows the reason itself
    if (!await SSH_Tasks.cleanup_directory())
      throw Error('Cleanup of remote directory failed!');

    logger.info(`Transfer local dir ${local_dir}/.obi to ${remote_dir}/.obi`);
    await RemoteProject.transfer_minimum(local_dir, remote_dir);
  }


  /** Uploads `.obi/etc` and the build output folder, which a project doesn't have before its first preview (e.g. a fresh clone) */
  private static async transfer_minimum(local_dir: string, remote_dir: string): Promise<void> {
    await SSH_Tasks.transfer_dir(`${local_dir}/.obi/etc`, `${remote_dir}/.obi/etc`);
    if (DirTool.dir_exists(path.join(local_dir, Constants.BUILD_OUTPUT_DIR)))
      await SSH_Tasks.transfer_dir(`${local_dir}/${Constants.BUILD_OUTPUT_DIR}`, `${remote_dir}/${Constants.BUILD_OUTPUT_DIR}`);
  }
}
