/**
 * voice.test.js — node:test unit tests for statusHandler and transcribe.js.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { statusHandler } from '../../lib/handlers.js';
import { _resetApiStatusForTests } from './apiStatus.js';
import { transcribe, listenAuto } from './transcribe.js';
import { speak } from './speak.js';

function createSessionStorageMock() {
  const store = new Map();
  return {
    getItem: (k) => (store.has(k) ? store.get(k) : null),
    setItem: (k, v) => store.set(k, String(v)),
    removeItem: (k) => store.delete(k),
    clear: () => store.clear(),
  };
}

describe('statusHandler', () => {
  it('returns all false with no keys and never leaks secrets', () => {
    const res = statusHandler({});
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { stt: false, tts: false, llm: false });
  });

  it('returns true only for configured services', () => {
    const sarvamOnly = statusHandler({ SARVAM_API_KEY: 'secret-sarvam' });
    assert.deepEqual(sarvamOnly.body, { stt: true, tts: true, llm: false });
    assert.equal(JSON.stringify(sarvamOnly).includes('secret'), false);

    const groqOnly = statusHandler({ GROQ_API_KEY: 'secret-groq' });
    assert.deepEqual(groqOnly.body, { stt: false, tts: false, llm: true });
    assert.equal(JSON.stringify(groqOnly).includes('secret'), false);
  });
});

describe('transcribe single-path & Web Speech behavior', () => {
  const origWindow = globalThis.window;
  const origNav = globalThis.navigator;
  const origSession = globalThis.sessionStorage;
  const origFetch = globalThis.fetch;

  let instances;
  let mediaRecorderCreated;

  class MockSpeechRecognition {
    constructor() {
      this.lang = '';
      this.interimResults = false;
      this.continuous = false;
      this.maxAlternatives = 1;
      this.started = false;
      this.stopped = false;
      this.aborted = false;
      instances.push(this);
    }
    start() {
      this.started = true;
    }
    stop() {
      this.stopped = true;
    }
    abort() {
      this.aborted = true;
    }
  }

  class MockMediaRecorder {
    constructor() {
      mediaRecorderCreated += 1;
      this.state = 'inactive';
    }
    start() {
      this.state = 'recording';
      this.onstart?.();
    }
    stop() {
      this.state = 'inactive';
      this.onstop?.();
    }
    static isTypeSupported() {
      return true;
    }
  }

  beforeEach(() => {
    instances = [];
    mediaRecorderCreated = 0;
    globalThis.sessionStorage = createSessionStorageMock();
    globalThis.window = {
      SpeechRecognition: MockSpeechRecognition,
      MediaRecorder: MockMediaRecorder,
    };
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        onLine: true,
        mediaDevices: {
          getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }),
        },
      },
      configurable: true,
    });
    _resetApiStatusForTests({ stt: false, tts: false, llm: false });
  });

  afterEach(() => {
    globalThis.window = origWindow;
    if (origNav !== undefined) {
      Object.defineProperty(globalThis, 'navigator', { value: origNav, configurable: true });
    }
    globalThis.sessionStorage = origSession;
    globalThis.fetch = origFetch;
    _resetApiStatusForTests(null);
  });

  it('starts Web Speech synchronously when status.stt is false and never invokes MediaRecorder', () => {
    let started = false;
    const stop = transcribe('hi', () => {}, () => {}, () => {}, () => { started = true; });
    assert.equal(instances.length, 1);
    assert.equal(instances[0].started, true);
    assert.equal(instances[0].interimResults, true);
    assert.equal(instances[0].continuous, false);
    assert.equal(mediaRecorderCreated, 0);
    // Listening starts only after onaudiostart
    assert.equal(started, false);
    instances[0].onaudiostart();
    assert.equal(started, true);
    stop();
  });

  it('restarts Web Speech if it ends before release and keeps interim text on timeout', async () => {
    const interims = [];
    let finalText = null;
    const origNow = Date.now;
    let fakeNow = 1000;
    Date.now = () => fakeNow;

    try {
      const stop = transcribe(
        'hi',
        (txt) => { finalText = txt; },
        () => {},
        (txt) => interims.push(txt),
        () => {}
      );
      const r1 = instances[0];
      r1.onaudiostart();
      r1.onresult({
        results: [{ isFinal: false, 0: { transcript: 'do kilo' } }],
      });
      assert.deepEqual(interims, ['do kilo']);

      // Ends before user releases -> restarts automatically
      r1.onend();
      assert.equal(instances.length, 2);
      const r2 = instances[1];
      r2.onresult({
        results: [{ isFinal: false, 0: { transcript: 'atta' } }],
      });
      assert.equal(interims.at(-1), 'do kilo atta');

      fakeNow = 2200; // >= 500ms hold
      stop();
      assert.equal(r2.stopped, true);
      r2.onend();
      assert.equal(finalText, 'do kilo atta');
    } finally {
      Date.now = origNow;
    }
  });

  it('retries once with hi-IN when mr-IN fails with language-not-supported', () => {
    const notices = [];
    const errors = [];
    const stop = transcribe(
      'mr',
      () => {},
      (err) => errors.push(err),
      () => {},
      () => {},
      (n) => notices.push(n)
    );

    const r1 = instances[0];
    assert.equal(r1.lang, 'mr-IN');
    r1.onerror({ error: 'language-not-supported' });
    r1.onend();

    assert.equal(notices.length, 1);
    assert.equal(errors.length, 0);
    assert.equal(instances.length, 2);
    assert.equal(instances[1].lang, 'hi-IN');
    stop();
  });

  it('maps Web Speech errors to distinct user-language messages', () => {
    const got = {};
    const origNow = Date.now;
    let fakeNow = 1000;
    Date.now = () => fakeNow;
    try {
      for (const code of ['not-allowed', 'no-speech', 'audio-capture', 'network', 'language-not-supported']) {
        const idx = instances.length;
        fakeNow = 1000;
        const stop = transcribe('hinglish', () => {}, (msg) => { got[code] = msg; });
        if (code === 'no-speech') {
          fakeNow = 1700;
          stop();
          instances[idx].onerror({ error: code });
          instances[idx].onend();
        } else {
          instances[idx].onerror({ error: code });
        }
      }
      assert.equal(new Set(Object.values(got)).size, 5);
    } finally {
      Date.now = origNow;
    }
  });

  it('uses MediaRecorder only when status.stt is true, sets session flag on /api/stt failure without starting Web Speech after release', async () => {
    _resetApiStatusForTests({ stt: true, tts: true, llm: false });
    globalThis.fetch = async () => ({ ok: false, status: 502 });

    const origNow = Date.now;
    let fakeNow = 1000;
    Date.now = () => fakeNow;

    let errorMsg = null;
    try {
      const stop = transcribe('hi', () => {}, (msg) => { errorMsg = msg; });
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(mediaRecorderCreated, 1);
      assert.equal(instances.length, 0);

      fakeNow = 2000;
      stop();
      await new Promise((r) => setTimeout(r, 20));

      assert.ok(errorMsg);
      assert.equal(instances.length, 0); // NEVER starts Web Speech after release
      assert.equal(globalThis.sessionStorage.getItem('bolbill_stt_failed'), '1');

      // Next press uses Web Speech immediately
      const stop2 = transcribe('hi', () => {}, () => {});
      assert.equal(instances.length, 1);
      assert.equal(mediaRecorderCreated, 1);
      stop2();
    } finally {
      Date.now = origNow;
    }
  });

  it('listenAuto uses Web Speech without button hold and stops on silence timeout', async () => {
    let timedOut = false;
    const stop = listenAuto('hi', {
      timeoutMs: 30,
      onResult: () => {},
      onError: () => {},
      onTimeout: () => { timedOut = true; },
    });
    assert.equal(instances.length, 1);
    assert.equal(instances[0].started, true);
    instances[0].onaudiostart();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(timedOut, true);
    assert.equal(instances[0].aborted, true);
    stop();
  });

  it('speak() returns a Promise resolving only when speechSynthesis onend fires', async () => {
    let spokenUtter = null;
    globalThis.SpeechSynthesisUtterance = class {
      constructor(t) { this.text = t; }
    };
    globalThis.window.speechSynthesis = {
      getVoices: () => [{ lang: 'hi-IN' }],
      cancel: () => {},
      speak: (u) => { spokenUtter = u; },
      addEventListener: () => {},
    };

    let resolved = false;
    const p = speak('बिल बन गया।', 'hi').then(() => { resolved = true; });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(resolved, false);
    assert.ok(spokenUtter);
    spokenUtter.onend();
    await p;
    assert.equal(resolved, true);
  });
});
