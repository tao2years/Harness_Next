#!/usr/bin/env node
import { createServer } from 'node:http';
import { join } from 'node:path';
import { ensureDir, writeJsonFile } from '../src/core/fs.mjs';

function parseArgs(argv) {
  const args = {
    root: process.cwd(),
    host: '127.0.0.1',
    port: 8787
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    const next = () => argv[++index];
    if (token === '--root') args.root = next();
    else if (token === '--host') args.host = next();
    else if (token === '--port') args.port = Number(next());
    else if (token === '--help' || token === '-h') args.help = true;
    else throw new Error(`Unknown argument: ${token}`);
  }
  return args;
}

export async function startMockCloudSyncServer(options = {}) {
  if (options.help) {
    return { help: usage() };
  }
  const root = options.root ?? process.cwd();
  const host = options.host ?? '127.0.0.1';
  const port = Number(options.port ?? 8787);
  const storeRoot = join(root, '.harness', 'cloud-sync', 'mock');
  await ensureDir(storeRoot);
  const server = createServer(async (request, response) => {
    try {
      if (request.method !== 'POST') {
        sendJson(response, 405, { error: 'method_not_allowed' });
        return;
      }
      const match = new URL(request.url, `http://${request.headers.host}`).pathname
        .match(/^\/projects\/([^/]+)\/harness\/runs\/([^/]+)\/sync$/);
      if (!match) {
        sendJson(response, 404, { error: 'not_found' });
        return;
      }
      const [, projectId, runId] = match.map(decodeURIComponent);
      const payload = await readJsonBody(request);
      const receivedAt = new Date().toISOString();
      const receiptId = `mock-sync-${receivedAt.replace(/[:.]/g, '-')}`;
      const receiptPath = join(storeRoot, projectId, runId, `${receiptId}.json`);
      await writeJsonFile(receiptPath, {
        schema_version: 1,
        kind: 'harness_next.mock_cloud_sync_record',
        receipt_id: receiptId,
        project_id: projectId,
        run_id: runId,
        received_at: receivedAt,
        payload
      });
      sendJson(response, 202, {
        status: 'accepted',
        receipt_id: receiptId,
        project_id: projectId,
        run_id: runId,
        receipt_path: receiptPath
      });
    } catch (error) {
      sendJson(response, 500, { error: error.message });
    }
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  return {
    server,
    url: `http://${host}:${port}`,
    endpoint: `http://${host}:${port}/projects/{project_id}/harness/runs/{run_id}/sync`,
    store_root: storeRoot
  };
}

async function readJsonBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  return text ? JSON.parse(text) : {};
}

function sendJson(response, statusCode, body) {
  response.writeHead(statusCode, { 'content-type': 'application/json' });
  response.end(JSON.stringify(body, null, 2));
}

function usage() {
  return [
    'Usage: node scripts/mock-cloud-sync-server.mjs --root <project> --host 127.0.0.1 --port 8787',
    '',
    'Endpoint:',
    '  POST /projects/{project_id}/harness/runs/{run_id}/sync',
    '',
    'Records are stored under:',
    '  .harness/cloud-sync/mock/{project_id}/{run_id}/{receipt_id}.json'
  ].join('\n');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  startMockCloudSyncServer(parseArgs(process.argv.slice(2)))
    .then((result) => {
      if (result.help) {
        console.log(result.help);
        return;
      }
      console.log(JSON.stringify({
        url: result.url,
        endpoint: result.endpoint,
        store_root: result.store_root
      }, null, 2));
    })
    .catch((error) => {
      console.error(error.stack || error.message);
      process.exitCode = 1;
    });
}
