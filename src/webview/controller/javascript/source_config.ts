import { typed_post } from "../../tools/javascript/post";
import { NewRow, is_valid_row, new_entry, refuse_row } from "../../tools/javascript/newEntry";
import { parse_setting_field } from "../../../shared/FormFields";
import type { SourceConfigRequest } from "../../../shared/messages/SourceConfigMessages";


/** Text field or text area of the page */
type TextField = HTMLInputElement | HTMLTextAreaElement;

const vscode = acquireVsCodeApi();
const post = typed_post<SourceConfigRequest>(vscode);

window.addEventListener("load", main);



function main() {

  document.getElementById("save_config")?.addEventListener("click", () => {
    if (save_config())
      reload();
  });
  // Add button: saving includes what was entered in the rows for a new entry
  for (const [button, row] of Object.entries(new_rows()))
    document.getElementById(button)?.addEventListener("click", () => {
      if (row.key.value.trim() === '')
        refuse_row(row);
      else if (save_config())
        reload();
    });
  
  let app_elements = document.getElementsByClassName(`delete_source_setting`);
  for (let i = 0; i < app_elements.length; i++) {
    const key = app_elements[i].getAttribute('key') || '';
    app_elements[i].addEventListener('click', () => {delete_source_setting(key);});
  }

  // "Unsaved changes" as soon as a value changes
  document.querySelector('main')?.addEventListener('input', () => {
    const dirty = document.getElementById('cfg_dirty');
    if (dirty)
      dirty.hidden = false;
  });

  app_elements = document.getElementsByClassName(`delete_source_cmd`);
  for (let i = 0; i < app_elements.length; i++) {
    const key = app_elements[i].getAttribute('key') || '';
    app_elements[i].addEventListener('click', () => {delete_source_cmd(key);});
  }

  window.addEventListener('message', receive_message);
}




function delete_source_setting(key:string) {
  
  if (!save_config())
    return;

  post({
    command: "delete_source_setting",
    key: key
  });

  reload();

}



function delete_source_cmd(key:string) {
  
  if (!save_config())
    return;

  post({
    command: "delete_source_cmd",
    key: key
  });

  reload();

}





function reload() {
  post({
    command: "reload"
  });
}


function receive_message(e: MessageEvent) {

  switch (e.data.command) {

    case 'run_finished':
 
      break;

  }
}


type SourceSettings = {
  [key: string]: string | string[]
}

type SourceCmds = {
  [key: string]: string
}


/** Rows for a new entry, by the id of their Add button */
function new_rows(): Record<'add_source_setting' | 'add_source_cmd', NewRow> {
  const field = (id: string) => document.getElementById(id) as TextField;
  return {
    add_source_setting: { key: field('new_source_setting_key'), value: field('new_source_setting_value') },
    add_source_cmd: { key: field('new_source_cmd_key'), value: field('new_source_cmd_value') }
  };
}


/** False if a new entry has no (valid) name: then nothing is saved, and a message says so */
function save_config(): boolean {

  const rows = new_rows();
  const invalid = Object.values(rows).find(row => !is_valid_row(row));
  if (invalid) {
    refuse_row(invalid);
    return false;
  }

  let app_elements = document.getElementsByClassName(`save_source_setting`);
  let source_settings: SourceSettings = {};

  let key = '';
  let value: string | string[] = '';

  for (let i = 0; i < app_elements.length; i++) {
    key = app_elements[i].getAttribute('key') || 'undefined';
    const type = app_elements[i].getAttribute('data-type') || 'string';


    switch (type) {

      case 'list':
        value = Array.from((app_elements[i] as HTMLTextAreaElement).value.split(/\r?\n/));
        break;

      default:
        value = (app_elements[i] as TextField).value;
        break;
    }
    source_settings[key] = value;
  }

  app_elements = document.getElementsByClassName(`save_source_cmd`);
  let source_cmds: SourceCmds = {};

  for (let i = 0; i < app_elements.length; i++) {
    const key = app_elements[i].getAttribute('key') || 'undefined';
    const value = (app_elements[i] as TextField).value;
    source_cmds[key] = value;
  }

  const steps_value: string = (document.getElementById("steps") as TextField).value
  let steps:string[] = [];
  if (steps_value.length > 0) 
    steps = steps_value.split('\n');

  const type = (document.getElementById("new_source_setting_type") as HTMLSelectElement).value;
  post({
    command: "save_config",
    settings: { ...source_settings, ...new_entry(rows.add_source_setting, text => parse_setting_field(text, type)) },
    source_cmds: { ...source_cmds, ...new_entry(rows.add_source_cmd, text => text) },
    steps: steps
  });
  return true;
}
