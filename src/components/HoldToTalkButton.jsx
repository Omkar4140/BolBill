/**
 * HoldToTalkButton.jsx — pointer-captured hold-to-talk mic button + Spacebar hold.
 * Prevents mobile context menu, text selection, and scroll cancellation.
 */
import { useEffect, useRef } from 'react';
import { getStrings } from '../i18n.js';

export default function HoldToTalkButton({
  lang,
  isListening,
  startListening,
  stopListening,
}) {
  const t = getStrings(lang);
  const btnRef = useRef(null);
  const spaceHeldRef = useRef(false);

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
    <button
      ref={btnRef}
      type="button"
      onPointerDown={onPointerDown}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onPointerLeave={onPointerLeave}
      onContextMenu={(e) => e.preventDefault()}
      aria-pressed={isListening}
      style={{
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
      }}
      className={`w-full min-h-[76px] px-5 py-4 rounded-2xl border-2 border-slate-950 font-black text-[22px] flex items-center justify-center gap-3 cursor-pointer touch-none select-none transition-colors ${
        isListening
          ? 'bg-red-600 text-white animate-pulse'
          : 'bg-amber-400 hover:bg-amber-300 text-slate-950'
      }`}
    >
      <span aria-hidden="true">{isListening ? '🔴' : '🎤'}</span>
      <span>
        {isListening
          ? (lang === 'mr' ? 'ऐकत आहे...' : lang === 'hi' ? 'सुन रहा हूँ...' : 'Sun raha hoon...')
          : t.billing.holdToTalk}
      </span>
    </button>
  );
}
