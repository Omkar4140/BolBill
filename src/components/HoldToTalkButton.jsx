/**
 * HoldToTalkButton.jsx — pointer-captured round hold-to-talk mic button + Spacebar hold.
 * Uses the standard Material "mic" inline SVG with pulsing ring while recording.
 */
import { useEffect, useRef } from 'react';
import { getStrings } from '../i18n.js';

export function MicSvg({ className = 'w-8 h-8' }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
      <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.3-3c0 3-2.54 5.1-5.3 5.1S6.7 14 6.7 11H5c0 3.41 2.72 6.23 6 6.72V21h2v-3.28c3.28-.48 6-3.3 6-6.72h-1.7z" />
    </svg>
  );
}

export default function HoldToTalkButton({
  lang,
  isListening,
  startListening,
  stopListening,
}) {
  const t = getStrings(lang);
  const btnRef = useRef(null);
  const spaceHeldRef = useRef(false);

  const listeningLabel =
    lang === 'mr' ? 'ऐकत आहे...' : lang === 'hi' ? 'सुन रहा हूँ...' : 'Sun raha hoon...';
  const captionText = isListening ? listeningLabel : t.billing.holdToTalk;

  useEffect(() => {
    function isTypingTarget(target) {
      if (!target) return false;
      if (target === btnRef.current) return false;
      const tag = target.tagName;
      return (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        tag === 'BUTTON' ||
        tag === 'A' ||
        Boolean(target.isContentEditable)
      );
    }

    function onKeyDown(e) {
      if (e.code !== 'Space' || e.repeat) return;
      if (isTypingTarget(e.target)) return;
      e.preventDefault();
      spaceHeldRef.current = true;
      startListening();
    }

    function onKeyUp(e) {
      if (e.code !== 'Space' || !spaceHeldRef.current) return;
      e.preventDefault();
      spaceHeldRef.current = false;
      stopListening();
    }

    function onWindowBlur() {
      if (spaceHeldRef.current) {
        spaceHeldRef.current = false;
        stopListening();
      }
    }

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onWindowBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, [startListening, stopListening]);

  function onPointerDown(e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // pointer capture not supported
    }
    startListening();
  }

  function onPointerUp(e) {
    e.preventDefault();
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    stopListening();
  }

  function onPointerCancel(e) {
    e.preventDefault();
    stopListening();
  }

  function onPointerLeave(e) {
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) return;
    } catch {
      // ignore
    }
    stopListening();
  }

  return (
    <div className="flex flex-col items-center justify-center gap-2 py-1">
      <button
        ref={btnRef}
        type="button"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onPointerLeave={onPointerLeave}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={captionText}
        aria-pressed={isListening}
        style={{
          touchAction: 'none',
          userSelect: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
        }}
        className={`relative w-20 h-20 min-w-[64px] min-h-[64px] rounded-full border-2 border-slate-950 text-white flex items-center justify-center cursor-pointer touch-none select-none shadow-md transition-colors ${
          isListening
            ? 'bg-red-600 ring-4 ring-red-300'
            : 'bg-slate-950 hover:bg-slate-800'
        }`}
      >
        {isListening && (
          <span
            aria-hidden="true"
            className="absolute inset-0 rounded-full bg-red-500/50 animate-ping"
          />
        )}
        <MicSvg className="relative z-10 w-9 h-9 text-white" />
      </button>
      <span className="text-[18px] font-bold text-slate-900 text-center">
        {captionText}
      </span>
    </div>
  );
}
