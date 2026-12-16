import assert from 'assert';
import { PR_PREVIEW_REUSABLE_WORKFLOW, pr_preview_workflow, project_dir_in_repo } from '../../shared/PrPreviewWorkflow';


suite('Workflow for the pull request build preview', () => {

  test('project folder relative to the git root', () => {
    assert.strictEqual(project_dir_in_repo('/repo', '/repo'), '.');
    assert.strictEqual(project_dir_in_repo('/repo/', '/repo'), '.');
    assert.strictEqual(project_dir_in_repo('/repo', '/repo/ibmi/app one'), 'ibmi/app one');
    assert.strictEqual(project_dir_in_repo('C:\\repo', 'C:\\repo\\ibmi\\app', '\\'), 'ibmi/app');
  });

  test('outside the repository or with characters that do not belong in a workflow: undefined', () => {
    assert.strictEqual(project_dir_in_repo('/repo', '/other'), undefined);
    assert.strictEqual(project_dir_in_repo('/repo', '/repository/app'), undefined);
    assert.strictEqual(project_dir_in_repo('/repo', "/repo/it's"), undefined);
    assert.strictEqual(project_dir_in_repo('/repo', '/repo/${{ github.token }}'), undefined);
    assert.strictEqual(project_dir_in_repo('/repo', '/repo/a\nb'), undefined);
    assert.strictEqual(project_dir_in_repo('/repo', '/repo/a/../b'), undefined);
  });

  test('project at the root: calls the reusable workflow without project-dir', () => {
    const yaml = pr_preview_workflow('.');
    assert.match(yaml, /^on:\n {2}pull_request:$/m);
    assert.match(yaml, /^ {2}contents: read$/m);
    assert.match(yaml, /^ {2}pull-requests: write$/m);
    assert.ok(yaml.includes(`    uses: ${PR_PREVIEW_REUSABLE_WORKFLOW}@main\n    with:\n      obi-ref: main\n`));
    assert.ok(!yaml.includes('project-dir'));
    assert.ok(yaml.endsWith('\n'));
  });

  test('project in a subfolder: project-dir quoted', () => {
    const yaml = pr_preview_workflow('ibmi/app one', 'v2.5.0');
    assert.ok(yaml.includes(`uses: ${PR_PREVIEW_REUSABLE_WORKFLOW}@v2.5.0\n`));
    assert.ok(yaml.includes("      obi-ref: v2.5.0\n      project-dir: 'ibmi/app one'\n"));
  });
});
