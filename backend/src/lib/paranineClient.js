// lib/paranineClient.js
// Thin client for the Paranine OpenAI-compatible gateway
// (https://docs.paranine.com). Used by copywriting (chat completions) and
// voiceover (audio/speech). Returns null/throws plainly so callers can fall
// back; never logs the API key.
//
//   getParanine() -> { apiKey, baseUrl, textModel, ttsModel } | null
//   chatCompletion(client, { system, user, json, temperature }, { fetchFn, timeoutMs }) -> string
//   speech(client, { input, voice }, { fetchFn, timeoutMs }) -> Buffer (mp3)

import {
  getParanineApiKey,
  getParanineBaseUrl,
  getParanineTextModel,
  getParanineTtsModel,
} from '../config/env.js';

const DEFAULT_TIMEOUT_MS = 30_000;
const MAX_TTS_CHARS = 4096; // paranine/kokoro max_input_characters

export function getParanine() {
  const apiKey = getParanineApiKey();
  if (!apiKey) return null;
  return {
    apiKey,
    baseUrl: getParanineBaseUrl(),
    textModel: getParanineTextModel(),
    ttsModel: getParanineTtsModel(),
  };
}

async function post(client, path, body, { fetchFn = globalThis.fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchFn(`${client.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${client.apiKey}` },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res || !res.ok) {
      let detail = '';
      try {
        const data = await res.json();
        detail = data?.error?.message || data?.error?.code || '';
      } catch {
        /* non-JSON error body */
      }
      throw new Error(`Paranine ${path} HTTP ${res?.status ?? '?'}${detail ? `: ${String(detail).slice(0, 200)}` : ''}`);
    }
    return res;
  } finally {
    clearTimeout(timer);
  }
}

export async function chatCompletion(client, { system, user, json = false, temperature = 0.7 }, opts) {
  const messages = [];
  if (system) messages.push({ role: 'system', content: system });
  messages.push({ role: 'user', content: user });
  const body = { model: client.textModel, messages, temperature };
  if (json) body.response_format = { type: 'json_object' };
  const res = await post(client, '/chat/completions', body, opts);
  const data = await res.json();
  const content = data?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('Paranine chat returned no content');
  return content;
}

export async function speech(client, { input, voice }, opts) {
  const text = String(input ?? '').slice(0, MAX_TTS_CHARS);
  if (!text.trim()) throw new Error('Paranine speech: empty input');
  const res = await post(
    client,
    '/audio/speech',
    { model: client.ttsModel, input: text, voice, response_format: 'mp3' },
    { timeoutMs: 60_000, ...opts },
  );
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length === 0) throw new Error('Paranine speech returned empty audio');
  return buf;
}

export default { getParanine, chatCompletion, speech };
