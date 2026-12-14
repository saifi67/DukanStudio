import { CheckCircle2, Circle, Loader2, RefreshCw, WifiOff, XCircle } from 'lucide-react';

const DONE = new Set(['complete', 'done']);
const ACTIVE = new Set(['running', 'generating']);

function StatusIcon({ status }) {
  if (DONE.has(status)) return <CheckCircle2 size={18} className="text-white" aria-hidden="true" />;
  if (status === 'failed') return <XCircle size={18} className="text-red-400" aria-hidden="true" />;
  if (ACTIVE.has(status)) return <Loader2 size={18} className="animate-spin text-white" aria-hidden="true" />;
  return <Circle size={18} className="text-white/30" aria-hidden="true" />;
}

const STATUS_TEXT = {
  pending: 'Waiting',
  queued: 'Queued',
  running: 'In progress',
  generating: 'In progress',
  complete: 'Done',
  done: 'Done',
  failed: 'Failed',
};

/** Live connection indicator. Emerald pulse is reserved for a live SSE stream. */
export function ConnectionIndicator({ connection }) {
  if (connection === 'live') {
    return (
      <span className="inline-flex items-center gap-2 text-xs text-white/80" role="status">
        <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
          <span className="sse-pulse absolute inline-flex h-full w-full animate-ping opacity-75" />
          <span className="sse-pulse relative inline-flex h-2.5 w-2.5" />
        </span>
        Live
      </span>
    );
  }
  if (connection === 'polling') {
    return (
      <span className="inline-flex items-center gap-2 text-xs text-white/60" role="status">
        <RefreshCw size={12} className="animate-spin [animation-duration:2s]" aria-hidden="true" />
        Reconnecting… checking every few seconds
      </span>
    );
  }
  if (connection === 'connecting') {
    return (
      <span className="inline-flex items-center gap-2 text-xs text-white/60" role="status">
        <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white/40" aria-hidden="true" />
        Connecting…
      </span>
    );
  }
  if (connection === 'closed') {
    return (
      <span className="inline-flex items-center gap-2 text-xs text-white/50" role="status">
        <WifiOff size={12} aria-hidden="true" />
        Disconnected
      </span>
    );
  }
  return null;
}

/** 4-step production stepper (Requirement 17.1). */
export default function ProductionStepper({ stages = [], currentStep = 1, connection = 'idle' }) {
  return (
    <section aria-label="Production progress" className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h3 className="text-sm font-semibold text-white">Production line</h3>
        <ConnectionIndicator connection={connection} />
      </div>
      <ol className="space-y-3">
        {stages.map((s) => {
          const pct = Math.round(Math.min(1, Math.max(0, s.progress || 0)) * 100);
          const isCurrent = s.step === currentStep && !DONE.has(s.status);
          return (
            <li
              key={s.step}
              aria-current={isCurrent ? 'step' : undefined}
              className={`rounded-lg p-2 transition-colors ${isCurrent ? 'bg-white/[0.06]' : ''}`}
            >
              <div className="flex items-center gap-3">
                <StatusIcon status={s.status} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`truncate text-sm ${s.status === 'pending' ? 'text-white/50' : 'text-white'}`}>
                      <span className="mr-1.5 font-mono text-xs text-white/40">{s.step}/4</span>
                      {s.label}
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-white/50">
                      {ACTIVE.has(s.status) ? `${pct}%` : STATUS_TEXT[s.status] ?? s.status}
                    </span>
                  </div>
                  <div
                    className="mt-1.5 h-1 overflow-hidden rounded-full bg-white/10"
                    role="progressbar"
                    aria-label={`${s.label} progress`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={pct}
                  >
                    <div
                      className={`h-full rounded-full transition-[width] duration-500 ease-out ${
                        s.status === 'failed' ? 'bg-red-400' : 'bg-white'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
