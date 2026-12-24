// Rows for a new entry at the end of a table (configuration page, source config page). What was entered there is part
// of the page: Save, Add and Delete store it too, or it would be lost when the page is rendered again.
import { is_valid_config_key } from "../../../shared/DictTools";
import { page_text, showAlert } from "./alertBox";


type TextField = HTMLInputElement | HTMLTextAreaElement;

/** Fields of the row; without `value` the entry is only a name (new language) */
export interface NewRow {
  key: TextField;
  value?: TextField;
}


/** The entered entry as a table with one key, {} if there is none. `parse` makes the value from the text. */
export function new_entry<T>(row: NewRow, parse: (text: string) => T): Record<string, T> {
  const key = row.key.value.trim();
  return key === '' ? {} : { [key]: parse(row.value?.value ?? '') };
}


/** False if something was entered that can't be saved: a value without a name, or a name that isn't allowed */
export function is_valid_row(row: NewRow): boolean {
  const key = row.key.value.trim();
  return key === '' ? (row.value?.value ?? '').trim() === '' : is_valid_config_key(key);
}


/** Goes to the name of the row and says that nothing was saved */
export function refuse_row(row: NewRow): void {
  row.key.focus();
  showAlert(page_text('obi_text_new_entry_name', 'Nothing was saved: the new entry needs a valid name.'), 'error');
}
