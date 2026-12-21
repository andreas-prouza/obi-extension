// Why each source is in a build list, for the build summary (docs/features/done/build-reason.md).
// Computed when the page is shown, from the list, its changed-object-list.json and dependency.json, so it works for
// lists of both engines and of the build history. No vscode imports: unit-tested in plain Node.

import { DependencyGraph } from './dependency_graph';


export type BuildReason =
  | { kind: 'new' | 'changed' }
  /** A source of the build package */
  | { kind: 'package'; package_name: string }
  /** Pulled in by `chain[1]`; `chain` runs from the source to the source that started it, which is `root_kind` */
  | { kind: 'dependent'; chain: string[]; root_kind: 'new' | 'changed' | 'package' | 'added' }
  /** In dependend-object-list.json, but dependency.json no longer leads to it */
  | { kind: 'dependent-unknown' }
  /** Level 0: a copybook of the built objects (ALWAYS_TRANSFER_RELATED_COPYBOOKS); `users`: built objects that include it */
  | { kind: 'copybook'; users: string[] }
  /** None of the above, e.g. added with *Add source* */
  | { kind: 'added' };


export interface ChangedLists {
  new_objects: string[];
  changed_sources: string[];
  dependents: string[];
}


interface Entry { source: string; level: unknown }


function entries_of(compile_list: unknown): Entry[] {
  const levels = typeof compile_list === 'object' && compile_list !== null ? (compile_list as { compiles?: unknown }).compiles : undefined;
  const entries: Entry[] = [];
  for (const level of Array.isArray(levels) ? levels : []) {
    if (typeof level !== 'object' || level === null)
      continue;
    const sources = (level as { sources?: unknown }).sources;
    for (const entry of Array.isArray(sources) ? sources : []) {
      const source = typeof entry === 'object' && entry !== null ? (entry as { source?: unknown }).source : undefined;
      if (typeof source === 'string')
        entries.push({ source, level: (level as { level?: unknown }).level });
    }
  }
  return entries;
}


function package_name(compile_list: unknown): string | undefined {
  const pkg = typeof compile_list === 'object' && compile_list !== null ? (compile_list as { package?: unknown }).package : undefined;
  const name = typeof pkg === 'object' && pkg !== null ? (pkg as { name?: unknown }).name : undefined;
  return typeof name === 'string' && name.length > 0 ? name : undefined;
}


/**
 * Reason per source of the build list. `changed`: the lists the build list was created with (undefined if they
 * can't be read: then only copybooks and dependents that dependency.json explains are known).
 */
export function build_reasons(compile_list: unknown, changed: ChangedLists | undefined, depends_on: Record<string, string[]>): Map<string, BuildReason> {

  const entries = entries_of(compile_list);
  const graph = new DependencyGraph(depends_on, () => true);
  const in_build = new Set(entries.filter(entry => entry.level !== 0).map(entry => entry.source));
  const new_objects = new Set(changed?.new_objects ?? []);
  const changed_sources = new Set(changed?.changed_sources ?? []);
  const listed_dependents = new Set(changed?.dependents ?? []);
  const pkg = package_name(compile_list);

  const root_kind = (source: string): 'new' | 'changed' | 'package' | undefined =>
    !new_objects.has(source) && !changed_sources.has(source) ? undefined : pkg ? 'package' : new_objects.has(source) ? 'new' : 'changed';

  // Roots: new and changed sources, and sources nothing explains (added by hand), so their dependents get a chain too
  const roots = [...in_build].filter(source => root_kind(source) !== undefined);
  let parents = graph.reasons(roots, in_build);
  // Not reached, not a listed dependent, and depending on nothing else of the build: a start of its own
  const orphans = [...in_build].filter(source => root_kind(source) === undefined && !parents.has(source) && !listed_dependents.has(source)
    && !(Array.isArray(depends_on[source]) ? depends_on[source] : []).some(dependency => dependency !== source && in_build.has(dependency)));
  if (orphans.length > 0)
    parents = graph.reasons([...roots, ...orphans], in_build);

  const reasons = new Map<string, BuildReason>();
  for (const { source, level } of entries) {
    if (reasons.has(source))
      continue;

    if (level === 0) {
      const users = graph.affected_by([source]).filter(user => in_build.has(user));
      reasons.set(source, { kind: 'copybook', users });
      continue;
    }

    const kind = root_kind(source);
    if (kind === 'package') {
      reasons.set(source, { kind: 'package', package_name: pkg ?? '' });
      continue;
    }
    if (kind !== undefined) {
      reasons.set(source, { kind });
      continue;
    }

    const parent = parents.get(source);
    if (parent !== undefined) {
      const chain = [source];
      for (let next: string | undefined = parent; next !== undefined && !chain.includes(next); next = parents.get(next))
        chain.push(next);
      reasons.set(source, { kind: 'dependent', chain, root_kind: root_kind(chain[chain.length - 1]) ?? 'added' });
      continue;
    }
    reasons.set(source, listed_dependents.has(source) ? { kind: 'dependent-unknown' } : { kind: 'added' });
  }
  return reasons;
}
