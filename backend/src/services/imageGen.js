// services/imageGen.js
// Stage 1: Gemini "Nano Banana" studio shots (Requirements 4.4, 8.1-8.3).
//
//   generateStudioImages(jobId, deps = { gemini, fs, timeoutMs }) -> { files, usedFallback }
//
// Writes studio_1..3.png into the job directory and emits asset_ready (photos).
// It never throws and never calls setStage (the orchestrator owns stages).
// Per shot: Gemini (20s timeout, one retry) -> else the uploaded original,
// converted to PNG with ffmpeg when needed (plain copy if ffmpeg fails).

import nodeFs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { getGemini } from '../lib/geminiClient.js';
import { runWithRetry } from '../lib/retry.js';
import { jobDir } from '../lib/paths.js';
import { getJob, emitAsset, emitError } from '../store/jobStore.js';

const SHOT_COUNT = 3;
const DEFAULT_TIMEOUT_MS = 20000;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47]);

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

const VIBE_STYLE = {
  luxury:
    'luxury editorial look: dark polished surfaces, soft rim lighting, deep shadows, subtle gold reflections, premium magazine feel',
  minimal:
    'minimal clean look: seamless light backdrop, soft diffused daylight, generous negative space, calm modern composition',
  festive:
    'festive celebratory look: warm glowing lights, rich jewel tones, decorative bokeh, joyful Eid/wedding-season mood',
  streetwear:
    'streetwear urban look: concrete textures, hard directional light, bold contrast, graffiti-free city backdrop, energetic attitude',
};

const SHOTS = [
  {
    name: 'hero',
    brief:
      'Hero shot: the product centered and fully visible, shot straight on at eye level, a clean professional studio composition that sells the product at first glance.',
  },
  {
    name: 'detail',
    brief:
      'Close-up detail shot: a tight macro-style crop on the most distinctive material, texture, stitching or pattern of the product, shallow depth of field.',
  },
  {
    name: 'lifestyle',
    brief:
      'Lifestyle shot: the product in a natural, aspirational real-life setting that matches the mood, styled with tasteful props, showing how it is used or worn.',
  },
];

export function buildPrompt(config, shotIndex) {
  const shot = SHOTS[shotIndex];
  const style = VIBE_STYLE[config.vibe] || VIBE_STYLE.minimal;
  const brand = config.brandName ? `Brand: ${config.brandName}. ` : '';
  const about = config.description ? `Product description: ${config.description}. ` : '';
  return [
    'Create a professional e-commerce product photograph using the attached reference photo(s) of the real product.',
    shot.brief,
    `Style: ${style}.`,
    `Colour palette for backdrop, lighting accents and props: primary ${config.primaryColor || '#111113'}, accent ${config.accentColor || '#10B981'}.`,
    `${brand}${about}`.trim(),
    'STRICTLY preserve the real product exactly as in the reference: identical shape, silhouette, pattern, colours, materials and branding. Do not redesign, recolour or invent product details.',
    'Do not add any text, letters, captions, logos, labels or watermarks anywhere in the image.',
  ]
    .filter(Boolean)
    .join(' ');
}

function isPng(buf) {
  return buf.length >= 4 && buf.subarray(0, 4).equals(PNG_MAGIC);
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    execFile('ffmpeg', args, { windowsHide: true, timeout: 30000 }, (err) =>
      err ? reject(err) : resolve(),
    );
  });
}

// Writes `buffer` to destPng, converting to PNG with ffmpeg when it is not one.
async function writePng(fs, buffer, destPng, srcExt) {
  if (isPng(buffer)) {
    await fs.writeFile(destPng, buffer);
    return;
  }
  const tmpIn = `${destPng}.src${srcExt || '.bin'}`;
  await fs.writeFile(tmpIn, buffer);
  try {
    await runFfmpeg(['-y', '-i', tmpIn, destPng]);
  } catch {
    // ffmpeg unavailable/failed: keep the bytes under the .png name.
    await fs.writeFile(destPng, buffer);
  } finally {
    await fs.rm(tmpIn, { force: true }).catch(() => {});
  }
}

// Maps config.rawPhotos URLs to real files under <jobDir>/raw; skips unreadable ones.
async function loadRawPhotos(fs, jobId, config) {
  const rawDir = path.join(jobDir(jobId), 'raw');
  const urls = Array.isArray(config?.rawPhotos) ? config.rawPhotos : [];
  const photos = [];
  for (const url of urls) {
    if (typeof url !== 'string') continue;
    const filePath = path.join(rawDir, path.basename(url));
    try {
      const data = await fs.readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      photos.push({ data, ext, mimeType: MIME_BY_EXT[ext] || 'image/jpeg' });
    } catch {
      // missing raw file; ignore
    }
  }
  return photos;
}

function extractImage(response) {
  const parts = response?.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts)) throw new Error('No parts in Gemini response');
  for (const part of parts) {
    const inline = part?.inlineData;
    if (inline?.data) {
      return {
        buffer: Buffer.from(inline.data, 'base64'),
        mimeType: inline.mimeType || 'image/png',
      };
    }
  }
  throw new Error('Gemini response contained no image data');
}

async function generateShot(gemini, photos, config, index, timeoutMs) {
  const parts = photos.map((p) => ({
    inlineData: { mimeType: p.mimeType, data: p.data.toString('base64') },
  }));
  parts.push({ text: buildPrompt(config, index) });
  return runWithRetry(
    async () => {
      const response = await gemini.ai.models.generateContent({
        model: gemini.imageModel,
        contents: [{ role: 'user', parts }],
        config: { responseModalities: ['IMAGE', 'TEXT'] },
      });
      return extractImage(response);
    },
    { timeoutMs },
  );
}

export async function generateStudioImages(jobId, deps = {}) {
  const fs = deps.fs || nodeFs;
  const timeoutMs = deps.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const files = Array.from({ length: SHOT_COUNT }, (_, i) => `/storage/jobs/${jobId}/studio_${i + 1}.png`);
  let usedFallback = false;

  try {
    const job = getJob(jobId);
    const config = job?.config || {};
    const dir = jobDir(jobId);
    await fs.mkdir(dir, { recursive: true });

    // 'gemini' in deps lets tests inject null (blank key) explicitly.
    let gemini = null;
    try {
      gemini = 'gemini' in deps ? deps.gemini : getGemini();
    } catch {
      gemini = null;
    }
    const photos = await loadRawPhotos(fs, jobId, config);

    for (let i = 0; i < SHOT_COUNT; i += 1) {
      const dest = path.join(dir, `studio_${i + 1}.png`);
      let done = false;

      if (gemini && photos.length > 0) {
        try {
          const img = await generateShot(gemini, photos, config, i, timeoutMs);
          await writePng(fs, img.buffer, dest, img.mimeType === 'image/jpeg' ? '.jpg' : '.img');
          done = true;
        } catch (err) {
          console.warn(`[imageGen] shot ${i + 1} failed: ${err?.message || err}`);
        }
      }

      if (!done) {
        usedFallback = true;
        try {
          if (photos.length === 0) throw new Error('No readable uploaded photos');
          const src = photos[i % photos.length];
          await writePng(fs, src.data, dest, src.ext);
        } catch (err) {
          console.warn(`[imageGen] fallback for shot ${i + 1} failed: ${err?.message || err}`);
        }
      }
    }

    if (usedFallback) {
      emitError(jobId, {
        recoverable: true,
        message: 'Image generation unavailable; using uploaded originals',
      });
    }
    emitAsset(jobId, { type: 'photos', files, shotCount: SHOT_COUNT });
  } catch (err) {
    console.warn(`[imageGen] unexpected failure: ${err?.message || err}`);
    usedFallback = true;
    try {
      emitError(jobId, {
        recoverable: true,
        message: 'Image generation unavailable; using uploaded originals',
      });
      emitAsset(jobId, { type: 'photos', files, shotCount: SHOT_COUNT });
    } catch {
      // job unknown; nothing to emit to
    }
  }

  return { files, usedFallback };
}

export default generateStudioImages;
