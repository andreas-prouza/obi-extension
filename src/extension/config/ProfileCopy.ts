import * as path from 'path';
import { AppConfig } from './AppConfig';
import { ExtendedSourceProcessingList } from './EspConfig';
import { DirTool } from '../utilities/DirTool';
import { Constants } from '../../shared/Constants';


/** User config of a profile, relative to the workspace ('' = default profile) */
function config_file(alias: string): string {
  return path.join(Constants.OBI_APP_CONFIG_DIR, alias === '' ? Constants.OBI_APP_CONFIG_USER : AppConfig.convert_profile_alias_to_file(alias));
}

/** User ESP file of a profile, relative to the workspace ('' = default profile) */
function esp_file(alias: string): string {
  return alias === '' ? Constants.EXTENDED_SOURCE_PROCESS_CONFIG_USER : ExtendedSourceProcessingList.convert_profile_alias_to_file(alias)!;
}


/**
 * Copies the files of a profile to a new profile: the user config (created empty if the profile has none) and the
 * user ESP config, if the profile has one. Returns the written files, relative to the workspace.
 * Passwords in the OS keychain are not copied: their key contains host and user, which the new profile may change.
 */
export function copy_profile_files(ws: string, from_alias: string, to_alias: string): string[] {
  const config_to = config_file(to_alias);
  DirTool.copy_file(path.join(ws, config_file(from_alias)), path.join(ws, config_to), true);
  const written = [config_to];

  const esp_from = esp_file(from_alias);
  if (DirTool.file_exists(path.join(ws, esp_from))) {
    const esp_to = esp_file(to_alias);
    DirTool.copy_file(path.join(ws, esp_from), path.join(ws, esp_to), false);
    written.push(esp_to);
  }
  return written;
}
