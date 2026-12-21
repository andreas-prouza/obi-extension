// Page script of the build statistics (docs/features/done/build-statistics.md)
import { typed_post } from "../../tools/javascript/post";
import type { BuildStatisticsRequest } from "../../../shared/messages/BuildStatisticsMessages";


const vscode = acquireVsCodeApi();
const post = typed_post<BuildStatisticsRequest>(vscode);

window.addEventListener("load", main);


function value_of(id: string): string {
  return (document.getElementById(id) as HTMLSelectElement | null)?.value ?? '';
}


function main() {

  document.querySelectorAll<HTMLSelectElement>('.stats-filter').forEach(select => select.addEventListener('change', () => {
    const period = value_of('period');
    post({
      command: 'set_filter',
      period: period === '7' || period === '90' || period === 'all' ? period : '30',
      package: value_of('package'),
      branch: value_of('branch'),
    });
  }));

  document.querySelectorAll<HTMLButtonElement>('.stats-source[data-source]').forEach(button =>
    button.addEventListener('click', () => post({ command: 'open_source', source: button.dataset.source ?? '' })));

  document.querySelectorAll<HTMLButtonElement>('.stats-build[data-dir]').forEach(button =>
    button.addEventListener('click', () => post({ command: 'open_build', dir: button.dataset.dir ?? '' })));
}
