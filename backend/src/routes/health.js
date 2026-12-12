// GET /api/health -> { ok, ffmpeg, activeRenders }
// Requirement 3.1. ffmpeg availability is probed once (`ffmpeg -version`,
// spawned without a shell so ENOENT on Windows resolves to false) and cached
// per process; a failed probe stays retryable so installing ffmpeg later is
// picked up without a restart-after-next-request gap.
import { spawn } from 'node:child_process';
import express from 'express';
import { getActiveRenders } from '../store/jobStore.js';

const router = express.Router();

let ffmpegAvailable = null; // null = not yet resolved; true/false once probed
let pendingProbe = null; // in-flight probe promise, prevents duplicate spawns

function probeFfmpeg() {
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn('ffmpeg', ['-version'], { shell: false, windowsHide: true });
    } catch {
      resolve(false);
      return;
    }
    // 'error' (ENOENT / spawn failures) and 'close' can both fire; Promise
    // resolution is idempotent so order does not matter.
    child.once('error', () => resolve(false));
    child.once('close', (code) => resolve(code === 0));
  });
}

async function resolveFfmpeg() {
  if (ffmpegAvailable === true) return true;
  if (!pendingProbe) {
    pendingProbe = probeFfmpeg()
      .then((ok) => {
        ffmpegAvailable = ok;
        pendingProbe = null;
        return ok;
      })
      .catch(() => {
        pendingProbe = null;
        return false;
      });
  }
  return pendingProbe;
}

router.get('/', async (_req, res) => {
  const ffmpeg = await resolveFfmpeg();
  res.status(200).json({
    ok: true,
    ffmpeg,
    activeRenders: getActiveRenders(),
  });
});

export default router;
