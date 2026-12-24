import * as vscode from 'vscode';


/**
 * Renders the page of a webview again with `script`, which runs after the page script is ready.
 * In the script, enter(id, value) types into a field and click(selector) clicks a button.
 */
export function run_in_page(webview: vscode.Webview, script: string): void {
  const nonce = /nonce="([^"]+)"/.exec(webview.html)?.[1];
  // A module, as the page script before it: its load listener runs after the one of the page
  webview.html = webview.html.replace('</body>', () => `<script type="module" nonce="${nonce}">
    const enter = (id, value) => {
      const field = document.getElementById(id);
      field.value = value;
      field.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const click = selector => document.querySelector(selector).click();
    window.addEventListener('load', () => { ${script} });
  </script></body>`);
}


/** Waits up to 10 seconds for the condition; its last result */
export async function wait_for(condition: () => boolean): Promise<boolean> {
  for (let i = 0; i < 400 && !condition(); i++)
    await new Promise(resolve => setTimeout(resolve, 25));
  return condition();
}


/**
 * Renders the page of a webview again and returns what `script` returns (the body of an async function, runs after
 * the page is ready). With enter and click as in run_in_page, and until(condition), as some libraries react with a delay.
 */
export async function ask_page<T>(webview: vscode.Webview, script: string): Promise<T> {
  const nonce = /nonce="([^"]+)"/.exec(webview.html)?.[1];
  // acquireVsCodeApi works only once per page, and most page scripts call it themselves
  webview.html = webview.html.replace('</head>', () => `<script nonce="${nonce}">
    { const api = acquireVsCodeApi(); window.test_api = api; window.acquireVsCodeApi = () => api; }
  </script></head>`);

  return new Promise<T>((resolve, reject) => {
    const timeout = setTimeout(() => done(() => reject(new Error('The page did not answer'))), 15000);
    const answer = webview.onDidReceiveMessage((message: { command?: string; result: T; error?: string }) => {
      if (message.command === 'test_answer')
        done(() => message.error === undefined ? resolve(message.result) : reject(new Error(message.error)));
    });
    const done = (settle: () => void) => {
      clearTimeout(timeout);
      answer.dispose();
      settle();
    };
    run_in_page(webview, `
      const until = async condition => {
        for (let i = 0; i < 200 && !condition(); i++)
          await new Promise(resolve => setTimeout(resolve, 25));
        if (!condition())
          throw new Error('Not reached: ' + condition);
      };
      (async () => { ${script} })().then(
        result => window.test_api.postMessage({ command: 'test_answer', result }),
        error => window.test_api.postMessage({ command: 'test_answer', error: String(error?.stack ?? error) }));
    `);
  });
}
