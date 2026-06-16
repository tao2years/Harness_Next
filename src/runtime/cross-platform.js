import { spawn } from 'node:child_process'

export function runCommandCrossPlatform(command, { cwd, env = {}, onStdout = () => {}, onStderr = () => {} } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, {
      cwd,
      env: { ...process.env, ...env },
      shell: true,
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''

    child.stdout.on('data', chunk => {
      const text = chunk.toString()
      stdout += text
      onStdout(text)
    })
    child.stderr.on('data', chunk => {
      const text = chunk.toString()
      stderr += text
      onStderr(text)
    })
    child.on('close', code => resolve({ code, stdout, stderr }))
    child.on('error', error => resolve({ code: 1, stdout, stderr: `${stderr}${error.message}` }))
  })
}
