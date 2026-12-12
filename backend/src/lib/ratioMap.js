// lib/ratioMap.js
// Aspect-ratio to render-resolution mapping. Pure module.
//
// Contract (design "Interfaces" + Property 5, Requirement 11.4):
//   ratioMap.resolve('9:16' | '1:1' | '16:9') -> { width, height, fps: 30 }
// Unknown or non-string input throws.

const RATIOS = {
  '9:16': { width: 720, height: 1280, fps: 30 },
  '1:1': { width: 720, height: 720, fps: 30 },
  '16:9': { width: 1280, height: 720, fps: 30 },
};

function resolve(ratio) {
  if (typeof ratio !== 'string' || !Object.prototype.hasOwnProperty.call(RATIOS, ratio)) {
    throw new Error(`Unsupported aspect ratio: ${String(ratio)}`);
  }
  const { width, height, fps } = RATIOS[ratio];
  return { width, height, fps };
}

export const ratioMap = { resolve, RATIOS };
export default ratioMap;

export { resolve };
