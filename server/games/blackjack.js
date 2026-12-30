'use strict';

const BaseGame = require('./base');
const { createDeck, randInt } = require('./common');

function evalHand(cards) {
  let total = 0;
  let aces = 0;
  for (const c of cards) {
    if (c.rank === 'A') {
      aces += 1;
      total += 11;
    } else {
      total += c.bjValue;
    }
  }
  while (total > 21 && aces > 0) {
    total -= 10;
    aces -= 1;
  }
  return total;
}

class BlackjackGame extends BaseGame {
  constructor(room) {
    super(room);
    this.deck = [];
    this.dealerCards = [];
    this.dealerHidden = true;
    this.hands = new Map();
    this.turnOrder = [];
    this.turnIdx = 0;
  }

  onStartRound() {
    this.phase = 'betting';
    this.deck = createDeck(2);
    this.dealerCards = [];
    this.dealerHidden = true;
    this.hands.clear();
    this.turnOrder = [];
    this.turnIdx = 0;

    for (const p of this.room.players) {
      const botBet = p.isBot ? Math.min(p.chips, [15, 25, 40, 50][randInt(0, 3)]) : 0;
      if (p.isBot && botBet > 0) p.chips -= botBet;
      this.hands.set(p.id, {
        playerId: p.id,
        bet: botBet,
        locked: p.isBot,
        cards: [],
        value: 0,
        status: 'betting', // betting | playing | stood | busted | blackjack | win | lose | push
        payout: 0,
      });
    }

    this.startCountdown(9, () => this.dealCards());
  }

  handleAction(player, action) {
    const hand = this.hands.get(player.id);
    if (!hand) return;

    if (this.phase === 'betting') {
      if (action.op === 'bet') {
        const amt = Math.floor(Number(action.amount) || 0);
        if (amt < 0) return;
        player.chips += hand.bet;
        const clamped = Math.min(amt, player.chips);
        player.chips -= clamped;
        hand.bet = clamped;
        if (action.lock && clamped > 0) hand.locked = true;
        this.checkFastBet();
        this.broadcast();
      } else if (action.op === 'ready') {
        if (hand.bet <= 0 && player.chips >= 10) {
          const auto = Math.min(20, player.chips);
          player.chips -= auto;
          hand.bet = auto;
        }
        hand.locked = true;
        this.checkFastBet();
        this.broadcast();
      }
      return;
    }

    if (this.phase === 'playing') {
      const activeId = this.turnOrder[this.turnIdx];
      if (player.id !== activeId || hand.status !== 'playing') return;

      if (action.op === 'hit') {
        this._playerHit(player, hand);
      } else if (action.op === 'stand') {
        hand.status = 'stood';
        this.advanceTurn();
      } else if (action.op === 'double') {
        if (hand.cards.length === 2 && player.chips >= hand.bet) {
          player.chips -= hand.bet;
          hand.bet *= 2;
          const card = this.deck.pop();
          hand.cards.push(card);
          hand.value = evalHand(hand.cards);
          hand.status = hand.value > 21 ? 'busted' : 'stood';
          this.advanceTurn();
        }
      }
    }
  }

  checkFastBet() {
    const humans = this.room.players.filter((p) => !p.isBot);
    if (humans.length === 0) return;
    if (humans.every((p) => this.hands.get(p.id)?.locked) && this.timeLeft > 1) {
      this.timeLeft = 1;
    }
  }

  dealCards() {
    this.clearTimers();
    for (const p of this.room.players) {
      const h = this.hands.get(p.id);
      if (h && h.bet <= 0 && p.chips >= 10) {
        const auto = Math.min(20, p.chips);
        p.chips -= auto;
        h.bet = auto;
      }
    }

    this.dealerCards = [this.deck.pop(), this.deck.pop()];
    this.dealerHidden = true;
    this.turnOrder = [];

    for (const p of this.room.players) {
      const h = this.hands.get(p.id);
      if (!h || h.bet <= 0) {
        if (h) h.status = 'skipped';
        continue;
      }
      h.cards = [this.deck.pop(), this.deck.pop()];
      h.value = evalHand(h.cards);
      if (h.value === 21) {
        h.status = 'blackjack';
      } else {
        h.status = 'playing';
        this.turnOrder.push(p.id);
      }
    }

    this.phase = 'playing';
    this.turnIdx = 0;
    this.startTurn();
  }

  startTurn() {
    this.clearTimers();
    while (this.turnIdx < this.turnOrder.length) {
      const pid = this.turnOrder[this.turnIdx];
      const h = this.hands.get(pid);
      if (h && h.status === 'playing') break;
      this.turnIdx += 1;
    }

    if (this.turnIdx >= this.turnOrder.length) {
      this.startDealerTurn();
      return;
    }

    const activePlayer = this.room.players.find((p) => p.id === this.turnOrder[this.turnIdx]);
    if (!activePlayer) {
      this.turnIdx += 1;
      this.startTurn();
      return;
    }

    if (activePlayer.isBot) {
      this.timeLeft = 3;
      this.broadcast();
      this.schedule(() => this.runBotTurn(activePlayer), 750);
    } else {
      this.startCountdown(14, () => {
        const h = this.hands.get(activePlayer.id);
        if (h && h.status === 'playing') h.status = 'stood';
        this.advanceTurn();
      });
    }
  }

  runBotTurn(bot) {
    if (this.destroyed || this.phase !== 'playing') return;
    const h = this.hands.get(bot.id);
    if (!h || h.status !== 'playing') {
      this.advanceTurn();
      return;
    }
    if (h.cards.length === 2 && (h.value === 10 || h.value === 11) && bot.chips >= h.bet && Math.random() < 0.45) {
      bot.chips -= h.bet;
      h.bet *= 2;
      h.cards.push(this.deck.pop());
      h.value = evalHand(h.cards);
      h.status = h.value > 21 ? 'busted' : 'stood';
      this.advanceTurn();
      return;
    }
    if (h.value < 17) {
      h.cards.push(this.deck.pop());
      h.value = evalHand(h.cards);
      if (h.value > 21) {
        h.status = 'busted';
        this.advanceTurn();
      } else if (h.value === 21) {
        h.status = 'stood';
        this.advanceTurn();
      } else {
        this.broadcast();
        this.schedule(() => this.runBotTurn(bot), 700);
      }
    } else {
      h.status = 'stood';
      this.advanceTurn();
    }
  }

  _playerHit(player, hand) {
    hand.cards.push(this.deck.pop());
    hand.value = evalHand(hand.cards);
    if (hand.value > 21) {
      hand.status = 'busted';
      this.advanceTurn();
    } else if (hand.value === 21) {
      hand.status = 'stood';
      this.advanceTurn();
    } else {
      this.broadcast();
    }
  }

  advanceTurn() {
    this.turnIdx += 1;
    this.startTurn();
  }

  startDealerTurn() {
    this.clearTimers();
    this.phase = 'dealer_turn';
    this.dealerHidden = false;
    this.broadcast();

    const step = () => {
      const dVal = evalHand(this.dealerCards);
      const anyActive = Array.from(this.hands.values()).some(
        (h) => h.status === 'stood' || h.status === 'blackjack'
      );
      if (anyActive && dVal < 17) {
        this.dealerCards.push(this.deck.pop());
        this.broadcast();
        this.schedule(step, 750);
      } else {
        this.settleRound();
      }
    };

    this.schedule(step, 750);
  }

  settleRound() {
    this.clearTimers();
    this.phase = 'round_result';
    const dVal = evalHand(this.dealerCards);
    const dealerBJ = this.dealerCards.length === 2 && dVal === 21;

    for (const p of this.room.players) {
      const h = this.hands.get(p.id);
      if (!h || h.bet <= 0) continue;

      if (h.status === 'busted') {
        h.status = 'lose';
        h.payout = 0;
      } else if (h.status === 'blackjack') {
        if (dealerBJ) {
          h.status = 'push';
          h.payout = h.bet;
        } else {
          h.status = 'blackjack';
          h.payout = Math.floor(h.bet * 2.5);
        }
        p.chips += h.payout;
      } else if (dealerBJ) {
        h.status = 'lose';
        h.payout = 0;
      } else if (dVal > 21 || h.value > dVal) {
        h.status = 'win';
        h.payout = h.bet * 2;
        p.chips += h.payout;
      } else if (h.value === dVal) {
        h.status = 'push';
        h.payout = h.bet;
        p.chips += h.payout;
      } else {
        h.status = 'lose';
        h.payout = 0;
      }
    }

    this.broadcast();
    this.schedule(() => this.nextRound(), 4500);
  }

  getGameState() {
    const visibleDealer = this.dealerHidden && this.dealerCards.length >= 2
      ? [this.dealerCards[0], { hidden: true }]
      : this.dealerCards;
    return {
      dealerCards: visibleDealer,
      dealerValue: this.dealerHidden ? (this.dealerCards[0]?.bjValue || 0) : evalHand(this.dealerCards),
      currentTurnId: this.phase === 'playing' ? this.turnOrder[this.turnIdx] || null : null,
      hands: Array.from(this.hands.values()),
    };
  }
}

module.exports = BlackjackGame;
