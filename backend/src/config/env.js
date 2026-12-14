// Typed environment access for DukaanStudio backend (task 2.1).
// Loads backend/.env (resolved from this file's location so the server boots
// correctly regardless of the process cwd) and exposes validated getters plus
// the shared enum tables used by routes, services, and the render pipeline.
// Blank keys are normal: every getter degrades to null/defaults so callers
// can route into their graceful-degradation fallbacks (Requirements 1.1, 1.2).

import 'dotenv/config';
import { config as loadDotenv } from 'dotenv';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
export const BACKEND_ROOT = path.resolve(here, '..', '..');

// Load backend/.env explicitly; a missing file is fine (blank keys -> fallbacks).
loadDotenv({ path: path.join(BACKEND_ROOT, '.env') });

// --- enum tables (Requirement 4.1 / design enum tables) ---------------------

export const VIBES = Object.freeze(['luxury', 'minimal', 'festive', 'streetwear']);
export const ASPECT_RATIOS = Object.freeze(['9:16', '1:1', '16:9']);
export const LANGUAGES = Object.freeze(['en', 'ur']);

export const isVibe = (v) => VIBES.includes(v);
export const isAspectRatio = (v) => ASPECT_RATIOS.includes(v);
export const isLanguage = (v) => LANGUAGES.includes(v);

// --- typed getters (task 2.1 contract) --------------------------------------

export const getPort = () => parseInt(process.env.PORT || '4000', 10);
export const getGeminiApiKey = () => process.env.GEMINI_API_KEY?.trim() || null;
export const getGeminiImageModel = () => process.env.GEMINI_IMAGE_MODEL || 'gemini-3.1-flash-image';
export const getParanineApiKey = () => process.env.PARANINE_API_KEY?.trim() || null;

// The Paranine API lives at https://sovereign.paranine.com/v1. Accept the
// marketing host (paranine.com) or a URL without /v1 and correct it, so a
// copy-pasted base URL still works.
const PARANINE_DEFAULT_BASE = 'https://sovereign.paranine.com/v1';
export const getParanineBaseUrl = () => {
  const raw = process.env.PARANINE_BASE_URL?.trim().replace(/\/+$/, '');
  if (!raw) return PARANINE_DEFAULT_BASE;
  try {
    if (/^(www\.)?paranine\.com$/i.test(new URL(raw).hostname)) return PARANINE_DEFAULT_BASE;
  } catch {
    return PARANINE_DEFAULT_BASE;
  }
  return /\/v1$/.test(raw) ? raw : `${raw}/v1`;
};
export const getParanineTextModel = () =>
  process.env.PARANINE_MODEL?.trim() || 'paranine/qwen4-35b-a3b';
export const getParanineTtsModel = () =>
  process.env.PARANINE_TTS_MODEL?.trim() || 'paranine/kokoro';

// Render concurrency is always >= 1; malformed values fall back to 1.
export const getRenderConcurrency = () => {
  const parsed = parseInt(process.env.RENDER_CONCURRENCY || '1', 10);
  return Number.isFinite(parsed) ? Math.max(1, parsed) : 1;
};

// --- aliases consumed by sibling modules (routes, services, lib) ------------
// Kept so tasks 2.2-2.7 / 3.x that landed against the earlier naming keep
// working; the getters above remain the canonical contract.

export const isRatio = isAspectRatio;
export const isProduction = () => process.env.NODE_ENV === 'production';

export const port = getPort;
export const geminiApiKey = getGeminiApiKey;
export const geminiImageModel = getGeminiImageModel;
export const paranineApiKey = getParanineApiKey;
export const paranineBaseUrl = getParanineBaseUrl;
export const renderConcurrency = getRenderConcurrency;
