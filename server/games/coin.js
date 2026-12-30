'use strict';

const BaseGame = require('./base');
const { randInt } = require('./common');

class CoinGame extends BaseGame {
  constructor(room) {
    super(room);
    this.step = 0;
    this.maxSteps = 5;
    this.lastFlip = null; // 'sun' | 'moon'
    this.entries = new Map();
  }

  onStartRound() {
    this.phase = 'betting';
    this.step = 0;
    this.lastFlip = null;
    this.entries.clear();

    for (const p of this.room.players) {
      const botBet = p.isBot ? Math.min(p.chips, [15, 25, 40][randInt(0, 2)]) : 0;
      if (p.isBot && botBet > 0) p.chips -= botBet;
      this.entries.set(p.id, {
        playerId: p.id,
        bet: botBet,
        pot: botBet,
        locked: p.isBot,
        choice: null, // 'sun' | 'moon' | 'cashout'
        streak: 0,
        status: botBet > 0 ? 'active' : 'waiting', // waiting | active | cashed | lost | skipped
      });
    }

    this.startCountdown(8, () => this.startChoosing());
  }

  handleAction(player, action) {
    const entry = this.entries.get(player.id);
    if (!entry) return;

    if (this.phase === 'betting') {
      if (action.op === 'bet') {
        const amt = Math.floor(Number(action.amount) || 0);
        if (amt < 0) return;
        player.chips += entry.bet;
        const clamped = Math.min(amt, player.chips);
        player.chips -= clamped;
        entry.bet = clamped;
        entry.pot = clamped;
        entry.status = clamped > 0 ? 'active' : 'waiting';
        if (action.lock && clamped > 0) entry.locked = true;
        this.checkFastBet();
        this.broadcast();
      } else if (action.op === 'ready') {
        if (entry.bet <= 0 && player.chips >= 10) {
          const auto = Math.min(20, player.chips);
          player.chips -= auto;
          entry.bet = auto;
          entry.pot = auto;
          entry.status = 'active';
        }
        entry.locked = true;
        this.checkFastBet();
        this.broadcast();
      }
      return;
    }

    if (this.phase === 'choosing' && entry.status === 'active') {
      if (action.op === 'choose') {
        if (action.choice === 'cashout') {
          if (entry.streak < 1) return;
          entry.status = 'cashed';
          entry.choice = 'cashout';
          player.chips += entry.pot;
        } else if (action.choice === 'sun' || action.choice === 'moon') {
          entry.choice = action.choice;
        }
        this.checkFastFlip();
        this.broadcast();
      }
    }
  }

  checkFastBet() {
    const humans = this.room.players.filter((p) => !p.isBot);
    if (humans.length === 0) return;
    if (humans.every((p) => this.entries.get(p.id)?.locked) && this.timeLeft > 1) {
      this.timeLeft = 1;
    }
  }

  checkFastFlip() {
    const activeHumans = this.room.players.filter((p) => {
      if (p.isBot) return false;
      const e = this.entries.get(p.id);
      return e && e.status === 'active';
    });
    if (activeHumans.length === 0 || activeHumans.every((p) => this.entries.get(p.id)?.choice)) {
      if (this.timeLeft > 1) this.timeLeft = 1;
    }
  }

  startChoosing() {
    this.clearTimers();
    if (this.step === 0) {
      for (const p of this.room.players) {
        const e = this.entries.get(p.id);
        if (e && e.bet <= 0 && p.chips >= 10) {
          const auto = Math.min(20, p.chips);
          p.chips -= auto;
          e.bet = auto;
          e.pot = auto;
          e.status = 'active';
        } else if (e && e.bet <= 0) {
          e.status = 'skipped';
        }
      }
    }

    const active = Array.from(this.entries.values()).filter((e) => e.status === 'active');
    if (active.length === 0 || this.step >= this.maxSteps) {
      this.finishCoinRound();
      return;
    }

    this.step += 1;
    this.phase = 'choosing';

    for (const e of active) {
      e.choice = null;
      const p = this.room.players.find((x) => x.id === e.playerId);
      if (p && p.isBot) {
        if (e.streak >= 2 && Math.random() < 0.55) {
          e.status = 'cashed';
          e.choice = 'cashout';
          p.chips += e.pot;
        } else {
          e.choice = Math.random() < 0.5 ? 'sun' : 'moon';
        }
      }
    }

    if (!Array.from(this.entries.values()).some((e) => e.status === 'active')) {
      this.finishCoinRound();
      return;
    }

    this.startCountdown(9, () => this.flipCoin());
  }

  flipCoin() {
    this.clearTimers();
    this.phase = 'flipping';
    const result = Math.random() < 0.5 ? 'sun' : 'moon';
    this.lastFlip = result;

    for (const p of this.room.players) {
      const e = this.entries.get(p.id);
      if (!e || e.status !== 'active') continue;
      if (!e.choice) {
        if (e.streak >= 1) {
          e.status = 'cashed';
          p.chips += e.pot;
          continue;
        }
        e.choice = Math.random() < 0.5 ? 'sun' : 'moon';
      }

      if (e.choice === result) {
        e.pot *= 2;
        e.streak += 1;
        if (this.step >= this.maxSteps) {
          e.status = 'cashed';
          p.chips += e.pot;
        }
      } else {
        e.status = 'lost';
        e.pot = 0;
      }
    }

    this.broadcast();
    this.schedule(() => this.startChoosing(), 2300);
  }

  finishCoinRound() {
    this.clearTimers();
    this.phase = 'round_result';
    for (const p of this.room.players) {
      const e = this.entries.get(p.id);
      if (e && e.status === 'active') {
        e.status = 'cashed';
        p.chips += e.pot;
      }
    }
    this.broadcast();
    this.schedule(() => this.nextRound(), 3400);
  }

  getGameState() {
    return {
      step: this.step,
      maxSteps: this.maxSteps,
      lastFlip: this.lastFlip,
      entries: Array.from(this.entries.values()),
    };
  }
}

module.exports = CoinGame;
