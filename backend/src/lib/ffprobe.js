// lib/ffprobe.js
// Duration probe wrapper. Spawns ffprobe with shell:false.
//   probeDuration(file) -> seconds (number)
import { spawn } from 'node:child_process';

export function probeDuration(file) {
  return new Promise((resolve, reject) => {
    let out = '';
    let err = '';
    let child;
    try {
      child = spawn(
        'ffprobe',
        ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', file],
        { shell: false, windowsHide: true },
      );
    } catch (e) {
      reject(e);
      return;
    }
    child.stdout.on('data', (d) => { out += d; });
    child.stderr.on('data', (d) => { err += d; });
    child.on('error', reject);
    child.on('close', (code) => {
      const seconds = parseFloat(out.trim());
      if (code === 0 && Number.isFinite(seconds) && seconds >= 0) resolve(seconds);
      else reject(new Error(`ffprobe failed (${code}): ${err.trim().slice(0, 200)}`));
    });
  });
}

export default probeDuration;
