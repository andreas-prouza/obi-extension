// Running a build list again from the start (docs/features/done/build-from-start.md).
// No vscode imports: this module is unit-tested in plain Node.

import { CMD_LOG_FIELDS } from './CompileListLogs';
import { CUSTOM_DATA_KEY } from './IReleaser';


type JsonObject = Record<string, unknown>;

/** Fields of a command that a run writes: removed by the reset */
const RUN_FIELDS: readonly string[] = ['exit-code', 'updated', 'started', ...CMD_LOG_FIELDS];

/** SQL scripts run as a build command: running them again can change data */
const SQL_SCRIPT = /\bRUNSQL(?:STM)?\b/i;


function is_object(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}


/** Each source of the build list (all levels) */
function* sources_of(compile_list: unknown): Generator<JsonObject> {
  if (!is_object(compile_list))
    return;
  for (const level of list(compile_list['compiles'])) {
    if (!is_object(level))
      continue;
    for (const source of list(level['sources'])) {
      if (is_object(source))
        yield source;
    }
  }
}

function cmds_of(source: JsonObject): JsonObject[] {
  return list(source['cmds']).filter(is_object);
}


/**
 * Copy of the build list as if it had never run: every command `new` without output, no source status, no
 * i-Releaser deployment and no branch library error of the previous run. Unchecked sources and commands, edited
 * commands, variables, hashes, git and package stay. The given list is not changed.
 */
export function reset_for_rebuild<T>(compile_list: T): T {

  const data: unknown = JSON.parse(JSON.stringify(compile_list ?? null));
  if (!is_object(data))
    return data as T;

  for (const source of sources_of(data)) {
    delete source['status'];
    for (const cmd of cmds_of(source)) {
      cmd['status'] = 'new';
      for (const field of RUN_FIELDS)
        delete cmd[field];
    }
  }

  // The deployment belongs to the previous run, which stays in the build history
  if (is_object(data['custom_data']))
    delete data['custom_data'][CUSTOM_DATA_KEY];

  if (is_object(data['build_context']))
    delete data['build_context']['error'];

  return data as T;
}


/** True if a command of the list has run (status other than `new`) */
export function has_run(compile_list: unknown): boolean {
  for (const source of sources_of(compile_list)) {
    if (cmds_of(source).some(cmd => cmd['status'] !== undefined && cmd['status'] !== 'new'))
      return true;
  }
  return false;
}


/** True if a command that isn't unchecked succeeded: *Run build* skips it, so the summary says *Continue build* */
export function has_succeeded(compile_list: unknown): boolean {
  for (const source of sources_of(compile_list)) {
    if (source['ignore'] !== true && cmds_of(source).some(cmd => cmd['ignore'] !== true && cmd['status'] === 'success'))
      return true;
  }
  return false;
}


export interface RebuildSummary {
  /** Sources that are built (not unchecked) */
  sources: string[];
  /** Commands of these sources that already succeeded and run again */
  succeeded_cmds: number;
  /** One of these succeeded commands runs an SQL script */
  runs_sql: boolean;
  /** Hash of each source at the time the list was created (sources without a hash are left out) */
  hashes: Record<string, string>;
}


/** What *Rerun build* will run, for its confirmation */
export function rebuild_summary(compile_list: unknown): RebuildSummary {

  const summary: RebuildSummary = { sources: [], succeeded_cmds: 0, runs_sql: false, hashes: {} };

  for (const source of sources_of(compile_list)) {
    const name = source['source'];
    if (source['ignore'] === true || typeof name !== 'string')
      continue;
    summary.sources.push(name);
    if (typeof source['hash'] === 'string' && source['hash'] !== '')
      summary.hashes[name] = source['hash'];

    for (const cmd of cmds_of(source)) {
      if (cmd['ignore'] === true || cmd['status'] !== 'success')
        continue;
      summary.succeeded_cmds++;
      if (typeof cmd['cmd'] === 'string' && SQL_SCRIPT.test(cmd['cmd']))
        summary.runs_sql = true;
    }
  }
  return summary;
}


/** The unchecked sources and commands of the list, in the form the build summary sends them with *Run build* */
export function unchecked_of(compile_list: unknown): { ignore_sources: string[]; ignore_sources_cmd: Record<string, string[]> } {

  const ignore_sources: string[] = [];
  const ignore_sources_cmd: Record<string, string[]> = {};

  for (const source of sources_of(compile_list)) {
    const name = source['source'];
    if (typeof name !== 'string')
      continue;
    if (source['ignore'] === true)
      ignore_sources.push(name);
    const cmds = cmds_of(source).filter(cmd => cmd['ignore'] === true && typeof cmd['cmd'] === 'string').map(cmd => cmd['cmd'] as string);
    if (cmds.length > 0)
      ignore_sources_cmd[name] = cmds;
  }
  return { ignore_sources, ignore_sources_cmd };
}
