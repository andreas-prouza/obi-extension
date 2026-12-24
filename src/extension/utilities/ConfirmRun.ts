import * as vscode from 'vscode';
import { ConfirmSetting, ExtensionSettings } from './ExtensionSettings';
import { ask, show_error } from './Notify';


/**
 * Asks before something runs on the server, unless `setting` turns the question off. VS Code's dialogs can't show a
 * checkbox, so a second button runs it and turns the setting off. True: run it.
 */
export async function confirm_run(setting: ConfirmSetting, question: string, run: string, detail?: string): Promise<boolean> {
  if (!ExtensionSettings.confirm(setting))
    return true;

  const run_always = vscode.l10n.t('{0}, don\'t ask again', run);
  const choice = await ask(question, [run, run_always], true, detail);
  if (choice === run_always)
    await turn_off(setting);
  return choice === run || choice === run_always;
}


/** A setting that can't be saved (e.g. a broken settings.json) is reported, but doesn't stop what the user started */
async function turn_off(setting: ConfirmSetting): Promise<void> {
  try {
    await ExtensionSettings.turn_off_confirm(setting);
  }
  catch (e: unknown) {
    show_error(vscode.l10n.t('The setting {0} could not be saved', `obi.${setting}`), e);
    return;
  }
  const open_settings = vscode.l10n.t('Open settings');
  vscode.window.showInformationMessage(vscode.l10n.t('OBI no longer asks. Turn the question on again with the setting {0}.', `obi.${setting}`), open_settings).then(choice => {
    if (choice === open_settings)
      vscode.commands.executeCommand('workbench.action.openSettings', `obi.${setting}`);
  });
}
