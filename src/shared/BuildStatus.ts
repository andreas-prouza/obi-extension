// Result of one source in a compile list. Shared by the status bar and the Timeline, so both always agree.
// No vscode imports: this module is unit-tested in plain Node.


export type SourceStatus = 'success' | 'failed' | 'not-run' | 'ignored';

export interface StatusCmdLike { status?: unknown; ignore?: unknown }
export interface StatusSourceLike { ignore?: unknown; cmds?: unknown }


/** Commands of a source that count: not ignored, and objects at all */
function counted_cmds(source: StatusSourceLike): StatusCmdLike[] {
  return (Array.isArray(source.cmds) ? source.cmds : [])
    .filter((cmd): cmd is StatusCmdLike => typeof cmd === 'object' && cmd !== null && !(cmd as StatusCmdLike).ignore);
}


/**
 * `ignored`: the source is ignored; `success`: every command that counts succeeded (also without commands);
 * `not-run`: the commands that didn't succeed are all still `new` (the build stopped before them); `failed` otherwise.
 */
export function source_status(source: StatusSourceLike): SourceStatus {
  if (source.ignore)
    return 'ignored';
  const open = counted_cmds(source).filter(cmd => cmd.status !== 'success');
  if (open.length === 0)
    return 'success';
  return open.every(cmd => cmd.status === 'new') ? 'not-run' : 'failed';
}


/** Counts as a failed source in the status bar and the Timeline: it was meant to be built and wasn't */
export function is_failed(status: SourceStatus): boolean {
  return status === 'failed' || status === 'not-run';
}


export interface CompileListLike { compiles?: unknown }


/** The sources of a compile list, without ignored ones with skip_ignored */
function list_sources(list: CompileListLike | undefined, skip_ignored: boolean): (StatusSourceLike & { source: string })[] {
  const found: (StatusSourceLike & { source: string })[] = [];
  for (const level of Array.isArray(list?.compiles) ? list.compiles : []) {
    const sources: unknown = (level as { sources?: unknown } | null)?.sources;
    for (const source of Array.isArray(sources) ? sources : []) {
      const item = source as StatusSourceLike & { source?: unknown };
      if (typeof item?.source === 'string' && !(skip_ignored && item.ignore))
        found.push(item as StatusSourceLike & { source: string });
    }
  }
  return found;
}

const commands_of = (source: StatusSourceLike): StatusCmdLike[] => Array.isArray(source.cmds) ? source.cmds as StatusCmdLike[] : [];


/** Sources with a command that didn't succeed (also an ignored command): what a build still has to do */
export function sources_to_build(list: CompileListLike | undefined, skip_ignored: boolean = false): string[] {
  return list_sources(list, skip_ignored).filter(source => commands_of(source).some(cmd => cmd?.status !== 'success')).map(source => source.source);
}


/**
 * Sources without commands, e.g. copybooks without build steps (the changed ones, and the related copybooks on level 0):
 * nothing to build, but the objects of the build include them, so they are uploaded with every build.
 */
export function sources_without_commands(list: CompileListLike | undefined, skip_ignored: boolean = false): string[] {
  return list_sources(list, skip_ignored).filter(source => commands_of(source).length === 0).map(source => source.source);
}
