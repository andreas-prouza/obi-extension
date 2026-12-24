// Rows of the source filter config page (source_list_config.ts) → entries of the filter file
import type { SourceFilterEntry } from './messages/SourceListMessages';


/** One row as entered: each field may have several values, separated by commas */
export interface FilterRow {
  lib: string;
  file: string;
  member: string;
  regex: boolean;
  show_empty_folders: boolean;
}


/** One entry for each combination of the comma-separated values; an empty value means everything */
export function filter_entries(row: FilterRow): SourceFilterEntry[] {
  const values = (text: string) => text.split(',').map(value => value.trim() || (row.regex ? '.*' : '*'));
  return values(row.lib).flatMap(lib => values(row.file).flatMap(file => values(row.member).map(member => ({
    'source-lib': lib,
    'source-file': file,
    'source-member': member,
    'use-regex': row.regex,
    'show-empty-folders': row.show_empty_folders
  }))));
}


/** `entries` and the ones of `added` whose lib, file and member aren't in the list yet */
export function add_entries(entries: SourceFilterEntry[], added: SourceFilterEntry[]): SourceFilterEntry[] {
  const key = (entry: SourceFilterEntry) => JSON.stringify([entry['source-lib'], entry['source-file'], entry['source-member']]);
  const known = new Set(entries.map(key));
  return [...entries, ...added.filter(entry => !known.has(key(entry)) && known.add(key(entry)))];
}
