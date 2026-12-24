import assert from 'assert';
import { FilterRow, add_entries, filter_entries } from '../../shared/SourceFilterRows';


const row = (lib: string, file: string, member: string, regex: boolean = false): FilterRow => ({ lib, file, member, regex, show_empty_folders: false });
const names = (entries: ReturnType<typeof filter_entries>) => entries.map(entry => `${entry['source-lib']}/${entry['source-file']}/${entry['source-member']}`);


suite('Rows of the source filter page', () => {

  test('one entry for each combination of the values', () => {
    assert.deepStrictEqual(names(filter_entries(row('a, b', 'f', 'x,y'))), ['a/f/x', 'a/f/y', 'b/f/x', 'b/f/y']);
  });

  test('an empty value means everything, also between commas and with blanks', () => {
    assert.deepStrictEqual(names(filter_entries(row('', ' ', 'x,'))), ['*/*/x', '*/*/*']);
    assert.deepStrictEqual(names(filter_entries(row('', 'f', '', true))), ['.*/f/.*']);
  });

  test('the checkboxes apply to each entry', () => {
    const entries = filter_entries({ ...row('a,b', '', '', true), show_empty_folders: true });
    assert.deepStrictEqual(entries.map(entry => [entry['use-regex'], entry['show-empty-folders']]), [[true, true], [true, true]]);
  });

  test('entries that are already in the list are not added', () => {
    const list = filter_entries(row('a,b', '', ''));
    assert.deepStrictEqual(names(add_entries(list, filter_entries(row('b,c,c', '', '')))), ['a/*/*', 'b/*/*', 'c/*/*']);
    assert.strictEqual(list.length, 2, 'the list itself is not changed');
  });
});
