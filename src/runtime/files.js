import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

export function toPosixPath(filePath) {
  return filePath.split(path.sep).join('/')
}

export async function ensureDir(dir) {
  await mkdir(dir, { recursive: true })
}

export async function readJson(filePath, fallback = null) {
  try {
    return JSON.parse(await readFile(filePath, 'utf8'))
  } catch (error) {
    if (error && error.code === 'ENOENT') return fallback
    throw error
  }
}

export async function writeJson(filePath, value) {
  await ensureDir(path.dirname(filePath))
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

export async function writeText(filePath, value) {
  await ensureDir(path.dirname(filePath))
  await writeFile(filePath, value, 'utf8')
}
