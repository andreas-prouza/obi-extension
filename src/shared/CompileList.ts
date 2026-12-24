// Generated from asserts/schemas/compile-list.schema.json (npm run generate:types): change the schema, not this file.


/** The build list: what is built, in which order and with which commands. Written by OBI, also holds the results of a build. */
export interface CompileList {
  /** Creation or last update of the list. */
  timestamp?: string;
  /** Fingerprint of the configuration the commands were generated from (VS Code extension). If it differs from the current one, the commands can be updated. */
  config_stamp?: string;
  /** Git state of the project. */
  git?: CompileListGit;
  /** The build package the list was created for (.obi/build-packages/<name>.json). */
  package?: CompileListPackage;
  /** Branch build (OBI backend): mode, branch, ticket and libraries of the build. */
  build_context?: Record<string, unknown>;
  /** Build history: user profile of the build, empty for the default one. */
  profile?: string;
  /** Older versions: the configuration of the build. Now in config.json of the build history. */
  config?: Record<string, unknown>;
  /** Data saved by a custom build summary template. */
  custom_data?: Record<string, unknown>;
  /** Build levels in the order they are built. */
  compiles: CompileLevel[];
  [key: string]: unknown;
}


/** Git state of the project. */
export interface CompileListGit {
  /** Branch; missing if HEAD is detached. */
  branch?: string;
  /** Commit hash. */
  commit?: string;
  /** Branch build: there were uncommitted changes in the source folder. */
  dirty?: boolean;
  [key: string]: unknown;
}


/** The build package the list was created for (.obi/build-packages/<name>.json). */
export interface CompileListPackage {
  /** Name of the build package. */
  name: string;
  /** Description of the build package. */
  description?: string;
  [key: string]: unknown;
}


export interface CompileLevel {
  /** Number of the level. */
  level: number;
  /** Sources of this level. */
  sources: CompileSource[];
  [key: string]: unknown;
}


export interface CompileSource {
  /** The source. */
  source: string;
  /** Status of the source. */
  status?: string;
  /** Hash of the source after a successful build. */
  hash?: string;
  /** Skip this source in the build. */
  ignore?: boolean;
  /** Computed values and source-specific settings, for information. */
  variables?: Record<string, unknown>;
  /** Commands of this source, in the order they run. */
  cmds: CompileCmd[];
  [key: string]: unknown;
}


export interface CompileCmd {
  /** The command. */
  cmd: string;
  /** Status of the command. */
  status?: string;
  /** When the command started last (OBI backend). With `updated` of a finished command: its duration. */
  started?: string;
  /** Time of the last status change. */
  updated?: string;
  /** Exit code of the command. */
  'exit-code'?: number;
  /** Output of the command (spooled file). */
  stdout?: string;
  /** Error output of the command. */
  stderr?: string;
  /** Job log of the command. */
  joblog?: string;
  /** Skip this command in the build. */
  ignore?: boolean;
  /** What a step of the extended source processing sets itself. */
  properties?: Record<string, unknown>;
  /** Changes made to the command in the build summary. */
  'change-history'?: CmdChange[];
  [key: string]: unknown;
}


export interface CmdChange {
  type?: string;
  user?: string;
  /** The command before the change. */
  original?: string;
  timestamp?: string;
  [key: string]: unknown;
}
