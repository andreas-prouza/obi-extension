// Updating the commands of a build list from the configuration (docs/features/done/build-list-refresh-commands.md).
// No vscode imports: this module is unit-tested in plain Node.

import { createHash } from 'crypto';
import { DependencyGraph } from './dependency_graph';


/** First version of the OBI backend with the action `refresh_cmds` */
export const REFRESH_CMDS_BACKEND_VERSION = 7;

export interface ListCmd { cmd?: unknown; status?: unknown; ignore?: unknown; [key: string]: unknown }
export interface ListSource { source: string; status?: unknown; cmds?: ListCmd[]; variables?: unknown; [key: string]: unknown }
export interface ListLevel { level: number; sources: ListSource[]; [key: string]: unknown }
export interface List { compiles: ListLevel[]; config_stamp?: string; [key: string]: unknown }

/** Commands and variables of a source, as the configuration generates them now */
export interface FreshSource { cmds: { cmd: string; properties?: unknown }[]; variables?: unknown }

export interface RefreshResult {
  compile_list: List;
  /** Sources whose commands were replaced */
  changed_sources: string[];
  /** Commands that are new or have another text, plus commands that are no longer generated */
  changed_cmds: number;
  /** Sources that had been built successfully and must be built again: the changed ones and their dependents */
  reset: string[];
  /** Sources with an edited command whose commands would change, not updated */
  edited_skipped: string[];
  /** Unchecked commands whose text changed: the mark is dropped */
  ignore_dropped: number;
  /** Sources the configuration generates no commands for any more: left as they are */
  no_cmds: string[];
  /** Sources the configuration couldn't generate commands for (e.g. the file was deleted): left as they are */
  missing: string[];
}


function is_object(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** JSON with sorted keys, so the same values always give the same text */
export function canonical_json(value: unknown): string {
  if (Array.isArray(value))
    return `[${value.map(canonical_json).join(',')}]`;
  if (is_object(value))
    return `{${Object.keys(value).sort().filter(key => value[key] !== undefined).map(key => `${JSON.stringify(key)}:${canonical_json(value[key])}`).join(',')}}`;
  return JSON.stringify(value ?? null);
}

/** Fingerprint of everything the commands of a build list are generated from */
export function config_stamp(parts: Record<string, unknown>): string {
  return createHash('md5').update(canonical_json(parts)).digest('hex');
}


function is_success(entry: ListSource): boolean {
  if (entry.status === 'success')
    return true;
  return (entry.cmds?.length ?? 0) > 0 && entry.cmds!.every(cmd => cmd.status === 'success');
}

/**
 * For a command the user edited (after the last update from the configuration): the text it had before the first
 * edit, i.e. what the configuration generated then. Undefined for a command that isn't edited.
 */
export function edit_baseline(cmd: ListCmd | undefined): string | undefined {
  const history = Array.isArray(cmd?.['change-history']) ? (cmd['change-history'] as unknown[]).filter(is_object) : [];
  let last_refresh = -1;
  history.forEach((change, index) => { if (change['type'] === 'cmd-refresh') last_refresh = index; });
  const first_edit = history.slice(last_refresh + 1).find(change => change['type'] === 'cmd-change');
  return first_edit ? String(first_edit['original'] ?? '') : undefined;
}

function sources_of(list: List): ListSource[] {
  return (Array.isArray(list.compiles) ? list.compiles : []).flatMap(level => Array.isArray(level?.sources) ? level.sources : []);
}


/**
 * Replaces the commands and variables of the sources of a build list with `fresh`. Which sources are in the list and
 * their levels stay. A command with the same text at the same position is kept with its status and output. A source
 * with a changed command must be built again, and so must its successful dependents (as after editing a command).
 * Sources with an edited command are only updated with `update_edited`. The given list is not changed.
 */
export function merge_refreshed_cmds(compile_list: List, fresh: Record<string, FreshSource>, dependency_dict: Record<string, string[]>,
                                     update_edited: boolean, now: string = new Date().toISOString()): RefreshResult {

  const list: List = JSON.parse(JSON.stringify(compile_list));
  const result: RefreshResult = { compile_list: list, changed_sources: [], changed_cmds: 0, reset: [], edited_skipped: [], ignore_dropped: 0, no_cmds: [], missing: [] };

  for (const entry of sources_of(list)) {
    const generated = fresh[entry.source];
    if (!generated) {
      result.missing.push(entry.source);
      continue;
    }
    const old_cmds = Array.isArray(entry.cmds) ? entry.cmds : [];
    if (generated.cmds.length === 0 && old_cmds.length > 0) {
      result.no_cmds.push(entry.source);
      continue;
    }

    let changed = Math.max(0, old_cmds.length - generated.cmds.length);   // no longer generated
    let dropped = 0;
    let edit_lost = old_cmds.slice(generated.cmds.length).some(cmd => edit_baseline(cmd) !== undefined);
    const cmds: ListCmd[] = generated.cmds.map((cmd, index) => {
      const old = old_cmds[index];
      const baseline = edit_baseline(old);
      // An edited command stays as long as the configuration still generates the text it was edited from
      if (old && (baseline ?? old.cmd) === cmd.cmd)
        return old;
      changed++;
      if (old?.ignore === true)
        dropped++;
      const replaced: ListCmd = { cmd: cmd.cmd, status: 'new', properties: is_object(cmd.properties) ? cmd.properties : {} };
      if (baseline !== undefined) {
        edit_lost = true;
        replaced['change-history'] = [...(old!['change-history'] as unknown[]), { type: 'cmd-refresh', original: old!.cmd, timestamp: now }];
      }
      return replaced;
    });

    if (changed > 0 && !update_edited && edit_lost) {
      result.edited_skipped.push(entry.source);
      continue;
    }

    if (generated.variables !== undefined)
      entry.variables = generated.variables;
    if (changed === 0)
      continue;

    if (is_success(entry))
      result.reset.push(entry.source);
    entry.cmds = cmds;
    delete entry.status;
    result.changed_sources.push(entry.source);
    result.changed_cmds += changed;
    result.ignore_dropped += dropped;
  }

  // Successful dependents of a changed source are built again; their commands and output stay
  const changed = new Set(result.changed_sources);
  const affected = new Set(new DependencyGraph(dependency_dict, () => true).affected_by(result.changed_sources));
  for (const entry of sources_of(list)) {
    if (changed.has(entry.source) || !affected.has(entry.source) || !is_success(entry))
      continue;
    for (const cmd of entry.cmds ?? [])
      cmd.status = 'new';
    delete entry.status;
    result.reset.push(entry.source);
  }

  return result;
}


/** The commands of the given sources as text, one block per source: the two sides of the "Show changes" diff */
export function cmds_text(compile_list: List, sources: string[]): string {
  const wanted = new Set(sources);
  return sources_of(compile_list)
    .filter(entry => wanted.has(entry.source))
    .map(entry => [`# ${entry.source}`, ...(entry.cmds ?? []).map((cmd, index) => `${index + 1}. ${String(cmd.cmd ?? '')}`)].join('\n'))
    .join('\n\n') + '\n';
}
