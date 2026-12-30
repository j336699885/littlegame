'use strict';

const BaseGame = require('./base');
const { randInt } = require('./common');

const RACERS = [
  { id: 0, name: '草莓飛馬', emoji: '🦄', color: '#FF6B8B', odds: 2.2, speedBias: 1.08 },
  { id: 1, name: '檸檬小鴨', emoji: '🐤', color: '#FCC419', odds: 3.0, speedBias: 1.02 },
  { id: 2, name: '藍莓跳兔', emoji: '🐰', color: '#74C0FC', odds: 4.0, speedBias: 0.96 },
  { id: 3, name: '蜜桃柯基', emoji: '🐶', color: '#FFA94D', odds: 5.5, speedBias: 0.91 },
];

const TRACK_EVENTS = [
  { text: '吃到加速胡蘿蔔！', delta: 8.5, type: 'boost' },
  { text: '踩到香蕉皮滑了一下！', delta: -4.0, type: 'slip' },
  { text: '開啟超級衝刺模式！', delta: 10.5, type: 'boost' },
  { text: '被蝴蝶吸引分心了～', delta: -3.0, type: 'slip' },
  { text: '獲得觀眾加油光環！', delta: 6.5, type: 'boost' },
];

class HorseGame extends BaseGame {
  constructor(room) {
    super(room);
    this.racers = [];
    this.bets = new Map();
    this.events = [];
    this.winnerId = null;
    this.tickCount = 0;
  }

  onStartRound() {
    this.phase = 'betting';
    this.winnerId = null;
    this.events = [];
    this.tickCount = 0;
    this.bets.clear();
    this.racers = RACERS.map((r) => ({ ...r, progress: 0, lastEvent: '' }));

    for (const p of this.room.players) {
      if (p.isBot) {
        const racerId = randInt(0, RACERS.length - 1);
        const amt = Math.min(p.chips, [15, 25, 40, 60][randInt(0, 3)]);
        if (amt > 0) p.chips -= amt;
        this.bets.set(p.id, { playerId: p.id, racerId, bet: amt, locked: true, payout: 0 });
      } else {
        this.bets.set(p.id, { playerId: p.id, racerId: null, bet: 0, locked: false, payout: 0 });
      }
    }

    this.startCountdown(10, () => this.startRace());
  }

  handleAction(player, action) {
    if (this.phase !== 'betting') return;
    const entry = this.bets.get(player.id);
    if (!entry) return;

    if (action.op === 'bet') {
      const racerId = Number(action.racerId);
      const amt = Math.floor(Number(action.amount) || 0);
      if (Number.isNaN(racerId) || racerId < 0 || racerId >= RACERS.length || amt < 0) return;
      player.chips += entry.bet;
      const clamped = Math.min(amt, player.chips);
      player.chips -= clamped;
      entry.racerId = racerId;
      entry.bet = clamped;
      entry.locked = Boolean(action.lock);
      this.checkFastStart();
      this.broadcast();
    } else if (action.op === 'ready') {
      if (entry.racerId === null) entry.racerId = randInt(0, RACERS.length - 1);
      if (entry.bet <= 0) {
        const auto = Math.min(20, player.chips);
        player.chips -= auto;
        entry.bet = auto;
      }
      entry.locked = true;
      this.checkFastStart();
      this.broadcast();
    }
  }

  checkFastStart() {
    const humans = this.room.players.filter((p) => !p.isBot);
    if (humans.length === 0) return;
    const allReady = humans.every((p) => {
      const b = this.bets.get(p.id);
      return b && b.locked;
    });
    if (allReady && this.timeLeft > 1) {
      this.timeLeft = 1;
    }
  }

  startRace() {
    this.clearTimers();
    // Auto-bet any human who forgot to pick so everyone enjoys the race
    for (const p of this.room.players) {
      const b = this.bets.get(p.id);
      if (b && b.bet <= 0 && p.chips >= 10) {
        const amt = Math.min(20, p.chips);
        p.chips -= amt;
        b.bet = amt;
        if (b.racerId === null) b.racerId = randInt(0, RACERS.length - 1);
      }
    }

    this.phase = 'racing';
    this.events.push('🏁 哨聲響起！萌寵大賽跑正式開始！');
    this.broadcast();

    this.interval(() => {
      this.tickCount += 1;
      for (const r of this.racers) {
        r.lastEvent = '';
        const baseStep = (1.6 + Math.random() * 2.5) * r.speedBias;
        r.progress = Math.min(105, +(r.progress + baseStep).toFixed(2));
      }

      // Trigger fun track event every ~6 ticks
      if (this.tickCount % 6 === 0 && this.tickCount <= 36) {
        const target = this.racers[randInt(0, this.racers.length - 1)];
        const evt = TRACK_EVENTS[randInt(0, TRACK_EVENTS.length - 1)];
        target.progress = Math.max(2, Math.min(105, +(target.progress + evt.delta).toFixed(2)));
        target.lastEvent = evt.text;
        this.events.unshift(`${target.emoji} ${target.name} ${evt.text}`);
        if (this.events.length > 5) this.events.pop();
      }

      const finishers = this.racers.filter((r) => r.progress >= 100);
      if (finishers.length > 0) {
        finishers.sort((a, b) => b.progress - a.progress);
        this.finishRace(finishers[0].id);
        return;
      }

      this.broadcast();
    }, 180);
  }

  finishRace(winnerId) {
    this.clearTimers();
    this.phase = 'round_result';
    this.winnerId = winnerId;
    const winRacer = this.racers[winnerId];
    this.events.unshift(`🏆 ${winRacer.emoji} ${winRacer.name} 率先衝線奪冠！`);

    for (const p of this.room.players) {
      const b = this.bets.get(p.id);
      if (!b || b.bet <= 0) continue;
      if (b.racerId === winnerId) {
        const payout = Math.floor(b.bet * winRacer.odds);
        b.payout = payout;
        p.chips += payout;
      }
    }

    this.broadcast();
    this.schedule(() => this.nextRound(), 4200);
  }

  getGameState() {
    return {
      racers: this.racers,
      bets: Array.from(this.bets.values()),
      events: this.events,
      winnerId: this.winnerId,
    };
  }
}

module.exports = HorseGame;
