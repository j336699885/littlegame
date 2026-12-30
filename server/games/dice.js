'use strict';

const BaseGame = require('./base');
const { randInt } = require('./common');

const ZONES = [
  { id: 'small', label: '小 (4~10)', multLabel: '2x' },
  { id: 'big', label: '大 (11~17)', multLabel: '2x' },
  { id: 'odd', label: '單數', multLabel: '2x' },
  { id: 'even', label: '雙數', multLabel: '2x' },
  { id: 'double_any', label: '任一對子', multLabel: '4x' },
  { id: 'triple_any', label: '豹子 (全同)', multLabel: '18x' },
  { id: 'num_1', label: '幸運 1', multLabel: '2x~6x' },
  { id: 'num_2', label: '幸運 2', multLabel: '2x~6x' },
  { id: 'num_3', label: '幸運 3', multLabel: '2x~6x' },
  { id: 'num_4', label: '幸運 4', multLabel: '2x~6x' },
  { id: 'num_5', label: '幸運 5', multLabel: '2x~6x' },
  { id: 'num_6', label: '幸運 6', multLabel: '2x~6x' },
];

class DiceGame extends BaseGame {
  constructor(room) {
    super(room);
    this.dice = [1, 2, 3];
    this.bets = new Map(); // playerId -> { zones: { zoneId: amount }, totalBet, payout, locked }
    this.winningZones = [];
  }

  onStartRound() {
    this.phase = 'betting';
    this.winningZones = [];
    this.bets.clear();

    for (const p of this.room.players) {
      const zones = {};
      let totalBet = 0;
      if (p.isBot) {
        const pick1 = ZONES[randInt(0, 3)].id;
        const amt1 = Math.min(p.chips, [10, 20, 30][randInt(0, 2)]);
        if (amt1 > 0) {
          p.chips -= amt1;
          zones[pick1] = amt1;
          totalBet += amt1;
        }
        if (p.chips >= 10 && Math.random() < 0.6) {
          const pick2 = ZONES[randInt(4, ZONES.length - 1)].id;
          p.chips -= 10;
          zones[pick2] = (zones[pick2] || 0) + 10;
          totalBet += 10;
        }
      }
      this.bets.set(p.id, {
        playerId: p.id,
        zones,
        totalBet,
        payout: 0,
        locked: p.isBot,
      });
    }

    this.startCountdown(12, () => this.rollDice());
  }

  handleAction(player, action) {
    if (this.phase !== 'betting') return;
    const entry = this.bets.get(player.id);
    if (!entry) return;

    if (action.op === 'add_bet') {
      const zoneId = action.zoneId;
      if (!ZONES.some((z) => z.id === zoneId)) return;
      const amt = Math.floor(Number(action.amount) || 10);
      if (amt <= 0 || player.chips < amt) return;
      player.chips -= amt;
      entry.zones[zoneId] = (entry.zones[zoneId] || 0) + amt;
      entry.totalBet += amt;
      entry.locked = false;
      this.broadcast();
    } else if (action.op === 'clear') {
      player.chips += entry.totalBet;
      entry.zones = {};
      entry.totalBet = 0;
      entry.locked = false;
      this.broadcast();
    } else if (action.op === 'ready') {
      if (entry.totalBet === 0 && player.chips >= 10) {
        const amt = Math.min(20, player.chips);
        player.chips -= amt;
        const zone = Math.random() < 0.5 ? 'big' : 'small';
        entry.zones[zone] = amt;
        entry.totalBet = amt;
      }
      entry.locked = true;
      this.checkFastRoll();
      this.broadcast();
    }
  }

  checkFastRoll() {
    const humans = this.room.players.filter((p) => !p.isBot);
    if (humans.length === 0) return;
    if (humans.every((p) => this.bets.get(p.id)?.locked) && this.timeLeft > 1) {
      this.timeLeft = 1;
    }
  }

  rollDice() {
    this.clearTimers();
    this.phase = 'rolling';
    this.dice = [randInt(1, 6), randInt(1, 6), randInt(1, 6)];
    this.broadcast();

    this.schedule(() => this.settleRound(), 2200);
  }

  settleRound() {
    this.phase = 'round_result';
    const [d1, d2, d3] = this.dice;
    const sum = d1 + d2 + d3;
    const isTriple = d1 === d2 && d2 === d3;
    const isDouble = d1 === d2 || d2 === d3 || d1 === d3;

    const counts = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 };
    counts[d1] += 1;
    counts[d2] += 1;
    counts[d3] += 1;

    const wins = [];
    if (!isTriple && sum >= 4 && sum <= 10) wins.push('small');
    if (!isTriple && sum >= 11 && sum <= 17) wins.push('big');
    if (sum % 2 === 1) wins.push('odd');
    else wins.push('even');
    if (isDouble) wins.push('double_any');
    if (isTriple) wins.push('triple_any');
    for (let n = 1; n <= 6; n++) {
      if (counts[n] > 0) wins.push(`num_${n}`);
    }
    this.winningZones = wins;

    for (const p of this.room.players) {
      const entry = this.bets.get(p.id);
      if (!entry) continue;
      let payout = 0;
      for (const [zId, amt] of Object.entries(entry.zones)) {
        if (!amt) continue;
        if (zId === 'small' && wins.includes('small')) payout += amt * 2;
        else if (zId === 'big' && wins.includes('big')) payout += amt * 2;
        else if (zId === 'odd' && wins.includes('odd')) payout += amt * 2;
        else if (zId === 'even' && wins.includes('even')) payout += amt * 2;
        else if (zId === 'double_any' && isDouble) payout += amt * 4;
        else if (zId === 'triple_any' && isTriple) payout += amt * 18;
        else if (zId.startsWith('num_')) {
          const num = Number(zId.split('_')[1]);
          const c = counts[num] || 0;
          if (c === 1) payout += amt * 2;
          else if (c === 2) payout += Math.floor(amt * 3.5);
          else if (c === 3) payout += amt * 6;
        }
      }
      entry.payout = payout;
      p.chips += payout;
    }

    this.broadcast();
    this.schedule(() => this.nextRound(), 4200);
  }

  getGameState() {
    return {
      dice: this.dice,
      sum: this.dice[0] + this.dice[1] + this.dice[2],
      winningZones: this.winningZones,
      zones: ZONES,
      bets: Array.from(this.bets.values()),
    };
  }
}

module.exports = DiceGame;
