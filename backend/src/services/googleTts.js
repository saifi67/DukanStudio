// services/googleTts.js
// Stage 3: voiceover synthesis (Requirements 10.1-10.7).
//   synthesizeVoiceover(jobId, deps = { gemini, fetchFn, runFfmpeg, probeDuration })
//     -> { durationSec, finalAudioPath }
// Chain: Google Cloud TTS (when GOOGLE_TTS_API_KEY set) -> Gemini TTS ->
// vibe BGM bed / 28s silent MP3. Never throws. Does not call setStage.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BACKEND_ROOT, getGoogleTtsApiKey } from '../config/env.js';
import { getGemini } from '../lib/geminiClient.js';
import { jobDir } from '../lib/paths.js';
import { runWithRetry } from '../lib/retry.js';
import { probeDuration as defaultProbe } from '../lib/ffprobe.js';
import { getJob, emitAsset, emitError } from '../store/jobStore.js';

const TTS_TIMEOUT_MS = 45000;
const FALLBACK_SECONDS = 28;
const BGM_DB = '-18dB';
const GENERIC_SCRIPT = 'Discover our latest collection. Quality you can trust, delivered to your door.';

const CLOUD_VOICES = {
  en: [
    { languageCode: 'en-US', name: 'en-US-Chirp3-HD-Aoede' },
    { languageCode: 'en-US', name: 'en-US-Studio-O' },
  ],
  ur: [
    { languageCode: 'ur-PK', name: 'ur-PK-Wavenet-A' },
    { languageCode: 'ur-IN', name: 'ur-IN-Wavenet-A' },
  ],
};
const GEMINI_VOICES = ['Aoede', 'Kore'];

function defaultRunFfmpeg(args) {
  return new Promise((resolve, reject) => {
    let err = '';
    let child;
    try {
      child = spawn('ffmpeg', args, { shell: false, windowsHide: true });
    } catch (e) {
      reject(e);
      return;
    }
    child.stderr.on('data', (d) => { err = (err + d).slice(-2000); });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited ${code}: ${err.slice(-300)}`));
    });
  });
}

const bgmPathFor = (vibe) =>
  vibe ? path.join(BACKEND_ROOT, 'assets', 'audio', `${vibe}.mp3`) : null;

async function cloudTts({ script, language, apiKey, fetchFn, outFile }) {
  const voices = CLOUD_VOICES[language] || CLOUD_VOICES.en;
  let attempt = 0;
  const buf = await runWithRetry(async () => {
    const voice = voices[Math.min(attempt, voices.length - 1)];
    attempt += 1;
    const res = await fetchFn(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: { text: script },
          voice,
          audioConfig: { audioEncoding: 'MP3' },
        }),
      },
    );
    if (!res.ok) throw new Error(`Cloud TTS HTTP ${res.status}`);
    const data = await res.json();
    if (!data?.audioContent) throw new Error('Cloud TTS returned no audioContent');
    return Buffer.from(data.audioContent, 'base64');
  }, { timeoutMs: TTS_TIMEOUT_MS });
  fs.writeFileSync(outFile, buf);
}

async function geminiTts({ script, gemini, runFfmpeg, dir, outFile }) {
  let attempt = 0;
  const b64 = await runWithRetry(async () => {
    const voiceName = GEMINI_VOICES[Math.min(attempt, GEMINI_VOICES.length - 1)];
    attempt += 1;
    const response = await gemini.ai.models.generateContent({
      model: gemini.ttsModel,
      contents: [{ parts: [{ text: script }] }],
      config: {
        responseModalities: ['AUDIO'],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName } } },
      },
    });
    const data = response?.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!data) throw new Error('Gemini TTS returned no audio data');
    return data;
  }, { timeoutMs: TTS_TIMEOUT_MS });
  const pcm = path.join(dir, 'voiceover.pcm');
  fs.writeFileSync(pcm, Buffer.from(b64, 'base64'));
  await runFfmpeg(['-y', '-f', 's16le', '-ar', '24000', '-ac', '1', '-i', pcm, outFile]);
}

async function fallbackAudio({ vibe, runFfmpeg, outFile }) {
  const bgm = bgmPathFor(vibe);
  if (bgm && fs.existsSync(bgm)) {
    try {
      await runFfmpeg([
        '-y', '-stream_loop', '-1', '-i', bgm, '-t', String(FALLBACK_SECONDS),
        '-c:a', 'libmp3lame', '-q:a', '4', outFile,
      ]);
      return;
    } catch { /* fall through to silence */ }
  }
  await runFfmpeg([
    '-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', String(FALLBACK_SECONDS),
    '-q:a', '9', outFile,
  ]);
}

export async function synthesizeVoiceover(jobId, deps = {}) {
  const gemini = 'gemini' in deps ? deps.gemini : getGemini();
  const fetchFn = deps.fetchFn || globalThis.fetch;
  const runFfmpeg = deps.runFfmpeg || defaultRunFfmpeg;
  const probe = deps.probeDuration || defaultProbe;

  const dir = jobDir(jobId);
  const voiceoverPath = path.join(dir, 'voiceover.mp3');
  const finalAudioPath = path.join(dir, 'final_audio.mp3');
  let durationSec = FALLBACK_SECONDS;

  try {
    fs.mkdirSync(dir, { recursive: true });
    const job = getJob(jobId);
    const script =
      String(job?.assets?.copy?.voiceover_script || '').trim() || GENERIC_SCRIPT;
    const language = job?.config?.language === 'ur' ? 'ur' : 'en';
    const vibe = job?.config?.vibe;

    let realSpeech = false;
    const cloudKey = getGoogleTtsApiKey();

    if (cloudKey && typeof fetchFn === 'function') {
      try {
        await cloudTts({ script, language, apiKey: cloudKey, fetchFn, outFile: voiceoverPath });
        realSpeech = true;
      } catch (err) {
        console.warn('[tts] Cloud TTS failed:', err?.message);
      }
    }
    if (!realSpeech && gemini?.ai) {
      try {
        await geminiTts({ script, gemini, runFfmpeg, dir, outFile: voiceoverPath });
        realSpeech = true;
      } catch (err) {
        console.warn('[tts] Gemini TTS failed:', err?.message);
      }
    }
    if (!realSpeech) {
      await fallbackAudio({ vibe, runFfmpeg, outFile: voiceoverPath });
      try {
        emitError(jobId, {
          recoverable: true,
          message: 'Voiceover unavailable; using background audio',
        });
      } catch { /* job missing */ }
    }

    try {
      durationSec = Number(await probe(voiceoverPath));
      if (!Number.isFinite(durationSec) || durationSec <= 0) durationSec = FALLBACK_SECONDS;
    } catch (err) {
      console.warn('[tts] ffprobe failed:', err?.message);
      durationSec = FALLBACK_SECONDS;
    }

    // Optional BGM bed under real speech (Requirement 10.6).
    const bgm = bgmPathFor(vibe);
    let mixed = false;
    if (realSpeech && bgm && fs.existsSync(bgm)) {
      try {
        await runFfmpeg([
          '-y', '-i', voiceoverPath, '-stream_loop', '-1', '-i', bgm,
          '-filter_complex',
          `[1:a]volume=${BGM_DB}[bg];[0:a][bg]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`,
          '-map', '[a]', '-c:a', 'libmp3lame', '-q:a', '4', finalAudioPath,
        ]);
        mixed = true;
      } catch (err) {
        console.warn('[tts] BGM mix failed:', err?.message);
      }
    }
    if (!mixed) fs.copyFileSync(voiceoverPath, finalAudioPath);
  } catch (err) {
    console.warn('[tts] Unexpected voiceover failure:', err?.message);
    try {
      fs.mkdirSync(dir, { recursive: true });
      await runFfmpeg([
        '-y', '-f', 'lavfi', '-i', 'anullsrc=r=24000:cl=mono', '-t', String(FALLBACK_SECONDS),
        '-q:a', '9', finalAudioPath,
      ]);
      durationSec = FALLBACK_SECONDS;
    } catch (e2) {
      console.warn('[tts] Final silent fallback failed:', e2?.message);
    }
  }

  try {
    emitAsset(jobId, {
      type: 'audio',
      url: `/storage/jobs/${jobId}/final_audio.mp3`,
      durationSec,
    });
  } catch { /* job missing */ }

  return { durationSec, finalAudioPath };
}

export default synthesizeVoiceover;
