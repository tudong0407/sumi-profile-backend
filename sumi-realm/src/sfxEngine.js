/**
 * sumi-realm/src/sfxEngine.js
 * Zero-dependency Web Audio API procedural SFX engine for Vạn Giới Chinh Đồ.
 * Safely degrades to a silent no-op in Node/headless environments.
 */

const SFX_STORAGE_KEY = 'sumi_realm_sfx_muted';

function readStoredMute() {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    return window.localStorage.getItem(SFX_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeStoredMute(muted) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(SFX_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

function getAudioContextCtor() {
  if (typeof window === 'undefined') return null;
  return window.AudioContext || window.webkitAudioContext || null;
}

function ensureRunningAndRun(ctx, fn) {
  if (!ctx) return false;
  if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
    try {
      const res = ctx.resume();
      if (res && typeof res.then === 'function') {
        res.then(() => {
          if (ctx.state === 'running' || !ctx.state) fn();
        }).catch(() => {});
        return true;
      }
    } catch {
      return false;
    }
  }
  fn();
  return true;
}

/**
 * Creates a procedural Web Audio API SFX controller with persistent mute toggle.
 */
export function createSfxEngine() {
  let muted = readStoredMute();
  let audioCtx = null;

  function ensureContext() {
    if (muted) return null;
    const Ctor = getAudioContextCtor();
    if (!Ctor) return null;
    if (!audioCtx) {
      try {
        audioCtx = new Ctor();
      } catch {
        return null;
      }
    }
    return audioCtx;
  }

  function tone(ctx, {
    type = 'sine',
    freqStart = 440,
    freqEnd = null,
    startOffset = 0,
    duration = 0.08,
    gainPeak = 0.16,
    filterFreq = 0,
  }) {
    const t0 = (ctx.currentTime || 0) + startOffset;
    const t1 = t0 + Math.max(0.02, duration);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t1);
    }

    const scaledGain = Math.min(0.45, Math.max(0.002, gainPeak * 0.85));
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(scaledGain, t0 + 0.009);
    gain.gain.exponentialRampToValueAtTime(0.0001, t1);

    if (filterFreq > 0 && typeof ctx.createBiquadFilter === 'function') {
      const filt = ctx.createBiquadFilter();
      filt.type = 'lowpass';
      filt.frequency.setValueAtTime(filterFreq, t0);
      osc.connect(filt);
      filt.connect(gain);
    } else {
      osc.connect(gain);
    }
    gain.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t1 + 0.015);
  }

  function playCue(ctx, name) {
    switch (name) {
      case 'hex_select':
        tone(ctx, { type: 'triangle', freqStart: 540, freqEnd: 390, duration: 0.055, gainPeak: 0.18 });
        break;
      case 'entity_open':
        tone(ctx, { type: 'sine', freqStart: 587.33, freqEnd: 587.33, duration: 0.15, gainPeak: 0.22 });
        tone(ctx, { type: 'triangle', freqStart: 880, freqEnd: 880, startOffset: 0.045, duration: 0.18, gainPeak: 0.20 });
        break;
      case 'citadel_place':
        tone(ctx, { type: 'sine', freqStart: 120, freqEnd: 48, duration: 0.28, gainPeak: 0.30 });
        tone(ctx, { type: 'triangle', freqStart: 293.66, freqEnd: 293.66, startOffset: 0.03, duration: 0.48, gainPeak: 0.24 });
        tone(ctx, { type: 'sine', freqStart: 440, freqEnd: 440, startOffset: 0.06, duration: 0.50, gainPeak: 0.22 });
        tone(ctx, { type: 'sine', freqStart: 587.33, freqEnd: 587.33, startOffset: 0.09, duration: 0.52, gainPeak: 0.24 });
        break;
      case 'citadel_upgrade':
        tone(ctx, { type: 'sine', freqStart: 587.33, startOffset: 0, duration: 0.14, gainPeak: 0.22 });
        tone(ctx, { type: 'sine', freqStart: 739.99, startOffset: 0.08, duration: 0.14, gainPeak: 0.24 });
        tone(ctx, { type: 'sine', freqStart: 880, startOffset: 0.16, duration: 0.16, gainPeak: 0.25 });
        tone(ctx, { type: 'triangle', freqStart: 1174.66, startOffset: 0.24, duration: 0.24, gainPeak: 0.26 });
        break;
      case 'facility_build':
        tone(ctx, { type: 'triangle', freqStart: 160, freqEnd: 70, duration: 0.12, gainPeak: 0.24 });
        tone(ctx, { type: 'sine', freqStart: 880, freqEnd: 880, startOffset: 0.04, duration: 0.16, gainPeak: 0.22 });
        break;
      case 'march_dispatch':
        tone(ctx, { type: 'sine', freqStart: 105, freqEnd: 55, startOffset: 0, duration: 0.12, gainPeak: 0.26 });
        tone(ctx, { type: 'sine', freqStart: 105, freqEnd: 55, startOffset: 0.13, duration: 0.15, gainPeak: 0.26 });
        tone(ctx, {
          type: 'sawtooth',
          freqStart: 146.83,
          freqEnd: 155,
          startOffset: 0.05,
          duration: 0.36,
          gainPeak: 0.20,
          filterFreq: 480,
        });
        break;
      case 'trade_success':
        tone(ctx, { type: 'sine', freqStart: 987.77, startOffset: 0, duration: 0.13, gainPeak: 0.22 });
        tone(ctx, { type: 'triangle', freqStart: 1318.51, startOffset: 0.07, duration: 0.20, gainPeak: 0.22 });
        break;
      case 'error':
        tone(ctx, { type: 'triangle', freqStart: 210, freqEnd: 180, startOffset: 0, duration: 0.09, gainPeak: 0.22 });
        tone(ctx, { type: 'triangle', freqStart: 150, freqEnd: 115, startOffset: 0.085, duration: 0.12, gainPeak: 0.22 });
        break;
      case 'ui_click':
      default:
        tone(ctx, { type: 'sine', freqStart: 740, freqEnd: 480, duration: 0.04, gainPeak: 0.14 });
        break;
    }
  }

  return {
    isMuted() {
      return muted;
    },
    setMuted(nextMuted) {
      muted = Boolean(nextMuted);
      writeStoredMute(muted);
      if (!muted) {
        const ctx = ensureContext();
        if (ctx?.state === 'suspended' && typeof ctx.resume === 'function') {
          try { ctx.resume()?.catch?.(() => {}); } catch {}
        }
      }
      return muted;
    },
    toggleMute() {
      return this.setMuted(!muted);
    },
    unlock() {
      if (muted) return false;
      const ctx = ensureContext();
      if (!ctx) return false;
      if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
        try { ctx.resume()?.catch?.(() => {}); } catch {}
      }
      return true;
    },
    play(name) {
      if (muted) return false;
      const ctx = ensureContext();
      if (!ctx) return false;
      const cueName = String(name || 'ui_click');
      try {
        return ensureRunningAndRun(ctx, () => playCue(ctx, cueName));
      } catch {
        return false;
      }
    },
    destroy() {
      if (audioCtx && typeof audioCtx.close === 'function') {
        try {
          const p = audioCtx.close();
          if (p && typeof p.catch === 'function') p.catch(() => {});
        } catch {
          // Ignore close errors
        }
      }
      audioCtx = null;
    },
  };
}
