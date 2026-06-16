import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

import { NextResponse } from 'next/server'

import { buildPlugin } from '../../../../src/builder/build-plugin.js'
import { createPluginZip } from '../../../../src/dashboard/package-plugin.js'
import { serializeWorkflowConfig } from '../../../../src/dashboard/workflow-config.js'
import { parseYaml } from '../../../../src/workflow/yaml.js'
import { validateWorkflow } from '../../../../src/workflow/validate.js'

function safeName(value, fallback) {
  return String(value || fallback).replace(/[^a-zA-Z0-9_.-]/g, '-').replace(/^-+|-+$/g, '') || fallback
}

export async function POST(request) {
  const body = await request.json()
  const yaml = serializeWorkflowConfig(body.workflow || {})
  const document = parseYaml(yaml)
  const validation = validateWorkflow(document)
  if (!validation.valid) {
    return NextResponse.json({
      ok: false,
      message: 'Workflow 校验失败，未生成 Plugin。',
      errors: validation.errors,
      yaml,
    }, { status: 400 })
  }

  const workflowId = safeName(document.workflow.id, 'workflow')
  const pluginName = safeName(body.pluginName, `harness-${workflowId}`)
  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14)
  const buildRoot = path.join(process.cwd(), 'generated', 'dashboard', `${stamp}-${pluginName}`)
  const workflowPath = path.join(buildRoot, 'workflow.yaml')
  const pluginDir = path.join(buildRoot, pluginName)
  const downloadsDir = path.join(process.cwd(), 'generated', 'downloads')
  const zipFile = `${stamp}-${pluginName}.zip`
  const zipPath = path.join(downloadsDir, zipFile)

  await mkdir(buildRoot, { recursive: true })
  await mkdir(downloadsDir, { recursive: true })
  await writeFile(workflowPath, yaml, 'utf8')
  await buildPlugin({ workflowPath, outDir: pluginDir, pluginName })
  const zip = await createPluginZip({ sourceDir: pluginDir, zipPath })

  return NextResponse.json({
    ok: true,
    message: 'Plugin 已生成并打包。',
    pluginDir,
    zipPath: zip.zipPath,
    fileCount: zip.fileCount,
    downloadUrl: `/api/plugin/download?file=${encodeURIComponent(zipFile)}`,
    yaml,
  })
}
