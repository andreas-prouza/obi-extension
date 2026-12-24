import { getTable } from './toml_tools';
import { DirTool } from '../../../utilities/DirTool';
import path from 'path';
import { Workspace } from '../../../utilities/Workspace';
import { BuildListContext } from './context';
import { source_specific_variables } from './source_variables';
import { Constants } from '../../../../shared/Constants';
import { BuildConfig, Settings, SourceConfigEntry, SourceProperties } from '../../../../shared/BuildConfig';
import { escape_cl_text, object_name, source_attr_and_type, source_description, source_type } from '../../../../shared/SourceName';



/** source-config.toml, from the context or the file */
function source_configs_of(ctx?: BuildListContext): Readonly<Record<string, SourceConfigEntry>> {
  return (ctx ? ctx.source_configs : DirTool.get_toml<Record<string, SourceConfigEntry>>(path.join(Workspace.get_workspace(), Constants.OBI_SOURCE_CONFIG_FILE))) ?? {};
}


/** Variables of a source for its commands. With a context, computed once per source and returned frozen. */
export function getSourceProperties(config: BuildConfig, source: string, ctx?: BuildListContext): SourceProperties {
  const cached = ctx?.properties.get(source);
  if (cached)
    return cached;

  // As pathlib in the backend: `pgm` for x.pgm, not the whole path
  const fileExtensions = source_type(source);

  const typeSettings = getTable(config, ['global', 'settings', 'language', fileExtensions]);
  // A copy: secret* variables are removed here, not in the config
  const globalVariables = { ...getTable(config, ['global', 'variables']) };
  const globalCmds = getTable(config, ['global', 'cmds'], true);

  for (const key in globalVariables) {
    if (key.toLowerCase().startsWith('secret')) {
      delete globalVariables[key];
    }
  }

  // Same order as the OBI backend (properties.get_source_properties): the settings of the source win (bugs.md #14)
  const settings: Settings = {
    ...getTable(config, ['global', 'settings', 'general']), ...getTable(config, ['general']), ...globalVariables, ...typeSettings, ...globalCmds,
    ...source_configs_of(ctx)[source]?.settings
  };
  const configured_lib = settings['TARGET_LIB'] as string | undefined;
  const target_lib = getTargetLib(source, configured_lib, settings['TARGET_LIB_MAPPING'] as Record<string, string> | undefined);
  const source_file = path.join(config.general?.['source-dir'] as string, source).replace(/\\/g, '/');
  const { attr, type } = source_attr_and_type(source);
  const description = source_description(read_source_infos(config, ctx)[source]);

  // Object.assign: a setting of the same name keeps its position, only the value changes
  const properties = Object.assign(settings, {
    SOURCE: source,
    SOURCE_FILE_NAME: source_file,
    SOURCE_BASE_FILE_NAME: path.basename(source_file),
    TARGET_LIB_ORIG: getTargetLib(source, configured_lib),   // before TARGET_LIB_MAPPING, as in the OBI backend
    TARGET_LIB: target_lib,
    OBJ_NAME: object_name(source),   // a.b.rpgle.pgm → a.b
    SRC_ATTR: attr,   // rpgle, in lower case
    SRC_TYPE: type,   // pgm
    SOURCE_DESCRIPTION: description,
    OBJ_TEXT: escape_cl_text(description),
    SET_LIBL: getSetLiblCmd(config, (settings['LIBL'] || []) as string | string[], target_lib)
  }) as SourceProperties;

  if (ctx)
    ctx.properties.set(source, Object.freeze(properties));
  return properties;
}

/** source-infos.json (once per build list with a context); missing or invalid: no descriptions, as in the backend */
function read_source_infos(config: BuildConfig, ctx?: BuildListContext): Readonly<Record<string, unknown>> {
  if (ctx?.source_infos)
    return ctx.source_infos;
  const file = path.join(Workspace.get_workspace(), config.general?.['source-infos'] as string || Constants.SOURCE_INFOS);
  const infos: unknown = DirTool.file_exists(file) ? DirTool.get_json(file, false) : undefined;
  const result = typeof infos === 'object' && infos !== null && !Array.isArray(infos) ? infos as Record<string, unknown> : {};
  if (ctx)
    ctx.source_infos = result;
  return result;
}


/** What compile-list.json stores per source: computed values and the source's own settings (no secrets, no global commands) */
export function getSourceVariables(config: BuildConfig, source: string, ctx?: BuildListContext): Record<string, unknown> {
  const properties = getSourceProperties(config, source, ctx);
  const type_settings = getTable(config, ['global', 'settings', 'language', source_type(source)]);
  const source_settings = source_configs_of(ctx)[source]?.settings ?? {};

  return source_specific_variables(properties, getTable(config, ['global', 'settings', 'general']), [...Object.keys(type_settings), ...Object.keys(source_settings)]);
}

export function getSetLiblCmd(config: BuildConfig, libl: string[] | string, targetLib: string): string {
  // LIBL = "QGPL" (a string) is one library, or several separated by blanks or commas; before, every character was added
  const libraries = typeof libl === 'string' ? libl.split(/[\s,]+/).filter(lib => lib.length > 0) : libl;
  let setLibl = '';
  for (const lib of libraries) {
    const resolvedLib = lib.replace('$(TARGET_LIB)', targetLib);
    if (setLibl.length > 0) {
      setLibl += '; ';
    }
    const add_lible = config.global?.cmds?.['add-lible'];
    if (!add_lible)
      throw new Error("CmdID 'global.cmds.add-lible' not found in config");
    setLibl += add_lible.replace('$(LIB)', resolvedLib);
  }
  return setLibl;
}

/** As in the OBI backend: TARGET_LIB (empty or *SOURCE: the library folder of the source), then TARGET_LIB_MAPPING */
export function getTargetLib(source: string, targetLib?: string, libMapping?: Record<string, string>): string {
  const sourceLib = source.split('/')[0].toLowerCase();
  let lib = targetLib && targetLib.toLowerCase() !== '*source' ? targetLib.toLowerCase() : sourceLib;

  for (const [from, to] of Object.entries(libMapping ?? {})) {
    if (from.toLowerCase() === lib) {
      lib = String(to).toLowerCase();
      break;
    }
  }
  return lib;
}
