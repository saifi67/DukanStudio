// Job event name constants shared by the job store and the SSE route.
// Keeping these in one module guarantees the store's emitter and the wire
// event translation layer (GET /api/kits/:jobId/stream) never drift apart.

export const EVENTS = Object.freeze({
  UPDATED: 'updated',
  STAGE_UPDATE: 'stage_update',
  ASSET_READY: 'asset_ready',
  COMPLETE: 'complete',
  ERROR: 'error',
});

// Wire event names are the same strings the SSE route forwards verbatim.
export const WIRE_EVENTS = Object.freeze({
  STAGE_UPDATE: EVENTS.STAGE_UPDATE,
  ASSET_READY: EVENTS.ASSET_READY,
  COMPLETE: EVENTS.COMPLETE,
  ERROR: EVENTS.ERROR,
});

export const TOTAL_STEPS = 4;

export const STAGE_LABELS = Object.freeze([
  'AI studio photoshoot',
  'Sovereign copywriting',
  'Voiceover synthesis',
  'HyperFrames render',
]);
