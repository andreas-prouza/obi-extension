import { typed_post } from "../../tools/javascript/post";
import type { DeploymentConfigData, DeploymentConfigRequest } from "../../../shared/messages/DeploymentMessages";


const vscode = acquireVsCodeApi();
const post = typed_post<DeploymentConfigRequest>(vscode);

window.addEventListener("load", main);


/** Something was changed on the page and isn't saved yet */
let unsaved = false;


function main() {
  document.getElementById("save_config")?.addEventListener("click", () => post({ command: "save", data: page_config() }));
  document.getElementById("delete_auth_token")?.addEventListener("click", delete_auth_token);

  // "Unsaved changes" as soon as a value changes
  document.querySelector('main')?.addEventListener('input', () => {
    unsaved = true;
    const dirty = document.getElementById('cfg_dirty');
    if (dirty)
      dirty.hidden = false;
  });

  window.addEventListener('message', receive_message);
}



/** Removes the stored token. The page is rendered again after that, so its unsaved changes are saved with it. */
function delete_auth_token(): void {
  (document.getElementById('i-releaser|auth-token') as HTMLInputElement).value = '';   // not stored instead of the deleted one
  post({ command: "delete_auth_token", unsaved: unsaved ? page_config() : undefined });
}


function page_config(): DeploymentConfigData {

  const value = (id: string) => (document.getElementById(id) as HTMLInputElement).value;
  return {
    'i-releaser': {
      'url': value('i-releaser|url'),
      'default-workflow': value('i-releaser|default-workflow'),
      'workflows': value('i-releaser|workflows').split('\n'),
      'project': value('i-releaser|project'),
      'run-stages': value('i-releaser|run-stages').split('\n'),
      'main-branch': value('i-releaser|main-branch'),
      'auth-token': value('i-releaser|auth-token')
    }
  };
}


function receive_message(e: MessageEvent) {

  switch (e.data.command) {

    case '':
      
      break;

  }
}


