#!/usr/bin/env node
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createWorkbenchServer } from '../src/workbench/server.mjs';

export function parseWorkbenchArgs(argv = process.argv.slice(2)) {
  const parsed = {
    root: process.cwd(),
    host: '127.0.0.1',
    port: 4788
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === '--root') {
      parsed.root = requireValue(argv, index, token);
      index += 1;
    } else if (token === '--host') {
      parsed.host = requireValue(argv, index, token);
      index += 1;
    } else if (token === '--port') {
      parsed.port = parsePort(requireValue(argv, index, token));
      index += 1;
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }
  return parsed;
}

export function runWorkbenchServer(argv = process.argv.slice(2)) {
  const args = parseWorkbenchArgs(argv);
  const server = createWorkbenchServer({ root: args.root });
  server.listen(args.port, args.host, () => {
    process.stdout.write(`Harness_Next Workbench: http://${args.host}:${args.port}\n`);
    process.stdout.write(`Workspace: ${args.root}\n`);
  });
  return server;
}

function requireValue(argv, index, token) {
  const value = argv[index + 1];
  if (!value || value.startsWith('--')) {
    throw new Error(`Missing value for ${token}`);
  }
  return value;
}

function parsePort(value) {
  const port = Number(value);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) {
    throw new Error(`Invalid --port: ${value}`);
  }
  return port;
}

function isMainModule(metaUrl, argvPath) {
  if (!argvPath) {
    return false;
  }
  return resolve(fileURLToPath(metaUrl)) === resolve(argvPath);
}

if (isMainModule(import.meta.url, process.argv[1])) {
  try {
    runWorkbenchServer();
  } catch (error) {
    process.stderr.write(`${error.stack ?? error.message}\n`);
    process.exitCode = 1;
  }
}
