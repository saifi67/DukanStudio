// services/hyperframes.js - Stage 4: stage assets, write config.json, stamp
// the canvas into index.html, render via the HyperFrames CLI, mux audio.
//
// Windows note: Node refuses to spawn npx.cmd with shell:false (EINVAL), so we
// spawn `npx` with shell:true. To keep that safe every argument is a fixed
// token or a relative path without spaces (cwd is the render dir; output is
// '../reel_final.mp4'), so nothing user-controlled reaches the shell.

import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { BACKEND_ROOT } from '../config/env.js';
import { jobDir } from '../lib/paths.js';
import { buildSceneTimeline } from '../lib/timeline.js';
import { resolve as resolveRatio } from '../lib/ratioMap.js';
import { renderQueue } from '../lib/renderQueue.js';
import {
  getJob,
  updateJob,
  setStage,
  resetStage,
  emitAsset,
  emitComplete,
  emitError,
  beginRender,
  endRender,
} from '../store/jobStore.js';

const TEMPLATE_DIR = path.resolve(BACKEND_ROOT, 'engine-template');
const RENDER_TIMEOUT_MS = 10 * 60 * 1000;
const IS_WIN = process.platform === 'win32';

// ---------------------------------------------------------------------------
// process helpers
// ---------------------------------------------------------------------------

// HyperFrames captures frames with headless Chrome. Its own download of
// chrome-headless-shell can fail (blocked network, partial install), so point
// it at a Chrome/Edge already on the machine. HYPERFRAMES_BROWSER_PATH in the
// environment always wins; any Chrome build works for the screenshot path.
const BROWSER_CANDIDATES = [
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  process.env.LOCALAPPDATA && `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`,
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
].filter(Boolean);

let browserPathCache;
export function resolveBrowserPath() {
  if (browserPathCache !== undefined) return browserPathCache;
  const fromEnv = process.env.HYPERFRAMES_BROWSER_PATH?.trim();
  if (fromEnv && fs.existsSync(fromEnv)) return (browserPathCache = fromEnv);
  browserPathCache = BROWSER_CANDIDATES.find((p) => fs.existsSync(p)) ?? null;
  return browserPathCache;
}

function run(cmd, args, { cwd, timeoutMs = 60_000, shell = false, onData } = {}) {
  return new Promise((resolve, reject) => {
    const browser = resolveBrowserPath();
    const env = browser ? { ...process.env, HYPERFRAMES_BROWSER_PATH: browser } : process.env;
    const child = spawn(cmd, args, { cwd, shell, windowsHide: true, env });
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      if (IS_WIN && child.pid) {
        spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      } else {
        child.kill('SIGKILL');
      }
    }, timeoutMs);
    child.stdout.on('data', (d) => {
      const s = d.toString();
      stdout = (stdout + s).slice(-20000);
      onData?.(s);
    });
    child.stderr.on('data', (d) => {
      const s = d.toString();
      stderr = (stderr + s).slice(-20000);
      onData?.(s);
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (timedOut) return reject(new Error(`${cmd} timed out after ${timeoutMs}ms`));
      resolve({ code, stdout, stderr });
    });
  });
}

function tail(text, n = 600) {
  const t = String(text || '').replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').trim();
  return t.length > n ? '...' + t.slice(-n) : t;
}

// `npx hyperframes --help` / `render --help` probed once per process; the
// output is used to confirm which optional flags this CLI version supports.
let cliFlagsPromise = null;
function getCliFlags() {
  if (!cliFlagsPromise) {
    cliFlagsPromise = (async () => {
      const [top, render] = await Promise.all([
        run('npx', ['hyperframes', '--help'], { shell: IS_WIN, timeoutMs: 120_000 }).catch(() => ({ stdout: '' })),
        run('npx', ['hyperframes', 'render', '--help'], { shell: IS_WIN, timeoutMs: 120_000 }).catch(() => ({ stdout: '' })),
      ]);
      const text = `${top.stdout}\n${render.stdout}`;
      const has = (flag) => new RegExp(`--${flag}(?![\\w-])`).test(text);
      return { fps: has('fps'), quality: has('quality'), output: has('output'), quiet: has('quiet') };
    })();
  }
  return cliFlagsPromise;
}

// ---------------------------------------------------------------------------
// index.html stamping
// ---------------------------------------------------------------------------

// HyperFrames reads data-width/height from the static HTML before template.js
// runs, so the canvas size, duration and ratio class must be written there.
export function stampIndexHtml(renderDir, ratio, totalDuration) {
  const { width, height } = resolveRatio(ratio);
  const file = path.join(renderDir, 'index.html');
  let html = fs.readFileSync(file, 'utf8');
  const cls = `ratio-${ratio.replace(':', '-')}`;

  html = html.replace(/<div\b[^>]*\bid="stage"[^>]*>/, (tag) => {
    const set = (t, name, value) =>
      new RegExp(`\\b${name}="[^"]*"`).test(t)
        ? t.replace(new RegExp(`\\b${name}="[^"]*"`), `${name}="${value}"`)
        : t.replace(/>$/, ` ${name}="${value}">`);
    let t = set(tag, 'data-width', width);
    t = set(t, 'data-height', height);
    t = set(t, 'data-duration', totalDuration);
    return t;
  });

  html = html.replace(/<body\b([^>]*)>/, (_m, attrs) => {
    const m = /\bclass="([^"]*)"/.exec(attrs);
    if (m) {
      const classes = m[1].split(/\s+/).filter((c) => c && !/^ratio-/.test(c));
      classes.push(cls);
      return `<body${attrs.replace(m[0], `class="${classes.join(' ')}"`)}>`;
    }
    return `<body class="${cls}"${attrs}>`;
  });

  fs.writeFileSync(file, html);
}

// ---------------------------------------------------------------------------
// staging
// ---------------------------------------------------------------------------

function stageAssets(jobId, job) {
  const dir = jobDir(jobId);
  const renderDir = path.join(dir, 'render');
  const assetsDir = path.join(renderDir, 'assets');
  fs.cpSync(TEMPLATE_DIR, renderDir, { recursive: true, force: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  for (let i = 1; i <= 3; i += 1) {
    const src = path.join(dir, `studio_${i}.png`);
    if (!fs.existsSync(src)) throw new Error(`Missing studio_${i}.png for job ${jobId}`);
    fs.copyFileSync(src, path.join(assetsDir, `studio_${i}.png`));
  }
  const audioSrc = path.join(dir, 'final_audio.mp3');
  if (!fs.existsSync(audioSrc)) throw new Error(`Missing final_audio.mp3 for job ${jobId}`);
  fs.copyFileSync(audioSrc, path.join(assetsDir, 'final_audio.mp3'));

  let logoPath = null;
  for (const ext of ['png', 'svg']) {
    const src = path.join(dir, 'raw', `logo.${ext}`);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, path.join(assetsDir, `logo.${ext}`));
      logoPath = `./assets/logo.${ext}`;
      break;
    }
  }
  return { renderDir, logoPath };
}

function writeConfig(renderDir, job, logoPath, D) {
  const tl = buildSceneTimeline(D);
  const cfg = job.config || {};
  const config = {
    brandName: cfg.brandName || '',
    primaryColor: cfg.primaryColor,
    accentColor: cfg.accentColor,
    // template.js treats an empty value or a path ending in "/none" as "no logo".
    logoPath: logoPath || './assets/none',
    studioImages: [1, 2, 3].map((i) => `./assets/studio_${i}.png`),
    audio: './assets/final_audio.mp3',
    scenes: job.assets?.copy?.scenes ?? {},
    pricePkr: Number(cfg.pricePkr) || 0,
    freeCod: cfg.freeCod === true,
    aspectRatio: cfg.aspectRatio,
    timeline: {
      totalDuration: tl.totalDuration,
      scenes: tl.scenes.map(({ name, startSec, endSec }) => ({ name, startSec, endSec })),
    },
  };
  fs.writeFileSync(path.join(renderDir, 'config.json'), JSON.stringify(config, null, 2));
  return config;
}

// ---------------------------------------------------------------------------
// render + mux
// ---------------------------------------------------------------------------

async function probe(file) {
  try {
    const r = await run(
      'ffprobe',
      ['-v', 'error', '-show_entries', 'stream=codec_type:format=duration', '-of', 'json', file],
      { timeoutMs: 30_000 },
    );
    const info = JSON.parse(r.stdout || '{}');
    return {
      hasAudio: (info.streams || []).some((s) => s.codec_type === 'audio'),
      durationSec: Number(info.format?.duration) || null,
    };
  } catch {
    return { hasAudio: false, durationSec: null };
  }
}

async function runRender(jobId) {
  const job = getJob(jobId);
  const dir = jobDir(jobId);
  const renderDir = path.join(dir, 'render');
  const mp4 = path.join(dir, 'reel_final.mp4');
  const stageRunning = (progress) =>
    setStage(jobId, 4, { status: 'running', label: 'HyperFrames render', progress });

  const config = JSON.parse(fs.readFileSync(path.join(renderDir, 'config.json'), 'utf8'));
  const totalDuration = config.timeline.totalDuration;

  stageRunning(0.05);
  const flags = await getCliFlags();
  const args = ['hyperframes', 'render', '.'];
  if (flags.output) args.push('--output', '../reel_final.mp4');
  if (flags.fps) args.push('--fps', '30');
  if (flags.quality) args.push('--quality', 'draft');
  if (flags.quiet) args.push('--quiet');
  fs.rmSync(mp4, { force: true });

  stageRunning(0.1);
  let lastPct = 0.1;
  const result = await run('npx', args, {
    cwd: renderDir,
    shell: IS_WIN,
    timeoutMs: RENDER_TIMEOUT_MS,
    onData: (chunk) => {
      const m = [...chunk.matchAll(/(\d{1,3})\s*%/g)].pop();
      if (!m) return;
      const p = 0.1 + Math.min(100, Number(m[1])) / 100 * 0.8;
      if (p > lastPct) {
        lastPct = p;
        stageRunning(p);
      }
    },
  });
  if (result.code !== 0 || !fs.existsSync(mp4)) {
    throw new Error(`HyperFrames render failed (exit ${result.code}): ${tail(result.stderr || result.stdout)}`);
  }

  stageRunning(0.92);
  let info = await probe(mp4);
  if (!info.hasAudio) {
    const tmp = path.join(dir, 'reel_muxed.tmp.mp4');
    const mux = await run(
      'ffmpeg',
      ['-y', '-i', mp4, '-i', path.join(dir, 'final_audio.mp3'), '-map', '0:v', '-map', '1:a',
        '-c:v', 'copy', '-c:a', 'aac', '-shortest', tmp],
      { timeoutMs: 120_000 },
    );
    if (mux.code !== 0) throw new Error(`ffmpeg audio mux failed: ${tail(mux.stderr)}`);
    fs.renameSync(tmp, mp4);
    info = await probe(mp4);
  }

  stageRunning(0.99);
  emitComplete(jobId, {
    mp4Url: `/storage/jobs/${jobId}/reel_final.mp4`,
    durationSec: info.durationSec ?? totalDuration,
    elapsedSec: (Date.now() - job.createdAt) / 1000,
    estimatedCostUsd: job.metrics?.estimatedCostUsd || 0,
  });
}

function enqueueRender(jobId) {
  return renderQueue
    .add(async () => {
      beginRender();
      try {
        await runRender(jobId);
      } finally {
        endRender();
      }
    })
    .catch((err) => {
      emitError(jobId, { recoverable: false, message: err?.message || String(err) });
      throw err;
    });
}

// ---------------------------------------------------------------------------
// public API
// ---------------------------------------------------------------------------

export async function assembleAndRender(jobId, { durationSec } = {}) {
  const job = getJob(jobId);
  if (!job) throw new Error(`Unknown job: ${jobId}`);
  try {
    setStage(jobId, 4, { status: 'running', label: 'HyperFrames render', progress: 0.01 });
    const { renderDir, logoPath } = stageAssets(jobId, job);
    const config = writeConfig(renderDir, job, logoPath, durationSec);
    stampIndexHtml(renderDir, config.aspectRatio, config.timeline.totalDuration);
    emitAsset(jobId, { type: 'preview_html', url: `/storage/jobs/${jobId}/render/index.html` });
  } catch (err) {
    emitError(jobId, { recoverable: false, message: err?.message || String(err) });
    throw err;
  }
  return enqueueRender(jobId);
}

export async function rerender(jobId) {
  const job = getJob(jobId);
  if (!job) throw new Error(`Unknown job: ${jobId}`);
  try {
    const ratio = job.config.aspectRatio;
    resolveRatio(ratio); // validates
    const renderDir = path.join(jobDir(jobId), 'render');
    const cfgFile = path.join(renderDir, 'config.json');
    const config = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
    config.aspectRatio = ratio;
    fs.writeFileSync(cfgFile, JSON.stringify(config, null, 2));
    stampIndexHtml(renderDir, ratio, config.timeline.totalDuration);
    resetStage(jobId, 4);
    updateJob(jobId, { status: 'generating', error: null });
    setStage(jobId, 4, { status: 'running', label: 'HyperFrames render', progress: 0.01 });
  } catch (err) {
    emitError(jobId, { recoverable: false, message: err?.message || String(err) });
    throw err;
  }
  return enqueueRender(jobId);
}

export default { assembleAndRender, rerender, stampIndexHtml };
