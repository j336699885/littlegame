'use strict';

const BaseGame = require('./base');
const { createDeck, randInt } = require('./common');

function calcOdds(currentVal) {
  // Value 1..13
  const higherCount = Math.max(0, 13 - currentVal);
  const lowerCount = Math.max(0, currentVal - 1);
  const higher = higherCount > 0 ? Math.min(6, Math.max(1.15, +(12 / higherCount * 0.96).toFixed(2))) : null;
  const lower = lowerCount > 0 ? Math.min(6, Math.max(1.15, +(12 / lowerCount * 0.96).toFixed(2))) : null;
  const same = 5.0;
  return { higher, lower, same };
}

class HiLoGame extends BaseGame {
  constructor(room) {
    super(room);
    this.deck = [];
    this.cards = [];
    this.step = 0;
    this.maxSteps = 4;
    this.entries = new Map();
    this.lastResultText = '';
  }

  onStartRound() {
    this.phase = 'betting';
    this.deck = createDeck(1);
    this.cards = [this.deck.pop()];
    this.step = 0;
    this.lastResultText = '';
    this.entries.clear();

    for (const p of this.room.players) {
      const botBet = p.isBot ? Math.min(p.chips, [15, 25, 40][randInt(0, 2)]) : 0;
      if (p.isBot && botBet > 0) p.chips -= botBet;
      this.entries.set(p.id, {
        playerId: p.id,
        bet: botBet,
        pot: botBet,
        locked: p.isBot,
        choice: null, // 'higher' | 'lower' | 'same' | 'cashout'
        status: botBet > 0 ? 'active' : 'waiting', // waiting | active | cashed | lost | skipped
        streak: 0,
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
        const c = action.choice;
        const curr = this.cards[this.cards.length - 1];
        const odds = calcOdds(curr.value);
        if (c === 'higher' && !odds.higher) return;
        if (c === 'lower' && !odds.lower) return;
        if (c === 'cashout') {
          if (entry.streak < 1) return;
          entry.status = 'cashed';
          entry.choice = 'cashout';
          player.chips += entry.pot;
        } else if (['higher', 'lower', 'same'].includes(c)) {
          entry.choice = c;
        }
        this.checkFastReveal();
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

  checkFastReveal() {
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
    // Auto-join humans with 0 bet if first step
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

    const activeList = Array.from(this.entries.values()).filter((e) => e.status === 'active');
    if (activeList.length === 0 || this.step >= this.maxSteps) {
      this.finishHiLoRound();
      return;
    }

    this.step += 1;
    this.phase = 'choosing';
    const curr = this.cards[this.cards.length - 1];
    const odds = calcOdds(curr.value);

    for (const e of activeList) {
      e.choice = null;
      const p = this.room.players.find((x) => x.id === e.playerId);
      if (p && p.isBot) {
        if (e.streak >= 2 && Math.random() < 0.45) {
          e.status = 'cashed';
          e.choice = 'cashout';
          p.chips += e.pot;
        } else if (!odds.higher) {
          e.choice = 'lower';
        } else if (!odds.lower) {
          e.choice = 'higher';
        } else {
          e.choice = curr.value <= 7 ? 'higher' : 'lower';
        }
      }
    }

    // Re-check if bots cashed out leaving nobody active
    if (!Array.from(this.entries.values()).some((e) => e.status === 'active')) {
      this.finishHiLoRound();
      return;
    }

    this.startCountdown(10, () => this.revealNextCard());
  }

  revealNextCard() {
    this.clearTimers();
    this.phase = 'revealing';
    const prev = this.cards[this.cards.length - 1];
    const odds = calcOdds(prev.value);
    const next = this.deck.pop();
    this.cards.push(next);

    let outcome = 'same';
    if (next.value > prev.value) outcome = 'higher';
    else if (next.value < prev.value) outcome = 'lower';

    const labelMap = { higher: '比較大', lower: '比較小', same: '一樣大！' };
    this.lastResultText = `翻出了 ${next.rank}${next.suit}（${labelMap[outcome]}）`;

    for (const p of this.room.players) {
      const e = this.entries.get(p.id);
      if (!e || e.status !== 'active') continue;

      if (!e.choice) {
        if (e.streak >= 1) {
          e.status = 'cashed';
          p.chips += e.pot;
          continue;
        }
        e.choice = prev.value <= 7 ? 'higher' : 'lower';
      }

      if (e.choice === outcome) {
        const mult = odds[outcome] || 1.5;
        e.pot = Math.floor(e.pot * mult);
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
    this.schedule(() => this.startChoosing(), 2600);
  }

  finishHiLoRound() {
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
    this.schedule(() => this.nextRound(), 3500);
  }

  getGameState() {
    const curr = this.cards[this.cards.length - 1];
    return {
      cards: this.cards,
      currentCard: curr,
      odds: curr ? calcOdds(curr.value) : { higher: 1.5, lower: 1.5, same: 5 },
      step: this.step,
      maxSteps: this.maxSteps,
      lastResultText: this.lastResultText,
      entries: Array.from(this.entries.values()),
    };
  }
}

module.exports = HiLoGame;
