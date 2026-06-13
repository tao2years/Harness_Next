import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const MODULE_DIR = dirname(fileURLToPath(import.meta.url));
const DEFAULT_ADAPTER_DIR = join(MODULE_DIR, '..', '..', 'adapters');

export async function loadAdapterRegistry({ adapterDir = DEFAULT_ADAPTER_DIR } = {}) {
  const manifests = await loadAdapterManifests(adapterDir);
  return {
    adapters: Object.fromEntries(manifests.map((manifest) => [manifest.adapter_id, manifest]))
  };
}

async function loadAdapterManifests(adapterDir) {
  const fileNames = (await readdir(adapterDir)).filter((name) => name.endsWith('.manifest.json')).sort();
  const manifests = [];
  for (const fileName of fileNames) {
    const manifest = JSON.parse(await readFile(join(adapterDir, fileName), 'utf8'));
    validateAdapterManifest(manifest, fileName);
    manifests.push(manifest);
  }
  return manifests;
}

function validateAdapterManifest(manifest, fileName) {
  if (!manifest || typeof manifest !== 'object') {
    throw new Error(`Adapter manifest is invalid: ${fileName}`);
  }
  if (!isNonEmptyString(manifest.adapter_id)) {
    throw new Error(`Adapter manifest adapter_id is required: ${fileName}`);
  }
  if (!Array.isArray(manifest.capabilities)) {
    throw new Error(`Adapter manifest capabilities must be an array: ${manifest.adapter_id}`);
  }
  for (const capability of manifest.capabilities) {
    if (!isNonEmptyString(capability.operation)) {
      throw new Error(`Adapter capability operation is required: ${manifest.adapter_id}`);
    }
    if (!['enforced', 'observed', 'unsupported'].includes(capability.enforceability)) {
      throw new Error(`Adapter capability enforceability is invalid: ${manifest.adapter_id} ${capability.operation}`);
    }
  }
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '';
}
