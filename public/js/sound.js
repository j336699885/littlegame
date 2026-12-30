'use strict';

/**
 * Cute, bouncy Nintendo/party-board-game style Web Audio synthesizer.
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

  function tone(freq, duration = 0.1, type = 'sine', gainVal = 0.12, delay = 0, endFreq = null) {
    const c = getCtx();
    if (!c) return;
    const now = c.currentTime + delay;
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(gainVal, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(c.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  return {
    isMuted: () => muted,
    toggleMute: () => {
      muted = !muted;
      localStorage.setItem('party_muted', muted ? '1' : '0');
      return muted;
    },
    // Cute bubbly "boop!"
    pop: () => {
      tone(340, 0.08, 'sine', 0.13, 0, 680);
    },
    // Soft marimba tap
    click: () => {
      tone(520, 0.05, 'triangle', 0.09, 0, 420);
    },
    // Sparkling coin chime
    coin: () => {
      tone(1046.5, 0.08, 'sine', 0.11, 0);
      tone(1318.5, 0.09, 'sine', 0.11, 0.055);
      tone(1568.0, 0.16, 'triangle', 0.12, 0.11);
    },
    // Card flip flutter
    card: () => {
      tone(320, 0.06, 'triangle', 0.08, 0, 580);
      tone(660, 0.06, 'sine', 0.07, 0.045, 760);
    },
    // Wooden dice tumble rattle
    dice: () => {
      tone(360, 0.045, 'triangle', 0.1, 0, 280);
      tone(440, 0.045, 'triangle', 0.1, 0.08, 320);
      tone(520, 0.045, 'triangle', 0.1, 0.16, 360);
      tone(620, 0.08, 'sine', 0.11, 0.24, 720);
    },
    // Spinning coin / magic reveal glissando
    flip: () => {
      const notes = [523, 587, 659, 784, 880, 1046];
      notes.forEach((n, idx) => tone(n, 0.07, 'sine', 0.08, idx * 0.045));
    },
    // Cute cartoon "boing-poof" instead of harsh noise
    boom: () => {
      tone(420, 0.18, 'sine', 0.14, 0, 110);
      tone(190, 0.22, 'triangle', 0.12, 0.09, 75);
    },
    // Gentle round-win cheer
    cheer: () => {
      tone(523.25, 0.1, 'triangle', 0.11, 0);
      tone(659.25, 0.1, 'triangle', 0.11, 0.08);
      tone(783.99, 0.18, 'sine', 0.13, 0.16);
    },
    // Grand podium fanfare
    win: () => {
      tone(523.25, 0.11, 'triangle', 0.12, 0);
      tone(659.25, 0.11, 'triangle', 0.12, 0.09);
      tone(783.99, 0.11, 'triangle', 0.12, 0.18);
      tone(1046.5, 0.16, 'sine', 0.14, 0.27);
      tone(880.0, 0.1, 'triangle', 0.1, 0.42);
      tone(1046.5, 0.28, 'sine', 0.15, 0.52);
    },
    // Gentle countdown pip
    tick: () => {
      tone(780, 0.045, 'sine', 0.06, 0, 720);
    },
    // Warm bailout chime
    heart: () => {
      tone(659, 0.1, 'sine', 0.11, 0);
      tone(784, 0.1, 'sine', 0.11, 0.09);
      tone(1046, 0.22, 'sine', 0.13, 0.18);
    },
  };
})();
