'use strict';

const BaseGame = require('./base');
const { randInt, shuffle } = require('./common');

const WAVE_CONFIG = [
  { wave: 1, bombs: 4, mult: 1.5 },
  { wave: 2, bombs: 6, mult: 2.6 },
  { wave: 3, bombs: 8, mult: 5.0 },
];

class CannonGame extends BaseGame {
  constructor(room) {
    super(room);
    this.waveIdx = 0;
    this.bombTiles = [];
    this.entries = new Map();
  }

  onStartRound() {
    this.phase = 'betting';
    this.waveIdx = 0;
    this.bombTiles = [];
    this.entries.clear();

    for (const p of this.room.players) {
      const botBet = p.isBot ? Math.min(p.chips, [15, 25, 40][randInt(0, 2)]) : 0;
      if (p.isBot && botBet > 0) p.chips -= botBet;
      this.entries.set(p.id, {
        playerId: p.id,
        bet: botBet,
        locked: p.isBot,
        tile: null,
        status: botBet > 0 ? 'alive' : 'waiting', // waiting | alive | cashed | hit | skipped
        payout: 0,
        wavesSurvived: 0,
      });
    }

    this.startCountdown(7, () => this.startWave());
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
        entry.status = clamped > 0 ? 'alive' : 'waiting';
        if (action.lock && clamped > 0) entry.locked = true;
        this.checkFastBet();
        this.broadcast();
      } else if (action.op === 'ready') {
        if (entry.bet <= 0 && player.chips >= 10) {
          const auto = Math.min(20, player.chips);
          player.chips -= auto;
          entry.bet = auto;
          entry.status = 'alive';
        }
        entry.locked = true;
        this.checkFastBet();
        this.broadcast();
      }
      return;
    }

    if (this.phase === 'choosing' && entry.status === 'alive') {
      if (action.op === 'pick') {
        const tile = Number(action.tile);
        if (!Number.isInteger(tile) || tile < 0 || tile >= 16) return;
        entry.tile = tile;
        this.checkFastFire();
        this.broadcast();
      } else if (action.op === 'cashout' && entry.wavesSurvived >= 1) {
        const prevMult = WAVE_CONFIG[entry.wavesSurvived - 1].mult;
        entry.status = 'cashed';
        entry.payout = Math.floor(entry.bet * prevMult);
        player.chips += entry.payout;
        this.checkFastFire();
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

  checkFastFire() {
    const aliveHumans = this.room.players.filter((p) => {
      if (p.isBot) return false;
      const e = this.entries.get(p.id);
      return e && e.status === 'alive';
    });
    if (aliveHumans.length === 0 || aliveHumans.every((p) => this.entries.get(p.id)?.tile !== null)) {
      if (this.timeLeft > 1) this.timeLeft = 1;
    }
  }

  startWave() {
    this.clearTimers();
    if (this.waveIdx === 0) {
      for (const p of this.room.players) {
        const e = this.entries.get(p.id);
        if (e && e.bet <= 0 && p.chips >= 10) {
          const auto = Math.min(20, p.chips);
          p.chips -= auto;
          e.bet = auto;
          e.status = 'alive';
        } else if (e && e.bet <= 0) {
          e.status = 'skipped';
        }
      }
    }

    const aliveList = Array.from(this.entries.values()).filter((e) => e.status === 'alive');
    if (aliveList.length === 0 || this.waveIdx >= WAVE_CONFIG.length) {
      this.finishCannonRound();
      return;
    }

    this.phase = 'choosing';
    this.bombTiles = [];

    for (const e of aliveList) {
      e.tile = null;
      const p = this.room.players.find((x) => x.id === e.playerId);
      if (p && p.isBot) {
        if (e.wavesSurvived >= 1 && Math.random() < 0.45) {
          const prevMult = WAVE_CONFIG[e.wavesSurvived - 1].mult;
          e.status = 'cashed';
          e.payout = Math.floor(e.bet * prevMult);
          p.chips += e.payout;
        } else {
          e.tile = randInt(0, 15);
        }
      }
    }

    if (!Array.from(this.entries.values()).some((e) => e.status === 'alive')) {
      this.finishCannonRound();
      return;
    }

    this.startCountdown(8, () => this.fireCannons());
  }

  fireCannons() {
    this.clearTimers();
    this.phase = 'firing';
    const cfg = WAVE_CONFIG[this.waveIdx];
    const indices = shuffle(Array.from({ length: 16 }, (_, i) => i));
    this.bombTiles = indices.slice(0, cfg.bombs);

    for (const p of this.room.players) {
      const e = this.entries.get(p.id);
      if (!e || e.status !== 'alive') continue;
      if (e.tile === null) e.tile = randInt(0, 15);

      if (this.bombTiles.includes(e.tile)) {
        e.status = 'hit';
        e.payout = 0;
      } else {
        e.wavesSurvived += 1;
        if (this.waveIdx === WAVE_CONFIG.length - 1) {
          e.status = 'cashed';
          e.payout = Math.floor(e.bet * cfg.mult);
          p.chips += e.payout;
        }
      }
    }

    this.waveIdx += 1;
    this.broadcast();
    this.schedule(() => this.startWave(), 2600);
  }

  finishCannonRound() {
    this.clearTimers();
    this.phase = 'round_result';
    this.broadcast();
    this.schedule(() => this.nextRound(), 3500);
  }

  getGameState() {
    const cfg = WAVE_CONFIG[Math.min(this.waveIdx, WAVE_CONFIG.length - 1)];
    return {
      wave: Math.min(this.waveIdx + 1, WAVE_CONFIG.length),
      maxWaves: WAVE_CONFIG.length,
      currentBombsCount: cfg.bombs,
      currentMult: cfg.mult,
      waveConfigs: WAVE_CONFIG,
      bombTiles: this.bombTiles,
      entries: Array.from(this.entries.values()),
    };
  }
}

module.exports = CannonGame;
