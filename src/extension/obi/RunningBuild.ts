import * as vscode from 'vscode';
import type { RunningBuildState } from '../../shared/messages/BuildSummaryMessages';


/**
 * The build that runs right now, for the build summary: from the confirmed start until the results are downloaded.
 * OperationLock is held longer (preview and questions before the build) and by other operations too.
 */
export class RunningBuild {

  private static state: RunningBuildState | undefined = undefined;
  private static readonly _on_did_change = new vscode.EventEmitter<RunningBuildState | undefined>();
  /** Fires with the new state, or undefined when the build ended (finished, failed or cancelled) */
  public static readonly on_did_change = RunningBuild._on_did_change.event;


  public static get current(): RunningBuildState | undefined {
    return RunningBuild.state;
  }


  public static start(): void {
    RunningBuild.set({ started: Date.now(), step: '', line: '' });
  }


  /** What the build does now; `line`: latest output of the IBM i. Ignored if no build runs. */
  public static report(step: string, line: string = ''): void {
    if (RunningBuild.state)
      RunningBuild.set({ started: RunningBuild.state.started, step, line });
  }


  public static finish(): void {
    if (RunningBuild.state)
      RunningBuild.set(undefined);
  }


  private static set(state: RunningBuildState | undefined): void {
    RunningBuild.state = state;
    RunningBuild._on_did_change.fire(state);
  }
}
