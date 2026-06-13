import { appendJsonLine, readJsonLines } from '../core/fs.mjs';
import { sha256Hex } from '../core/hash.mjs';

export async function appendEvent(eventsPath, event) {
  const existing = await readEvents(eventsPath);
  const previous = existing.at(-1);
  const sealed = sealEvent({
    schema_version: event.schema_version ?? 1,
    timestamp: event.timestamp ?? new Date().toISOString(),
    ...event,
    seq: existing.length + 1,
    prev_event_hash: previous?.event_hash ?? null
  });
  await appendJsonLine(eventsPath, sealed);
  return sealed;
}

export async function readEvents(eventsPath) {
  return readJsonLines(eventsPath);
}

export async function validateEventChain(eventsPath) {
  const events = await readEvents(eventsPath);
  const failures = [];
  let previousHash = null;

  for (const [index, event] of events.entries()) {
    const expectedSeq = index + 1;
    if (event.seq !== expectedSeq) {
      failures.push({
        seq: event.seq,
        message: `seq mismatch: expected ${expectedSeq}, got ${event.seq}`
      });
    }
    if (event.prev_event_hash !== previousHash) {
      failures.push({
        seq: event.seq,
        message: 'prev_event_hash mismatch'
      });
    }
    const expectedHash = eventHash(event);
    if (event.event_hash !== expectedHash) {
      failures.push({
        seq: event.seq,
        message: 'hash mismatch'
      });
    }
    previousHash = event.event_hash;
  }

  return { ok: failures.length === 0, failures };
}

export function sealEvent(event) {
  const withoutHash = { ...event };
  delete withoutHash.event_hash;
  return {
    ...withoutHash,
    event_hash: sha256Hex(withoutHash)
  };
}

export function eventHash(event) {
  const withoutHash = { ...event };
  delete withoutHash.event_hash;
  return sha256Hex(withoutHash);
}
