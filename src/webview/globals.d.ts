declare global {
  /** tom-select.complete.min.js from out/vendor (global, see scripts/copy-vendor.js) */
  class TomSelect {
    constructor(selector: string | HTMLElement, options: Record<string, unknown>);
  }

  /** For inline handlers and custom build summary templates (show_changes.ts) */
  interface Window {
    showAlert: (text: string, type?: 'error' | 'info' | 'success') => void;
    vscode: { postMessage(message: unknown): void };
  }

  interface HTMLElementTagNameMap {
    "vscode-option": HTMLElement & { value: string; selected?: boolean };
    "vscode-dropdown": HTMLElement & { value: string };
    "vscode-button": HTMLElement;
  }
}

// The 'export {}' is necessary to make this a module file
export {};