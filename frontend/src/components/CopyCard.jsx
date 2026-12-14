// One-click copy-paste card for sales copy (Requirement 18.3).
// Styled for the dark Obsidian Theater surface.
import { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';

/** Copy text to the clipboard, falling back to a hidden textarea + execCommand. */
export async function copyText(text) {
  const value = String(text ?? '');
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText && window.isSecureContext !== false) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // fall through to the legacy path
    }
  }
  if (typeof document === 'undefined') return false;
  const ta = document.createElement('textarea');
  ta.value = value;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.top = '-1000px';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  ta.setSelectionRange(0, value.length);
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

export default function CopyCard({ title, text, hint, mono = false }) {
  const [status, setStatus] = useState('idle'); // idle | copied | failed
  const timer = useRef(null);
  const value = typeof text === 'string' ? text : '';

  useEffect(() => () => clearTimeout(timer.current), []);

  const onCopy = async () => {
    const ok = await copyText(value);
    setStatus(ok ? 'copied' : 'failed');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setStatus('idle'), 1800);
  };

  return (
    <section className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="font-display text-sm text-white">{title}</h3>
          {hint ? <p className="mt-0.5 text-xs text-white/50">{hint}</p> : null}
        </div>
        <button
          type="button"
          onClick={onCopy}
          disabled={!value}
          aria-label={`Copy ${title}`}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 py-1.5 text-xs text-white transition hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:opacity-40"
        >
          {status === 'copied' ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          {status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy failed' : 'Copy'}
        </button>
      </header>
      <p
        className={`mt-3 whitespace-pre-wrap break-words text-sm leading-relaxed text-white/85 ${mono ? 'font-mono' : 'font-body'}`}
      >
        {value || <span className="text-white/40">Not available</span>}
      </p>
      <p className="mt-2 text-right font-mono text-[11px] text-white/40">
        {value.length} chars
      </p>
      <span className="sr-only" aria-live="polite">
        {status === 'copied' ? `${title} copied to clipboard` : ''}
      </span>
    </section>
  );
}
