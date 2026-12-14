// lib/geminiClient.js
// Optional @google/genai client, now used ONLY for Stage 1 studio images
// (Paranine has no image-generation endpoint). Copywriting and voiceover run
// on Paranine (see lib/paranineClient.js).
//
//   getGemini() -> { ai, imageModel } | null
// Returns null when GEMINI_API_KEY is blank so image generation falls back to
// the seller's original photos without touching the network.
import { GoogleGenAI } from '@google/genai';
import { getGeminiApiKey, getGeminiImageModel } from '../config/env.js';

export function getGemini() {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  return {
    ai: new GoogleGenAI({ apiKey }),
    imageModel: getGeminiImageModel(),
  };
}

export const geminiClient = { getGemini };
export default geminiClient;
