// In-memory Job Store: a Map of jobId -> job plus an EventEmitter.
// Services mutate the store; the store emits events; the SSE route subscribes
// and translates store events into wire events (stage_update, asset_ready,
// complete, error). Full job state is retained in memory so any later
// GET /api/kits/:jobId reconstructs the same state (Requirement 5).

import { EventEmitter } from 'node:events';
import { nanoid } from 'nanoid';
import { EVENTS, STAGE_LABELS, TOTAL_STEPS } from '../lib/events.js';

// Hard ceiling on concurrent SSE listeners per job so a leaking client can
// never accumulate unbounded listeners on the shared emitter.
const MAX_LISTENERS_PER_JOB = 16;
const EMITTER_MAX_LISTENERS = 512;

const jobs = new Map();
const emitter = new EventEmitter();
emitter.setMaxListeners(EMITTER_MAX_LISTENERS);
// EVENTS.ERROR is the literal 'error' event; Node throws on an unhandled
// 'error' emit, which would crash the process when no SSE client is attached.
emitter.on(EVENTS.ERROR, () => {});

// jobId -> live listener count (SSE connections subscribed to that job).
const jobListenerCounts = new Map();
// `${jobId}:${step}` -> highest progress ever emitted for that step, so the
// stage_update stream is monotone per step (Requirement 6.1 / Property 10).
const stageProgressHighWater = new Map();

let activeRenders = 0;

function now() {
  return Date.now();
}

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0) return 0;
  if (n > 1) return 1;
  return n;
}

function isPlainObject(value) {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.prototype.toString.call(value) === '[object Object]'
  );
}

// Recursive merge for config/assets/metrics/stages-style patches:
// plain objects merge key by key, arrays and scalars replace wholesale.
function deepMerge(target, patch) {
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    if (isPlainObject(value) && isPlainObject(target[key])) {
      deepMerge(target[key], value);
    } else {
      target[key] = value;
    }
  }
  return target;
}

function freshStages() {
  return STAGE_LABELS.map((label, index) => ({
    step: index + 1,
    label,
    status: 'pending',
    progress: 0,
  }));
}

function touch(job) {
  job.updatedAt = now();
}

function stageProgressKey(jobId, step) {
  return `${jobId}:${step}`;
}

// Clamp the stored stage entry's progress against the per-step high-water
// mark so progress never decreases for a given step on the wire (Property 10).
function enforceStageHighWater(jobId, step) {
  const job = jobs.get(jobId);
  if (!job) return undefined;
  const entry = findStage(job, step);
  if (!entry) return undefined;
  const key = stageProgressKey(jobId, step);
  const highWater = stageProgressHighWater.get(key) ?? 0;
  const resolved = Math.max(clamp01(entry.progress), highWater);
  entry.progress = resolved;
  if (resolved > highWater) {
    stageProgressHighWater.set(key, resolved);
  }
  return resolved;
}

function requireJob(jobId) {
  const job = jobs.get(jobId);
  if (!job) {
    throw new Error(`Unknown job: ${jobId}`);
  }
  return job;
}

function findStage(job, step) {
  return job.stages.find((entry) => entry.step === step);
}

function markRunningJobGenerating(job) {
  if (job.status === 'queued') {
    job.status = 'generating';
  }
}

// ---------------------------------------------------------------------------
// Creation / read / update
// ---------------------------------------------------------------------------

function createJob(input = {}) {
  const source = isPlainObject(input) ? input : {};
  const id = source.id || nanoid();
  const timestamp = now();
  // Config accepts both shapes seen across the design surface: the task-spec
  // form createJob({ brandName, rawPhotos, ... }) and the nested form
  // createJob({ id, config }). Top-level keys merge first, then an explicit
  // `config` object wins on conflicts.
  const topLevelConfig = { ...source };
  delete topLevelConfig.id;
  delete topLevelConfig.status;
  delete topLevelConfig.config;
  const nestedConfig = isPlainObject(source.config) ? source.config : {};
  const job = {
    id,
    createdAt: timestamp,
    updatedAt: timestamp,
    status: 'queued',
    config: {
      brandName: '',
      primaryColor: '#111113',
      accentColor: '#10B981',
      vibe: 'minimal',
      description: '',
      pricePkr: 0,
      freeCod: false,
      aspectRatio: '9:16',
      language: 'en',
      logoPath: null,
      rawPhotos: [],
      ...topLevelConfig,
      ...nestedConfig,
    },
    stages: freshStages(),
    assets: {
      photos: [],
      copy: null,
      audio: null,
      previewHtml: null,
      mp4: null,
    },
    metrics: { elapsedSec: 0, durationSec: 0, estimatedCostUsd: 0 },
    error: null,
  };
  if (input.status) job.status = input.status;
  jobs.set(id, job);
  return job;
}

// Returns the stored job object itself. Between mutations the object is not
// rewritten, so repeated JSON serialization is deep-stable (Requirement 5.2 /
// Property 11). Callers that need an isolated copy can use getJobSnapshot.
function getJob(jobId) {
  return jobs.get(jobId);
}

// Deep, stable clone for route serialization / polling responses. Uses the
// JSON round-trip so the clone is exactly what an HTTP response body carries
// (plain JSON only), and repeated reads between mutations deep-equal.
function getJobSnapshot(jobId) {
  const job = getJob(jobId);
  return job ? JSON.parse(JSON.stringify(job)) : undefined;
}

function hasJob(jobId) {
  return jobs.has(jobId);
}

// Deep-merge patch (config/assets/metrics/stages/error/...) into the job,
// always refreshing updatedAt so every mutation is observable (Property 11).
function updateJob(jobId, patch = {}) {
  const job = requireJob(jobId);
  const { id: _ignoredId, createdAt: _ignoredCreatedAt, ...rest } = patch;
  const { stages, ...patchWithoutStages } = rest;
  deepMerge(job, patchWithoutStages);
  if (Array.isArray(stages)) {
    for (const entry of stages) {
      if (!entry || !Number.isInteger(entry.step)) continue;
      applyStage(job, entry.step, entry);
      enforceStageHighWater(jobId, entry.step);
    }
  }
  touch(job);
  emit(EVENTS.UPDATED, { jobId, job: getJobSnapshot(jobId) });
  return job;
}

function markJobStatus(jobId, status) {
  const job = requireJob(jobId);
  job.status = status;
  touch(job);
  return job;
}

// ---------------------------------------------------------------------------
// Stage tracking
// ---------------------------------------------------------------------------

function applyStage(job, step, { status, label, progress } = {}) {
  const entry = findStage(job, step);
  if (!entry) return entry;
  if (typeof label === 'string' && label.length > 0) entry.label = label;
  if (typeof status === 'string') entry.status = status;
  if (progress !== undefined) {
    entry.progress = clamp01(progress);
  }
  return entry;
}

// Core stage mutator. Accepts setStage(jobId, step, { status, label, progress })
// or the design-doc positional form emitStage(jobId, step, status, label, progress).
function setStage(jobId, step, statusOrPatch, label, progress) {
  const job = requireJob(jobId);
  const patch = isPlainObject(statusOrPatch)
    ? statusOrPatch
    : { status: statusOrPatch, label, progress };

  const entry = applyStage(job, step, patch);

  // Monotone, clamped progress per step for the wire stream.
  const resolved = enforceStageHighWater(jobId, step);

  const stageStatus = entry ? entry.status : patch.status;
  if (stageStatus === 'running') {
    markRunningJobGenerating(job);
  }
  touch(job);

  const payload = {
    jobId,
    step,
    totalSteps: TOTAL_STEPS,
    status: stageStatus,
    label: entry ? entry.label : patch.label,
    progress: resolved ?? clamp01(patch.progress),
  };
  emit(EVENTS.STAGE_UPDATE, payload);
  return job;
}

// Design-doc signature alias: emitStage(jobId, step, status, label, progress).
function emitStage(jobId, step, status, label, progress) {
  return setStage(jobId, step, { status, label, progress });
}

// Clears a step's monotone progress floor; used when a rerender re-runs an
// already-completed step from scratch (Requirement 13) so its progress can
// legitimately start over.
function resetStage(jobId, step) {
  const job = requireJob(jobId);
  const entry = findStage(job, step);
  if (entry) {
    entry.status = 'pending';
    entry.progress = 0;
  }
  stageProgressHighWater.delete(stageProgressKey(jobId, step));
  touch(job);
  return job;
}

// ---------------------------------------------------------------------------
// Asset / completion / error emitters
// ---------------------------------------------------------------------------

function emitAsset(jobId, payload = {}) {
  const job = requireJob(jobId);
  const { type } = payload;
  if (type === 'photos') {
    job.assets.photos = Array.isArray(payload.files) ? [...payload.files] : [];
    markRunningJobGenerating(job);
  } else if (type === 'copy') {
    job.assets.copy = payload.copy ?? null;
    markRunningJobGenerating(job);
  } else if (type === 'audio') {
    job.assets.audio = {
      url: payload.url ?? null,
      durationSec: payload.durationSec ?? null,
    };
    if (Number.isFinite(payload.durationSec)) {
      job.metrics.durationSec = payload.durationSec;
    }
  } else if (type === 'preview_html') {
    job.assets.previewHtml = payload.url ?? null;
  }
  touch(job);
  emit(EVENTS.ASSET_READY, { jobId, ...payload });
  return job;
}

function emitComplete(jobId, payload = {}) {
  const job = requireJob(jobId);
  const completePayload = {
    mp4Url: payload.mp4Url ?? job.assets.mp4 ?? null,
    durationSec: payload.durationSec ?? job.metrics.durationSec ?? 0,
    elapsedSec: payload.elapsedSec ?? job.metrics.elapsedSec ?? 0,
    estimatedCostUsd:
      payload.estimatedCostUsd ?? job.metrics.estimatedCostUsd ?? 0,
  };

  job.status = 'complete';
  job.assets.mp4 = completePayload.mp4Url;
  job.metrics.durationSec = completePayload.durationSec;
  job.metrics.elapsedSec = completePayload.elapsedSec;
  job.metrics.estimatedCostUsd = completePayload.estimatedCostUsd;
  const renderStage = findStage(job, 4);
  if (renderStage) {
    renderStage.status = 'complete';
    renderStage.progress = 1;
    stageProgressHighWater.set(stageProgressKey(jobId, 4), 1);
  }
  touch(job);

  emit(EVENTS.COMPLETE, { jobId, ...completePayload });
  return job;
}

// Recoverable errors keep the job alive (fallbacks still apply); only
// unrecoverable errors mark the job failed (Requirement 6.4).
function emitError(jobId, payload = {}) {
  const job = requireJob(jobId);
  const recoverable = payload.recoverable !== false; // default recoverable
  const message = payload.message ?? 'Unknown pipeline error';

  job.error = { recoverable, message, at: now() };
  touch(job);

  if (!recoverable) {
    job.status = 'failed';
    for (const entry of job.stages) {
      if (entry.status === 'running' || entry.status === 'pending') {
        entry.status = entry.status === 'running' ? 'failed' : entry.status;
      }
    }
    touch(job);
  }

  emit(EVENTS.ERROR, { jobId, recoverable, message });
  return job;
}

function updateJobError(jobId, error) {
  const job = requireJob(jobId);
  job.error =
    error === null || error === undefined
      ? null
      : {
          recoverable: error.recoverable !== false,
          message: error.message ?? 'Unknown pipeline error',
          at: now(),
        };
  touch(job);
  return job;
}

function clearError(jobId) {
  return updateJobError(jobId, null);
}

// ---------------------------------------------------------------------------
// Render concurrency tracking (Requirement 11.3 / health endpoint)
// ---------------------------------------------------------------------------

function beginRender() {
  activeRenders += 1;
  return activeRenders;
}

function endRender() {
  activeRenders = Math.max(0, activeRenders - 1);
  return activeRenders;
}

function getActiveRenders() {
  return activeRenders;
}

// ---------------------------------------------------------------------------
// Subscription surface for the SSE route
// ---------------------------------------------------------------------------

function emit(eventName, payload) {
  emitter.emit(eventName, payload);
}

function getJobListenerCount(jobId) {
  return jobListenerCounts.get(jobId) ?? 0;
}

// Subscribes to every store event for a single job, filtered by jobId.
// Returns an unsubscribe function, or null when the per-job listener cap has
// been reached (the route should then rely on polling instead).
function subscribeToJob(jobId, listener) {
  if (typeof listener !== 'function') {
    throw new TypeError('subscribeToJob(listener) requires a function');
  }
  const count = getJobListenerCount(jobId);
  if (count >= MAX_LISTENERS_PER_JOB) {
    return null;
  }

  // Each wire event forwards its payload (which carries jobId) plus the event
  // name so the SSE route can label the `event:` line without guessing.
  const wireEvents = [
    EVENTS.STAGE_UPDATE,
    EVENTS.ASSET_READY,
    EVENTS.COMPLETE,
    EVENTS.ERROR,
  ];

  const handlers = wireEvents.map((eventName) => {
    const handler = (payload) => {
      if (payload && payload.jobId === jobId) {
        listener(payload, eventName);
      }
    };
    return [eventName, handler];
  });

  for (const [eventName, handler] of handlers) {
    emitter.on(eventName, handler);
  }
  jobListenerCounts.set(jobId, count + 1);

  let done = false;
  return function unsubscribe() {
    if (done) return;
    done = true;
    for (const [eventName, handler] of handlers) {
      emitter.off(eventName, handler);
    }
    const remaining = getJobListenerCount(jobId) - 1;
    if (remaining <= 0) {
      jobListenerCounts.delete(jobId);
      // No listeners left: the job's monotone progress floor can be rebuilt
      // from the stored stage entries if it ever resumes streaming.
    } else {
      jobListenerCounts.set(jobId, remaining);
    }
  };
}

// Testability hooks; production code always goes through the functions above.
function clearAllForTests() {
  jobs.clear();
  jobListenerCounts.clear();
  stageProgressHighWater.clear();
  activeRenders = 0;
}

const jobStore = {
  // creation / read / update
  createJob,
  getJob,
  getJobSnapshot,
  hasJob,
  updateJob,
  markJobStatus,
  updateJobError,
  clearError,
  // stage helpers
  setStage,
  emitStage,
  resetStage,
  // asset / terminal emitters
  emitAsset,
  emitComplete,
  emitError,
  // render concurrency
  beginRender,
  endRender,
  getActiveRenders,
  // subscription surface
  emitter,
  EVENTS,
  subscribeToJob,
  getJobListenerCount,
  MAX_LISTENERS_PER_JOB,
  TOTAL_STEPS,
  clearAllForTests,
};

export default jobStore;
export {
  createJob,
  getJob,
  getJobSnapshot,
  hasJob,
  updateJob,
  markJobStatus,
  updateJobError,
  clearError,
  setStage,
  emitStage,
  resetStage,
  emitAsset,
  emitComplete,
  emitError,
  beginRender,
  endRender,
  getActiveRenders,
  subscribeToJob,
  getJobListenerCount,
  EVENTS,
  TOTAL_STEPS,
};
