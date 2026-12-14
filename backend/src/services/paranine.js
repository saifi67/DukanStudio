// services/paranine.js
// Stage 2 copywriting: Paranine chat completions (OpenAI-compatible) with one
// retry -> static template. Never throws, never calls setStage (the pipeline
// owns stages). Requirements 9.1-9.4.

import { getParanine, chatCompletion } from '../lib/paranineClient.js';
import { runWithRetry } from '../lib/retry.js';
import { safeJson } from '../lib/safeJson.js';
import { copySchema } from '../lib/copySchema.js';
import { getJob, emitAsset, emitError } from '../store/jobStore.js';

const PARANINE_TIMEOUT_MS = 30_000;

const SYSTEM_PROMPT =
  'You are a Pakistani e-commerce copywriter. Reply with a single valid JSON object only, no markdown, no commentary.';

function buildPrompt(config) {
  const cfg = config || {};
  const lang = cfg.language === 'ur' ? 'ur' : 'en';
  const langRule =
    lang === 'ur'
      ? 'Write voiceover_script in Urdu (Urdu script).'
      : 'Write voiceover_script in English.';
  const price = copySchema.formatPkr(cfg.pricePkr);
  return [
    'Write sales copy for a Pakistani online product ad.',
    `Brand: ${cfg.brandName ?? ''}`,
    `Vibe: ${cfg.vibe ?? ''}`,
    `Product description: ${cfg.description ?? ''}`,
    `Price: ${price}`,
    `Free Cash on Delivery: ${cfg.freeCod ? 'yes' : 'no'}`,
    `Language: ${lang}`,
    '',
    'Return exactly this JSON shape and nothing else:',
    '{',
    '  "voiceover_script": string,',
    '  "scenes": {',
    '    "hook_headline": string,',
    '    "feature_pills": [string, string, string],',
    '    "benefit_headline": string,',
    '    "cta_line": string',
    '  },',
    '  "sales_copy": {',
    '    "daraz_title": string,',
    '    "instagram_caption": string,',
    '    "whatsapp_broadcast": string',
    '  }',
    '}',
    '',
    'Rules:',
    `- voiceover_script: at most 70 words (aim for 60-70) so it fits a 30 second video. ${langRule}`,
    '- hook_headline: at most 5 words.',
    '- feature_pills: exactly 3 items, each at most 3 words.',
    '- benefit_headline: at most 6 words.',
    '- cta_line: at most 5 words.',
    '- daraz_title: at most 120 characters.',
    '- instagram_caption: engaging caption with hashtags.',
    `- whatsapp_broadcast: Roman Urdu mixed with English, must include the price "${price}"${
      cfg.freeCod ? ' and a line stating Cash on Delivery is free' : ''
    }.`,
  ].join('\n');
}

async function callParanine(prompt, fetchFn, client) {
  if (!client) return null;
  return runWithRetry(
    () =>
      chatCompletion(
        client,
        { system: SYSTEM_PROMPT, user: prompt, json: true, temperature: 0.7 },
        { fetchFn, timeoutMs: PARANINE_TIMEOUT_MS },
      ),
    { timeoutMs: PARANINE_TIMEOUT_MS + 2_000 },
  );
}

function parseCopy(text, config) {
  const parsed = safeJson.parse(text);
  if (!parsed.ok || !parsed.value || typeof parsed.value !== 'object' || Array.isArray(parsed.value)) {
    return null;
  }
  return copySchema.validate(parsed.value, config).copy;
}

export async function generateSalesCopy(jobId, deps = {}) {
  const config = getJob(jobId)?.config ?? {};
  let copy = null;
  let usedFallback = false;

  try {
    const prompt = buildPrompt(config);
    const fetchFn = deps.fetchFn ?? globalThis.fetch;

    const client = deps.paranine !== undefined ? deps.paranine : getParanine();
    try {
      copy = parseCopy(await callParanine(prompt, fetchFn, client), config);
    } catch (err) {
      console.warn(`[copy] Paranine failed: ${err?.message || err}`);
      copy = null;
    }
  } catch {
    copy = null;
  }

  if (!copy) {
    copy = copySchema.fallback(config);
    usedFallback = true;
  }

  try {
    emitAsset(jobId, { type: 'copy', copy });
    if (usedFallback) {
      emitError(jobId, {
        recoverable: true,
        message: 'AI copywriting unavailable; used the standard template copy.',
      });
    }
  } catch {
    // Unknown job or store failure must not break the pipeline.
  }
  return copy;
}

export const paranine = { generateSalesCopy };
export default paranine;
