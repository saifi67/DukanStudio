// lib/safeJson.js
// Fence/prose-stripping JSON parser. Pure module: no imports, never throws.
//
// Contract (design "Interfaces" + Property 1):
//   safeJson.parse(text) -> { ok: true, value } | { ok: false }
// For any input string the parser returns a result instead of throwing; for
// text that embeds JSON.stringify(v) inside markdown fences or surrounding
// prose, it recovers v.

const FENCE_RE = /^```(?:json|JSON)?\s*([\s\S]*?)\s*```$/;

function stripFences(text) {
  const fenced = FENCE_RE.exec(text);
  return fenced ? fenced[1] : text.replace(/```(?:json|JSON)?/g, '');
}

function tryParse(candidate) {
  try {
    return { ok: true, value: JSON.parse(candidate) };
  } catch {
    return null;
  }
}

// Finds the first balanced JSON object/array substring, skipping string
// contents and escaped characters while tracking nesting depth.
function firstBalancedJson(text) {
  const starts = { '{': '}', '[': ']' };
  for (let i = 0; i < text.length; i += 1) {
    const opener = starts[text[i]];
    if (!opener) continue;
    const closer = opener === '}' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let j = i; j < text.length; j += 1) {
      const ch = text[j];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') {
        inString = true;
      } else if (ch === '{' || ch === '[') {
        depth += 1;
      } else if (ch === '}' || ch === ']') {
        depth -= 1;
        if (depth === 0 && ch === closer) {
          const parsed = tryParse(text.slice(i, j + 1));
          if (parsed) return parsed;
          // Balanced but malformed (e.g. trailing commas): keep scanning
          // from the next character after this opener.
          break;
        }
        if (depth < 0) break;
      }
    }
  }
  return null;
}

// Captures a complete JSON string literal starting at index i (text[i] === '"')
// using escape-aware scanning; returns the literal or null.
function stringLiteralAt(text, i) {
  if (text[i] !== '"') return null;
  let escaped = false;
  for (let j = i + 1; j < text.length; j += 1) {
    const ch = text[j];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === '\\') {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      const candidate = text.slice(i, j + 1);
      const parsed = tryParse(candidate);
      return parsed || null;
    }
  }
  return null;
}

// Last-resort scalar recovery: JSON.stringify of a number/boolean/null
// embedded in prose is just a bare token, so try every whitespace-separated
// token and keep the last one that parses (prose digits before the payload
// must not shadow the trailing embedded value).
function lastScalarToken(text) {
  let result = null;
  for (const token of text.split(/\s+/)) {
    if (!/^(?:-?\d|true|false|null)/.test(token)) continue;
    const parsed = tryParse(token);
    if (parsed) result = parsed;
  }
  return result;
}

function parse(text) {
  if (text === null || text === undefined) return { ok: false };
  if (typeof text === 'object') return { ok: true, value: text };
  if (typeof text !== 'string') return { ok: false };

  const stripped = stripFences(text).trim();
  if (!stripped) return { ok: false };

  const direct = tryParse(stripped);
  if (direct) return direct;

  // Structured recovery in reading order: objects/arrays, then string
  // literals (a JSON string payload may contain spaces and braces).
  const embedded = firstBalancedJson(stripped);
  if (embedded) return embedded;

  // When the text itself begins an object/array that failed to parse, the
  // payload is malformed model output: report failure instead of rescuing a
  // stray inner string or number.
  if (/^[{[]/.test(stripped)) return { ok: false };

  for (let i = stripped.indexOf('"'); i !== -1; i = stripped.indexOf('"', i + 1)) {
    const literal = stringLiteralAt(stripped, i);
    if (literal) return literal;
  }

  const scalar = lastScalarToken(stripped);
  if (scalar) return scalar;

  return { ok: false };
}

export const safeJson = { parse };
export default safeJson;

export { parse };
