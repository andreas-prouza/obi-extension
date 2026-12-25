// Messages of the build summary webview (show_changes.ts → BuildSummary.ts)
import { MessageOf, is_boolean, is_index, is_number, is_source_name, is_string, is_string_array, is_string_array_record, json_value, matches, one_of, optional } from './MessageGuard';


export const BUILD_SUMMARY_REQUESTS = {
  show_log: { type: one_of('joblog', 'stdout', 'stderr'), level: is_string, source: is_source_name, cmd_index: is_number },
  // from_start: every command runs again (docs/features/done/build-from-start.md); custom templates may leave it out
  run_build: { ignore_sources: is_string_array, ignore_sources_cmd: is_string_array_record, from_start: optional(is_boolean) },
  // Checkbox of a source or a command: written to the displayed compile-list.json at once
  ignore_source: { source: is_source_name, ignore: is_boolean },
  ignore_cmd: { level: is_string, source: is_source_name, cmd_index: is_index, ignore: is_boolean },
  open_file: { source: is_source_name },
  add_source: {},
  // All sources of the displayed build list to a build package (docs/features/done/build-packages.md)
  add_to_build_package: {},
  edit_cmd: { level: is_string, source: is_source_name, cmd_index: is_number },
  // i-Releaser workflow for the displayed build list: URL, token and workflow are chosen in the extension
  start_deployment: {},
  // Banner and toolbar: update the commands of the current list from the configuration
  refresh_cmds: {},
  // Action on a stage of the deployment the summary shows; which deployment, and whether the action is allowed, decides the extension
  deployment_action: { action: one_of('show_log', 'continue', 'run_all'), stage_id: matches(/^[A-Za-z0-9_-]{1,64}$/) },
  // Box of the running build
  cancel_build: {},
  show_build_output: {},
  // Sent by custom build summary templates (window.vscode.postMessage)
  save_custom_data: { type: matches(/^[a-z][a-z0-9_-]{0,63}$/), data: json_value(1_000_000) },
};

export type BuildSummaryRequest = MessageOf<typeof BUILD_SUMMARY_REQUESTS>;


/** The build that runs right now, as the page shows it (message running_build, extension → page) */
export interface RunningBuildState {
  /** Date.now() of the start */
  started: number;
  /** What the build does now; '' right after the start */
  step: string;
  /** Latest output line of the IBM i, '' if there is none */
  line: string;
}
