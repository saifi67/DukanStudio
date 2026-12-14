// Pure reducer: SSE / poll events -> UI state for a sales-kit job.
// Invariants (any event order): assets never removed/replaced by empty,
// per-stage progress and currentStep never decrease, complete/failed are
// absorbing until 'reset' or 'start'.

export const STAGE_LABELS = [
  'AI studio photoshoot',
  'Sovereign copywriting',
  'Voiceover & audio',
  'Reel render',
];

const makeStages = () =>
  STAGE_LABELS.map((label, i) => ({ step: i + 1, label, status: 'pending', progress: 0 }));

export const initialKitState = Object.freeze({
  phase: 'idle',
  jobId: null,
  stages: makeStages(),
  currentStep: 1,
  assets: { photos: [], copy: null, audio: null, previewHtml: null },
  result: null,
  error: null,
  notice: null,
  lastEventAt: null,
});

const STATUS_RANK = { pending: 0, queued: 0, running: 1, generating: 1, complete: 2, done: 2, failed: 2 };
const rank = (s) => STATUS_RANK[s] ?? 0;
const isTerminal = (state) => state.phase === 'complete' || state.phase === 'failed';
const clamp01 = (n) => (typeof n === 'number' && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : null);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const nonEmptyStr = (v) => typeof v === 'string' && v.length > 0;

/** 0-based stepper index (0..3) for the UI stepper. */
export function deriveStepperIndex(state) {
  if (state.phase === 'complete') return STAGE_LABELS.length - 1;
  return Math.min(STAGE_LABELS.length, Math.max(1, state.currentStep)) - 1;
}

export function hasAllAssets(state) {
  const a = state.assets;
  return a.photos.length > 0 && !!a.copy && !!a.audio && !!a.previewHtml;
}

function mergeStage(stages, step, patch) {
  const idx = step - 1;
  const cur = stages[idx];
  if (!cur) return stages;
  const progress = clamp01(patch.progress);
  const next = {
    ...cur,
    label: nonEmptyStr(patch.label) ? patch.label : cur.label,
    status: patch.status !== undefined && rank(patch.status) >= rank(cur.status) ? patch.status : cur.status,
    progress: progress === null ? cur.progress : Math.max(cur.progress, progress),
  };
  if (next.status === cur.status && next.progress === cur.progress && next.label === cur.label) return stages;
  const out = stages.slice();
  out[idx] = next;
  return out;
}

function mergeAssets(assets, incoming) {
  let next = assets;
  const set = (k, v) => {
    if (next === assets) next = { ...assets };
    next[k] = v;
  };
  if (Array.isArray(incoming.photos)) {
    const files = incoming.photos.filter(nonEmptyStr);
    if (files.length > 0 && files.length >= assets.photos.length) set('photos', files);
  }
  if (isObj(incoming.copy)) set('copy', incoming.copy);
  if (isObj(incoming.audio) && nonEmptyStr(incoming.audio.url)) {
    set('audio', {
      url: incoming.audio.url,
      durationSec: typeof incoming.audio.durationSec === 'number' ? incoming.audio.durationSec : null,
    });
  }
  if (nonEmptyStr(incoming.previewHtml)) set('previewHtml', incoming.previewHtml);
  return next;
}

function assetEventToPartial(data) {
  switch (data.type) {
    case 'photos':
      return { photos: data.files };
    case 'copy':
      return { copy: data.copy };
    case 'audio':
      return { audio: { url: data.url, durationSec: data.durationSec } };
    case 'preview_html':
      return { previewHtml: data.url };
    default:
      return null;
  }
}

function bumpStep(state, step) {
  return typeof step === 'number' && step >= 1 && step <= STAGE_LABELS.length && step > state.currentStep
    ? Math.floor(step)
    : state.currentStep;
}

function completedStages(stages) {
  return stages.map((s) => ({ ...s, status: 'complete', progress: 1 }));
}

function normalizeError(err) {
  if (typeof err === 'string') return { recoverable: false, message: err };
  if (isObj(err)) {
    return { recoverable: err.recoverable === true, message: typeof err.message === 'string' ? err.message : 'Generation failed' };
  }
  return { recoverable: false, message: 'Generation failed' };
}

function buildResult(job, assets) {
  const m = isObj(job.metrics) ? job.metrics : {};
  const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
  return {
    mp4Url: assets.mp4,
    durationSec: num(m.durationSec),
    elapsedSec: num(m.elapsedSec),
    estimatedCostUsd: num(m.estimatedCostUsd),
  };
}

function applySnapshot(state, job, now) {
  if (!isObj(job) || isTerminal(state)) return state;

  let stages = state.stages;
  if (Array.isArray(job.stages)) {
    for (const s of job.stages) {
      if (isObj(s) && Number.isInteger(s.step)) stages = mergeStage(stages, s.step, s);
    }
  }
  let currentStep = state.currentStep;
  for (const s of stages) if (rank(s.status) > 0 || s.progress > 0) currentStep = Math.max(currentStep, s.step);

  const jobAssets = isObj(job.assets) ? job.assets : {};
  const assets = mergeAssets(state.assets, jobAssets);

  const base = {
    ...state,
    stages,
    currentStep,
    assets,
    jobId: state.jobId ?? (nonEmptyStr(job.id) ? job.id : null),
    lastEventAt: now,
  };

  if (job.status === 'complete' && nonEmptyStr(jobAssets.mp4)) {
    return {
      ...base,
      phase: 'complete',
      stages: completedStages(stages),
      currentStep: STAGE_LABELS.length,
      result: buildResult(job, jobAssets),
      error: null,
    };
  }
  if (job.status === 'failed') {
    return { ...base, phase: 'failed', error: { ...normalizeError(job.error), recoverable: false } };
  }
  // queued / generating (or "complete" without an mp4: not yet consistent)
  return { ...base, phase: 'generating' };
}

export function kitReducer(state = initialKitState, event) {
  if (!isObj(event) || typeof event.type !== 'string') return state;
  const now = typeof event.at === 'number' ? event.at : Date.now();

  switch (event.type) {
    case 'reset':
      return { ...initialKitState, stages: makeStages(), assets: { photos: [], copy: null, audio: null, previewHtml: null } };

    case 'start':
      return {
        ...initialKitState,
        stages: makeStages(),
        assets: { photos: [], copy: null, audio: null, previewHtml: null },
        phase: 'generating',
        jobId: event.jobId ?? null,
        lastEventAt: now,
      };

    case 'stage_update': {
      const d = event.data;
      if (!isObj(d) || !Number.isInteger(d.step) || d.step < 1 || d.step > STAGE_LABELS.length) return state;
      if (isTerminal(state)) return state;
      return {
        ...state,
        phase: 'generating',
        stages: mergeStage(state.stages, d.step, d),
        currentStep: bumpStep(state, d.step),
        lastEventAt: now,
      };
    }

    case 'asset_ready': {
      const d = event.data;
      if (!isObj(d) || isTerminal(state)) return state;
      const partial = assetEventToPartial(d);
      if (!partial) return state;
      const assets = mergeAssets(state.assets, partial);
      if (assets === state.assets) return state;
      return { ...state, phase: 'generating', assets, lastEventAt: now };
    }

    case 'complete': {
      const d = event.data;
      if (!isObj(d) || isTerminal(state) || !nonEmptyStr(d.mp4Url)) return state;
      const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
      return {
        ...state,
        phase: 'complete',
        stages: completedStages(state.stages),
        currentStep: STAGE_LABELS.length,
        result: {
          mp4Url: d.mp4Url,
          durationSec: num(d.durationSec),
          elapsedSec: num(d.elapsedSec),
          estimatedCostUsd: num(d.estimatedCostUsd),
        },
        error: null,
        notice: null,
        lastEventAt: now,
      };
    }

    case 'error': {
      const d = event.data;
      if (!isObj(d) || isTerminal(state)) return state;
      const err = normalizeError(d);
      if (err.recoverable) {
        return { ...state, phase: 'generating', notice: { message: err.message }, lastEventAt: now };
      }
      return { ...state, phase: 'failed', error: err, lastEventAt: now };
    }

    case 'poll_snapshot':
      return applySnapshot(state, event.data, now);

    default:
      return state;
  }
}
