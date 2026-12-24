// Which diagnostics of OBI are shown in the Problems view and the editor (setting obi.diagnostics.show)


/** Severity classes of IBM i compile messages: 00–09, 10–19, 20–29, 30–39, 40 and up */
export const SEVERITY_LEVELS = ['information', 'warning', 'error', 'severe', 'terminal'] as const;
export type SeverityLevel = typeof SEVERITY_LEVELS[number];

/** Copybooks of a source that are missing in dependency.json (in the source), wrong entries of dependency.json (in the file) */
export const DEPENDENCY_FINDINGS = ['dependencyDetection', 'dependencyCheck'] as const;

export const DIAGNOSTIC_KINDS = [...SEVERITY_LEVELS, ...DEPENDENCY_FINDINGS] as const;
export type DiagnosticKind = typeof DIAGNOSTIC_KINDS[number];


export function severity_level(severity: number): SeverityLevel {
  if (severity < 10)
    return 'information';
  if (severity < 20)
    return 'warning';
  if (severity < 30)
    return 'error';
  if (severity < 40)
    return 'severe';
  return 'terminal';
}


/** The kinds to show, from the value of the setting: only an explicit `false` hides one (missing keys, other values: shown) */
export function shown_kinds(setting: unknown): ReadonlySet<DiagnosticKind> {
  const value = typeof setting === 'object' && setting !== null ? setting as Record<string, unknown> : {};
  return new Set(DIAGNOSTIC_KINDS.filter(kind => value[kind] !== false));
}
