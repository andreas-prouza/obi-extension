import { typed_post } from "../../tools/javascript/post";
import type { SourceFilterRequest } from "../../../shared/messages/SourceListMessages";
import { FilterRow, add_entries, filter_entries } from "../../../shared/SourceFilterRows";


const vscode = acquireVsCodeApi();
const post = typed_post<SourceFilterRequest>(vscode);

window.addEventListener("load", main);



function main() {
  document.getElementById("save_config")?.addEventListener("click", () => save_config());
  document.getElementById("add_filter")?.addEventListener("click", () => save_config({ add_empty: true }));

  // "Unsaved changes" as soon as a value changes
  document.querySelector('main')?.addEventListener('input', () => {
    const dirty = document.getElementById('cfg_dirty');
    if (dirty)
      dirty.hidden = false;
  });


  for (const button of document.querySelectorAll<HTMLElement>('.delete_filter'))
    button.addEventListener('click', () => save_config({ without: button.getAttribute('list_index') ?? undefined }));
}


/** Row of the table: `prefix` and `suffix` of its element ids (lib_0, new_lib) */
function filter_row(prefix: string, suffix: string): FilterRow {
  const field = (name: string) => document.getElementById(`${prefix}${name}${suffix}`) as HTMLInputElement;
  return {
    lib: field('lib').value,
    file: field('file').value,
    member: field('member').value,
    regex: field('regex').checked,
    show_empty_folders: field('show_empty_folders').checked
  };
}


/**
 * Save, Add and Delete send the whole table, so nothing that was entered is lost when the page is rendered again.
 * After an error the page stays as it is.
 *
 * @param without Index of the row to delete
 * @param add_empty Add the new row even if it is empty (everything); otherwise only if something was entered there
 */
function save_config({ without, add_empty = false }: { without?: string, add_empty?: boolean } = {}): void {

  const entries = [...document.querySelectorAll('.delete_filter')]
    .map(button => button.getAttribute('list_index'))
    .filter(index => index !== without)
    .flatMap(index => filter_entries(filter_row('', `_${index}`)));

  const new_row = filter_row('new_', '');
  const entered = [new_row.lib, new_row.file, new_row.member].some(value => value.trim() !== '');

  post({
    command: 'save_config',
    data: add_empty || entered ? add_entries(entries, filter_entries(new_row)) : entries
  });
}
