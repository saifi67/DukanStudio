import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Film,
  Info,
  Loader2,
  MessageSquareText,
  Minimize2,
  Music2,
  Timer,
} from 'lucide-react';
import BeforeAfterSlider from './BeforeAfterSlider.jsx';
import ProductionStepper from './ProductionStepper.jsx';
import DeliveryTabs from './DeliveryTabs.jsx';

// Render canvas sizes per ratio (mirrors backend lib/ratioMap.js).
const RATIO_DIMS = {
  '9:16': { width: 720, height: 1280 },
  '1:1': { width: 720, height: 720 },
  '16:9': { width: 1280, height: 720 },
};
const BODY_CLASS_TO_RATIO = { 'ratio-9-16': '9:16', 'ratio-1-1': '1:1', 'ratio-16-9': '16:9' };

const SAMPLE_BEFORE = '/samples/raw-photo.svg';
const SAMPLE_AFTER = '/samples/studio-shot.svg';
const SAMPLE_REEL = '/samples/sample-reel.svg';

function formatElapsed(totalSec) {
  const s = Math.max(0, Math.floor(totalSec));
  const mm = String(Math.floor(s / 60)).padStart(2, '0');
  const ss = String(s % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

/** Fades + scales its children in once mounted (asset "pop-in"). */
function PopIn({ children, className = '', delayMs = 0 }) {
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setShown(true), 20 + delayMs);
    return () => clearTimeout(id);
  }, [delayMs]);
  return (
    <div
      className={`transition-all duration-500 ease-out motion-reduce:transition-none ${
        shown ? 'scale-100 opacity-100' : 'scale-95 opacity-0'
      } ${className}`}
    >
      {children}
    </div>
  );
}

function SovereignBadge() {
  return <span className="badge-sovereign whitespace-nowrap">Sovereign AI</span>;
}

/** Elapsed seconds since generation started for the current job. */
function useElapsed(active, jobId) {
  const startRef = useRef(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    startRef.current = null;
  }, [jobId]);

  useEffect(() => {
    if (!active) return undefined;
    if (startRef.current === null) startRef.current = Date.now();
    setNow(Date.now());
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [active, jobId]);

  return startRef.current === null ? 0 : (now - startRef.current) / 1000;
}

/** Resolve the job's aspect ratio for the preview iframe. */
function useJobRatio(jobId, enabled) {
  const [ratio, setRatio] = useState(null);
  useEffect(() => {
    setRatio(null);
  }, [jobId]);
  useEffect(() => {
    if (!enabled || !jobId) return undefined;
    const ctrl = new AbortController();
    fetch(`/api/kits/${encodeURIComponent(jobId)}`, { signal: ctrl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((job) => {
        const r = job?.config?.aspectRatio;
        if (RATIO_DIMS[r]) setRatio(r);
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [jobId, enabled]);
  return [ratio, setRatio];
}

/** Live HTML preview, scaled to fit its container while preserving aspect ratio. */
function LivePreview({ src, jobId }) {
  const [ratio, setRatio] = useJobRatio(jobId, Boolean(src));
  const [boxWidth, setBoxWidth] = useState(0);
  const boxRef = useRef(null);
  const dims = RATIO_DIMS[ratio] ?? RATIO_DIMS['9:16'];
  const maxHeight = 460;

  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return undefined;
    const measure = () => setBoxWidth(el.clientWidth);
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Fallback ratio detection: the template sets exactly one ratio-* body class.
  const onLoad = (e) => {
    try {
      const cls = e.currentTarget.contentDocument?.body?.classList;
      if (!cls) return;
      for (const [name, r] of Object.entries(BODY_CLASS_TO_RATIO)) {
        if (cls.contains(name)) {
          setRatio((prev) => prev ?? r);
          break;
        }
      }
    } catch {
      /* cross-origin or not ready: keep current ratio */
    }
  };

  const scale = boxWidth > 0 ? Math.min(boxWidth / dims.width, maxHeight / dims.height) : 0;

  return (
    <div ref={boxRef} className="w-full">
      <div
        className="relative mx-auto overflow-hidden rounded-lg border border-white/10 bg-black"
        style={{ width: dims.width * scale, height: dims.height * scale }}
      >
        {scale > 0 && (
          <iframe
            title="Live reel preview"
            src={src}
            onLoad={onLoad}
            sandbox="allow-scripts allow-same-origin"
            className="absolute left-0 top-0 border-0"
            style={{
              width: dims.width,
              height: dims.height,
              transform: `scale(${scale})`,
              transformOrigin: 'top left',
            }}
          />
        )}
      </div>
      <p className="mt-2 text-center font-mono text-[11px] text-white/40">{ratio ?? '9:16'} live preview</p>
    </div>
  );
}

function SectionTitle({ icon: Icon, children }) {
  return (
    <h4 className="mb-2 flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-white/60">
      <Icon size={14} aria-hidden="true" />
      {children}
    </h4>
  );
}

function CopyPreview({ copy }) {
  const scenes = copy?.scenes ?? {};
  const sales = copy?.sales_copy ?? {};
  const pills = Array.isArray(scenes.feature_pills) ? scenes.feature_pills : [];
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {scenes.hook_headline && (
        <PopIn className="rounded-lg border border-white/10 bg-white/[0.04] p-3 sm:col-span-2">
          <p className="text-[11px] uppercase tracking-wide text-white/40">Hook headline</p>
          <p className="mt-1 font-display text-lg font-semibold leading-snug text-white">{scenes.hook_headline}</p>
        </PopIn>
      )}
      {pills.length > 0 && (
        <PopIn delayMs={80} className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
          <p className="text-[11px] uppercase tracking-wide text-white/40">Feature pills</p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {pills.map((p, i) => (
              <span key={`${p}-${i}`} className="rounded-full bg-white/10 px-2.5 py-1 text-xs text-white">
                {p}
              </span>
            ))}
          </div>
        </PopIn>
      )}
      {scenes.cta_line && (
        <PopIn delayMs={160} className="rounded-lg border border-white/10 bg-white/[0.04] p-3">
          <p className="text-[11px] uppercase tracking-wide text-white/40">Call to action</p>
          <p className="mt-1 text-sm font-medium text-white">{scenes.cta_line}</p>
        </PopIn>
      )}
      {sales.daraz_title && (
        <PopIn delayMs={240} className="rounded-lg border border-white/10 bg-white/[0.04] p-3 sm:col-span-2">
          <p className="text-[11px] uppercase tracking-wide text-white/40">Daraz SEO title</p>
          <p className="mt-1 text-sm text-white/90">{sales.daraz_title}</p>
        </PopIn>
      )}
    </div>
  );
}

function IdleView() {
  const items = [
    { icon: Camera, title: '3 AI studio photos', body: 'Your phone shots relit on clean, premium backdrops.' },
    { icon: Film, title: '30s vertical reel', body: 'Animated product reel with voiceover in English or Urdu.' },
    {
      icon: MessageSquareText,
      title: 'Ready-to-post copy',
      body: 'Daraz SEO title, Instagram caption and a WhatsApp COD broadcast.',
    },
  ];
  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">See what you'll get</h2>
          <p className="mt-1 text-sm text-white/60">Drag the divider to compare a raw phone photo with a studio shot.</p>
        </div>
        <SovereignBadge />
      </div>

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto]">
        <BeforeAfterSlider
          before={SAMPLE_BEFORE}
          after={SAMPLE_AFTER}
          labelBefore="Raw phone photo"
          labelAfter="Studio shot"
          className="aspect-[4/5] w-full"
        />
        <figure className="mx-auto w-40 sm:w-36">
          <img
            src={SAMPLE_REEL}
            alt="Sample reel frame"
            className="aspect-[9/16] w-full rounded-lg border border-white/10 object-cover"
          />
          <figcaption className="mt-2 text-center text-[11px] text-white/40">Sample reel preview</figcaption>
        </figure>
      </div>

      <ul className="space-y-3">
        {items.map(({ icon: Icon, title, body }) => (
          <li key={title} className="flex gap-3">
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06]">
              <Icon size={16} className="text-white/80" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-medium text-white">{title}</p>
              <p className="text-xs text-white/50">{body}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function GeneratingView({ state, connection, jobId }) {
  const elapsed = useElapsed(state.phase === 'generating', jobId ?? state.jobId);
  const { photos, copy, audio, previewHtml } = state.assets;
  const nothingYet = photos.length === 0 && !copy && !audio && !previewHtml;

  return (
    <div className="space-y-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-white">Building your sales kit</h2>
          <p className="mt-1 flex items-center gap-1.5 text-sm text-white/60">
            <Timer size={14} aria-hidden="true" />
            <span className="mono-timer tabular-nums text-white" aria-label="Elapsed time">
              {formatElapsed(elapsed)}
            </span>
            elapsed
          </p>
        </div>
        <SovereignBadge />
      </div>

      <ProductionStepper stages={state.stages} currentStep={state.currentStep} connection={connection} />

      {state.notice?.message && (
        <p className="flex items-start gap-2 rounded-lg bg-white/[0.04] px-3 py-2 text-xs text-white/60" role="status">
          <Info size={14} className="mt-0.5 shrink-0" aria-hidden="true" />
          {state.notice.message}
        </p>
      )}

      {nothingYet && (
        <p className="flex items-center gap-2 text-sm text-white/40">
          <Loader2 size={14} className="animate-spin" aria-hidden="true" />
          Your assets will appear here as soon as each one is ready.
        </p>
      )}

      {photos.length > 0 && (
        <section aria-label="Studio photos">
          <SectionTitle icon={Camera}>Studio photos</SectionTitle>
          <div className="grid grid-cols-3 gap-2">
            {photos.map((url, i) => (
              <PopIn key={url} delayMs={i * 120}>
                <img
                  src={url}
                  alt={`Studio photo ${i + 1}`}
                  className="aspect-square w-full rounded-lg border border-white/10 object-cover"
                />
              </PopIn>
            ))}
          </div>
        </section>
      )}

      {copy && (
        <section aria-label="Sales copy preview">
          <SectionTitle icon={MessageSquareText}>Paranine copy</SectionTitle>
          <CopyPreview copy={copy} />
        </section>
      )}

      {audio?.url && (
        <PopIn>
          <section aria-label="Voiceover">
            <SectionTitle icon={Music2}>
              Voiceover
              {typeof audio.durationSec === 'number' && (
                <span className="font-mono normal-case text-white/40">{audio.durationSec.toFixed(1)}s</span>
              )}
            </SectionTitle>
            <audio controls preload="metadata" src={audio.url} className="w-full">
              Your browser does not support audio playback.
            </audio>
          </section>
        </PopIn>
      )}

      {previewHtml && (
        <PopIn>
          <section aria-label="Live reel preview">
            <SectionTitle icon={Film}>Live preview</SectionTitle>
            <LivePreview src={previewHtml} jobId={jobId ?? state.jobId} />
          </section>
        </PopIn>
      )}
    </div>
  );
}

function FailedView({ state }) {
  return (
    <div className="space-y-4" role="alert">
      <div className="flex items-start gap-3 rounded-xl border border-red-400/30 bg-red-500/10 p-4">
        <AlertTriangle size={20} className="mt-0.5 shrink-0 text-red-400" aria-hidden="true" />
        <div>
          <h2 className="text-base font-semibold text-white">Generation failed</h2>
          <p className="mt-1 text-sm text-white/70">{state.error?.message || 'Something went wrong while building your kit.'}</p>
          <p className="mt-2 text-xs text-white/40">Check your inputs and try generating again.</p>
        </div>
      </div>
      <ProductionStepper stages={state.stages} currentStep={state.currentStep} connection="closed" />
    </div>
  );
}

/**
 * Obsidian Theater: idle preview, live generation, failure, and delivery
 * (Requirements 15.2, 15.3, 16.1, 17.1).
 */
export default function ObsidianTheater({
  state,
  connection = 'idle',
  jobId,
  beforePhotos,
  onRerender,
  fullscreen = false,
  onExitFullscreen,
}) {
  useEffect(() => {
    if (!fullscreen || !onExitFullscreen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape') onExitFullscreen();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fullscreen, onExitFullscreen]);

  let body;
  switch (state?.phase) {
    case 'generating':
      body = <GeneratingView state={state} connection={connection} jobId={jobId} />;
      break;
    case 'failed':
      body = <FailedView state={state} />;
      break;
    case 'complete':
      body = <DeliveryTabs state={state} jobId={jobId} beforePhotos={beforePhotos} onRerender={onRerender} />;
      break;
    default:
      body = <IdleView />;
  }

  if (fullscreen) {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Obsidian Theater"
        className="fixed inset-0 z-50 overflow-y-auto bg-theater text-white"
        style={{
          paddingTop: 'max(1rem, env(safe-area-inset-top))',
          paddingBottom: 'max(1rem, env(safe-area-inset-bottom))',
          paddingLeft: 'max(1rem, env(safe-area-inset-left))',
          paddingRight: 'max(1rem, env(safe-area-inset-right))',
        }}
      >
        <div className="mb-3 flex justify-end">
          {onExitFullscreen && (
            <button
              type="button"
              onClick={onExitFullscreen}
              className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1.5 text-xs text-white hover:bg-white/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
              aria-label="Minimise theater"
            >
              <Minimize2 size={14} aria-hidden="true" />
              Minimise
            </button>
          )}
        </div>
        <div className="mx-auto max-w-xl">{body}</div>
      </div>
    );
  }

  return (
    <section aria-label="Obsidian Theater" className="theater-panel h-full w-full overflow-y-auto p-5 sm:p-6">
      {body}
    </section>
  );
}
