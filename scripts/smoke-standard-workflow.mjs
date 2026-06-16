import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  advanceRun,
  createInstance,
  executeCurrentStage,
  initWorkspace,
  instantiateTemplate,
  recordCommandEvidence,
  recordFileArtifactEvidence,
  startRun,
  statusRun,
  validateRunById
} from '../src/runtime/kernel.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_ROOT = join(REPO_ROOT, '.tmp', 'standard-workflow-smoke');
const DEFAULT_RUN_ID = 'run-standard-workflow-smoke';

function argValue(name, fallback = null) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] ? process.argv[index + 1] : fallback;
}

async function main() {
  const root = resolve(argValue('--root', DEFAULT_ROOT));
  const runId = argValue('--run-id', DEFAULT_RUN_ID);
  const changeId = argValue('--change-id', 'change-standard-flow');
  const packageId = argValue('--package-id', 'software-delivery-standard-smoke');
  const testCommand = argValue('--test-command', 'npm test');
  const implementationPrompt = argValue(
    '--implementation-prompt',
    '/harness-next:harness run status --root . --run-id latest'
  );
  const keep = process.argv.includes('--keep');

  if (!keep) {
    await rm(root, { recursive: true, force: true });
  }
  await mkdir(root, { recursive: true });
  await initWorkspace({ root });

  const instantiated = await instantiateTemplate({
    root,
    templateId: 'software-delivery-standard',
    changeId,
    packageId,
    title: '标准软件交付流程 Smoke',
    intent: '验证用户配置意图到 HarnessSpec、PackageLock、InstanceLock、Run、codeagentcli、Evidence、Validation 的基础链路。',
    parameters: {
      change_id: changeId,
      test_command: testCommand,
      implementation_prompt: implementationPrompt,
      trace_provider: 'ccrt',
      trace_required: false
    },
    actor: 'smoke'
  });
  const packageLockPath = join(root, '.harness', 'packages', packageId, '1.0.0', 'package.lock.json');

  const instance = await createInstance({
    root,
    packageLockPath,
    request: 'Run standard software delivery workflow smoke',
    actor: 'codeagentcli',
    environment: 'local'
  });

  const run = await startRun({
    root,
    runId,
    request: 'Smoke standard workflow through codeagentcli plugin',
    packageLockPath,
    instanceLockPath: instance.instanceLockPath,
    runRequest: {
      source: 'smoke-standard-workflow',
      execution: { mode: 'local', auto_advance: true },
      inputs: {
        'codeagentcli.execute': {
          plugin_dir: REPO_ROOT,
          prompt: implementationPrompt,
          output_format: 'json',
          timeout_ms: 10 * 60 * 1000
        }
      }
    }
  });

  const changeDir = join(root, '.harness', 'changes', changeId);
  const specPath = join(changeDir, 'spec.md');
  const designPath = join(changeDir, 'design.md');

  await recordFileArtifactEvidence({ root, runId, subject: 'spec.md', path: specPath });
  const requirementExecution = await executeCurrentStage({ root, runId, actor: 'smoke' });

  await recordFileArtifactEvidence({ root, runId, subject: 'design.md', path: designPath });
  const designExecution = await executeCurrentStage({ root, runId, actor: 'smoke' });

  const developmentExecution = await executeCurrentStage({ root, runId, actor: 'smoke' });

  await recordCommandEvidence({
    root,
    runId,
    subject: testCommand,
    exitCode: 0,
    stdout: 'standard workflow smoke validation passed',
    stderr: ''
  });
  const testExecution = await executeCurrentStage({ root, runId, actor: 'smoke' });
  const validation = await validateRunById({ root, runId });
  const finalAdvance = await advanceRun({ root, runId }).catch((error) => ({
    status: 'terminal_or_no_transition',
    message: error.message
  }));
  const status = await statusRun({ root, runId });

  const report = {
    root,
    run_id: runId,
    change_id: changeId,
    package_lock_path: packageLockPath,
    instance_lock_path: instance.instanceLockPath,
    run_path: run.runDir,
    stages: [
      { stage_id: 'requirement_analysis', execution_status: requirementExecution.status },
      { stage_id: 'solution_design', execution_status: designExecution.status },
      { stage_id: 'code_development', execution_status: developmentExecution.status },
      { stage_id: 'test_validation', execution_status: testExecution.status }
    ],
    validation_status: validation.status,
    final_advance_status: finalAdvance.status,
    current_stage: status.current_stage,
    run_status: status.status
  };

  const expectedStageStatuses = ['advanced', 'advanced', 'advanced', 'completed'];
  const stageStatuses = report.stages.map((stage) => stage.execution_status);
  const passed =
    report.validation_status === 'pass' &&
    report.final_advance_status === 'completed' &&
    report.run_status === 'completed' &&
    expectedStageStatuses.every((expected, index) => stageStatuses[index] === expected);
  if (!passed) {
    report.status = 'failed';
  } else {
    report.status = 'passed';
  }

  const reportPath = join(REPO_ROOT, 'docs', 'review', 'standard-workflow-smoke.json');
  const markdownReportPath = join(REPO_ROOT, 'docs', 'review', 'standard-workflow-smoke.md');
  await mkdir(dirname(reportPath), { recursive: true });
  await writeFile(reportPath, `${JSON.stringify(report, null, 2)}\n`, 'utf8');
  await writeFile(markdownReportPath, renderMarkdownReport(report), 'utf8');
  console.log(JSON.stringify(report, null, 2));
  if (!passed) {
    process.exitCode = 1;
  }
}

function renderMarkdownReport(report) {
  const rows = report.stages
    .map((stage) => `| ${stage.stage_id} | ${stage.execution_status} |`)
    .join('\n');
  return [
    '# 标准软件交付流程 Smoke 报告',
    '',
    `- 状态：${report.status}`,
    `- Run：${report.run_id}`,
    `- 目标根目录：${report.root}`,
    `- PackageLock：${report.package_lock_path}`,
    `- InstanceLock：${report.instance_lock_path}`,
    `- Run 目录：${report.run_path}`,
    `- Validation：${report.validation_status}`,
    `- 最终状态：${report.run_status}`,
    '',
    '| 阶段 | 执行状态 |',
    '| --- | --- |',
    rows,
    ''
  ].join('\n');
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
