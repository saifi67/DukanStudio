// Delivered-state tabs inside the Obsidian Theater (Requirements 18.1-18.4).
// Reel | Studio Photos | Sales Copy. Styled for the dark #0B0B0D surface;
// Studio Emerald appears only through .badge-cod.
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Clapperboard, Copy as CopyIcon, Download, Images, Loader2, RefreshCw, Share2 } from 'lucide-react';
import CopyCard from './CopyCard.jsx';

const TABS = [
  { id: 'reel', label: '30s Reel', Icon: Clapperboard },
  { id: 'photos', label: 'Studio Photos', Icon: Images },
  { id: 'copy', label: 'Sales Copy', Icon: CopyIcon },
];

const RATIOS = [
  { value: '9:16', w: 9, h: 16 },
  { value: '1:1', w: 1, h: 1 },
  { value: '16:9', w: 16, h: 9 },
];

const DARAZ_LIMIT = 120;
const COD_RE = /cash\s+on\s+delivery|\bcod\b/i;

function slugify(s) {
  return String(s ?? '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
}

function withQuery(url, key, value) {
  if (!url) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}${key}=${encodeURIComponent(value)}`;
}

function formatSeconds(sec) {
  const n = Math.max(0, Math.round(Number(sec) || 0));
  if (n < 60) return `${n}s`;
  return `${Math.floor(n / 60)}m ${String(n % 60).padStart(2, '0')}s`;
}

function formatUsd(v) {
  const n = Number(v) || 0;
  return `$${n.toFixed(n > 0 && n < 0.01 ? 4 : 2)}`;
}

function closestRatio(width, height) {
  if (!width || !height) return null;
  const r = width / height;
  let best = null;
  for (const opt of RATIOS) {
    const d = Math.abs(Math.log(r / (opt.w / opt.h)));
    if (!best || d < best.d) best = { d, value: opt.value };
  }
  return best.value;
}

function useMediaQuery(query) {
  const get = () => typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(query).matches;
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return undefined;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, [query]);
  return matches;
}

const btnGhost =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-sm text-white transition hover:bg-white/10 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 disabled:cursor-not-allowed disabled:opacity-40';
const btnLight =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-white px-4 py-2.5 font-display text-sm text-cta transition hover:bg-white/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-white/60';

/* ------------------------------------------------------------------ Reel */

function ReelPanel({ result, copy, brandSlug, onRerender, visible }) {
  const videoRef = useRef(null);
  // Panels stay mounted (so pending re-render state survives tab switches);
  // pause playback when the Reel tab is hidden.
  useEffect(() => {
    if (!visible) videoRef.current?.pause();
  }, [visible]);
  const isMobile = useMediaQuery('(max-width: 1023px)');
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const [aspect, setAspect] = useState(null); // "w / h" from metadata
  const [currentRatio, setCurrentRatio] = useState(null);
  const [pendingRatio, setPendingRatio] = useState(null);
  const [rerenderError, setRerenderError] = useState(null);
  const [shareState, setShareState] = useState('idle'); // idle | busy | error
  const [shareError, setShareError] = useState(null);
  const mounted = useRef(true);
  useEffect(() => () => {
    mounted.current = false;
  }, []);

  // Cache-bust per delivered result so a re-render always refreshes the player.
  const stamp = useMemo(() => `${result?.elapsedSec ?? 0}-${Date.now()}`, [result]);
  const mp4Url = result?.mp4Url || '';
  const src = withQuery(mp4Url, 'v', stamp);
  const filename = `${brandSlug || 'dukaan'}-reel.mp4`;
  const whatsappText = copy?.sales_copy?.whatsapp_broadcast || '';

  useEffect(() => {
    setAspect(null);
  }, [src]);

  const onMeta = (e) => {
    const { videoWidth, videoHeight } = e.currentTarget;
    if (videoWidth && videoHeight) {
      setAspect(`${videoWidth} / ${videoHeight}`);
      setCurrentRatio(closestRatio(videoWidth, videoHeight));
    }
  };

  const rerender = async (ratio) => {
    if (pendingRatio || typeof onRerender !== 'function') return;
    setPendingRatio(ratio);
    setRerenderError(null);
    try {
      await onRerender(ratio);
    } catch (err) {
      if (mounted.current) setRerenderError(err?.message || 'Re-render failed. Please try again.');
    } finally {
      if (mounted.current) setPendingRatio(null);
    }
  };

  const share = async () => {
    if (!canShare || shareState === 'busy') return;
    setShareState('busy');
    setShareError(null);
    const title = brandSlug ? `${brandSlug} reel` : 'DukaanStudio reel';
    const absoluteUrl = new URL(mp4Url, window.location.href).href;
    try {
      let shared = false;
      if (typeof navigator.canShare === 'function' && typeof File === 'function') {
        try {
          const res = await fetch(src);
          if (res.ok) {
            const blob = await res.blob();
            const file = new File([blob], filename, { type: blob.type || 'video/mp4' });
            if (navigator.canShare({ files: [file] })) {
              await navigator.share({ files: [file], title, text: whatsappText });
              shared = true;
            }
          }
        } catch (err) {
          if (err?.name === 'AbortError') throw err;
          // fall back to text + link sharing below
        }
      }
      if (!shared) {
        await navigator.share({
          title,
          text: whatsappText ? `${whatsappText}\n${absoluteUrl}` : absoluteUrl,
          url: absoluteUrl,
        });
      }
      if (mounted.current) setShareState('idle');
    } catch (err) {
      if (!mounted.current) return;
      if (err?.name === 'AbortError') {
        setShareState('idle');
        return;
      }
      setShareState('error');
      setShareError('Sharing failed. Download the MP4 and send it from WhatsApp.');
    }
  };

  const stats = [
    { label: 'Duration', value: formatSeconds(result?.durationSec) },
    { label: 'Elapsed', value: formatSeconds(result?.elapsedSec) },
    { label: 'Est. cost', value: formatUsd(result?.estimatedCostUsd) },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex justify-center rounded-xl bg-black">
        {mp4Url ? (
          <video
            key={src}
            ref={videoRef}
            src={src}
            controls
            playsInline
            preload="metadata"
            onLoadedMetadata={onMeta}
            className="h-auto max-h-[70vh] w-full rounded-xl object-contain"
            style={aspect ? { aspectRatio: aspect, width: 'auto', maxWidth: '100%' } : undefined}
          />

        ) : (
          <p className="p-8 text-sm text-white/60">Reel not available.</p>
        )}
      </div>

      <dl className="grid grid-cols-3 gap-2">
        {stats.map((s) => (
          <div key={s.label} className="rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2">
            <dt className="text-[11px] uppercase tracking-wide text-white/50">{s.label}</dt>
            <dd className="mono-timer text-sm text-white">{s.value}</dd>
          </div>
        ))}
      </dl>

      <div className="flex flex-wrap gap-2">
        <a href={mp4Url || undefined} download={filename} className={btnLight} aria-disabled={!mp4Url}>
          <Download size={16} aria-hidden="true" />
          Download MP4
        </a>
        {canShare && isMobile && mp4Url ? (
          <button type="button" onClick={share} disabled={shareState === 'busy'} className={btnGhost}>
            {shareState === 'busy' ? (
              <Loader2 size={16} className="animate-spin" aria-hidden="true" />
            ) : (
              <Share2 size={16} aria-hidden="true" />
            )}
            Share to WhatsApp
          </button>
        ) : null}
      </div>
      {shareError ? (
        <p role="alert" className="text-xs text-red-300">
          {shareError}
        </p>
      ) : null}

      <fieldset className="rounded-xl border border-white/10 p-3">
        <legend className="px-1 font-display text-sm text-white">
          <span className="inline-flex items-center gap-1.5">
            <RefreshCw size={14} aria-hidden="true" />
            Switch Ratio &amp; Re-Render
          </span>
        </legend>
        <div className="mt-1 grid grid-cols-3 gap-2">
          {RATIOS.map((r) => {
            const isPending = pendingRatio === r.value;
            const isCurrent = currentRatio === r.value;
            return (
              <button
                key={r.value}
                type="button"
                onClick={() => rerender(r.value)}
                disabled={!!pendingRatio}
                aria-pressed={isCurrent}
                className={`${btnGhost} font-mono ${isCurrent ? 'border-white/60 bg-white/10' : ''}`}
              >
                {isPending ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : null}
                {r.value}
              </button>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-white/50" aria-live="polite">
          {pendingRatio
            ? `Requesting ${pendingRatio} re-render…`
            : 'Re-renders only the reel; photos and copy are kept.'}
        </p>
        {rerenderError ? (
          <p role="alert" className="mt-1 text-xs text-red-300">
            {rerenderError}
          </p>
        ) : null}
      </fieldset>
    </div>
  );
}

/* ---------------------------------------------------------------- Photos */

function PhotosPanel({ photos, beforePhotos }) {
  const hasBefore = Array.isArray(beforePhotos) && beforePhotos.length > 0;
  const [showBefore, setShowBefore] = useState({});
  const list = (Array.isArray(photos) ? photos : []).slice(0, 3);

  if (list.length === 0) {
    return <p className="text-sm text-white/60">No studio photos available.</p>;
  }

  return (
    <ul className="grid grid-cols-1 gap-4 sm:grid-cols-3">
      {list.map((url, i) => {
        const before = hasBefore && showBefore[i];
        const imgSrc = before ? beforePhotos[i % beforePhotos.length] : url;
        const name = `studio_${i + 1}.png`;
        return (
          <li key={url} className="flex flex-col gap-2">
            <div className="relative overflow-hidden rounded-xl border border-white/10 bg-black">
              <img
                src={imgSrc}
                alt={before ? `Original upload ${i + 1}` : `Studio shot ${i + 1}`}
                className="aspect-square w-full object-cover"
                loading="lazy"
              />
              <span className="absolute left-2 top-2 rounded-full bg-black/60 px-2 py-0.5 text-[11px] text-white">
                {before ? 'Before' : 'After'}
              </span>
            </div>
            <div className="flex gap-2">
              {hasBefore ? (
                <div role="group" aria-label={`Photo ${i + 1} view`} className="flex flex-1 rounded-xl border border-white/15 p-0.5">
                  {['Before', 'After'].map((label) => {
                    const active = (label === 'Before') === !!before;
                    return (
                      <button
                        key={label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setShowBefore((s) => ({ ...s, [i]: label === 'Before' }))}
                        className={`flex-1 rounded-[10px] px-2 py-1.5 text-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 ${
                          active ? 'bg-white text-cta' : 'text-white/70 hover:text-white'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              <a
                href={url}
                download={name}
                aria-label={`Download ${name}`}
                className={`${btnGhost} px-3 py-1.5 text-xs ${hasBefore ? '' : 'flex-1'}`}
              >
                <Download size={14} aria-hidden="true" />
                {hasBefore ? null : name}
              </a>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ------------------------------------------------------------------ Copy */

function CopyPanel({ copy }) {
  const sales = copy?.sales_copy || {};
  const daraz = sales.daraz_title || '';
  const whatsapp = sales.whatsapp_broadcast || '';
  const codReady = COD_RE.test(whatsapp);

  if (!copy) return <p className="text-sm text-white/60">Sales copy not available.</p>;

  return (
    <div className="flex flex-col gap-3">
      <CopyCard
        title="Daraz SEO Title"
        text={daraz}
        hint={`${daraz.length}/${DARAZ_LIMIT} characters (Daraz limit ${DARAZ_LIMIT})`}
      />
      <CopyCard title="Instagram Caption" text={sales.instagram_caption || ''} hint="Paste with your reel post" />
      <div className="flex flex-col gap-2">
        {codReady ? (
          <div className="flex justify-end">
            <span className="badge-cod">COD Ready</span>
          </div>
        ) : null}
        <CopyCard title="WhatsApp COD Broadcast" text={whatsapp} hint="Send to your broadcast lists" />
      </div>
      {copy.voiceover_script ? (
        <CopyCard title="Voiceover Script" text={copy.voiceover_script} hint="Narration used in the reel" />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ Tabs */

export default function DeliveryTabs({ state, jobId, beforePhotos, onRerender }) {
  const [active, setActive] = useState('reel');
  const tabRefs = useRef([]);
  const baseId = useId();
  const copy = state?.assets?.copy || null;
  const brandName = state?.config?.brandName || state?.brandName || '';
  const brandSlug = slugify(brandName);

  const onKeyDown = useCallback((e) => {
    const idx = TABS.findIndex((t) => t.id === active);
    let next = null;
    if (e.key === 'ArrowRight') next = (idx + 1) % TABS.length;
    else if (e.key === 'ArrowLeft') next = (idx - 1 + TABS.length) % TABS.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = TABS.length - 1;
    if (next === null) return;
    e.preventDefault();
    setActive(TABS[next].id);
    tabRefs.current[next]?.focus();
  }, [active]);

  return (
    <div className="flex flex-col gap-4 text-white" data-job-id={jobId || undefined}>
      <div
        role="tablist"
        aria-label="Sales kit deliverables"
        onKeyDown={onKeyDown}
        className="flex gap-1 rounded-xl border border-white/10 bg-white/[0.03] p-1"
      >
        {TABS.map((t, i) => {
          const selected = t.id === active;
          return (
            <button
              key={t.id}
              ref={(el) => {
                tabRefs.current[i] = el;
              }}
              type="button"
              role="tab"
              id={`${baseId}-tab-${t.id}`}
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${t.id}`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setActive(t.id)}
              className={`inline-flex flex-1 items-center justify-center gap-1.5 rounded-[10px] px-3 py-2 font-display text-xs transition focus:outline-none focus-visible:ring-2 focus-visible:ring-white/40 sm:text-sm ${
                selected ? 'bg-white text-cta' : 'text-white/70 hover:text-white'
              }`}
            >
              <t.Icon size={15} aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {TABS.map((t) => (
        <div
          key={t.id}
          role="tabpanel"
          id={`${baseId}-panel-${t.id}`}
          aria-labelledby={`${baseId}-tab-${t.id}`}
          hidden={t.id !== active}
          tabIndex={0}
          className="focus:outline-none"
        >
          {t.id === 'reel' ? (
            <ReelPanel
              result={state?.result}
              copy={copy}
              brandSlug={brandSlug}
              onRerender={onRerender}
              visible={active === 'reel'}
            />
          ) : null}
          {t.id === 'photos' ? <PhotosPanel photos={state?.assets?.photos} beforePhotos={beforePhotos} /> : null}
          {t.id === 'copy' ? <CopyPanel copy={copy} /> : null}
        </div>
      ))}
    </div>
  );
}
