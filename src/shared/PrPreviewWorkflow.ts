// Workflow file for the build preview on pull requests (docs/features/done/pr-build-preview.md).
// The logic lives in the OBI backend (reusable workflow .github/workflows/pr-build-preview.yml);
// this only writes the small workflow that calls it. Pure: unit-tested in plain Node.

/** Path of the workflow file, relative to the root of the git repository */
export const PR_PREVIEW_WORKFLOW_FILE = '.github/workflows/obi-build-preview.yml';

/** Reusable workflow in the OBI backend repository */
export const PR_PREVIEW_REUSABLE_WORKFLOW = 'andreas-prouza/obi/.github/workflows/pr-build-preview.yml';


/**
 * Folder of the OBI project relative to the git root, '/'-separated ('.' if the same).
 * Undefined if the project is not inside the repository or the path has characters that don't belong in a workflow.
 */
export function project_dir_in_repo(git_root: string, project_dir: string, sep: string = '/'): string | undefined {
  const normalize = (p: string) => p.split(sep).join('/').replace(/\/+$/, '');
  const root = normalize(git_root);
  const project = normalize(project_dir);
  if (project === root)
    return '.';
  if (!project.startsWith(`${root}/`))
    return undefined;
  const relative = project.slice(root.length + 1);
  if (!/^[A-Za-z0-9._ /-]+$/.test(relative) || relative.split('/').some(part => part === '' || part === '.' || part === '..'))
    return undefined;
  return relative;
}


/** YAML of the workflow that calls the reusable workflow of OBI on every pull request */
export function pr_preview_workflow(project_dir: string, obi_ref: string = 'main'): string {
  const lines = [
    '# OBI build preview: a comment on each pull request with the objects the change builds again, by level.',
    '# Docs: https://github.com/andreas-prouza/obi/blob/main/docs/pr-build-preview.md',
    '# Pin `uses` and `obi-ref` to the same OBI release tag or commit: `main` follows every change of OBI.',
    'name: OBI build preview',
    '',
    'on:',
    '  pull_request:',
    '',
    'permissions:',
    '  contents: read',
    '  pull-requests: write',
    '',
    'jobs:',
    '  preview:',
    `    uses: ${PR_PREVIEW_REUSABLE_WORKFLOW}@${obi_ref}`,
    '    with:',
    `      obi-ref: ${obi_ref}`,
  ];
  if (project_dir !== '.')
    lines.push(`      project-dir: '${project_dir.replace(/'/g, "''")}'`);
  return `${lines.join('\n')}\n`;
}
