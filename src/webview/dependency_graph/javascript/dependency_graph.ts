// Page script of the dependency graph (docs/features/done/dependency-graph-view.md)
import { typed_post } from "../../tools/javascript/post";
import type { DependencyGraphRequest } from "../../../shared/messages/DependencyGraphMessages";


const vscode = acquireVsCodeApi();
const post = typed_post<DependencyGraphRequest>(vscode);

window.addEventListener("load", main);


/** Click opens, double click re-centres: the single click waits a moment so a double click doesn't open the file too */
const CLICK_DELAY_MS = 250;


function main() {

  document.querySelectorAll<HTMLButtonElement>('.graph-node[data-source]').forEach(node => {
    const source = node.dataset.source ?? '';
    let timer: ReturnType<typeof setTimeout> | undefined;
    node.addEventListener('click', () => {
      if (timer)
        return;
      timer = setTimeout(() => { timer = undefined; post({ command: 'open_file', source }); }, CLICK_DELAY_MS);
    });
    node.addEventListener('dblclick', () => {
      if (timer)
        clearTimeout(timer);
      timer = undefined;
      post({ command: 'recenter', source });
    });
    // Keyboard: Enter opens (click), Shift+Enter re-centres
    node.addEventListener('keydown', event => {
      if (event.key === 'Enter' && event.shiftKey) {
        event.preventDefault();
        post({ command: 'recenter', source });
      }
    });
    // Highlight the edges of a source
    const highlight = (on: boolean) => document.querySelectorAll<SVGPathElement>('.graph-edge').forEach(edge => {
      if (edge.dataset.from === source || edge.dataset.to === source)
        edge.classList.toggle('is-highlighted', on);
    });
    node.addEventListener('mouseenter', () => highlight(true));
    node.addEventListener('mouseleave', () => highlight(false));
    node.addEventListener('focus', () => highlight(true));
    node.addEventListener('blur', () => highlight(false));
  });

  document.querySelectorAll<HTMLButtonElement>('.graph-more').forEach(more => more.addEventListener('click', () => post({ command: 'show_all' })));

  document.getElementById('depth')?.addEventListener('change', event => {
    const value = (event.target as HTMLSelectElement).value;
    if (value === '1' || value === '2' || value === 'all')
      post({ command: 'set_depth', depth: value });
  });

  document.querySelectorAll<HTMLInputElement>('.graph-type').forEach(box => box.addEventListener('change', () => {
    const hidden = Array.from(document.querySelectorAll<HTMLInputElement>('.graph-type')).filter(input => !input.checked).map(input => input.value);
    post({ command: 'set_hidden_types', types: hidden });
  }));

  document.getElementById('copy_mermaid')?.addEventListener('click', () => post({ command: 'copy_mermaid' }));
  document.getElementById('open_dependency_editor')?.addEventListener('click', () => post({ command: 'open_dependency_editor' }));

  // The center in view
  document.querySelector<HTMLElement>('.graph-node.is-center')?.scrollIntoView({ block: 'center', inline: 'center' });
}
