// lib/geminiClient.js
// Single @google/genai client factory shared by the image, text-fallback, and
// TTS stages ("one Google key, three uses").
//
//   getGemini() -> { ai, imageModel, ttsModel, textModel } | null
// Returns null when GEMINI_API_KEY is blank so callers route to their
// deterministic fallbacks without touching the network.
import { GoogleGenAI } from '@google/genai';
import {
  getGeminiApiKey,
  getGeminiImageModel,
  getGeminiTtsModel,
  getGeminiTextModel,
} from '../config/env.js';

export function getGemini() {
  const apiKey = getGeminiApiKey();
  if (!apiKey) return null;
  return {
    ai: new GoogleGenAI({ apiKey }),
    imageModel: getGeminiImageModel(),
    ttsModel: getGeminiTtsModel(),
    textModel: getGeminiTextModel(),
  };
}

export const geminiClient = { getGemini };
export default geminiClient;
