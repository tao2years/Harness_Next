import { mkdir, readFile, writeFile, appendFile } from 'node:fs/promises';
import { dirname } from 'node:path';

export async function ensureDir(path) {
  await mkdir(path, { recursive: true });
}

export async function ensureParentDir(path) {
  await ensureDir(dirname(path));
}

export async function readJsonFile(path, fallback = null) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return fallback;
    }
    throw error;
  }
}

export async function writeJsonFile(path, value) {
  await ensureParentDir(path);
  await writeFile(path, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

export async function appendJsonLine(path, value) {
  await ensureParentDir(path);
  await appendFile(path, `${JSON.stringify(value)}\n`, 'utf8');
}

export async function readJsonLines(path) {
  try {
    const text = await readFile(path, 'utf8');
    return text
      .split(/\r?\n/)
      .filter((line) => line.trim().length > 0)
      .map((line) => JSON.parse(line));
  } catch (error) {
    if (error.code === 'ENOENT') {
      return [];
    }
    throw error;
  }
}
