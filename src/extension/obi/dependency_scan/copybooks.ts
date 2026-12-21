// Copybook references in RPG sources and the sources they stand for (docs/features/done/dependency-detection.md, phase 1).
// No vscode imports: this module is unit-tested in plain Node.

import * as path from 'path';
import { object_name, source_attr_and_type } from '../../../shared/SourceName';


/** Languages whose sources are scanned (the attribute of the source name, e.g. `rpgle` of `x.rpgle.pgm`) */
const RPG_LANGUAGES = ['rpgle', 'sqlrpgle'];

/** Members of SQL INCLUDE that the precompiler provides */
const SQL_SYSTEM_INCLUDES = ['sqlca', 'sqlda'];


export interface CopybookReference {
  /** As written, without quotes */
  name: string;
  /** /COPY or /INCLUDE; SQL INCLUDE of embedded SQL */
  directive: 'copy' | 'sql-include';
  /** `'…'` or `"…"`: a path in the IFS */
  quoted: boolean;
  /** 0-based line and column of the name (with its quotes) */
  line: number;
  column: number;
  length: number;
  /** The line as written, trimmed, for messages */
  text: string;
}


/** Whether OBI looks for copybooks in this source */
export function is_scanned(source: string): boolean {
  return RPG_LANGUAGES.includes(source_attr_and_type(source).attr ?? '');
}


/** The operand of a directive at `start`: quoted up to its closing quote, otherwise up to the next blank or `;` */
function operand(line: string, start: number): { value: string; quoted: boolean; column: number; length: number } | undefined {
  let pos = start;
  while (pos < line.length && /\s/.test(line[pos]))
    pos++;
  if (pos >= line.length)
    return undefined;
  const quote = line[pos];
  if (quote === "'" || quote === '"') {
    const end = line.indexOf(quote, pos + 1);
    if (end < 0)
      return undefined;
    const value = line.slice(pos + 1, end).trim();
    return value ? { value, quoted: true, column: pos, length: end + 1 - pos } : undefined;
  }
  const match = /^[^\s;]+/.exec(line.slice(pos));
  return match ? { value: match[0], quoted: false, column: pos, length: match[0].length } : undefined;
}


/**
 * /COPY, /INCLUDE and (in SQL RPG) SQL INCLUDE, fixed and free form, case-insensitive. Comments and the compile-time
 * data after `**` are skipped. In fixed form a directive starts in column 7; free form and **FREE anywhere.
 */
export function scan_copybooks(text: string): CopybookReference[] {
  const references: CopybookReference[] = [];
  const lines = text.split(/\r?\n/);
  const fully_free = /^\*\*free\b/i.test(lines[0] ?? '');

  for (let index = fully_free ? 1 : 0; index < lines.length; index++) {
    const line = lines[index];

    // Compile-time data (**CTDATA, **), at the end of the source
    if (line.startsWith('**'))
      break;

    // Fixed form: columns 1-5 are a sequence number or a change mark, column 6 the form type, column 7 a comment mark
    let start = 0;
    if (!fully_free) {
      if (line[6] === '*')
        continue;
      start = line[6] === '/' ? 6 : 0;
    }
    while (start < line.length && /\s/.test(line[start]))
      start++;
    const rest = line.slice(start);
    if (rest.startsWith('//'))
      continue;

    const directive = /^\/(copy|include)\b/i.exec(rest);
    if (directive) {
      const found = operand(line, start + directive[0].length);
      if (found)
        references.push({ name: found.value, directive: 'copy', quoted: found.quoted, line: index, column: found.column, length: found.length, text: line.trim() });
      continue;
    }

    // EXEC SQL INCLUDE x (free form) or C/EXEC SQL INCLUDE x (fixed form, from column 7)
    const sql = /^\/?exec\s+sql\s+include\s+/i.exec(rest);
    if (sql) {
      const found = operand(line, start + sql[0].length);
      if (found && !SQL_SYSTEM_INCLUDES.includes(found.value.toLowerCase()))
        references.push({ name: found.value, directive: 'sql-include', quoted: found.quoted, line: index, column: found.column, length: found.length, text: line.trim() });
    }
  }
  return references;
}



// ---- Name → source ----

export type Resolution =
  | { status: 'resolved'; source: string }
  | { status: 'ambiguous'; candidates: string[] }
  /** A system copybook (library Q…, e.g. QSYSINC, or an absolute path such as /QIBM/…): not proposed */
  | { status: 'system' }
  | { status: 'unresolved' };


/** The files of the source folder, for lookups that ignore upper/lower case (the IFS doesn't distinguish them) */
export class SourceIndex {

  private readonly by_lower = new Map<string, string[]>();
  /** 'lib/file' in lower case → files in it */
  private readonly by_folder = new Map<string, string[]>();

  constructor(files: Iterable<string>) {
    for (const file of files) {
      const lower = file.toLowerCase();
      this.by_lower.set(lower, [...this.by_lower.get(lower) ?? [], file]);
      const folder = path.posix.dirname(lower);
      this.by_folder.set(folder, [...this.by_folder.get(folder) ?? [], file]);
    }
  }

  /** The file with this path; the exact spelling first */
  find(relative: string): string | undefined {
    const matches = this.by_lower.get(relative.toLowerCase()) ?? [];
    return matches.includes(relative) ? relative : matches[0];
  }

  /** Files of a lib/file folder whose object name is `member` */
  members(folder: string, member: string): string[] {
    const lower = member.toLowerCase();
    return (this.by_folder.get(folder.toLowerCase()) ?? []).filter(file => object_name(file).toLowerCase() === lower);
  }

  /** Libraries (first folders) of the index */
  libraries(): string[] {
    return [...new Set([...this.by_folder.keys()].map(folder => folder.split('/')[0]))];
  }
}


/**
 * The include folders of INCDIR (e.g. `'./src'` or `''./src'' ''./src/x''`, relative to the project folder) as folders
 * relative to the source folder. Folders outside of it are left out.
 */
export function incdir_folders(incdir: unknown, source_dir: string): string[] {
  if (typeof incdir !== 'string')
    return [];
  const root = path.posix.normalize(source_dir.replace(/\\/g, '/')).replace(/\/$/, '');
  const folders: string[] = [];
  for (const token of incdir.replace(/['"]/g, ' ').split(/\s+/).filter(Boolean)) {
    const folder = path.posix.normalize(token).replace(/\/$/, '');
    if (folder === root || folder === '.' && root === '.')
      folders.push('');
    else if (folder.startsWith(`${root}/`))
      folders.push(folder.slice(root.length + 1));
  }
  return [...new Set(folders)];
}


/** Prefers copybooks (`*.cpy`), as /COPY of a member means a copybook */
function prefer_copybooks(files: string[]): string[] {
  const copybooks = files.filter(file => source_attr_and_type(file).type === 'cpy');
  return copybooks.length > 0 ? copybooks : files;
}


function result(files: string[]): Resolution | undefined {
  const unique = [...new Set(files)];
  if (unique.length === 1)
    return { status: 'resolved', source: unique[0] };
  if (unique.length > 1)
    return { status: 'ambiguous', candidates: unique.sort() };
  return undefined;
}


/**
 * The source a reference of `source` stands for.
 * * A path (quoted, or with `/` and without `,`): like the compiler, in the folder of the source, then in the INCDIR
 *   folders (`include_folders`, relative to the source folder), then in the source folder.
 * * A member (`LIB/FILE,MBR`, `FILE,MBR`, `MBR`): `<lib>/<file>/<mbr>.*`; without a library the library of the source,
 *   then the others; without a file QRPGLESRC (/COPY) or the file of the source (SQL INCLUDE).
 */
export function resolve_copybook(reference: CopybookReference, source: string, index: SourceIndex, include_folders: string[]): Resolution {

  const name = reference.name;
  const is_path = reference.quoted || (!name.includes(',') && (name.includes('/') || /\.[a-z0-9]+$/i.test(name)));

  if (is_path) {
    if (name.startsWith('/'))
      return { status: 'system' };
    const source_folder = path.posix.dirname(source);
    for (const base of [source_folder, ...include_folders, '']) {
      const candidate = path.posix.normalize(base ? `${base}/${name}` : name);
      if (candidate.startsWith('../') || candidate === '..')
        continue;
      const found = index.find(candidate);
      if (found)
        return { status: 'resolved', source: found };
    }
    return { status: 'unresolved' };
  }

  // LIB/FILE,MBR  FILE,MBR  MBR
  const [qualified, member_part] = name.includes(',') ? name.split(',', 2) : ['', name];
  const member = member_part.trim();
  const [qualified_lib, file] = qualified.includes('/') ? qualified.split('/', 2) : ['', qualified];
  // *LIBL, *CURLIB: no library
  const lib = qualified_lib.startsWith('*') ? '' : qualified_lib;
  const source_lib = source.split('/')[0];
  const source_file = source.split('/')[1] ?? '';
  const folder_file = file || (reference.directive === 'sql-include' ? source_file : 'qrpglesrc');

  const in_library = (library: string) => prefer_copybooks(index.members(`${library}/${folder_file}`, member));

  if (lib) {
    const found = result(in_library(lib));
    if (found)
      return found;
  }
  else {
    const found = result(in_library(source_lib)) ?? result(index.libraries().filter(library => library !== source_lib.toLowerCase()).flatMap(in_library));
    if (found)
      return found;
  }

  // QSYSINC/QRPGLESRC,QUSEC and other system copybooks
  if (/^q/i.test(lib) || (!lib && /^q/i.test(member)))
    return { status: 'system' };
  return { status: 'unresolved' };
}



// ---- Proposals for dependency.json ----

/** A rejected proposal, as kept in dependency-detect.toml: `source -> dependency` */
export function ignore_key(source: string, dependency: string): string {
  return `${source} -> ${dependency}`;
}


export interface DetectionSettings {
  /** `source -> dependency` pairs that aren't proposed */
  ignore: Set<string>;
  /** Globs of sources (relative to the source folder) that aren't scanned */
  exclude_sources: string[];
}


/** dependency-detect.toml; missing or wrong values are left out */
export function detection_settings(toml: unknown): DetectionSettings {
  const table = typeof toml === 'object' && toml !== null ? toml as Record<string, unknown> : {};
  const strings = (value: unknown) => Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : [];
  return {
    ignore: new Set(strings(table['ignore']).map(entry => entry.replace(/\s*->\s*/, ' -> ').trim())),
    exclude_sources: strings(table['exclude-sources']),
  };
}


export interface Addition {
  source: string;
  reference: CopybookReference;
  /** One source, or several to pick from */
  candidates: string[];
}

export interface SourceProposals {
  source: string;
  /** References whose source isn't in the dependencies of `source` */
  additions: Addition[];
  /** Copybooks in the dependencies of `source` that the source doesn't include (never removed on its own) */
  not_found: string[];
  /** References that aren't in the source folder */
  unresolved: CopybookReference[];
}


/**
 * What dependency.json lacks for `source`: references are compared with its list (`dependencies`), ignored pairs
 * are left out. Each dependency is proposed once, at its first reference.
 */
export function propose(source: string, references: CopybookReference[], resolve: (reference: CopybookReference) => Resolution,
  dependencies: string[], ignore: Set<string>): SourceProposals {

  const listed = new Set(dependencies);
  const listed_lower = new Set(dependencies.map(dependency => dependency.toLowerCase()));
  const proposed = new Set<string>();
  const included = new Set<string>();
  const proposals: SourceProposals = { source, additions: [], not_found: [], unresolved: [] };

  for (const reference of references) {
    const resolution = resolve(reference);
    if (resolution.status === 'system')
      continue;
    if (resolution.status === 'unresolved') {
      proposals.unresolved.push(reference);
      continue;
    }
    const candidates = resolution.status === 'resolved' ? [resolution.source] : resolution.candidates;
    candidates.forEach(candidate => included.add(candidate.toLowerCase()));
    // Listed (also in another case: the dependency check reports that) or rejected
    if (candidates.some(candidate => listed.has(candidate) || listed_lower.has(candidate.toLowerCase())))
      continue;
    const open = candidates.filter(candidate => candidate !== source && !ignore.has(ignore_key(source, candidate)));
    const key = open.join('\n');
    if (open.length === 0 || proposed.has(key))
      continue;
    proposed.add(key);
    proposals.additions.push({ source, reference, candidates: open });
  }

  proposals.not_found = dependencies.filter(dependency =>
    source_attr_and_type(dependency).type === 'cpy' && !included.has(dependency.toLowerCase()) && !ignore.has(ignore_key(source, dependency)));
  return proposals;
}
