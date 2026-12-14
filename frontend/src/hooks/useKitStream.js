// useKitStream: EventSource with a polling fallback, feeding kitReducer.
//
// Flow per jobId:
//   start -> one GET /api/kits/:jobId snapshot (refresh recovery) -> open SSE.
//   SSE drop / CLOSED before terminal / page visible again without a live stream
//     -> close SSE, poll GET with backoff (1s, 2s, 4s ... capped 10s; reset on progress),
//        try to re-open SSE at most every 15s after a successful poll.
//   complete / non-recoverable error / terminal snapshot / 404 -> close everything.

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { initialKitState, kitReducer } from '../lib/kitReducer.js';

const NAMED_EVENTS = ['stage_update', 'asset_ready', 'complete', 'error'];
const DEFAULTS = {
  baseUrl: '',
  initialBackoffMs: 1000,
  maxBackoffMs: 10000,
  sseRetryMs: 15000,
};

const nonEmptyStr = (v) => typeof v === 'string' && v.length > 0;

/** True when a job snapshot is terminal (mirrors kitReducer's absorbing rules). */
export function isTerminalSnapshot(job) {
  if (!job || typeof job !== 'object') return false;
  if (job.status === 'failed') return true;
  return job.status === 'complete' && nonEmptyStr(job.assets?.mp4);
}

/** Cheap fingerprint used to detect progress between polls. */
function snapshotSignature(job) {
  if (!job || typeof job !== 'object') return '';
  const stages = Array.isArray(job.stages)
    ? job.stages.map((s) => `${s?.step}:${s?.status}:${s?.progress}`).join('|')
    : '';
  const a = job.assets || {};
  const assets = [
    Array.isArray(a.photos) ? a.photos.length : 0,
    a.copy ? 1 : 0,
    a.audio ? 1 : 0,
    a.previewHtml ? 1 : 0,
    a.mp4 ? 1 : 0,
  ].join('');
  return `${job.status}#${stages}#${assets}`;
}

/**
 * Framework-free controller (exported for testing). All side effects go through `env`.
 * env: { dispatch, setConnection, fetchFn, EventSourceImpl, doc, setTimeoutFn, clearTimeoutFn, now }
 */
export function createKitStreamController(jobId, env, options = {}) {
  const opts = { ...DEFAULTS, ...options };
  const {
    dispatch,
    setConnection,
    fetchFn,
    EventSourceImpl,
    doc,
    setTimeoutFn = setTimeout,
    clearTimeoutFn = clearTimeout,
    now = Date.now,
  } = env;

  const snapshotUrl = `${opts.baseUrl}/api/kits/${encodeURIComponent(jobId)}`;
  const streamUrl = `${snapshotUrl}/stream`;

  let disposed = false;
  let terminal = false;
  let es = null;
  let live = false;
  let pollTimer = null;
  let polling = false;
  let backoff = opts.initialBackoffMs;
  let lastSig = null;
  let lastSseAttemptAt = 0;
  let inflight = null; // AbortController of the current GET
  let connection = null;

  const setConn = (c) => {
    if (disposed || connection === c) return;
    connection = c;
    setConnection(c);
  };
  const emit = (event) => {
    if (!disposed) dispatch(event);
  };

  function closeSse() {
    if (!es) return;
    const src = es;
    es = null;
    live = false;
    for (const name of NAMED_EVENTS) src.removeEventListener(name, handlers[name]);
    src.removeEventListener('open', onOpen);
    try {
      src.close();
    } catch {
      /* ignore */
    }
  }

  function stopPolling() {
    polling = false;
    if (pollTimer !== null) clearTimeoutFn(pollTimer);
    pollTimer = null;
  }

  function finish() {
    terminal = true;
    closeSse();
    stopPolling();
    if (inflight) inflight.abort();
    inflight = null;
    if (doc) doc.removeEventListener('visibilitychange', onVisibility);
    setConn('closed');
  }

  // ---- SSE ---------------------------------------------------------------

  function parse(e) {
    try {
      return JSON.parse(e.data);
    } catch {
      return undefined;
    }
  }

  function onOpen() {
    if (disposed || terminal) return;
    live = true;
    backoff = opts.initialBackoffMs;
    stopPolling();
    setConn('live');
  }

  function onConnectionError() {
    if (disposed || terminal) return;
    // Covers both auto-reconnect (CONNECTING) and CLOSED: take control ourselves.
    closeSse();
    startPolling(opts.initialBackoffMs);
  }

  const handlers = {
    stage_update: (e) => {
      const data = parse(e);
      if (data !== undefined) emit({ type: 'stage_update', data });
    },
    asset_ready: (e) => {
      const data = parse(e);
      if (data !== undefined) emit({ type: 'asset_ready', data });
    },
    complete: (e) => {
      const data = parse(e);
      if (data === undefined) return;
      emit({ type: 'complete', data });
      if (nonEmptyStr(data?.mp4Url)) finish();
      // Without an mp4Url the reducer ignores it; the server closes the stream and
      // the resulting connection error moves us to polling for the real snapshot.
    },
    error: (e) => {
      // Server-named `error` frames are MessageEvents with string data; transport
      // failures are plain Events without data.
      if (e && typeof e.data === 'string') {
        const data = parse(e);
        if (data === undefined) return;
        emit({ type: 'error', data });
        if (data?.recoverable !== true) finish();
        return;
      }
      onConnectionError();
    },
  };

  function openSse() {
    if (disposed || terminal || !EventSourceImpl) return;
    closeSse();
    lastSseAttemptAt = now();
    let src;
    try {
      src = new EventSourceImpl(streamUrl);
    } catch {
      startPolling(backoff);
      return;
    }
    es = src;
    src.addEventListener('open', onOpen);
    for (const name of NAMED_EVENTS) src.addEventListener(name, handlers[name]);
  }

  // ---- Snapshot / polling -----------------------------------------------

  /** Returns 'terminal' | 'progress' | 'same' | 'fail' | 'gone' | 'aborted'. */
  async function fetchSnapshot() {
    if (disposed || terminal) return 'aborted';
    if (inflight) inflight.abort();
    const ac = typeof AbortController === 'function' ? new AbortController() : null;
    inflight = ac;
    let res;
    try {
      res = await fetchFn(snapshotUrl, {
        headers: { Accept: 'application/json' },
        cache: 'no-store',
        signal: ac?.signal,
      });
    } catch {
      if (inflight === ac) inflight = null;
      return disposed || terminal || ac?.signal.aborted ? 'aborted' : 'fail';
    }
    if (inflight === ac) inflight = null;
    if (disposed || terminal) return 'aborted';
    if (res.status === 404) {
      emit({ type: 'error', data: { recoverable: false, message: 'Job not found' } });
      finish();
      return 'gone';
    }
    if (!res.ok) return 'fail';
    let job;
    try {
      job = await res.json();
    } catch {
      return 'fail';
    }
    if (disposed || terminal) return 'aborted';
    emit({ type: 'poll_snapshot', data: job });
    if (isTerminalSnapshot(job)) {
      finish();
      return 'terminal';
    }
    const sig = snapshotSignature(job);
    const progressed = sig !== lastSig;
    lastSig = sig;
    return progressed ? 'progress' : 'same';
  }

  function schedulePoll(delay) {
    if (pollTimer !== null) clearTimeoutFn(pollTimer);
    pollTimer = setTimeoutFn(() => {
      pollTimer = null;
      pollOnce();
    }, delay);
  }

  async function pollOnce() {
    if (!polling || disposed || terminal) return;
    const outcome = await fetchSnapshot();
    if (!polling || disposed || terminal || outcome === 'aborted') return;
    if (outcome === 'progress') backoff = opts.initialBackoffMs;
    else backoff = Math.min(opts.maxBackoffMs, backoff * 2);
    const ok = outcome === 'progress' || outcome === 'same';
    if (ok && !es && now() - lastSseAttemptAt >= opts.sseRetryMs) openSse();
    if (polling) schedulePoll(outcome === 'progress' ? opts.initialBackoffMs : backoff);
  }

  function startPolling(delay = 0) {
    if (disposed || terminal) return;
    setConn('polling');
    if (polling) {
      if (delay === 0) schedulePoll(0);
      return;
    }
    polling = true;
    backoff = opts.initialBackoffMs;
    schedulePoll(delay);
  }

  // ---- Visibility --------------------------------------------------------

  function onVisibility() {
    if (disposed || terminal || !doc || doc.visibilityState !== 'visible') return;
    if (live && es && es.readyState === 1) return;
    closeSse();
    if (polling) schedulePoll(0);
    else startPolling(0);
  }

  // ---- Lifecycle ---------------------------------------------------------

  async function begin() {
    emit({ type: 'start', jobId });
    setConn('connecting');
    if (doc) doc.addEventListener('visibilitychange', onVisibility);
    await fetchSnapshot();
    // 'aborted' here can just mean a refresh() superseded this GET; only bail if we are done.
    if (disposed || terminal) return;
    openSse();
    if (!es) startPolling(opts.initialBackoffMs);
  }

  function dispose() {
    if (disposed) return;
    closeSse();
    stopPolling();
    if (inflight) inflight.abort();
    inflight = null;
    if (doc) doc.removeEventListener('visibilitychange', onVisibility);
    disposed = true;
  }

  /** Manual one-shot snapshot fetch; nudges the poll loop if it is running. */
  function refresh() {
    if (disposed || terminal) return Promise.resolve('aborted');
    if (polling) {
      schedulePoll(0);
      return Promise.resolve('scheduled');
    }
    return fetchSnapshot();
  }

  begin();
  return { refresh, dispose };
}

/**
 * React hook. options: { baseUrl, fetchFn, EventSourceImpl, initialBackoffMs, maxBackoffMs, sseRetryMs }
 * Returns { state, connection, refresh, restart }.
 */
export function useKitStream(jobId, options = {}) {
  const [state, dispatch] = useReducer(kitReducer, initialKitState);
  const [connection, setConnection] = useState('idle');
  const [epoch, setEpoch] = useState(0);
  const controllerRef = useRef(null);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  useEffect(() => {
    if (!jobId) {
      dispatch({ type: 'reset' });
      setConnection('idle');
      return undefined;
    }
    const { fetchFn, EventSourceImpl, ...tuning } = optionsRef.current || {};
    const controller = createKitStreamController(
      jobId,
      {
        dispatch,
        setConnection,
        fetchFn: fetchFn || ((...args) => fetch(...args)),
        EventSourceImpl: EventSourceImpl || (typeof EventSource !== 'undefined' ? EventSource : null),
        doc: typeof document !== 'undefined' ? document : null,
      },
      tuning,
    );
    controllerRef.current = controller;
    return () => {
      controller.dispose();
      if (controllerRef.current === controller) controllerRef.current = null;
    };
  }, [jobId, epoch]);

  const refresh = useCallback(() => controllerRef.current?.refresh(), []);

  const restart = useCallback(() => {
    if (!jobId) return;
    // Stop the old controller now so nothing from the previous run lands after the reset.
    controllerRef.current?.dispose();
    controllerRef.current = null;
    dispatch({ type: 'reset' });
    setEpoch((n) => n + 1); // effect cleanup + new controller dispatches 'start'
  }, [jobId]);

  return { state, connection, refresh, restart };
}

export default useKitStream;
