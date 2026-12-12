// lib/timeline.js
// Scene timestamp math for the 5-scene Master Template. Pure module.
//
// Contract (design "Interfaces" + Property 4, Requirement 11.1):
//   timeline.totalDuration(D)      -> Math.max(28, Math.ceil(D + 1.5))
//   timeline.buildSceneTimeline(D) -> { totalDuration, scenes: [...] }
// Scene windows are the percentage bands 0-17, 17-40, 40-63, 63-83, 83-100 of
// totalDuration: strictly increasing, consecutive scenes share boundaries,
// first scene starts at 0 and the last ends exactly at totalDuration.

const SCENE_BANDS = [
  { name: 'hook', startPct: 0, endPct: 17 },
  { name: 'features', startPct: 17, endPct: 40 },
  { name: 'lifestyle', startPct: 40, endPct: 63 },
  { name: 'price', startPct: 63, endPct: 83 },
  { name: 'outro', startPct: 83, endPct: 100 },
];

function numericDuration(D) {
  const n = Number(D);
  return Number.isFinite(n) ? n : 0;
}

function totalDuration(D) {
  return Math.max(28, Math.ceil(numericDuration(D) + 1.5));
}

function buildSceneTimeline(D) {
  const total = totalDuration(D);
  // Boundary seconds are derived from a single shared computation so that a
  // band's end and the next band's start are bit-identical (no gaps/overlaps).
  const at = (pct) => (total * pct) / 100;
  const scenes = SCENE_BANDS.map((band) => ({
    name: band.name,
    startPct: band.startPct,
    endPct: band.endPct,
    startSec: at(band.startPct),
    endSec: at(band.endPct),
  }));
  return { totalDuration: total, scenes };
}

export const timeline = { totalDuration, buildSceneTimeline, SCENE_BANDS };
export default timeline;

export { totalDuration, buildSceneTimeline };
