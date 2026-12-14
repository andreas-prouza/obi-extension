// Build state of a source for the Explorer and the Source filters (docs/features/explorer-build-decorations.md).
// No vscode imports: this module is unit-tested in plain Node.


/** The newest build of a source that decided something: all its commands succeeded, or one failed */
export interface LastResult {
  status: 'success' | 'failed';
  /** When the build list of that build was created (history folder) */
  time: Date;
}

export type DecorationState =
  | { kind: 'failed'; time: Date }
  | { kind: 'new' }
  | { kind: 'changed' }
  | undefined;


/**
 * `current_hash`: MD5 of the source now (undefined: unknown); `built_hash`: its hash in object-builds.json
 * (undefined: never built successfully); `last`: its newest decided build. A failed last build wins over a change;
 * a later successful build clears it.
 */
export function decoration_state(current_hash: string | undefined, built_hash: string | undefined, last: LastResult | undefined): DecorationState {
  if (last?.status === 'failed')
    return { kind: 'failed', time: last.time };
  if (current_hash === undefined)
    return undefined;
  if (built_hash === undefined)
    return { kind: 'new' };
  return built_hash === current_hash ? undefined : { kind: 'changed' };
}
