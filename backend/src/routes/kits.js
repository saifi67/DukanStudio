// routes/kits.js — /api/kits router (default export, mounted at /api/kits).
// Task 2.5 owns POST /generate. Sibling tasks add GET /:jobId,
// GET /:jobId/stream (2.6) and POST /:jobId/rerender (2.7) below.

import express from 'express';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs/promises';
import { nanoid } from 'nanoid';
import { isVibe, isAspectRatio, isLanguage, VIBES, ASPECT_RATIOS, LANGUAGES } from '../config/env.js';
import { jobDir } from '../lib/paths.js';
import { createJob, emitError, getJobSnapshot, subscribeToJob, hasJob, updateJob, resetStage } from '../store/jobStore.js';
import { EVENTS, TOTAL_STEPS } from '../lib/events.js';

const PHOTO_EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const LOGO_EXT = { 'image/png': '.png', 'image/svg+xml': '.svg' };
const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024, files: 5 },
  fileFilter: (_req, file, cb) => {
    if (file.fieldname === 'photos') {
      return PHOTO_EXT[file.mimetype]
        ? cb(null, true)
        : cb(new Error(`Photo "${file.originalname}" must be image/jpeg, image/png or image/webp`));
    }
    if (file.fieldname === 'logo') {
      return LOGO_EXT[file.mimetype]
        ? cb(null, true)
        : cb(new Error(`Logo "${file.originalname}" must be image/png or image/svg+xml`));
    }
    return cb(new Error(`Unexpected file field "${file.fieldname}"`));
  },
});

const uploadFields = upload.fields([
  { name: 'photos', maxCount: 4 },
  { name: 'logo', maxCount: 1 },
]);

function handleUpload(req, res, next) {
  uploadFields(req, res, (err) => {
    if (!err) return next();
    const messages = {
      LIMIT_UNEXPECTED_FILE: `Too many files or unexpected field "${err.field}": up to 4 photos and 1 logo are allowed`,
      LIMIT_FILE_COUNT: 'Too many files: up to 4 photos and 1 logo are allowed',
      LIMIT_FILE_SIZE: 'Uploaded file exceeds the 25MB size limit',
    };
    return res.status(400).json({ error: messages[err.code] ?? err.message ?? 'Malformed multipart request' });
  });
}

/** Returns { config } on success or { error } describing the first invalid field. */
function parseFields(body = {}) {
  const brandName = typeof body.brandName === 'string' ? body.brandName.trim() : '';
  if (!brandName) return { error: 'brandName is required and must be non-empty' };

  for (const f of ['primaryColor', 'accentColor']) {
    if (typeof body[f] !== 'string' || !HEX_RE.test(body[f].trim())) {
      return { error: `${f} must be a hex color like "#10B981"` };
    }
  }
  if (typeof body.description !== 'string') return { error: 'description must be a string' };

  const priceStr = String(body.pricePkr ?? '').trim();
  const pricePkr = Number(priceStr);
  if (!/^\d+$/.test(priceStr) || !Number.isSafeInteger(pricePkr) || pricePkr <= 0) {
    return { error: 'pricePkr must be a positive integer' };
  }

  if (body.freeCod !== 'true' && body.freeCod !== 'false') {
    return { error: 'freeCod must be "true" or "false"' };
  }
  if (!isVibe(body.vibe)) return { error: `vibe must be one of: ${VIBES.join(', ')}` };
  if (!isAspectRatio(body.aspectRatio)) return { error: `aspectRatio must be one of: ${ASPECT_RATIOS.join(', ')}` };
  if (!isLanguage(body.language)) return { error: `language must be one of: ${LANGUAGES.join(', ')}` };

  return {
    config: {
      brandName,
      primaryColor: body.primaryColor.trim(),
      accentColor: body.accentColor.trim(),
      vibe: body.vibe,
      description: body.description,
      pricePkr,
      freeCod: body.freeCod === 'true',
      aspectRatio: body.aspectRatio,
      language: body.language,
    },
  };
}

const router = express.Router();

// POST /api/kits/generate — multipart intake (Requirements 4.1-4.4).
router.post('/generate', handleUpload, async (req, res) => {
  const photos = req.files?.photos ?? [];
  const logo = req.files?.logo?.[0];

  // All validation happens before any directory is created.
  if (photos.length < 1 || photos.length > 4) {
    return res.status(400).json({ error: 'Between 1 and 4 photos are required' });
  }
  const parsed = parseFields(req.body);
  if (parsed.error) return res.status(400).json({ error: parsed.error });

  const jobId = nanoid();
  const rawDir = path.join(jobDir(jobId), 'raw');
  const rawUrl = (name) => `/storage/jobs/${jobId}/raw/${name}`;

  try {
    await fs.mkdir(rawDir, { recursive: true });

    const rawPhotos = [];
    for (let i = 0; i < photos.length; i += 1) {
      const name = `photo_${i + 1}${PHOTO_EXT[photos[i].mimetype]}`;
      await fs.writeFile(path.join(rawDir, name), photos[i].buffer);
      rawPhotos.push(rawUrl(name));
    }

    let logoPath = null;
    if (logo) {
      const name = `logo${LOGO_EXT[logo.mimetype]}`;
      await fs.writeFile(path.join(rawDir, name), logo.buffer);
      logoPath = rawUrl(name);
    }

    // jobStore keeps the supplied id, so store id == storage directory name.
    createJob({ id: jobId, config: { ...parsed.config, logoPath, rawPhotos } });
  } catch (err) {
    console.error(`[kits] failed to persist job ${jobId}:`, err);
    return res.status(500).json({ error: 'Failed to persist uploads' });
  }

  res.status(202).json({ jobId, streamUrl: `/api/kits/${jobId}/stream` });

  // Fire-and-forget; the orchestrator may not exist yet and must not affect the response.
  import('../services/orchestrator.js')
    .then((m) => m.runPipeline(jobId))
    .catch((err) => emitError(jobId, { recoverable: false, message: err.message }));
  return undefined;
});

// GET /api/kits/:jobId — full job JSON for refresh recovery / polling (Requirement 5).
router.get('/:jobId', (req, res) => {
  const snapshot = getJobSnapshot(req.params.jobId);
  if (!snapshot) return res.status(404).json({ error: 'Job not found' });
  return res.status(200).json(snapshot);
});

const HEARTBEAT_MS = 15000;

// GET /api/kits/:jobId/stream — Server-Sent Events (Requirement 6).
router.get('/:jobId/stream', (req, res) => {
  const { jobId } = req.params;
  const job = getJobSnapshot(jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });

  let closed = false;
  let heartbeat = null;
  let unsubscribe = null;

  const cleanup = () => {
    if (heartbeat) clearInterval(heartbeat);
    heartbeat = null;
    if (unsubscribe) unsubscribe();
    unsubscribe = null;
  };

  const send = (name, payload) => {
    if (closed) return;
    const { jobId: _omit, ...data } = payload;
    res.write(`event: ${name}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  const finish = () => {
    if (closed) return;
    closed = true;
    cleanup();
    res.end();
  };

  const forward = (payload, name) => {
    send(name, payload);
    if (name === EVENTS.COMPLETE || (name === EVENTS.ERROR && payload.recoverable === false)) {
      finish();
    }
  };

  // Subscribe before headers so listener-cap rejection can still be a plain 503.
  // Everything below is synchronous, so no event can slip between replay and live.
  unsubscribe = subscribeToJob(jobId, forward);
  if (!unsubscribe) {
    return res.status(503).json({ error: 'Too many active streams for this job; poll GET /api/kits/:jobId instead' });
  }

  res.status(200).set({
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.flushHeaders();
  req.on('close', () => {
    closed = true;
    cleanup();
  });

  // Replay current state.
  for (const stage of job.stages) {
    if (stage.status === 'pending') continue;
    send(EVENTS.STAGE_UPDATE, {
      step: stage.step,
      totalSteps: TOTAL_STEPS,
      status: stage.status,
      label: stage.label,
      progress: stage.progress,
    });
  }
  const { photos, copy, audio, previewHtml, mp4 } = job.assets;
  if (photos?.length) {
    send(EVENTS.ASSET_READY, { type: 'photos', files: photos, shotCount: photos.length });
  }
  if (copy) send(EVENTS.ASSET_READY, { type: 'copy', copy });
  if (audio) {
    send(EVENTS.ASSET_READY, { type: 'audio', url: audio.url, durationSec: audio.durationSec });
  }
  if (previewHtml) send(EVENTS.ASSET_READY, { type: 'preview_html', url: previewHtml });

  if (job.status === 'complete') {
    send(EVENTS.COMPLETE, {
      mp4Url: mp4 ?? null,
      durationSec: job.metrics.durationSec,
      elapsedSec: job.metrics.elapsedSec,
      estimatedCostUsd: job.metrics.estimatedCostUsd,
    });
    finish();
    return undefined;
  }
  if (job.status === 'failed') {
    send(EVENTS.ERROR, {
      recoverable: false,
      message: job.error?.message ?? 'Job failed',
    });
    finish();
    return undefined;
  }

  heartbeat = setInterval(() => {
    if (!closed) res.write(': ping\n\n');
  }, HEARTBEAT_MS);
  return undefined;
});

// POST /api/kits/:jobId/rerender — ratio switch, render step only (Requirement 13.1).
// Service contract (implemented by task 3.5): '../services/hyperframes.js' must export
// `rerender(jobId)`, which re-runs ONLY Stage 4 (HyperFrames render) from the job's existing
// render/config.json and emits stage_update / asset_ready / complete / error via jobStore.
router.post('/:jobId/rerender', async (req, res) => {
  const { jobId } = req.params;
  if (!hasJob(jobId)) return res.status(404).json({ error: 'Job not found' });

  const aspectRatio = req.body?.aspectRatio;
  if (!isAspectRatio(aspectRatio)) {
    return res.status(400).json({ error: `aspectRatio must be one of: ${ASPECT_RATIOS.join(', ')}` });
  }

  const configFile = path.join(jobDir(jobId), 'render', 'config.json');
  let renderConfig;
  try {
    renderConfig = JSON.parse(await fs.readFile(configFile, 'utf8'));
  } catch (err) {
    if (err.code === 'ENOENT') {
      return res.status(409).json({ error: 'Job has not produced a render yet; wait for the first pass to finish' });
    }
    console.error(`[kits] failed to read render config for ${jobId}:`, err);
    return res.status(500).json({ error: 'Failed to read render config' });
  }

  try {
    renderConfig.aspectRatio = aspectRatio;
    await fs.writeFile(configFile, JSON.stringify(renderConfig, null, 2));
  } catch (err) {
    console.error(`[kits] failed to write render config for ${jobId}:`, err);
    return res.status(500).json({ error: 'Failed to update render config' });
  }

  resetStage(jobId, 4);
  updateJob(jobId, { config: { aspectRatio }, status: 'generating', error: null, assets: { mp4: null } });

  res.status(202).json({ jobId, streamUrl: `/api/kits/${jobId}/stream` });

  import('../services/hyperframes.js')
    .then((m) => m.rerender(jobId))
    .catch((err) => emitError(jobId, { recoverable: false, message: err.message }));
  return undefined;
});

export default router;
