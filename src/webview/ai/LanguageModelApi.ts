import * as vscode from 'vscode';
import { version_at_least } from '../../shared/Version';


/*
 * The Language Model Tools API (vscode.lm.registerTool) is stable from VS Code 1.95. The minimum version of this
 * extension is older (engines.vscode) and @types/vscode must not be newer than that, so the parts used here are
 * declared locally (as in TimelineApi.ts).
 *
 * When engines.vscode is raised to 1.95 or newer: delete this file and use vscode.lm.registerTool,
 * vscode.LanguageModelToolResult and vscode.LanguageModelTextPart directly.
 */

export const LM_TOOLS_MIN_VERSION = '1.95.0';


export interface ObiToolInvocation {
  /** The input the model sent; checked by the tool */
  readonly input: unknown;
}

export interface ObiLanguageModelTool {
  invoke(options: ObiToolInvocation, token: vscode.CancellationToken): vscode.ProviderResult<unknown>;
  prepareInvocation?(options: ObiToolInvocation, token: vscode.CancellationToken): vscode.ProviderResult<{ invocationMessage?: string }>;
}

export interface LanguageModelToolsApi {
  registerTool(name: string, tool: ObiLanguageModelTool): vscode.Disposable;
  /** vscode.LanguageModelToolResult with one vscode.LanguageModelTextPart */
  text_result(text: string): unknown;
}


interface StableLmNamespace {
  lm?: { registerTool?: unknown };
  LanguageModelToolResult?: unknown;
  LanguageModelTextPart?: unknown;
}


/** The stable tools API, or undefined before VS Code 1.95 */
export function language_model_tools_api(version: string = vscode.version): LanguageModelToolsApi | undefined {
  if (!version_at_least(version, LM_TOOLS_MIN_VERSION))
    return undefined;

  try {
    const ns = vscode as unknown as StableLmNamespace;
    const register = ns.lm?.registerTool;
    const result_class = ns.LanguageModelToolResult;
    const text_class = ns.LanguageModelTextPart;
    if (typeof register !== 'function' || typeof result_class !== 'function' || typeof text_class !== 'function')
      return undefined;

    const ResultClass = result_class as new (content: unknown[]) => unknown;
    const TextClass = text_class as new (value: string) => unknown;
    return {
      registerTool: (name, tool) => (register as LanguageModelToolsApi['registerTool']).call(ns.lm, name, tool),
      text_result: text => new ResultClass([new TextClass(text)]),
    };
  }
  catch {
    return undefined;
  }
}
