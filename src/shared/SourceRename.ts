// Which OBI sources a rename in the file system renames, and their entries in the project files. No vscode imports: unit-tested in plain Node.


/** Last extension of a source, in lower case ('pgm' of 'a.rpgle.pgm') */
const type_of = (source: string): string => (source.split('/').pop() ?? '').split('.').slice(1).pop()?.toLowerCase() ?? '';


/**
 * Pairs [old source, new source] for a renamed file or folder. old_source / new_source: the renamed path relative to
 * the source folder ('lib/qrpglesrc/a.rpgle.pgm', or a folder 'lib' / 'lib/qrpglesrc'). files_in_new_folder: for a
 * folder, the files in it after the rename, relative to the folder ('qrpglesrc/a.rpgle.pgm'); undefined for a file.
 * Only sources whose type is supported before and after the rename count.
 */
export function renamed_sources(old_source: string, new_source: string, files_in_new_folder: string[] | undefined, supported_types: string[]): [string, string][] {
  const supported = new Set(supported_types.map(type => type.toLowerCase()));
  const old_base = old_source.replace(/\\/g, '/').replace(/\/+$/, '');
  const new_base = new_source.replace(/\\/g, '/').replace(/\/+$/, '');
  const pairs: [string, string][] = files_in_new_folder === undefined
    ? [[old_base, new_base]]
    : files_in_new_folder.map(file => file.replace(/\\/g, '/')).map(file => [`${old_base}/${file}`, `${new_base}/${file}`]);
  return pairs.filter(([from, to]) => from !== to && supported.has(type_of(from)) && supported.has(type_of(to)));
}


/**
 * Moves the entries of renamed sources (old → new name) in a table by source name. All at once, so that a→b together
 * with b→c, or two swapped names, keep every entry. keep_existing: an entry that the new name already has stays.
 * Returns whether the table was changed.
 */
export function rename_entries<T>(table: Record<string, T>, names: ReadonlyMap<string, string>, keep_existing: boolean = false): boolean {
  const moved = [...names].filter(([from]) => Object.hasOwn(table, from)).map(([from, to]) => [to, table[from]] as const);
  for (const from of names.keys())
    delete table[from];
  for (const [to, value] of moved) {
    if (!keep_existing || !Object.hasOwn(table, to))
      table[to] = value;
  }
  return moved.length > 0;
}
