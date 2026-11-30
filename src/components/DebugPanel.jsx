/**
 * DebugPanel.jsx — on-screen diagnostics rendered only when ?debug=1 is in the URL.
 * Shows chosen speech path, model, cooldown, daily STT/TTS usage, events, errors, and HTTP codes.
 */
import { useEffect, useState } from 'react';
import {
  isDebugEnabled,
  getDebugSnapshot,
  subscribeDebug,
  clearDebugLogs,
} from '../voice/apiStatus.js';

export default function DebugPanel() {
  const enabled = isDebugEnabled();
  const [snap, setSnap] = useState(() => getDebugSnapshot());

  useEffect(() => {
    if (!enabled) return undefined;
    setSnap(getDebugSnapshot());
    return subscribeDebug(() => setSnap(getDebugSnapshot()));
  }, [enabled]);

  if (!enabled) return null;

  return (
    <aside
      aria-label="Debug Panel"
      className="mt-4 bg-slate-950 text-emerald-300 border-2 border-slate-700 rounded-2xl p-4 text-sm font-mono space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-bold text-amber-300">DEBUG (?debug=1)</span>
        <button
          type="button"
          onClick={clearDebugLogs}
          className="px-2 py-1 rounded bg-slate-800 text-white text-xs cursor-pointer"
        >
          Clear
        </button>
      </div>

      <div className="grid grid-cols-1 gap-1 text-xs text-slate-200">
        <div>
          API status ({snap.statusCode ?? 'pending'}):{' '}
          <span className="text-emerald-300">{JSON.stringify(snap.status)}</span>
        </div>
        <div>
          Path: <span className="text-amber-300">{snap.lastPath}</span> | Model:{' '}
          <span className="text-cyan-300">{snap.lastSttModel || '-'}</span> | Cooldown:{' '}
          <span className="text-red-300">{snap.cooldownRemainingSec}s</span>
        </div>
        <div>
          Today ({snap.usage?.date}):{' '}
          <span className="text-emerald-300">
            STT {snap.usage?.sttSeconds ?? 0}s | TTS {snap.usage?.ttsChars ?? 0} chars
          </span>
        </div>
        <div>
          Route codes:{' '}
          <span className="text-cyan-300">{JSON.stringify(snap.routeCodes)}</span>
        </div>
      </div>

      <div className="max-h-48 overflow-y-auto bg-black/50 rounded-xl p-2 space-y-1 text-xs">
        {snap.logs.length === 0 ? (
          <div className="text-slate-400">No events yet. Hold mic to test.</div>
        ) : (
          snap.logs.map((entry) => (
            <div key={entry.id} className="break-words">
              <span className="text-slate-400">{entry.time}</span>{' '}
              <span className="text-amber-300">[{entry.tag}]</span>{' '}
              <span className="text-slate-100">{entry.message}</span>
            </div>
          ))
        )}
      </div>
    </aside>
  );
}
