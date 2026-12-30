'use strict';

/**
 * Base class shared by all 9 multi-round party games.
 * Handles round progression, timers, friendly chip rescues, and clean teardown.
 */
class BaseGame {
  constructor(room) {
    this.room = room;
    this.round = 0;
    this.totalRounds = room.totalRounds || 5;
    this.phase = 'init';
    this.timeLeft = 0;
    this.timers = new Set();
    this.intervals = new Set();
    this.destroyed = false;
    this.roundLog = [];
  }

  start() {
    this.nextRound();
  }

  destroy() {
    this.destroyed = true;
    for (const t of this.timers) clearTimeout(t);
    for (const iv of this.intervals) clearInterval(iv);
    this.timers.clear();
    this.intervals.clear();
  }

  schedule(fn, ms) {
    if (this.destroyed) return null;
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (!this.destroyed) fn();
    }, ms);
    this.timers.add(t);
    return t;
  }

  interval(fn, ms) {
    if (this.destroyed) return null;
    const iv = setInterval(() => {
      if (!this.destroyed) fn();
    }, ms);
    this.intervals.add(iv);
    return iv;
  }

  clearTimers() {
    for (const t of this.timers) clearTimeout(t);
    for (const iv of this.intervals) clearInterval(iv);
    this.timers.clear();
    this.intervals.clear();
  }

  startCountdown(seconds, onDone, onTick) {
    this.timeLeft = seconds;
    this.broadcast();
    const iv = this.interval(() => {
      this.timeLeft = Math.max(0, this.timeLeft - 1);
      if (onTick) onTick(this.timeLeft);
      this.broadcast();
      if (this.timeLeft <= 0) {
        clearInterval(iv);
        this.intervals.delete(iv);
        onDone();
      }
    }, 1000);
    return iv;
  }

  ensurePlayersHaveChips(minNeeded = 10) {
    const rescues = [];
    for (const p of this.room.players) {
      if (p.chips < minNeeded) {
        p.chips += 100;
        p.rescues = (p.rescues || 0) + 1;
        rescues.push(p.name);
      }
    }
    if (rescues.length > 0) {
      this.room.broadcastToast(`💝 ${rescues.join('、')} 領取了友情復活幣 +100 繼續同樂！`);
    }
  }

  nextRound() {
    if (this.destroyed) return;
    this.clearTimers();
    if (this.round >= this.totalRounds) {
      this.room.finishMatch();
      return;
    }
    this.round += 1;
    this.ensurePlayersHaveChips(10);
    this.onStartRound();
  }

  onStartRound() {
    // Implemented by subclasses
  }

  handleAction(/* player, action */) {
    // Implemented by subclasses
  }

  getGameState() {
    return {};
  }

  broadcast() {
    if (this.destroyed) return;
    this.room.broadcastState();
  }
}

module.exports = BaseGame;
