'use strict';

const BaseGame = require('./base');
const { randInt } = require('./common');

class CrashGame extends BaseGame {
  constructor(room) {
    super(room);
    this.multiplier = 1.0;
    this.crashPoint = 2.0;
    this.history = [];
    this.entries = new Map();
    this.startTime = 0;
  }

  onStartRound() {
    this.phase = 'betting';
    this.multiplier = 1.0;
    this.entries.clear();

    for (const p of this.room.players) {
      const defaultBet = p.isBot ? Math.min(p.chips, [10, 20, 30, 50][randInt(0, 3)]) : 0;
      if (p.isBot && defaultBet > 0) {
        p.chips -= defaultBet;
      }
      this.entries.set(p.id, {
        playerId: p.id,
        bet: defaultBet,
        locked: p.isBot,
        status: defaultBet > 0 ? 'ready' : 'waiting', // waiting | ready | flying | cashed | crashed | skipped
        cashoutMult: null,
        payout: 0,
        botTarget: p.isBot ? +(1.2 + Math.random() * 2.4).toFixed(2) : null,
      });
    }

    this.startCountdown(9, () => this.launchBalloon());
  }

  handleAction(player, action) {
    const entry = this.entries.get(player.id);
    if (!entry) return;

    if (this.phase === 'betting') {
      if (action.op === 'bet') {
        const amt = Math.floor(Number(action.amount) || 0);
        if (amt < 0) return;
        // Refund previous bet first
        player.chips += entry.bet;
        const clamped = Math.min(amt, player.chips);
        player.chips -= clamped;
        entry.bet = clamped;
        entry.status = clamped > 0 ? 'ready' : 'waiting';
        if (action.lock && clamped > 0) entry.locked = true;
        this.checkFastStart();
        this.broadcast();
      } else if (action.op === 'ready') {
        if (entry.bet <= 0) {
          const auto = Math.min(20, player.chips);
          if (auto <= 0) return;
          player.chips -= auto;
          entry.bet = auto;
        }
        entry.locked = true;
        entry.status = 'ready';
        this.checkFastStart();
        this.broadcast();
      }
      return;
    }

    if (this.phase === 'flying' && action.op === 'cashout') {
      if (entry.status !== 'flying') return;
      this._cashoutEntry(player, entry);
      this.broadcast();
    }
  }

  checkFastStart() {
    const humans = this.room.players.filter((p) => !p.isBot);
    if (humans.length === 0) return;
    const allLocked = humans.every((p) => {
      const e = this.entries.get(p.id);
      return e && e.locked;
    });
    if (allLocked && this.timeLeft > 1) {
      this.timeLeft = 1;
    }
  }

  _cashoutEntry(player, entry) {
    entry.status = 'cashed';
    entry.cashoutMult = this.multiplier;
    entry.payout = Math.floor(entry.bet * this.multiplier);
    player.chips += entry.payout;
  }

  launchBalloon() {
    this.clearTimers();
    this.phase = 'flying';
    this.multiplier = 1.0;

    // Generate fair exciting crash point
    const r = Math.random();
    if (r < 0.05) {
      this.crashPoint = 1.05;
    } else {
      this.crashPoint = Math.min(18, Math.max(1.12, +(0.96 / (1 - r)).toFixed(2)));
    }

    for (const p of this.room.players) {
      const entry = this.entries.get(p.id);
      if (!entry) continue;
      if (entry.bet <= 0) {
        entry.status = 'skipped';
      } else {
        entry.status = 'flying';
      }
    }

    this.startTime = Date.now();
    this.broadcast();

    this.interval(() => {
      const elapsedSec = (Date.now() - this.startTime) / 1000;
      const nextMult = +Math.exp(0.11 * elapsedSec).toFixed(2);
      this.multiplier = Math.max(1.0, nextMult);

      // Bot cashouts
      for (const p of this.room.players) {
        if (!p.isBot) continue;
        const entry = this.entries.get(p.id);
        if (entry && entry.status === 'flying' && this.multiplier >= entry.botTarget) {
          this._cashoutEntry(p, entry);
        }
      }

      if (this.multiplier >= this.crashPoint) {
        this.multiplier = this.crashPoint;
        this.triggerCrash();
        return;
      }

      // If everyone still flying has already cashed out, crash slightly sooner for snappy pacing
      const anyFlying = Array.from(this.entries.values()).some((e) => e.status === 'flying');
      if (!anyFlying && this.multiplier > Math.min(this.crashPoint, 1.5)) {
        // Let it climb briefly up to 0.8s more or crashPoint
        if (elapsedSec > 12) {
          this.multiplier = this.crashPoint;
          this.triggerCrash();
          return;
        }
      }

      this.broadcast();
    }, 100);
  }

  triggerCrash() {
    this.clearTimers();
    this.phase = 'round_result';
    this.history.unshift(this.crashPoint);
    if (this.history.length > 8) this.history.pop();

    for (const entry of this.entries.values()) {
      if (entry.status === 'flying') {
        entry.status = 'crashed';
        entry.payout = 0;
      }
    }

    this.broadcast();
    this.schedule(() => this.nextRound(), 3800);
  }

  getGameState() {
    return {
      multiplier: this.multiplier,
      crashedAt: this.phase === 'round_result' ? this.crashPoint : null,
      history: this.history,
      entries: Array.from(this.entries.values()),
    };
  }
}

module.exports = CrashGame;
