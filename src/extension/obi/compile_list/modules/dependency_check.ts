// Checks dependency.json against the sources in the source folder (docs/features/done/dependency-check.md).
// No vscode imports: this module is unit-tested in plain Node.


export type DependencyFindingCode = 'missing-object' | 'missing-dependency' | 'case' | 'self' | 'duplicate' | 'unsupported-type' | 'cycle';


export interface DependencyFinding {
  code: DependencyFindingCode;
  severity: 'error' | 'warning';
  /** The source whose list it is about */
  key: string;
  /** Position in the list of `key`; undefined: the key itself */
  index?: number;
  /** The name the finding is about (the key or the entry) */
  name: string;
  /** Existing sources the name could be replaced with */
  replacements: string[];
  /** For `cycle`: e.g. [a, b, a] (a depends on b, b on a) */
  cycle?: string[];
}


/** Whether `name` can stand for an object type: its last extension is in `supported-object-types` */
function supported(name: string, supported_types: string[]): boolean {
  return supported_types.includes(name.split('.').pop() ?? '');
}


function base_name(name: string): string {
  return (name.split('/').pop() ?? name).toLowerCase();
}


/**
 * Findings for dependency.json. `files`: all files of the source folder, relative to it ('lib/file/member.ext').
 * Every key and every entry is checked, so both directions are covered (dependency.json only stores *depends on*).
 */
export function check_dependencies(depends_on: Record<string, unknown>, files: Iterable<string>, supported_types: string[]): DependencyFinding[] {

  const existing = new Set(files);
  const by_lower = new Map<string, string[]>();
  const by_base = new Map<string, string[]>();
  for (const file of existing) {
    const lower = file.toLowerCase();
    by_lower.set(lower, [...by_lower.get(lower) ?? [], file]);
    const base = base_name(file);
    by_base.set(base, [...by_base.get(base) ?? [], file]);
  }

  const findings: DependencyFinding[] = [];

  /** missing, case or unsupported type; nothing for a correct name */
  const check_name = (name: string, key: string, index: number | undefined) => {
    if (existing.has(name)) {
      if (!supported(name, supported_types))
        findings.push({ code: 'unsupported-type', severity: 'warning', key, index, name, replacements: [] });
      return;
    }
    const same_but_case = by_lower.get(name.toLowerCase());
    if (same_but_case) {
      // The build compares names exactly: a changed source wouldn't find its dependents
      findings.push({ code: 'case', severity: 'error', key, index, name, replacements: same_but_case });
      return;
    }
    // E.g. moved to another library: one file with the same name elsewhere
    const moved = by_base.get(base_name(name)) ?? [];
    findings.push({ code: index === undefined ? 'missing-object' : 'missing-dependency', severity: 'error', key, index, name, replacements: moved.length === 1 ? moved : [] });
  };

  for (const [key, list] of Object.entries(depends_on)) {
    check_name(key, key, undefined);
    if (!Array.isArray(list))
      continue;   // the JSON schema reports it

    const seen = new Set<string>();
    list.forEach((entry: unknown, index) => {
      if (typeof entry !== 'string')
        return;
      if (seen.has(entry)) {
        findings.push({ code: 'duplicate', severity: 'warning', key, index, name: entry, replacements: [] });
        return;
      }
      seen.add(entry);
      if (entry === key) {
        findings.push({ code: 'self', severity: 'warning', key, index, name: entry, replacements: [] });
        return;
      }
      check_name(entry, key, index);
    });
  }

  for (const cycle of find_cycles(depends_on))
    findings.push({ code: 'cycle', severity: 'error', key: cycle[0], name: cycle[0], replacements: [], cycle });

  return findings;
}


/** source → string entries of its list, each once, without the source itself (that is its own finding) */
function build_graph(depends_on: Record<string, unknown>): Map<string, string[]> {
  const graph = new Map<string, string[]>();
  for (const [key, list] of Object.entries(depends_on))
    graph.set(key, Array.isArray(list) ? [...new Set(list.filter((entry): entry is string => typeof entry === 'string' && entry !== key))] : []);
  return graph;
}


/**
 * Every cycle: one per group of sources that depend on each other (strongly connected components, Tarjan, iterative).
 * Each is given as a path from its first source in dependency.json back to it, e.g. [a, b, a].
 */
export function find_cycles(depends_on: Record<string, unknown>): string[][] {

  const graph = build_graph(depends_on);
  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const on_stack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];
  let counter = 0;

  for (const root of Object.keys(depends_on)) {
    if (index.has(root))
      continue;

    const work: { node: string; next: number }[] = [{ node: root, next: 0 }];
    index.set(root, counter);
    low.set(root, counter++);
    stack.push(root);
    on_stack.add(root);

    while (work.length > 0) {
      const frame = work[work.length - 1];
      const successors = graph.get(frame.node) ?? [];
      if (frame.next < successors.length) {
        const next = successors[frame.next++];
        if (!index.has(next)) {
          index.set(next, counter);
          low.set(next, counter++);
          stack.push(next);
          on_stack.add(next);
          work.push({ node: next, next: 0 });
        }
        else if (on_stack.has(next))
          low.set(frame.node, Math.min(low.get(frame.node) ?? 0, index.get(next) ?? 0));
        continue;
      }

      work.pop();
      if (work.length > 0) {
        const parent = work[work.length - 1].node;
        low.set(parent, Math.min(low.get(parent) ?? 0, low.get(frame.node) ?? 0));
      }
      if (low.get(frame.node) === index.get(frame.node)) {
        const component: string[] = [];
        let member: string | undefined;
        do {
          member = stack.pop();
          if (member === undefined)
            break;
          on_stack.delete(member);
          component.push(member);
        } while (member !== frame.node);
        if (component.length > 1)
          components.push(component);
      }
    }
  }

  // Order of dependency.json: the first key of the component starts its path
  const order = new Map(Object.keys(depends_on).map((key, i) => [key, i]));
  return components
    .map(component => cycle_path(graph, new Set(component), [...component].sort((a, b) => (order.get(a) ?? Infinity) - (order.get(b) ?? Infinity))[0]))
    .sort((a, b) => (order.get(a[0]) ?? Infinity) - (order.get(b[0]) ?? Infinity));
}


/** Shortest path from `start` back to itself inside the component (breadth first) */
function cycle_path(graph: Map<string, string[]>, component: Set<string>, start: string): string[] {
  const previous = new Map<string, string>();
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    for (const next of graph.get(queue[i]) ?? []) {
      if (!component.has(next))
        continue;
      if (next === start) {
        const path = [start];
        for (let node: string | undefined = queue[i]; node !== undefined && node !== start; node = previous.get(node))
          path.unshift(node);
        return [start, ...path];
      }
      if (!previous.has(next)) {
        previous.set(next, queue[i]);
        queue.push(next);
      }
    }
  }
  return [start, start];
}



// ---- Positions in the JSON text ----

export interface TextRange {
  start: number;
  end: number;
}

export interface KeyLocation {
  key: string;
  /** The key with its quotes */
  range: TextRange;
  /** The string entries of its list, with their quotes, by position in the list (other values: undefined) */
  entries: (TextRange | undefined)[];
}


/**
 * Where the keys of the top-level object and the strings of their lists are, for the Problems view.
 * Undefined if the text isn't an object of lists as dependency.json has (no parser package needed for that shape).
 */
export function locate_dependency_json(text: string): KeyLocation[] | undefined {

  let pos = 0;
  const fail = (): never => { throw new SyntaxError(`Unexpected content at ${pos}`); };
  const skip_space = () => { while (pos < text.length && /\s/.test(text[pos])) pos++; };
  const expect = (char: string) => { skip_space(); if (text[pos] !== char) fail(); pos++; };

  const read_string = (): { value: string; range: TextRange } => {
    skip_space();
    if (text[pos] !== '"')
      fail();
    const start = pos++;
    while (pos < text.length && text[pos] !== '"')
      pos += text[pos] === '\\' ? 2 : 1;
    if (pos >= text.length)
      fail();
    pos++;
    return { value: JSON.parse(text.slice(start, pos)) as string, range: { start, end: pos } };
  };

  /** Skips any JSON value (numbers, objects, … in a list, which the schema reports) */
  const skip_value = () => {
    skip_space();
    if (text[pos] === '"') {
      read_string();
      return;
    }
    if (text[pos] === '{' || text[pos] === '[') {
      const close = text[pos] === '{' ? '}' : ']';
      pos++;
      skip_space();
      if (text[pos] === close) {
        pos++;
        return;
      }
      for (;;) {
        if (close === '}') {
          read_string();
          expect(':');
        }
        skip_value();
        skip_space();
        if (text[pos] === ',') { pos++; continue; }
        if (text[pos] === close) { pos++; return; }
        fail();
      }
    }
    const literal = /^(?:true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(pos));
    if (!literal)
      fail();
    pos += literal ? literal[0].length : 0;
  };

  try {
    const locations: KeyLocation[] = [];
    expect('{');
    skip_space();
    if (text[pos] === '}')
      return locations;

    for (;;) {
      const key = read_string();
      expect(':');
      skip_space();
      const location: KeyLocation = { key: key.value, range: key.range, entries: [] };
      locations.push(location);

      if (text[pos] === '[') {
        pos++;
        skip_space();
        if (text[pos] === ']')
          pos++;
        else {
          for (;;) {
            skip_space();
            if (text[pos] === '"')
              location.entries.push(read_string().range);
            else {
              skip_value();
              location.entries.push(undefined);
            }
            skip_space();
            if (text[pos] === ',') { pos++; continue; }
            if (text[pos] === ']') { pos++; break; }
            fail();
          }
        }
      }
      else
        skip_value();

      skip_space();
      if (text[pos] === ',') { pos++; continue; }
      if (text[pos] === '}') { pos++; break; }
      fail();
    }
    skip_space();
    return pos === text.length ? locations : undefined;
  }
  catch {
    return undefined;
  }
}


/** Range of a finding: the key, or its entry. With duplicate keys, JSON.parse keeps the last one, so does this */
export function finding_range(locations: KeyLocation[], finding: DependencyFinding): TextRange | undefined {
  const location = [...locations].reverse().find(l => l.key === finding.key);
  if (!location)
    return undefined;
  return finding.index === undefined ? location.range : location.entries[finding.index];
}



// ---- Fixes (they return a new object, the input is unchanged) ----

type DependencyMap = Record<string, unknown>;


/** Without the entry at `index` of the list of `key` */
export function remove_entry(depends_on: DependencyMap, key: string, index: number): DependencyMap {
  const result: DependencyMap = { ...depends_on };
  const list = depends_on[key];
  if (Array.isArray(list))
    result[key] = list.filter((_, i) => i !== index);
  return result;
}


/** Without the sources: their own lists and every entry that names one of them */
export function remove_sources(depends_on: DependencyMap, names: string[]): DependencyMap {
  const remove = new Set(names);
  const result: DependencyMap = {};
  for (const [key, list] of Object.entries(depends_on)) {
    if (remove.has(key))
      continue;
    result[key] = Array.isArray(list) ? list.filter(entry => typeof entry !== 'string' || !remove.has(entry)) : list;
  }
  return result;
}


/** `name` replaced with `replacement` everywhere; lists of the same key are joined, entries listed once */
export function replace_source(depends_on: DependencyMap, name: string, replacement: string): DependencyMap {
  const result: DependencyMap = {};
  for (const [key, list] of Object.entries(depends_on)) {
    const next_key = key === name ? replacement : key;
    const entries = Array.isArray(list) ? list.map(entry => entry === name ? replacement : entry) : list;
    const before = result[next_key];
    result[next_key] = Array.isArray(before) && Array.isArray(entries) ? [...before, ...entries] : entries;
  }
  for (const [key, list] of Object.entries(result)) {
    if (Array.isArray(list))
      result[key] = list.filter((entry, i) => typeof entry !== 'string' || list.indexOf(entry) === i);
  }
  return result;
}


/** Names of sources that don't exist (missing keys and entries), each once */
export function missing_names(findings: DependencyFinding[]): string[] {
  return [...new Set(findings.filter(f => f.code === 'missing-object' || f.code === 'missing-dependency').map(f => f.name))];
}
