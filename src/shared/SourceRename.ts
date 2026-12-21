// Which OBI sources a rename in the file system renames. No vscode imports: unit-tested in plain Node.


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
