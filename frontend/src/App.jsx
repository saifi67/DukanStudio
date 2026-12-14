// App shell: adaptive Atelier Minimalism layout (Requirements 15.1, 15.2, 15.3)
// plus job lifecycle wiring (refresh recovery, ratio re-render, Requirement 13.1).
//
// >= 1024px: 45% scrollable Input Studio column | 55% sticky Obsidian Theater.
// <  1024px: single column (header, Input Studio, inline theater) with a
//            safe-area sticky bottom CTA; the theater goes full-screen while a
//            job is generating and stays full-screen on results until minimised.

import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Plus } from 'lucide-react';
import InputStudio from './components/InputStudio.jsx';
import ObsidianTheater from './components/ObsidianTheater.jsx';
import { useKitStream } from './hooks/useKitStream.js';

const DESKTOP_QUERY = '(min-width: 1024px)';
const STORAGE_KEY = 'dukaanstudio.jobId';
const JOB_PARAM = 'job';
const JOB_ID_RE = /^[A-Za-z0-9_-]{1,64}$/; // nanoid alphabet

const validJobId = (v) => (typeof v === 'string' && JOB_ID_RE.test(v) ? v : null);

/** Job id to re-attach to after a reload: ?job=<id> first, then localStorage. */
function readPersistedJobId() {
  if (typeof window === 'undefined') return null;
  try {
    const fromUrl = validJobId(new URLSearchParams(window.location.search).get(JOB_PARAM));
    if (fromUrl) return fromUrl;
  } catch {
    /* ignore */
  }
  try {
    return validJobId(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

/** Mirror the current job id (only the id) into localStorage and the URL. */
function persistJobId(jobId) {
  try {
    if (jobId) window.localStorage.setItem(STORAGE_KEY, jobId);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* storage unavailable (private mode): URL still carries the id */
  }
  try {
    const url = new URL(window.location.href);
    if (jobId) url.searchParams.set(JOB_PARAM, jobId);
    else url.searchParams.delete(JOB_PARAM);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
  } catch {
    /* ignore */
  }
}

/** Desktop breakpoint via a single matchMedia listener. */
function useIsDesktop() {
  const [isDesktop, setIsDesktop] = useState(
    () => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(DESKTOP_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const mql = window.matchMedia(DESKTOP_QUERY);
    const onChange = (e) => setIsDesktop(e.matches);
    setIsDesktop(mql.matches);
    if (mql.addEventListener) mql.addEventListener('change', onChange);
    else mql.addListener(onChange);
    return () => {
      if (mql.removeEventListener) mql.removeEventListener('change', onChange);
      else mql.removeListener(onChange);
    };
  }, []);
  return isDesktop;
}

/** Brand name from the job's stored config, for download filenames. */
function useJobBrandName(jobId) {
  const [brand, setBrand] = useState({ jobId: null, name: '' });
  useEffect(() => {
    if (!jobId) return undefined;
    const ctrl = new AbortController();
    fetch(`/api/kits/${encodeURIComponent(jobId)}`, {
      headers: { Accept: 'application/json' },
      cache: 'no-store',
      signal: ctrl.signal,
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((job) => {
        const name = job?.config?.brandName;
        if (typeof name === 'string' && name.trim()) setBrand({ jobId, name: name.trim() });
      })
      .catch(() => {});
    return () => ctrl.abort();
  }, [jobId]);
  return brand.jobId === jobId ? brand.name : '';
}

function Header({ hasJob, onNewKit }) {
  return (
    <header className="flex items-center justify-between gap-3 py-4">
      <div className="flex min-w-0 items-center gap-2.5">
        <span
          aria-hidden="true"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-cta font-display text-sm font-bold text-white"
        >
          D
        </span>
        <span className="truncate font-display text-base font-semibold text-cta">DukaanStudio</span>
        <span className="badge-sovereign whitespace-nowrap">Sovereign AI</span>
      </div>
      {hasJob && (
        <button
          type="button"
          onClick={onNewKit}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-hairline bg-surface px-3 py-2 font-display text-xs text-cta hover:bg-canvas focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta"
        >
          <Plus size={14} aria-hidden="true" />
          New kit
        </button>
      )}
    </header>
  );
}

export default function App() {
  const isDesktop = useIsDesktop();
  const [jobId, setJobId] = useState(readPersistedJobId);
  const [beforePhotos, setBeforePhotos] = useState([]);
  const [theaterOpen, setTheaterOpen] = useState(false);
  const [formKey, setFormKey] = useState(0);
  const { state, connection, restart } = useKitStream(jobId);
  const brandName = useJobBrandName(jobId);

  const phase = state.phase;
  const generating = phase === 'generating';
  const hasJob = Boolean(jobId);
  const fullscreen = !isDesktop && hasJob && theaterOpen;

  // Keep storage + URL in sync with the active job id.
  useEffect(() => {
    persistJobId(jobId);
  }, [jobId]);

  // Object URLs handed over by InputStudio: revoke on replacement and on unmount.
  const beforePhotosRef = useRef(beforePhotos);
  beforePhotosRef.current = beforePhotos;
  useEffect(
    () => () => {
      beforePhotosRef.current.forEach((u) => URL.revokeObjectURL(u));
    },
    [],
  );
  const replaceBeforePhotos = useCallback((next) => {
    const keep = new Set(next);
    beforePhotosRef.current.forEach((u) => {
      if (!keep.has(u)) URL.revokeObjectURL(u);
    });
    beforePhotosRef.current = next;
    setBeforePhotos(next);
  }, []);

  // Entering generation (new job, reload mid-job, or ratio re-render) opens the
  // full-screen theater on mobile. It is only closed by the user.
  const prevPhaseRef = useRef(phase);
  useEffect(() => {
    if (phase === 'generating' && prevPhaseRef.current !== 'generating') setTheaterOpen(true);
    prevPhaseRef.current = phase;
  }, [phase]);

  // Lock page scroll behind the full-screen theater.
  useEffect(() => {
    if (!fullscreen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [fullscreen]);

  const handleJobCreated = useCallback(
    (newJobId, info) => {
      const id = validJobId(newJobId);
      if (!id) return;
      replaceBeforePhotos(Array.isArray(info?.beforePhotos) ? info.beforePhotos : []);
      setJobId(id);
      setTheaterOpen(true);
    },
    [replaceBeforePhotos],
  );

  const handleNewKit = useCallback(() => {
    replaceBeforePhotos([]);
    setJobId(null);
    setTheaterOpen(false);
    setFormKey((k) => k + 1); // fresh Input Studio form
  }, [replaceBeforePhotos]);

  const handleRerender = useCallback(
    async (ratio) => {
      if (!jobId) throw new Error('No active kit to re-render.');
      let res;
      try {
        res = await fetch(`/api/kits/${encodeURIComponent(jobId)}/rerender`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({ aspectRatio: ratio }),
        });
      } catch {
        throw new Error('Could not reach DukaanStudio. Check your connection and try again.');
      }
      if (!res.ok) {
        let message = '';
        try {
          message = (await res.json())?.error || '';
        } catch {
          /* non-JSON body */
        }
        throw new Error(message || `Re-render failed (${res.status}).`);
      }
      if (res.status === 202) restart();
    },
    [jobId, restart],
  );

  const openTheater = useCallback(() => setTheaterOpen(true), []);
  const closeTheater = useCallback(() => setTheaterOpen(false), []);

  const theaterState = brandName ? { ...state, brandName } : state;
  const theater = (
    <ObsidianTheater
      state={theaterState}
      connection={connection}
      jobId={jobId}
      beforePhotos={beforePhotos}
      onRerender={handleRerender}
      fullscreen={fullscreen}
      onExitFullscreen={closeTheater}
    />
  );

  const showPill = !isDesktop && hasJob && !theaterOpen && phase !== 'idle';
  const pillLabel = generating ? 'View progress' : phase === 'complete' ? 'View results' : 'View details';

  return (
    <div className="min-h-screen bg-canvas lg:flex lg:h-screen lg:overflow-hidden">
      {/* Input Studio column: own vertical scroll on desktop. */}
      <div className="bg-canvas pb-[calc(6rem+env(safe-area-inset-bottom))] lg:h-screen lg:w-[45%] lg:overflow-y-auto lg:pb-8">
        <div className="mx-auto max-w-xl px-4 sm:px-6 lg:max-w-none lg:px-8">
          <Header hasJob={hasJob} onNewKit={handleNewKit} />
          <main>
            <InputStudio key={formKey} busy={generating} onJobCreated={handleJobCreated} />
            {!isDesktop && <div className="mt-6">{theater}</div>}
          </main>
          <footer className="mt-6 text-center text-xs text-cta/50">Made for Pakistani online sellers.</footer>
        </div>
      </div>

      {/* Obsidian Theater: always visible on desktop. */}
      {isDesktop && (
        <aside className="lg:sticky lg:top-0 lg:h-screen lg:w-[55%] lg:p-4">{theater}</aside>
      )}

      {/* Mobile: reopen the minimised theater. */}
      {showPill && (
        <button
          type="button"
          onClick={openTheater}
          className="fixed right-4 z-40 inline-flex items-center gap-2 rounded-full bg-theater px-4 py-2 font-display text-xs text-white shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cta lg:hidden"
          style={{ bottom: 'calc(5.25rem + env(safe-area-inset-bottom))' }}
        >
          {generating ? (
            <span className="sse-pulse h-2 w-2 animate-pulse" aria-hidden="true" />
          ) : (
            <Activity size={14} aria-hidden="true" />
          )}
          {pillLabel}
        </button>
      )}

      {/* Mobile: safe-area sticky bottom CTA that submits the Input Studio form. */}
      {!fullscreen && (
        <div
          className="fixed inset-x-0 bottom-0 z-30 border-t border-hairline bg-surface/95 px-4 pt-3 backdrop-blur lg:hidden"
          style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}
        >
          <div className="mx-auto max-w-xl">
            <button
              type="submit"
              form="kit-form"
              disabled={generating}
              aria-busy={generating}
              className="btn-cta flex w-full items-center justify-center gap-2 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {generating ? 'Generating kit…' : 'Generate Sales Kit'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
