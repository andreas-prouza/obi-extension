// What the build list reads of the configuration files. Only the shape: AppConfig and the classes of the extended
// source processing (ESP) have it, and tests can pass plain objects.


export type Settings = Record<string, unknown>;

/** The merged app config */
export interface BuildConfig {
  general?: Settings;
  global?: {
    settings?: { general?: Settings; language?: Record<string, Settings> };
    cmds?: Record<string, string>;
    variables?: Settings;
    /** Source name, pattern, type ("rpgle.pgm") or *ALL → ids of the commands */
    steps?: Record<string, string[]>;
  };
}

/** A step: the id of a command ("global.cmds.x"), or an object of the extended source processing */
export type BuildStep = string | EspStep;

export interface EspStep {
  step?: string;
  /** A command to run instead of a step */
  cmd?: string;
  add_default_steps?: boolean;
  properties?: Settings;
  exit_point_script?: string;
}

export interface EspRule {
  conditions?: Record<string, unknown>;
  use_regex?: boolean;
  allow_multiple_matches?: boolean;
  steps?: BuildStep[];
}

export interface EspConfig {
  extended_source_processing?: EspRule[];
  /** Condition names already reported as unknown: once per build list, not once per source */
  unknown_conditions?: Set<string>;
}

/** Entry of a source in source-config.toml */
export interface SourceConfigEntry {
  settings?: Settings;
  'source-cmds'?: Record<string, string>;
  steps?: string[];
}

/** Variables of a source for its commands */
export interface SourceProperties {
  SOURCE: string;
  SOURCE_FILE_NAME: string;
  SOURCE_BASE_FILE_NAME: string;
  TARGET_LIB: string;
  TARGET_LIB_ORIG: string;
  OBJ_NAME: string;
  SRC_ATTR: string;
  SRC_TYPE: string;
  SOURCE_DESCRIPTION: string;
  OBJ_TEXT: string;
  SET_LIBL: string;
  [key: string]: unknown;
}
