// Shared filesystem layout for the backend: storage root for generated job
// media and the built frontend served in production. Kept dependency-free so
// config, routes, and services can all import it without cycles.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BACKEND_ROOT } from '../config/env.js';

const here = path.dirname(fileURLToPath(import.meta.url));

export const STORAGE_ROOT = path.resolve(BACKEND_ROOT, 'storage');
export const JOBS_ROOT = path.join(STORAGE_ROOT, 'jobs');
export const FRONTEND_DIST = path.resolve(here, '..', '..', '..', 'frontend', 'dist');

// Ensure the job workspace exists before any upload or pipeline stage runs.
export function ensureStorageDirs() {
  fs.mkdirSync(JOBS_ROOT, { recursive: true });
  return { STORAGE_ROOT, JOBS_ROOT };
}

export const jobDir = (jobId) => path.join(JOBS_ROOT, jobId);
