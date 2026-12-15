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
    if (audioCtx.state === 'suspended' && typeof audioCtx.resume === 'function') {
      try {
        const res = audioCtx.resume();
        if (res && typeof res.catch === 'function') res.catch(() => {});
      } catch {
        // Ignore resume rejection prior to user gesture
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
    gainPeak = 0.08,
    filterFreq = 0,
  }) {
    const t0 = ctx.currentTime + startOffset;
    const t1 = t0 + Math.max(0.015, duration);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(20, freqStart), t0);
    if (freqEnd && freqEnd !== freqStart) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t1);
    }

    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(Math.max(0.001, gainPeak), t0 + 0.008);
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
    osc.stop(t1 + 0.01);
  }

  function playCue(ctx, name) {
    switch (name) {
      case 'hex_select':
        tone(ctx, { type: 'triangle', freqStart: 520, freqEnd: 380, duration: 0.045, gainPeak: 0.08 });
        break;
      case 'entity_open':
        tone(ctx, { type: 'sine', freqStart: 587.33, freqEnd: 587.33, duration: 0.14, gainPeak: 0.10 });
        tone(ctx, { type: 'triangle', freqStart: 880, freqEnd: 880, startOffset: 0.045, duration: 0.16, gainPeak: 0.09 });
        break;
      case 'citadel_place':
        tone(ctx, { type: 'sine', freqStart: 120, freqEnd: 48, duration: 0.26, gainPeak: 0.16 });
        tone(ctx, { type: 'triangle', freqStart: 293.66, freqEnd: 293.66, startOffset: 0.03, duration: 0.48, gainPeak: 0.12 });
        tone(ctx, { type: 'sine', freqStart: 440, freqEnd: 440, startOffset: 0.06, duration: 0.50, gainPeak: 0.10 });
        tone(ctx, { type: 'sine', freqStart: 587.33, freqEnd: 587.33, startOffset: 0.09, duration: 0.52, gainPeak: 0.11 });
        break;
      case 'citadel_upgrade':
        tone(ctx, { type: 'sine', freqStart: 587.33, startOffset: 0, duration: 0.14, gainPeak: 0.10 });
        tone(ctx, { type: 'sine', freqStart: 739.99, startOffset: 0.08, duration: 0.14, gainPeak: 0.11 });
        tone(ctx, { type: 'sine', freqStart: 880, startOffset: 0.16, duration: 0.16, gainPeak: 0.12 });
        tone(ctx, { type: 'triangle', freqStart: 1174.66, startOffset: 0.24, duration: 0.22, gainPeak: 0.13 });
        break;
      case 'facility_build':
        tone(ctx, { type: 'triangle', freqStart: 160, freqEnd: 70, duration: 0.11, gainPeak: 0.12 });
        tone(ctx, { type: 'sine', freqStart: 880, freqEnd: 880, startOffset: 0.04, duration: 0.14, gainPeak: 0.10 });
        break;
      case 'march_dispatch':
        tone(ctx, { type: 'sine', freqStart: 105, freqEnd: 55, startOffset: 0, duration: 0.11, gainPeak: 0.14 });
        tone(ctx, { type: 'sine', freqStart: 105, freqEnd: 55, startOffset: 0.13, duration: 0.14, gainPeak: 0.14 });
        tone(ctx, {
          type: 'sawtooth',
          freqStart: 146.83,
          freqEnd: 155,
          startOffset: 0.05,
          duration: 0.34,
          gainPeak: 0.09,
          filterFreq: 420,
        });
        break;
      case 'trade_success':
        tone(ctx, { type: 'sine', freqStart: 987.77, startOffset: 0, duration: 0.12, gainPeak: 0.10 });
        tone(ctx, { type: 'triangle', freqStart: 1318.51, startOffset: 0.07, duration: 0.18, gainPeak: 0.11 });
        break;
      case 'error':
        tone(ctx, { type: 'triangle', freqStart: 210, freqEnd: 180, startOffset: 0, duration: 0.08, gainPeak: 0.11 });
        tone(ctx, { type: 'triangle', freqStart: 150, freqEnd: 115, startOffset: 0.085, duration: 0.11, gainPeak: 0.11 });
        break;
      case 'ui_click':
      default:
        tone(ctx, { type: 'sine', freqStart: 720, freqEnd: 460, duration: 0.032, gainPeak: 0.05 });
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
      if (!muted) ensureContext();
      return muted;
    },
    toggleMute() {
      return this.setMuted(!muted);
    },
    unlock() {
      if (muted) return false;
      return Boolean(ensureContext());
    },
    play(name) {
      if (muted) return false;
      const ctx = ensureContext();
      if (!ctx) return false;
      try {
        playCue(ctx, String(name || 'ui_click'));
        return true;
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
