import { sha256Hex } from '../core/hash.mjs';

export function projectRunState(events) {
  const state = {
    run_id: events[0]?.run_id ?? null,
    status: 'new',
    current_stage: null,
    event_count: events.length,
    last_event_hash: events.at(-1)?.event_hash ?? null
  };

  for (const event of events) {
    if (event.run_id) {
      state.run_id = event.run_id;
    }
    if (event.type === 'run.started') {
      state.status = 'running';
    }
    if (event.type === 'stage.entered') {
      state.current_stage = event.stage_id ?? state.current_stage;
      state.status = event.result?.status ?? state.status;
    }
    if (event.type === 'stage.exited') {
      state.current_stage = event.result?.next_stage ?? state.current_stage;
    }
    if (event.type === 'run.blocked') {
      state.status = 'blocked';
      state.current_stage = event.stage_id ?? state.current_stage;
      state.blocked_reason = event.result?.reason ?? 'blocked';
    }
    if (event.type === 'validation.completed' && event.result?.status === 'pass') {
      state.status = 'validated';
      delete state.blocked_reason;
    }
    if (event.type === 'run.completed') {
      state.status = 'completed';
      delete state.blocked_reason;
    }
  }

  return state;
}

export function stateHash(state) {
  return sha256Hex(state);
}
