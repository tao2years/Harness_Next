import { sha256Hex } from '../core/hash.mjs';

export function createCheckpoint({
  runId,
  eventSeq,
  eventHash,
  packageHash,
  instanceHash,
  state,
  reason,
  createdBy = 'runtime'
}) {
  const stateHash = sha256Hex(state);
  const checkpointSeed = {
    run_id: runId,
    event_seq: eventSeq,
    event_hash: eventHash,
    package_lock_hash: packageHash,
    instance_lock_hash: instanceHash,
    state_hash: stateHash,
    reason
  };
  return {
    checkpoint_id: `cp-${sha256Hex(checkpointSeed).slice(0, 16)}`,
    run_id: runId,
    event_seq: eventSeq,
    event_hash: eventHash,
    package_lock_hash: packageHash,
    instance_lock_hash: instanceHash,
    state_hash: stateHash,
    reason,
    created_by: createdBy,
    created_at: new Date().toISOString()
  };
}
