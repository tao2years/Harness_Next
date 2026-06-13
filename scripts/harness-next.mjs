#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  initWorkspace,
  startRun,
  statusRun,
  validateRunById,
  recoverRun,
  recordCommandEvidence
} from '../src/runtime/kernel.mjs';

export function parseCliArgs(argv) {
  const [command, ...rest] = argv;
  const parsed = {
    command,
    root: process.cwd()
  };
  let args = rest;
  if (command === 'evidence') {
    parsed.subcommand = args[0];
    args = args.slice(1);
  }
  for (let index = 0; index < args.length; index += 1) {
    const token = args[index];
    if (token === '--root') {
      parsed.root = args[++index];
    } else if (token === '--request') {
      parsed.request = args[++index];
    } else if (token === '--request-file') {
      parsed.requestFile = args[++index];
    } else if (token === '--run-id') {
      parsed.runId = args[++index];
    } else if (token === '--subject') {
      parsed.subject = args[++index];
    } else if (token === '--exit-code') {
      parsed.exitCode = Number(args[++index]);
    } else if (token === '--stdout') {
      parsed.stdout = args[++index];
    } else if (token === '--stderr') {
      parsed.stderr = args[++index];
    } else {
      throw new Error(`Unknown argument: ${token}`);
    }
  }
  return parsed;
}

export async function runCli(argv = process.argv.slice(2)) {
  const args = parseCliArgs(argv);
  const command = args.command;
  if (command === 'init') {
    return initWorkspace({ root: args.root });
  }
  if (command === 'run') {
    const request = args.requestFile
      ? await readFile(args.requestFile, 'utf8')
      : args.request ?? 'Harness run';
    return startRun({ root: args.root, request: request.trim(), runId: args.runId });
  }
  if (command === 'status') {
    return statusRun({ root: args.root, runId: args.runId ?? 'latest' });
  }
  if (command === 'validate') {
    return validateRunById({ root: args.root, runId: args.runId ?? 'latest' });
  }
  if (command === 'recover') {
    return recoverRun({ root: args.root, runId: args.runId ?? 'latest' });
  }
  if (command === 'evidence' && args.subcommand === 'command-result') {
    return recordCommandEvidence({
      root: args.root,
      runId: args.runId ?? 'latest',
      subject: args.subject,
      exitCode: args.exitCode,
      stdout: args.stdout ?? '',
      stderr: args.stderr ?? ''
    });
  }
  throw new Error(`Unsupported harness command: ${command}`);
}

export function isMainModule(metaUrl, argvPath) {
  if (!argvPath) {
    return false;
  }
  return resolve(fileURLToPath(metaUrl)) === resolve(argvPath);
}

if (isMainModule(import.meta.url, process.argv[1])) {
  runCli()
    .then((result) => {
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    })
    .catch((error) => {
      process.stderr.write(`${error.stack ?? error.message}\n`);
      process.exitCode = 1;
    });
}
