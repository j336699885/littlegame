'use strict';

const BaseGame = require('./base');
const { randInt, shuffle } = require('./common');

const TILE_TYPES = [
  ...Array(5).fill({ kind: 'trap', emoji: '🪤', label: '地鼠陷阱', bonus: 0 }),
  ...Array(3).fill({ kind: 'chest', emoji: '👑', label: '傳說寶箱', bonus: 2.2 }),
  ...Array(5).fill({ kind: 'gem', emoji: '💎', label: '藍寶石', bonus: 1.2 }),
  ...Array(6).fill({ kind: 'coin', emoji: '🪙', label: '金幣袋', bonus: 0.7 }),
  ...Array(6).fill({ kind: 'rock', emoji: '🪨', label: '亮晶石', bonus: 0.35 }),
];

class TreasureGame extends BaseGame {
  constructor(room) {
    super(room);
    this.step = 0;
    this.maxSteps = 4;
    this.tiles = [];
    this.entries = new Map();
  }

  onStartRound() {
    this.phase = 'betting';
    this.step = 0;
    this.entries.clear();
    const deck = shuffle(TILE_TYPES);
    this.tiles = deck.map((item, idx) => ({
      id: idx,
      revealed: false,
      claimedBy: null,
      ownerId: null,
      item,
    }));

    for (const p of this.room.players) {
      const botBet = p.isBot ? Math.min(p.chips, [15, 25, 40][randInt(0, 2)]) : 0;
      if (p.isBot && botBet > 0) p.chips -= botBet;
      this.entries.set(p.id, {
        playerId: p.id,
        bet: botBet,
        locked: p.isBot,
        mult: 0.5, // Base return + found treasures
        digsDone: 0,
        pickedTile: null,
        lastFound: null,
        status: botBet > 0 ? 'active' : 'waiting', // waiting | active | cashed | trapped | skipped
        payout: 0,
      });
    }

    this.startCountdown(7, () => this.startDigStep());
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
        entry.status = clamped > 0 ? 'active' : 'waiting';
        if (action.lock && clamped > 0) entry.locked = true;
        this.checkFastBet();
        this.broadcast();
      } else if (action.op === 'ready') {
        if (entry.bet <= 0 && player.chips >= 10) {
          const auto = Math.min(20, player.chips);
          player.chips -= auto;
          entry.bet = auto;
          entry.status = 'active';
        }
        entry.locked = true;
        this.checkFastBet();
        this.broadcast();
      }
      return;
    }

    if (this.phase === 'digging' && entry.status === 'active') {
      if (action.op === 'dig') {
        const tileId = Number(action.tile);
        const tile = this.tiles[tileId];
        if (!tile || tile.revealed) return;
        if (tile.claimedBy && tile.claimedBy !== player.id) return;
        // Release previous claim in this step
        if (entry.pickedTile !== null && this.tiles[entry.pickedTile]) {
          this.tiles[entry.pickedTile].claimedBy = null;
        }
        tile.claimedBy = player.id;
        entry.pickedTile = tileId;
        this.checkFastReveal();
        this.broadcast();
      } else if (action.op === 'cashout' && entry.digsDone >= 1) {
        if (entry.pickedTile !== null && this.tiles[entry.pickedTile]) {
          this.tiles[entry.pickedTile].claimedBy = null;
          entry.pickedTile = null;
        }
        entry.status = 'cashed';
        entry.payout = Math.floor(entry.bet * entry.mult);
        player.chips += entry.payout;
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
    if (activeHumans.length === 0 || activeHumans.every((p) => this.entries.get(p.id)?.pickedTile !== null)) {
      if (this.timeLeft > 1) this.timeLeft = 1;
    }
  }

  startDigStep() {
    this.clearTimers();
    if (this.step === 0) {
      for (const p of this.room.players) {
        const e = this.entries.get(p.id);
        if (e && e.bet <= 0 && p.chips >= 10) {
          const auto = Math.min(20, p.chips);
          p.chips -= auto;
          e.bet = auto;
          e.status = 'active';
        } else if (e && e.bet <= 0) {
          e.status = 'skipped';
        }
      }
    }

    const active = Array.from(this.entries.values()).filter((e) => e.status === 'active');
    const availableTiles = this.tiles.filter((t) => !t.revealed);
    if (active.length === 0 || this.step >= this.maxSteps || availableTiles.length === 0) {
      this.finishTreasureRound();
      return;
    }

    this.step += 1;
    this.phase = 'digging';

    for (const e of active) {
      e.pickedTile = null;
      const p = this.room.players.find((x) => x.id === e.playerId);
      if (p && p.isBot) {
        if (e.digsDone >= 1 && e.mult >= 1.8 && Math.random() < 0.55) {
          e.status = 'cashed';
          e.payout = Math.floor(e.bet * e.mult);
          p.chips += e.payout;
        } else {
          const open = this.tiles.filter((t) => !t.revealed && !t.claimedBy);
          if (open.length > 0) {
            const pick = open[randInt(0, open.length - 1)];
            pick.claimedBy = p.id;
            e.pickedTile = pick.id;
          }
        }
      }
    }

    if (!Array.from(this.entries.values()).some((e) => e.status === 'active')) {
      this.finishTreasureRound();
      return;
    }

    this.startCountdown(9, () => this.revealDigs());
  }

  revealDigs() {
    this.clearTimers();
    this.phase = 'revealing';

    for (const p of this.room.players) {
      const e = this.entries.get(p.id);
      if (!e || e.status !== 'active') continue;
      if (e.pickedTile === null) {
        const open = this.tiles.filter((t) => !t.revealed && !t.claimedBy);
        if (open.length > 0) {
          const pick = open[randInt(0, open.length - 1)];
          pick.claimedBy = p.id;
          e.pickedTile = pick.id;
        } else {
          e.status = 'cashed';
          e.payout = Math.floor(e.bet * e.mult);
          p.chips += e.payout;
          continue;
        }
      }

      const tile = this.tiles[e.pickedTile];
      tile.revealed = true;
      tile.ownerId = p.id;
      tile.claimedBy = null;
      e.lastFound = tile.item;

      if (tile.item.kind === 'trap') {
        e.status = 'trapped';
        e.mult = 0;
        e.payout = 0;
      } else {
        e.mult = +(e.mult + tile.item.bonus).toFixed(2);
        e.digsDone += 1;
        if (this.step >= this.maxSteps) {
          e.status = 'cashed';
          e.payout = Math.floor(e.bet * e.mult);
          p.chips += e.payout;
        }
      }
      e.pickedTile = null;
    }

    this.broadcast();
    this.schedule(() => this.startDigStep(), 2400);
  }

  finishTreasureRound() {
    this.clearTimers();
    this.phase = 'round_result';
    for (const p of this.room.players) {
      const e = this.entries.get(p.id);
      if (e && e.status === 'active') {
        e.status = 'cashed';
        e.payout = Math.floor(e.bet * e.mult);
        p.chips += e.payout;
      }
    }
    this.broadcast();
    this.schedule(() => this.nextRound(), 3600);
  }

  getGameState() {
    return {
      step: this.step,
      maxSteps: this.maxSteps,
      tiles: this.tiles.map((t) => ({
        id: t.id,
        revealed: t.revealed,
        claimedBy: t.claimedBy,
        ownerId: t.ownerId,
        item: t.revealed ? t.item : null,
      })),
      entries: Array.from(this.entries.values()),
    };
  }
}

module.exports = TreasureGame;
