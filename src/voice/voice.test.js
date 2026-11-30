/**
 * voice.test.js — node:test unit tests for statusHandler and transcribe.js.
 */
import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { statusHandler, sttHandler, ttsHandler } from '../../lib/handlers.js';
import { _resetApiStatusForTests, getDailyUsage } from './apiStatus.js';
import { transcribe, listenAuto } from './transcribe.js';
import { speak, _clearTtsCacheForTests } from './speak.js';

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

describe('sttHandler & ttsHandler model config and fallback', () => {
  const origFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = origFetch;
  });

  it('sttHandler retries once with SARVAM_STT_MODEL_FALLBACK on 402/429 quota error and returns model used', async () => {
    const modelsSent = [];
    const modesSent = [];
    globalThis.fetch = async (_url, init) => {
      modelsSent.push(init.body.get('model'));
      modesSent.push(init.body.get('mode'));
      if (modelsSent.length === 1) {
        return {
          ok: false,
          status: 402,
          text: async () => JSON.stringify({ code: 'insufficient_quota_error', message: 'Quota exceeded' }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({ transcript: 'do kilo atta', language_code: 'hi-IN' }),
      };
    };

    const res = await sttHandler(
      { audio: 'dGVzdA==', mimeType: 'audio/webm;codecs=opus', lang: 'hinglish', durationMs: 2000 },
      {
        SARVAM_API_KEY: 'my-secret-sarvam-key',
        SARVAM_STT_MODEL: 'saaras:v4',
        SARVAM_STT_MODEL_FALLBACK: 'saaras:v3',
      }
    );

    assert.equal(res.status, 200);
    assert.deepEqual(modelsSent, ['saaras:v4', 'saaras:v3']);
    assert.deepEqual(modesSent, ['codemix', 'codemix']);
    assert.equal(res.body.transcript, 'do kilo atta');
    assert.equal(res.body.model, 'saaras:v3');
    assert.equal(JSON.stringify(res).includes('my-secret'), false);
  });

  it('sttHandler returns short non-secret error reason on failure', async () => {
    globalThis.fetch = async () => ({
      ok: false,
      status: 429,
      text: async () => JSON.stringify({ message: 'Too many requests' }),
    });

    const res = await sttHandler(
      { audio: 'dGVzdA==', lang: 'hi' },
      { SARVAM_API_KEY: 'top-secret-key' }
    );

    assert.equal(res.status, 429);
    assert.equal(res.body.status, 429);
    assert.ok(res.body.error.includes('429'));
    assert.ok(res.body.error.includes('Too many requests'));
    assert.equal(JSON.stringify(res).includes('top-secret-key'), false);
  });

  it('ttsHandler uses SARVAM_TTS_MODEL env and target_language_code', async () => {
    let sentBody = null;
    globalThis.fetch = async (_url, init) => {
      sentBody = JSON.parse(init.body);
      return {
        ok: true,
        status: 200,
        json: async () => ({ audios: [Buffer.from('RIFFtest').toString('base64')] }),
      };
    };

    const res = await ttsHandler(
      { text: 'बिल बन गया।', lang: 'mr' },
      { SARVAM_API_KEY: 'secret', SARVAM_TTS_MODEL: 'bulbul:v4-flash' }
    );

    assert.equal(res.status, 200);
    assert.equal(sentBody.model, 'bulbul:v4-flash');
    assert.equal(sentBody.target_language_code, 'mr-IN');
    assert.equal(sentBody.speaker, 'shubh_enhi_ads');
  });
});

describe('transcribe single-path & Web Speech behavior', () => {
  const origWindow = globalThis.window;
  const origNav = globalThis.navigator;
  const origSession = globalThis.sessionStorage;
  const origLocal = globalThis.localStorage;
  const origFetch = globalThis.fetch;

  let instances;
  let mediaRecorderCreated;
  let lastGumConstraints;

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
      this.ondataavailable?.({ data: new Blob(['audio-bytes'], { type: 'audio/webm' }) });
      this.onstop?.();
    }
    static isTypeSupported() {
      return true;
    }
  }

  beforeEach(() => {
    instances = [];
    mediaRecorderCreated = 0;
    lastGumConstraints = null;
    globalThis.sessionStorage = createSessionStorageMock();
    globalThis.localStorage = createSessionStorageMock();
    _clearTtsCacheForTests();
    globalThis.window = {
      SpeechRecognition: MockSpeechRecognition,
      MediaRecorder: MockMediaRecorder,
    };
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        onLine: true,
        mediaDevices: {
          getUserMedia: async (constraints) => {
            lastGumConstraints = constraints;
            return { getTracks: () => [{ stop() {} }] };
          },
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
    globalThis.localStorage = origLocal;
    globalThis.fetch = origFetch;
    _clearTtsCacheForTests();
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

  it('uses MediaRecorder with audio constraints when status.stt is true, sets 5-min cooldown on /api/stt failure, and retries after cooldown expires', async () => {
    _resetApiStatusForTests({ stt: true, tts: true, llm: false });
    globalThis.fetch = async () => ({
      ok: false,
      status: 429,
      json: async () => ({ error: 'Sarvam 429: rate limit', model: 'saaras:v4' }),
    });

    const origNow = Date.now;
    let fakeNow = 1000;
    Date.now = () => fakeNow;

    let errorMsg = null;
    try {
      const stop = transcribe('hi', () => {}, (msg) => { errorMsg = msg; });
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(mediaRecorderCreated, 1);
      assert.equal(instances.length, 0);
      assert.deepEqual(lastGumConstraints, {
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
          channelCount: 1,
        },
      });

      fakeNow = 2000; // 1 second recorded
      stop();
      await new Promise((r) => setTimeout(r, 20));

      assert.ok(errorMsg);
      assert.equal(instances.length, 0); // NEVER starts Web Speech after release
      const cooldownUntil = Number(globalThis.sessionStorage.getItem('bolbill_stt_cooldown_until'));
      assert.ok(cooldownUntil > fakeNow);
      assert.equal(getDailyUsage().sttSeconds, 1);

      // Next press during cooldown uses Web Speech immediately
      const stop2 = transcribe('hi', () => {}, () => {});
      assert.equal(instances.length, 1);
      assert.equal(mediaRecorderCreated, 1);
      stop2();

      // After 5+ minutes cooldown expires, Sarvam MediaRecorder is used again
      fakeNow = cooldownUntil + 1000;
      const stop3 = transcribe('hi', () => {}, () => {});
      await new Promise((r) => setTimeout(r, 10));
      assert.equal(mediaRecorderCreated, 2);
      stop3(true);
    } finally {
      Date.now = origNow;
    }
  });

  it('listenAuto uses Web Speech first even when status.stt is true, falling back to Sarvam only if Web Speech is unsupported', async () => {
    _resetApiStatusForTests({ stt: true, tts: false, llm: false });
    let timedOut = false;
    const stop = listenAuto('hi', {
      timeoutMs: 30,
      onResult: () => {},
      onError: () => {},
      onTimeout: () => { timedOut = true; },
    });
    assert.equal(mediaRecorderCreated, 0);
    assert.equal(instances.length, 1);
    assert.equal(instances[0].started, true);
    instances[0].onaudiostart();
    await new Promise((r) => setTimeout(r, 50));
    assert.equal(timedOut, true);
    assert.equal(instances[0].aborted, true);
    stop();

    // When Web Speech is unsupported, listenAuto falls back to Sarvam MediaRecorder
    delete globalThis.window.SpeechRecognition;
    const stopAutoMr = listenAuto('hi', {
      timeoutMs: 80,
      onResult: () => {},
      onError: () => {},
      onTimeout: () => {},
    });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(mediaRecorderCreated, 1);
    stopAutoMr(true);
  });

  it('speak() skips Sarvam TTS for >=150 chars and caches short Sarvam audio by lang + text', async () => {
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
    globalThis.URL = { createObjectURL: () => 'blob:mock', revokeObjectURL: () => {} };
    globalThis.Audio = class {
      constructor() { this.handlers = {}; }
      addEventListener(ev, fn) { this.handlers[ev] = fn; }
      play() {
        setTimeout(() => this.handlers.ended?.(), 5);
        return Promise.resolve();
      }
      pause() {}
    };

    _resetApiStatusForTests({ stt: false, tts: true, llm: false });
    let ttsFetches = 0;
    globalThis.fetch = async () => {
      ttsFetches += 1;
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
      };
    };

    // Short text -> calls /api/tts once, second call hits memory cache
    await speak('बिल बन गया।', 'hi');
    assert.equal(ttsFetches, 1);
    assert.equal(getDailyUsage().ttsChars, 'बिल बन गया।'.length);

    await speak('बिल बन गया।', 'hi');
    assert.equal(ttsFetches, 1); // cache hit!

    // Long text (>=150 chars) -> skips Sarvam /api/tts and resolves when browser speechSynthesis ends
    const longText = 'अ'.repeat(150);
    let resolved = false;
    const p = speak(longText, 'hi').then(() => { resolved = true; });
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(ttsFetches, 1);
    assert.equal(resolved, false);
    assert.ok(spokenUtter);
    spokenUtter.onend();
    await p;
    assert.equal(resolved, true);
  });
});
