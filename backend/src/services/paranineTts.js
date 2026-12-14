// services/paranineTts.js
// Stage 3: voiceover synthesis on Paranine (paranine/kokoro via
// POST /v1/audio/speech).
//   synthesizeVoiceover(jobId, deps = { paranine, fetchFn, runFfmpeg, probeDuration })
//     -> { durationSec, finalAudioPath }
// Chain: Paranine speech (one retry, second voice) -> vibe BGM bed / 28s
// silent MP3. Never throws. Does not call setStage.
//
// Urdu: Kokoro has no Urdu voice and mispronounces Urdu script, but it reads
// Hindi (Devanagari) clearly and spoken Hindi and Urdu are near-identical.
// For language 'ur' the script is first converted to Devanagari with a
// Paranine chat call (display copy stays in Urdu script).
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BACKEND_ROOT } from '../config/env.js';
import { getParanine, chatCompletion, speech } from '../lib/paranineClient.js';
import { jobDir } from '../lib/paths.js';
import { runWithRetry } from '../lib/retry.js';
import { probeDuration as defaultProbe } from '../lib/ffprobe.js';
import { getJob, emitAsset, emitError } from '../store/jobStore.js';

const TTS_TIMEOUT_MS = 60_000;
const FALLBACK_SECONDS = 28;
const BGM_DB = '-18dB';
const GENERIC_SCRIPT = 'Discover our latest collection. Quality you can trust, delivered to your door.';

// Kokoro voices: English female, then a second option for the retry.
// Urdu uses Kokoro's Hindi voices (see header note).
const VOICES = {
  en: ['af_aoede', 'af_bella'],
  ur: ['hf_alpha', 'hm_omega'],
};

const TRANSLIT_SYSTEM =
  'You convert text between scripts. Reply with the converted text only, no quotes, no commentary.';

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

const hasDevanagari = (s) => /[\u0900-\u097F]/.test(s);

// Urdu script (or Roman Urdu) -> Devanagari so Kokoro's Hindi voice can read it.
async function toSpeakableUrdu(script, client, fetchFn) {
  const out = await runWithRetry(
    () =>
      chatCompletion(
        client,
        {
          system: TRANSLIT_SYSTEM,
          user:
            'Rewrite this Urdu text in Hindi Devanagari script, keeping the same words and meaning ' +
            '(transliterate, do not translate or summarize). Keep numbers and punctuation.\n\n' +
            script,
          temperature: 0,
        },
        { fetchFn, timeoutMs: 30_000 },
      ),
    { timeoutMs: 32_000 },
  );
  const text = out.trim();
  if (!hasDevanagari(text)) throw new Error('Devanagari conversion returned no Devanagari text');
  return text;
}

async function paranineSpeech({ text, language, client, fetchFn, outFile }) {
  const voices = VOICES[language] || VOICES.en;
  let attempt = 0;
  const buf = await runWithRetry(
    () => {
      const voice = voices[Math.min(attempt, voices.length - 1)];
      attempt += 1;
      return speech(client, { input: text, voice }, { fetchFn, timeoutMs: TTS_TIMEOUT_MS });
    },
    { timeoutMs: TTS_TIMEOUT_MS + 5_000 },
  );
  fs.writeFileSync(outFile, buf);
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
  const client = 'paranine' in deps ? deps.paranine : getParanine();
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
    if (client && typeof fetchFn === 'function') {
      try {
        const text = language === 'ur' ? await toSpeakableUrdu(script, client, fetchFn) : script;
        await paranineSpeech({ text, language, client, fetchFn, outFile: voiceoverPath });
        realSpeech = true;
      } catch (err) {
        console.warn('[tts] Paranine speech failed:', err?.message);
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
