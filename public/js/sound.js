'use strict';

/**
 * Lightweight Web Audio synthesizer for cute casual board-game sound effects.
 */
window.PartySound = (() => {
  let ctx = null;
  let muted = localStorage.getItem('party_muted') === '1';

  function getCtx() {
    if (muted) return null;
    if (!ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) ctx = new AudioCtx();
    }
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  }

  function tone(freq, duration = 0.1, type = 'sine', gainVal = 0.12, delay = 0) {
    const c = getCtx();
    if (!c) return;
    const now = c.currentTime + delay;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  return {
    isMuted: () => muted,
    toggleMute: () => {
      muted = !muted;
      localStorage.setItem('party_muted', muted ? '1' : '0');
      return muted;
    },
    pop: () => tone(560, 0.08, 'triangle', 0.11),
    coin: () => {
      tone(880, 0.09, 'sine', 0.11, 0);
      tone(1320, 0.16, 'sine', 0.12, 0.07);
    },
    boom: () => {
      tone(130, 0.25, 'sawtooth', 0.14, 0);
      tone(75, 0.3, 'triangle', 0.14, 0.08);
    },
    win: () => {
      tone(523, 0.11, 'triangle', 0.12, 0);
      tone(659, 0.11, 'triangle', 0.12, 0.09);
      tone(784, 0.11, 'triangle', 0.12, 0.18);
      tone(1046, 0.24, 'triangle', 0.14, 0.27);
    },
    card: () => tone(420, 0.06, 'sine', 0.08),
  };
})();
