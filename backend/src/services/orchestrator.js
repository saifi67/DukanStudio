// services/orchestrator.js
// 4-stage pipeline owner (Requirements 6.1, 6.3, 6.4, 7.1, 7.2).
//   Stage 1 (images) + Stage 2 (copy) run in parallel, Stage 3 (voiceover)
//   starts once after both settle, Stage 4 (render) gets the Stage 3 duration.
// The orchestrator owns setStage for stages 1-3; hyperframes owns stage 4,
// preview_html and complete. runPipeline never rejects.

import { copySchema } from '../lib/copySchema.js';
import { STAGE_LABELS } from '../lib/events.js';
import { getParanineApiKey } from '../config/env.js';
import {
  getJob,
  updateJob,
  setStage,
  emitAsset,
  emitError,
} from '../store/jobStore.js';
import { generateStudioImages } from './imageGen.js';
import { generateSalesCopy } from './paranine.js';
import { synthesizeVoiceover } from './paranineTts.js';
import { assembleAndRender } from './hyperframes.js';

const DEFAULT_DURATION_SEC = 28;
const IMAGE_SHOT_COUNT = 3;
const IMAGE_SHOT_COST_USD = 0.04;
const TEXT_COST_USD = 0.002;
const TTS_COST_USD = 0.001; // Kokoro: ~Rs 344 per 1M chars (~$1.24/M); a 70-word script is ~450 chars

// Job ids with a pipeline currently running; guards duplicate concurrent runs.
const inFlight = new Set();

const defaultDeps = {
  imageGen: generateStudioImages,
  paranine: generateSalesCopy,
  tts: synthesizeVoiceover,
  render: assembleAndRender,
  store: { getJob, updateJob, setStage, emitAsset, emitError },
};

function errMessage(err) {
  return err?.message || String(err);
}

// Store calls are best effort inside the pipeline: a store hiccup must never
// abort a sibling stage or escape as a rejection.
function safe(fn) {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

export function isPipelineRunning(jobId) {
  return inFlight.has(jobId);
}

export async function runPipeline(jobId, deps = {}) {
  if (inFlight.has(jobId)) return;
  inFlight.add(jobId);
  const resolved = {
    ...defaultDeps,
    ...deps,
    store: { ...defaultDeps.store, ...(deps.store || {}) },
  };
  try {
    await run(jobId, resolved);
  } catch (err) {
    // Last-resort guard: never let a pipeline bug escape as an unhandled rejection.
    safe(() => {
      const job = resolved.store.getJob(jobId);
      if (job && job.status !== 'failed' && job.status !== 'complete') {
        resolved.store.emitError(jobId, { recoverable: false, message: errMessage(err) });
      }
    });
  } finally {
    inFlight.delete(jobId);
  }
}

async function run(jobId, { imageGen, paranine, tts, render, store }) {
  const job = store.getJob(jobId);
  if (!job) throw new Error(`Unknown job: ${jobId}`);

  const recoverable = (message) =>
    safe(() => store.emitError(jobId, { recoverable: true, message }));
  const stageRun = (step, progress = 0.05) =>
    safe(() =>
      store.setStage(jobId, step, { status: 'running', label: STAGE_LABELS[step - 1], progress }),
    );
  const stageDone = (step) =>
    safe(() =>
      store.setStage(jobId, step, { status: 'complete', label: STAGE_LABELS[step - 1], progress: 1 }),
    );

  safe(() => store.updateJob(jobId, { status: 'generating' }));

  let imagesUsedFallback = true;
  let copyUsedLiveApi = false;

  const stage1 = async () => {
    stageRun(1);
    try {
      const result = await imageGen(jobId);
      imagesUsedFallback = result?.usedFallback !== false;
    } catch (err) {
      imagesUsedFallback = true;
      recoverable(`Image generation failed (${errMessage(err)}); using uploaded originals`);
    }
    stageDone(1);
  };

  const stage2 = async () => {
    stageRun(2);
    try {
      const copy = await paranine(jobId);
      copyUsedLiveApi = isLiveCopy(copy, store.getJob(jobId)?.config);
    } catch (err) {
      recoverable(`Copywriting failed (${errMessage(err)}); using the standard template copy`);
      safe(() => {
        const copy = copySchema.fallback(store.getJob(jobId)?.config ?? {});
        store.emitAsset(jobId, { type: 'copy', copy });
      });
    }
    stageDone(2);
  };

  // Wrappers never reject, so Promise.all settles only when both are done.
  await Promise.all([stage1(), stage2()]);

  // Stage 3 runs exactly once, after both Stage 1 and Stage 2 settled.
  stageRun(3);
  let durationSec = DEFAULT_DURATION_SEC;
  try {
    const result = await tts(jobId);
    const d = Number(result?.durationSec);
    if (Number.isFinite(d) && d > 0) durationSec = d;
  } catch (err) {
    recoverable(`Voiceover failed (${errMessage(err)}); using default timing`);
  }
  stageDone(3);

  // Rough cost estimate; emitComplete (inside the render service) reads it.
  const imageCost = imagesUsedFallback ? 0 : IMAGE_SHOT_COUNT * IMAGE_SHOT_COST_USD;
  const textCost = copyUsedLiveApi ? TEXT_COST_USD : 0;
  const ttsCost = getParanineApiKey() ? TTS_COST_USD : 0;
  safe(() =>
    store.updateJob(jobId, {
      metrics: { estimatedCostUsd: Number((imageCost + textCost + ttsCost).toFixed(4)) },
    }),
  );

  // Stage 4: hyperframes emits stage 4 progress, preview_html and complete.
  try {
    await render(jobId, { durationSec });
  } catch (err) {
    safe(() => {
      const after = store.getJob(jobId);
      if (after && after.status !== 'failed') {
        store.emitError(jobId, { recoverable: false, message: errMessage(err) });
      }
    });
  }
}

// Copy counts as a live API result when it differs from the template fallback.
function isLiveCopy(copy, config) {
  if (!copy) return false;
  try {
    return JSON.stringify(copy) !== JSON.stringify(copySchema.fallback(config ?? {}));
  } catch {
    return false;
  }
}

export default { runPipeline, isPipelineRunning };
